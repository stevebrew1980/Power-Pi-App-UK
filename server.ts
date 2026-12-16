import { execFile } from 'child_process';
import crypto from 'crypto';
import dotenv from 'dotenv';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { promisify } from 'util';

const execFileAsync = promisify(execFile);

dotenv.config();

const runtimeDir =
  typeof __dirname !== 'undefined'
    ? __dirname
    : path.dirname(fileURLToPath(import.meta.url));
const projectRoot = fs.existsSync(path.resolve(runtimeDir, 'package.json'))
  ? runtimeDir
  : path.resolve(runtimeDir, '..');

interface RawSlot {
  start: string;
  end: string;
  spotCentsPerKwh: number;
  eurPerMwh: number;
}

interface PricePayload {
  area: 'UK';
  currency: 'GBP';
  source: string;
  updatedAt: string;
  fetchedAt: string;
  resolutionMinutes: number;
  tomorrowPublished: boolean;
  slots: RawSlot[];
}

interface NordPoolEntry {
  deliveryStart: string;
  deliveryEnd: string;
  entryPerArea?: Record<string, number>;
}

interface NordPoolResponse {
  deliveryDateCET?: string;
  updatedAt?: string;
  multiAreaEntries?: NordPoolEntry[];
}

interface OctopusAgileResponse {
  results?: Array<{
    value_exc_vat: number;
    valid_from: string;
    valid_to: string;
  }>;
}

const CACHE_TTL_MS = 5 * 60 * 1000;
let cachedPayload: PricePayload | null = null;
let cacheTimestamp = 0;

function formatUkDate(epochMs: number): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/London',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(epochMs));
}

function hasTomorrowUkSlots(slots: RawSlot[]): boolean {
  const tomorrowStr = formatUkDate(Date.now() + 24 * 60 * 60 * 1000);
  let count = 0;
  for (const slot of slots) {
    const slotDay = formatUkDate(new Date(slot.start).getTime());
    if (slotDay === tomorrowStr) {
      count += 1;
    }
  }
  return count >= 12;
}

async function fetchJsonWithTimeout<T>(url: string, timeoutMs = 8000): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        'User-Agent': 'VirtaPi-UK-Monitor/1.0',
      },
    });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status} from ${url}`);
    }
    return (await response.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchFromNordPoolUk(): Promise<PricePayload> {
  const now = Date.now();
  const datesToFetch = [
    formatUkDate(now - 24 * 60 * 60 * 1000),
    formatUkDate(now),
    formatUkDate(now + 24 * 60 * 60 * 1000),
  ];

  const results = await Promise.allSettled(
    datesToFetch.map((dateStr) =>
      fetchJsonWithTimeout<NordPoolResponse>(
        `https://dataportal-api.nordpoolgroup.com/api/DayAheadPrices?date=${dateStr}&market=N2EX_DayAhead&deliveryArea=UK&currency=GBP`
      )
    )
  );

  const slotMap = new Map<string, RawSlot>();
  let latestUpdatedAt = '';

  for (const res of results) {
    if (res.status !== 'fulfilled') continue;
    const data = res.value;
    if (data.updatedAt && data.updatedAt > latestUpdatedAt) {
      latestUpdatedAt = data.updatedAt;
    }
    for (const entry of data.multiAreaEntries ?? []) {
      const ukPriceGbpMwh = entry.entryPerArea?.UK;
      if (typeof ukPriceGbpMwh !== 'number' || Number.isNaN(ukPriceGbpMwh)) continue;
      const startIso = new Date(entry.deliveryStart).toISOString();
      const endIso = new Date(entry.deliveryEnd).toISOString();
      slotMap.set(startIso, {
        start: startIso,
        end: endIso,
        eurPerMwh: Number(ukPriceGbpMwh.toFixed(2)),
        spotCentsPerKwh: Number((ukPriceGbpMwh / 10).toFixed(4)),
      });
    }
  }

  const slots = Array.from(slotMap.values()).sort(
    (a, b) => new Date(a.start).getTime() - new Date(b.start).getTime()
  );

  if (slots.length < 12) {
    throw new Error('Insufficient Nord Pool UK slots returned');
  }

  const firstDurationMin = Math.round(
    (new Date(slots[0].end).getTime() - new Date(slots[0].start).getTime()) / 60000
  );

  return {
    area: 'UK',
    currency: 'GBP',
    source: 'Nord Pool N2EX (UK · GBP)',
    updatedAt: latestUpdatedAt || new Date().toISOString(),
    fetchedAt: new Date().toISOString(),
    resolutionMinutes: firstDurationMin > 0 && firstDurationMin <= 60 ? firstDurationMin : 30,
    tomorrowPublished: hasTomorrowUkSlots(slots),
    slots,
  };
}

async function fetchFromOctopusAgileFallback(): Promise<PricePayload> {
  const now = Date.now();
  const periodFrom = new Date(now - 24 * 60 * 60 * 1000).toISOString();
  const periodTo = new Date(now + 48 * 60 * 60 * 1000).toISOString();
  const url = `https://api.octopus.energy/v1/products/AGILE-24-10-01/electricity-tariffs/E-1R-AGILE-24-10-01-C/standard-unit-rates/?period_from=${encodeURIComponent(periodFrom)}&period_to=${encodeURIComponent(periodTo)}`;

  const data = await fetchJsonWithTimeout<OctopusAgileResponse>(url);
  const items = data.results ?? [];
  if (items.length === 0) {
    throw new Error('Empty Octopus Agile UK fallback');
  }

  const slotMap = new Map<string, RawSlot>();
  for (const item of items) {
    const startIso = new Date(item.valid_from).toISOString();
    const endIso = new Date(item.valid_to).toISOString();
    const spotPenceExclVat = Number(item.value_exc_vat.toFixed(4));
    slotMap.set(startIso, {
      start: startIso,
      end: endIso,
      eurPerMwh: Number((spotPenceExclVat * 10).toFixed(2)),
      spotCentsPerKwh: spotPenceExclVat,
    });
  }

  const slots = Array.from(slotMap.values()).sort(
    (a, b) => new Date(a.start).getTime() - new Date(b.start).getTime()
  );
  const firstDurationMin = Math.round(
    (new Date(slots[0].end).getTime() - new Date(slots[0].start).getTime()) / 60000
  );

  return {
    area: 'UK',
    currency: 'GBP',
    source: 'Octopus Agile UK (London · GBP)',
    updatedAt: new Date().toISOString(),
    fetchedAt: new Date().toISOString(),
    resolutionMinutes: firstDurationMin > 0 && firstDurationMin <= 60 ? firstDurationMin : 30,
    tomorrowPublished: hasTomorrowUkSlots(slots),
    slots,
  };
}

async function getPrices(forceRefresh = false): Promise<PricePayload> {
  const now = Date.now();
  if (!forceRefresh && cachedPayload && now - cacheTimestamp < CACHE_TTL_MS) {
    return cachedPayload;
  }

  const providers = [fetchFromNordPoolUk, fetchFromOctopusAgileFallback];

  let lastError: unknown = null;
  for (const provider of providers) {
    try {
      const payload = await provider();
      cachedPayload = payload;
      cacheTimestamp = Date.now();
      return payload;
    } catch (err) {
      lastError = err;
    }
  }

  if (cachedPayload) {
    return cachedPayload;
  }

  throw lastError instanceof Error
    ? lastError
    : new Error('Unable to retrieve Nord Pool UK prices');
}

async function startServer() {
  const app = express();
  app.use(express.json());

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, area: 'UK', currency: 'GBP', runtime: 'node' });
  });

  app.get('/api/prices', async (req, res) => {
    try {
      const force = req.query.force === '1' || req.query.force === 'true';
      const data = await getPrices(force);
      res.setHeader('Cache-Control', 'no-store');
      res.json(data);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Upstream price fetch failed';
      res.status(502).json({ error: message });
    }
  });

  const ALLOWED_BCM_PINS = new Set([
    4, 5, 6, 12, 13, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27,
  ]);

  type GpioDriver = 'pinctrl' | 'gpioset' | 'simulation';

  interface IoRuntimeChannel {
    channelNumber: number;
    gpioPin: number;
    energized: boolean;
    gpioLevel: 0 | 1;
    lastChangedAt: string | null;
    lastReason: string;
  }

  interface IoEventEntry {
    id: string;
    timestamp: string;
    channelNumber: number;
    gpioPin: number;
    applianceName: string;
    state: 'ON' | 'OFF';
    reason: string;
    driver: GpioDriver;
  }

  let detectedDriver: GpioDriver = 'simulation';
  let hardwareAvailable = false;

  async function detectGpioHardware(): Promise<void> {
    const hasGpioChip = fs.existsSync('/dev/gpiochip0') || fs.existsSync('/dev/gpiochip4');
    if (!hasGpioChip) {
      detectedDriver = 'simulation';
      hardwareAvailable = false;
      return;
    }
    try {
      await execFileAsync('which', ['pinctrl']);
      detectedDriver = 'pinctrl';
      hardwareAvailable = true;
      return;
    } catch {
      // pinctrl not present, check gpioset
    }
    try {
      await execFileAsync('which', ['gpioset']);
      detectedDriver = 'gpioset';
      hardwareAvailable = true;
      return;
    } catch {
      detectedDriver = 'simulation';
      hardwareAvailable = false;
    }
  }

  await detectGpioHardware();

  const ioChannelStates = new Map<number, IoRuntimeChannel>();
  const ioEventLog: IoEventEntry[] = [];

  function pushIoEvent(entry: Omit<IoEventEntry, 'id' | 'timestamp'>) {
    ioEventLog.unshift({
      ...entry,
      id: `io-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      timestamp: new Date().toISOString(),
    });
    if (ioEventLog.length > 40) {
      ioEventLog.length = 40;
    }
  }

  async function driveGpioPin(
    gpioPin: number,
    energized: boolean,
    polarity: 'active-low' | 'active-high'
  ): Promise<0 | 1> {
    if (!ALLOWED_BCM_PINS.has(gpioPin)) {
      throw new Error(`GPIO ${gpioPin} is not in the safe Raspberry Pi BCM allowlist`);
    }
    const level: 0 | 1 =
      polarity === 'active-low' ? (energized ? 0 : 1) : energized ? 1 : 0;

    if (detectedDriver === 'pinctrl') {
      await execFileAsync('pinctrl', [
        'set',
        String(gpioPin),
        'op',
        level === 1 ? 'dh' : 'dl',
      ]);
    } else if (detectedDriver === 'gpioset') {
      const chip = fs.existsSync('/dev/gpiochip4') ? 'gpiochip4' : 'gpiochip0';
      await execFileAsync('gpioset', ['--mode=exit', chip, `${gpioPin}=${level}`]);
    }
    return level;
  }

  function buildIoStatusPayload() {
    return {
      hardwareAvailable,
      driver: detectedDriver,
      hostArch: `${process.platform}/${process.arch}`,
      channels: Array.from(ioChannelStates.values()).sort(
        (a, b) => a.channelNumber - b.channelNumber
      ),
      events: ioEventLog,
    };
  }

  app.get('/api/io/status', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(buildIoStatusPayload());
  });

  app.post('/api/io/channel', async (req, res) => {
    try {
      const body = req.body as Record<string, unknown>;
      const channelNumber = Number(body.channelNumber);
      const gpioPin = Number(body.gpioPin);
      const polarity = body.polarity === 'active-high' ? 'active-high' : 'active-low';
      const energized = Boolean(body.energized);
      const applianceName =
        typeof body.applianceName === 'string' && body.applianceName.trim()
          ? body.applianceName.trim().slice(0, 64)
          : `Relay CH ${channelNumber}`;
      const reason =
        typeof body.reason === 'string' && body.reason.trim()
          ? body.reason.trim().slice(0, 80)
          : 'Manual toggle';

      if (!Number.isInteger(channelNumber) || channelNumber < 1 || channelNumber > 8) {
        res.status(400).json({ error: 'channelNumber must be an integer between 1 and 8' });
        return;
      }
      if (!Number.isInteger(gpioPin) || !ALLOWED_BCM_PINS.has(gpioPin)) {
        res.status(400).json({ error: 'Invalid Raspberry Pi BCM GPIO pin' });
        return;
      }

      const prev = ioChannelStates.get(channelNumber);
      const gpioLevel = await driveGpioPin(gpioPin, energized, polarity);
      const changed = !prev || prev.energized !== energized || prev.gpioPin !== gpioPin;

      ioChannelStates.set(channelNumber, {
        channelNumber,
        gpioPin,
        energized,
        gpioLevel,
        lastChangedAt: changed ? new Date().toISOString() : prev?.lastChangedAt ?? new Date().toISOString(),
        lastReason: reason,
      });

      if (changed) {
        pushIoEvent({
          channelNumber,
          gpioPin,
          applianceName,
          state: energized ? 'ON' : 'OFF',
          reason,
          driver: detectedDriver,
        });
      }

      res.json(buildIoStatusPayload());
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to switch relay channel';
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/io/sync', async (req, res) => {
    try {
      const body = req.body as {
        polarity?: unknown;
        autoDispatchEnabled?: unknown;
        items?: Array<Record<string, unknown>>;
      };
      const polarity = body.polarity === 'active-high' ? 'active-high' : 'active-low';
      const autoDispatchEnabled = Boolean(body.autoDispatchEnabled);
      const items = Array.isArray(body.items) ? body.items : [];
      const nowMs = Date.now();

      for (const item of items) {
        const channelNumber = Number(item.channelNumber);
        const gpioPin = Number(item.gpioPin);
        if (!Number.isInteger(channelNumber) || channelNumber < 1 || channelNumber > 8) continue;
        if (!Number.isInteger(gpioPin) || !ALLOWED_BCM_PINS.has(gpioPin)) continue;

        const override =
          item.override === 'force-on' || item.override === 'force-off' ? item.override : 'auto';
        const minHoldMinutes = Math.max(0, Math.min(240, Number(item.minHoldMinutes) || 0));
        const scheduleWantsOn = Boolean(item.scheduleWantsOn);
        const applianceName =
          typeof item.applianceName === 'string' && item.applianceName.trim()
            ? item.applianceName.trim().slice(0, 64)
            : `Relay CH ${channelNumber}`;

        let desiredOn = false;
        let reason = 'Scheduled window idle';

        if (override === 'force-on') {
          desiredOn = true;
          reason = 'Manual Force ON';
        } else if (override === 'force-off') {
          desiredOn = false;
          reason = 'Manual Force OFF';
        } else if (autoDispatchEnabled) {
          desiredOn = scheduleWantsOn;
          reason = scheduleWantsOn ? 'Nord Pool optimal window' : 'Outside optimal window';
        } else {
          desiredOn = false;
          reason = 'Auto-dispatch paused';
        }

        const prev = ioChannelStates.get(channelNumber);
        // Enforce minimum hold time for automatic transitions to protect relays/compressors
        if (
          prev &&
          prev.energized !== desiredOn &&
          override === 'auto' &&
          minHoldMinutes > 0 &&
          prev.lastChangedAt
        ) {
          const elapsedMin = (nowMs - new Date(prev.lastChangedAt).getTime()) / 60000;
          if (elapsedMin < minHoldMinutes) {
            continue;
          }
        }

        const gpioLevel = await driveGpioPin(gpioPin, desiredOn, polarity);
        const changed = !prev || prev.energized !== desiredOn || prev.gpioPin !== gpioPin;

        ioChannelStates.set(channelNumber, {
          channelNumber,
          gpioPin,
          energized: desiredOn,
          gpioLevel,
          lastChangedAt: changed ? new Date().toISOString() : prev?.lastChangedAt ?? new Date().toISOString(),
          lastReason: reason,
        });

        if (changed) {
          pushIoEvent({
            channelNumber,
            gpioPin,
            applianceName,
            state: desiredOn ? 'ON' : 'OFF',
            reason,
            driver: detectedDriver,
          });
        }
      }

      res.json(buildIoStatusPayload());
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to sync relay channels';
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/io/all-off', async (req, res) => {
    try {
      const body = req.body as {
        polarity?: unknown;
        channels?: Array<{ channelNumber?: unknown; gpioPin?: unknown }>;
      };
      const polarity = body.polarity === 'active-high' ? 'active-high' : 'active-low';
      const channels = Array.isArray(body.channels) ? body.channels : [];

      for (const ch of channels) {
        const channelNumber = Number(ch.channelNumber);
        const gpioPin = Number(ch.gpioPin);
        if (!Number.isInteger(channelNumber) || channelNumber < 1 || channelNumber > 8) continue;
        if (!Number.isInteger(gpioPin) || !ALLOWED_BCM_PINS.has(gpioPin)) continue;

        const prev = ioChannelStates.get(channelNumber);
        const gpioLevel = await driveGpioPin(gpioPin, false, polarity);
        const changed = !prev || prev.energized !== false;

        ioChannelStates.set(channelNumber, {
          channelNumber,
          gpioPin,
          energized: false,
          gpioLevel,
          lastChangedAt: changed ? new Date().toISOString() : prev?.lastChangedAt ?? new Date().toISOString(),
          lastReason: 'All Circuits OFF safety cut',
        });

        if (changed) {
          pushIoEvent({
            channelNumber,
            gpioPin,
            applianceName: `Relay CH ${channelNumber}`,
            state: 'OFF',
            reason: 'All Circuits OFF safety cut',
            driver: detectedDriver,
          });
        }
      }

      res.json(buildIoStatusPayload());
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to turn off relays';
      res.status(500).json({ error: message });
    }
  });

  let activePiPackageTask: Promise<void> | null = null;

  async function ensurePiDistBuilt(): Promise<void> {
    const distHtml = path.join(projectRoot, 'dist', 'index.html');
    const distServer = path.join(projectRoot, 'dist', 'server.cjs');
    if (fs.existsSync(distHtml) && fs.existsSync(distServer)) {
      return;
    }
    if (!activePiPackageTask) {
      activePiPackageTask = (async () => {
        try {
          await execFileAsync('npm', ['run', 'build:pi'], { cwd: projectRoot });
        } finally {
          activePiPackageTask = null;
        }
      })();
    }
    await activePiPackageTask;
  }

  function resolvePublicOrigin(req: express.Request): string {
    if (process.env.APP_URL && process.env.APP_URL !== 'MY_APP_URL') {
      return process.env.APP_URL.replace(/\/+$/, '');
    }
    const protoHeader = req.headers['x-forwarded-proto'];
    const proto =
      (Array.isArray(protoHeader) ? protoHeader[0] : protoHeader)?.split(',')[0]?.trim() ||
      req.protocol ||
      'http';
    const host = req.get('host');
    return host ? `${proto}://${host}` : '';
  }

  app.get('/downloads/install.sh', (req, res) => {
    try {
      const installerPath = path.join(projectRoot, 'install.sh');
      if (!fs.existsSync(installerPath)) {
        res.status(404).json({ error: 'Installer script not found' });
        return;
      }

      let script = fs.readFileSync(installerPath, 'utf8');
      const origin = resolvePublicOrigin(req);
      const repoParam = typeof req.query.repo === 'string' ? req.query.repo.trim() : '';
      const validRepo = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repoParam) ? repoParam : '';

      if (validRepo) {
        script = script.replace(
          'GITHUB_REPO="${VIRTAPI_REPO:-}"',
          `GITHUB_REPO="\${VIRTAPI_REPO:-${validRepo}}"`
        );
      } else if (origin) {
        script = script.replace(
          'TARBALL_URL="${VIRTAPI_TARBALL_URL:-}"',
          `TARBALL_URL="\${VIRTAPI_TARBALL_URL:-${origin}/downloads/virtapi-pi.tar.gz}"`
        );
      }

      res.setHeader('Cache-Control', 'no-store');
      if (req.query.raw === '1' || req.query.raw === 'true') {
        res.setHeader('Content-Type', 'text/x-shellscript; charset=utf-8');
      } else {
        res.setHeader('Content-Type', 'application/x-sh; charset=utf-8');
        res.setHeader('Content-Disposition', 'attachment; filename="install-virtapi.sh"');
      }
      res.send(script);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to serve installer script';
      res.status(500).json({ error: message });
    }
  });

  app.get('/downloads/virtapi-pi.tar.gz', async (_req, res) => {
    try {
      await ensurePiDistBuilt();

      const includeCandidates = [
        'install.sh',
        'package.json',
        'server.ts',
        'index.html',
        'vite.config.ts',
        'tsconfig.json',
        'metadata.json',
        '.env.example',
        'firebase-applet-config.json',
        'src',
        'packaging',
        'dist',
      ];
      const existingEntries = includeCandidates.filter((entry) =>
        fs.existsSync(path.join(projectRoot, entry))
      );

      const pkgRaw = JSON.parse(
        fs.readFileSync(path.join(projectRoot, 'package.json'), 'utf8')
      ) as { version?: string };
      const version =
        pkgRaw.version && pkgRaw.version !== '0.0.0' ? pkgRaw.version : '1.0.0';
      const outDir = '/tmp/virtapi-release';
      fs.mkdirSync(outDir, { recursive: true });
      const archivePath = path.join(outDir, `virtapi-pi-${version}.tar.gz`);

      await execFileAsync('tar', ['-czf', archivePath, ...existingEntries], {
        cwd: projectRoot,
      });

      res.setHeader('Cache-Control', 'no-store');
      res.download(archivePath, `virtapi-pi-${version}.tar.gz`);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to package Pi archive';
      res.status(500).json({ error: message });
    }
  });

  app.get('/downloads/virtapi.deb', async (_req, res) => {
    try {
      await ensurePiDistBuilt();

      const buildDebScript = path.join(projectRoot, 'packaging', 'build-deb.sh');
      if (!fs.existsSync(buildDebScript)) {
        res.status(404).json({ error: 'Debian package builder not found' });
        return;
      }

      const outDir = '/tmp/virtapi-release';
      const { stdout } = await execFileAsync('bash', [buildDebScript, outDir], {
        cwd: projectRoot,
      });
      const debPath = stdout.trim().split('\n').pop()?.trim() || '';
      if (!debPath || !debPath.startsWith(outDir) || !fs.existsSync(debPath)) {
        throw new Error('Built .deb package not found');
      }

      res.setHeader('Cache-Control', 'no-store');
      res.download(debPath, path.basename(debPath));
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to build .deb package';
      res.status(500).json({ error: message });
    }
  });

  // --- Hardware-Bound Ed25519 Licensing & ESP32 Consumer Unit Controller APIs ---
  function loadSigningKeyPair(): {
    privateKey: crypto.KeyObject;
    publicKey: crypto.KeyObject;
  } {
    const rawEnv = process.env.LICENSE_SIGNING_PRIVATE_KEY?.trim() ?? '';
    const isPlaceholder =
      !rawEnv || rawEnv.startsWith('MY_') || rawEnv === 'undefined' || rawEnv === 'null';

    if (!isPlaceholder) {
      try {
        const normalizedPem = rawEnv.replace(/\\n/g, '\n');
        if (normalizedPem.includes('BEGIN ') && normalizedPem.includes('PRIVATE KEY')) {
          const priv = crypto.createPrivateKey(normalizedPem);
          if (priv.asymmetricKeyType === 'ed25519') {
            return { privateKey: priv, publicKey: crypto.createPublicKey(priv) };
          }
        }
        // Derive deterministic Ed25519 PKCS#8 private key when env provides a raw secret/seed
        const seed = crypto.createHash('sha256').update(rawEnv, 'utf8').digest();
        const pkcs8Der = Buffer.concat([
          Buffer.from('302e020100300506032b657004220420', 'hex'),
          seed,
        ]);
        const priv = crypto.createPrivateKey({ key: pkcs8Der, format: 'der', type: 'pkcs8' });
        return { privateKey: priv, publicKey: crypto.createPublicKey(priv) };
      } catch {
        // Fall through to ephemeral in-memory Ed25519 keypair
      }
    }

    const pair = crypto.generateKeyPairSync('ed25519');
    return { privateKey: pair.privateKey, publicKey: pair.publicKey };
  }

  const { privateKey: signingPrivateKey, publicKey: signingPublicKey } = loadSigningKeyPair();

  const spkiDer = signingPublicKey.export({ type: 'spki', format: 'der' }) as Buffer;
  const rawPubKey32 = spkiDer.subarray(spkiDer.length - 32);
  const publicKeyHex = rawPubKey32.toString('hex');

  function formatPublicKeyHeader(): string {
    const bytes = Array.from(rawPubKey32).map(
      (b) => `0x${b.toString(16).padStart(2, '0')}`
    );
    const rows: string[] = [];
    for (let i = 0; i < bytes.length; i += 8) {
      rows.push('  ' + bytes.slice(i, i + 8).join(', ') + (i + 8 < bytes.length ? ',' : ''));
    }
    return [
      '#pragma once',
      '// Provisioned Ed25519 Public Key for VirtaPi Hardware License Verification',
      '#include <stdint.h>',
      '',
      'static const uint8_t VIRTAPI_LICENSE_PUBKEY[32] = {',
      ...rows,
      '};',
      '',
    ].join('\n');
  }

  function signPayloadEd25519(payload: string): string {
    return crypto
      .sign(null, Buffer.from(payload, 'utf8'), signingPrivateKey)
      .toString('hex');
  }

  function verifySignedToken(token: string): {
    valid: boolean;
    deviceMac: string;
    variant: string;
    planTier: string;
    expEpoch: number;
    reason: string;
  } {
    const empty = {
      valid: false,
      deviceMac: '',
      variant: '',
      planTier: '',
      expEpoch: 0,
      reason: 'Missing token',
    };
    const trimmed = token.trim();
    const dotIdx = trimmed.lastIndexOf('.');
    if (dotIdx <= 0) {
      return { ...empty, reason: 'Malformed license token' };
    }
    const payload = trimmed.slice(0, dotIdx);
    const sigHex = trimmed.slice(dotIdx + 1);
    if (!/^[0-9a-fA-F]{128}$/.test(sigHex)) {
      return { ...empty, reason: 'Invalid Ed25519 signature format' };
    }

    const ok = crypto.verify(
      null,
      Buffer.from(payload, 'utf8'),
      signingPublicKey,
      Buffer.from(sigHex, 'hex')
    );
    if (!ok) {
      return { ...empty, reason: 'Signature verification failed (counterfeit or tampered)' };
    }

    const parts = payload.split('|');
    if (parts.length !== 4) {
      return { ...empty, reason: 'Invalid payload structure' };
    }
    const [deviceMac, variant, planTier, expStr] = parts;
    const expEpoch = Number(expStr);
    if (!Number.isFinite(expEpoch) || expEpoch <= 0) {
      return { ...empty, reason: 'Invalid expiration timestamp' };
    }
    if (Math.floor(Date.now() / 1000) > expEpoch) {
      return {
        valid: false,
        deviceMac,
        variant,
        planTier,
        expEpoch,
        reason: 'License expired',
      };
    }

    return {
      valid: true,
      deviceMac,
      variant,
      planTier,
      expEpoch,
      reason: 'Verified',
    };
  }

  let firebaseProjectId = process.env.FIREBASE_PROJECT_ID || '';
  if (!firebaseProjectId) {
    try {
      const cfgPath = path.join(projectRoot, 'firebase-applet-config.json');
      if (fs.existsSync(cfgPath)) {
        const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as { projectId?: string };
        firebaseProjectId = cfg.projectId || '';
      }
    } catch {
      // Ignore config parse failure
    }
  }

  let cachedCerts: Record<string, string> = {};
  let certsExpireAtMs = 0;

  async function getFirebasePublicCerts(): Promise<Record<string, string>> {
    if (Date.now() < certsExpireAtMs && Object.keys(cachedCerts).length > 0) {
      return cachedCerts;
    }
    const res = await fetch(
      'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com'
    );
    if (!res.ok) {
      throw new Error('Unable to fetch Firebase public certificates');
    }
    const cc = res.headers.get('cache-control') || '';
    const maxAgeMatch = /max-age=(\d+)/i.exec(cc);
    const maxAgeSec = maxAgeMatch ? Number(maxAgeMatch[1]) : 3600;
    cachedCerts = (await res.json()) as Record<string, string>;
    certsExpireAtMs = Date.now() + maxAgeSec * 1000;
    return cachedCerts;
  }

  async function verifyFirebaseBearerToken(
    req: express.Request
  ): Promise<{ uid: string; email: string } | null> {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
    const jwt = authHeader.slice(7).trim();
    const segments = jwt.split('.');
    if (segments.length !== 3) return null;

    try {
      const header = JSON.parse(
        Buffer.from(segments[0], 'base64url').toString('utf8')
      ) as { alg?: string; kid?: string };
      const claims = JSON.parse(
        Buffer.from(segments[1], 'base64url').toString('utf8')
      ) as {
        aud?: string;
        iss?: string;
        sub?: string;
        exp?: number;
        email?: string;
        email_verified?: boolean;
      };

      if (header.alg !== 'RS256' || !header.kid) return null;
      if (!firebaseProjectId || claims.aud !== firebaseProjectId) return null;
      if (claims.iss !== `https://securetoken.google.com/${firebaseProjectId}`) return null;
      if (!claims.sub || typeof claims.exp !== 'number') return null;
      if (claims.exp <= Math.floor(Date.now() / 1000)) return null;
      if (claims.email_verified !== true) return null;

      const certs = await getFirebasePublicCerts();
      const certPem = certs[header.kid];
      if (!certPem) return null;

      const verifier = crypto.createVerify('RSA-SHA256');
      verifier.update(`${segments[0]}.${segments[1]}`);
      verifier.end();
      const signatureValid = verifier.verify(certPem, segments[2], 'base64url');
      if (!signatureValid) return null;

      return { uid: claims.sub, email: claims.email || '' };
    } catch {
      return null;
    }
  }

  interface StoredEsp32Schedule {
    uid: string;
    deviceMac: string;
    updatedAt: string;
    payload: string;
    signature: string;
  }
  const esp32Schedules = new Map<string, StoredEsp32Schedule>();

  function normalizeMac(raw: unknown): string | null {
    if (typeof raw !== 'string') return null;
    const cleaned = raw.trim().toUpperCase().replace(/-/g, ':');
    if (/^([0-9A-F]{2}:){5}[0-9A-F]{2}$/.test(cleaned)) {
      return cleaned;
    }
    return null;
  }

  app.get('/api/license/public-key', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      algorithm: 'Ed25519',
      publicKeyHex,
      cHeader: formatPublicKeyHeader(),
    });
  });

  app.post('/api/license/issue', async (req, res) => {
    const authUser = await verifyFirebaseBearerToken(req);
    if (!authUser) {
      res.status(401).json({ error: 'Verified sign-in required to issue hardware license' });
      return;
    }

    const body = req.body as Record<string, unknown>;
    const normalizedMac = normalizeMac(body.deviceMac);
    const variant =
      body.variant === 'esp32-hybrid' ||
      body.variant === 'esp32-standalone' ||
      body.variant === 'pi400'
        ? body.variant
        : null;

    if (!normalizedMac) {
      res.status(400).json({ error: 'Provide a valid 6-byte hardware MAC (e.g. A4:CF:12:9B:44:10)' });
      return;
    }
    if (!variant) {
      res.status(400).json({ error: 'Invalid hardware target variant' });
      return;
    }

    const isAdmin =
      authUser.email === 'brew.stephen@gmail.com' ||
      authUser.email === 'brew.stephen@googlemail.com';
    const requestedTier =
      body.planTier === 'weekly' ||
      body.planTier === 'monthly' ||
      body.planTier === 'annual' ||
      body.planTier === 'trial'
        ? body.planTier
        : 'trial';

    const effectiveTier = isAdmin ? requestedTier : 'trial';
    const days =
      effectiveTier === 'weekly'
        ? 7
        : effectiveTier === 'monthly'
          ? 30
          : effectiveTier === 'annual'
            ? 365
            : 7;
    const expEpoch = Math.floor(Date.now() / 1000) + days * 86400;
    const payload = `${normalizedMac}|${variant}|${effectiveTier}|${expEpoch}`;
    const sigHex = signPayloadEd25519(payload);
    const token = `${payload}.${sigHex}`;

    res.setHeader('Cache-Control', 'no-store');
    res.json({
      token,
      deviceMac: normalizedMac,
      variant,
      planTier: effectiveTier,
      expEpoch,
      expiresAt: new Date(expEpoch * 1000).toISOString(),
      publicKeyHex,
    });
  });

  app.post('/api/license/verify', (req, res) => {
    const body = req.body as { token?: unknown; deviceMac?: unknown; expectedVariant?: unknown };
    if (typeof body.token !== 'string') {
      res.status(400).json({ valid: false, reason: 'Missing token' });
      return;
    }
    const result = verifySignedToken(body.token);
    const expectedMac = normalizeMac(body.deviceMac);
    if (result.valid && expectedMac && result.deviceMac !== expectedMac) {
      res.json({ ...result, valid: false, reason: 'Hardware MAC mismatch' });
      return;
    }
    if (
      result.valid &&
      typeof body.expectedVariant === 'string' &&
      body.expectedVariant &&
      result.variant !== body.expectedVariant
    ) {
      res.json({ ...result, valid: false, reason: 'Firmware variant mismatch' });
      return;
    }
    res.json(result);
  });

  app.post('/api/esp32/publish-schedule', async (req, res) => {
    const authUser = await verifyFirebaseBearerToken(req);
    if (!authUser) {
      res.status(401).json({ error: 'Verified sign-in required to publish ESP32 schedule' });
      return;
    }

    const body = req.body as {
      deviceMac?: unknown;
      channels?: Array<{
        channelNumber?: unknown;
        gpioPin?: unknown;
        label?: unknown;
        mask96?: unknown;
      }>;
    };
    const mac = normalizeMac(body.deviceMac);
    if (!mac) {
      res.status(400).json({ error: 'Invalid ESP32 MAC address' });
      return;
    }

    const existing = esp32Schedules.get(mac);
    const isAdmin =
      authUser.email === 'brew.stephen@gmail.com' ||
      authUser.email === 'brew.stephen@googlemail.com';
    if (existing && existing.uid !== authUser.uid && !isAdmin) {
      res.status(403).json({ error: 'Device MAC is bound to another account' });
      return;
    }

    const rawChannels = Array.isArray(body.channels) ? body.channels.slice(0, 8) : [];
    const sanitizedChannels = rawChannels.map((ch, idx) => ({
      channelNumber: Number(ch.channelNumber) || idx + 1,
      gpioPin: Number(ch.gpioPin) || 16 + idx,
      label:
        typeof ch.label === 'string' && ch.label.trim()
          ? ch.label.trim().slice(0, 48)
          : `Contactor CH ${idx + 1}`,
      mask96:
        typeof ch.mask96 === 'string' && /^[01]{96}$/.test(ch.mask96)
          ? ch.mask96
          : '0'.repeat(96),
    }));

    const updatedAt = new Date().toISOString();
    const payload = JSON.stringify({
      mac,
      updatedAt,
      channels: sanitizedChannels,
    });
    const signature = signPayloadEd25519(payload);

    esp32Schedules.set(mac, {
      uid: authUser.uid,
      deviceMac: mac,
      updatedAt,
      payload,
      signature,
    });

    res.json({ ok: true, mac, updatedAt, signature });
  });

  app.get('/api/esp32/schedule', (req, res) => {
    const token =
      typeof req.headers['x-virtapi-license'] === 'string'
        ? req.headers['x-virtapi-license']
        : '';
    const check = verifySignedToken(token);
    if (!check.valid || check.variant !== 'esp32-hybrid') {
      res.status(403).json({ error: check.reason || 'Valid esp32-hybrid license required' });
      return;
    }

    const queryMac = normalizeMac(req.query.mac);
    if (queryMac && queryMac !== check.deviceMac) {
      res.status(403).json({ error: 'Hardware MAC mismatch against license token' });
      return;
    }

    const stored = esp32Schedules.get(check.deviceMac);
    if (!stored) {
      const emptyPayload = JSON.stringify({
        mac: check.deviceMac,
        updatedAt: new Date().toISOString(),
        channels: [],
      });
      res.setHeader('Cache-Control', 'no-store');
      res.json({
        payload: emptyPayload,
        signature: signPayloadEd25519(emptyPayload),
      });
      return;
    }

    res.setHeader('Cache-Control', 'no-store');
    res.json({
      payload: stored.payload,
      signature: stored.signature,
    });
  });

  async function buildEsp32VariantTarball(
    variant: 'hybrid' | 'standalone'
  ): Promise<string> {
    const esp32Dir = path.join(projectRoot, 'esp32');
    const stageRoot = path.join('/tmp/virtapi-release', `esp32-${variant}-stage`);
    const outArchive = path.join('/tmp/virtapi-release', `virtapi-esp32-${variant}.tar.gz`);

    fs.rmSync(stageRoot, { recursive: true, force: true });
    fs.mkdirSync(path.join(stageRoot, 'common'), { recursive: true });
    fs.mkdirSync(path.join(stageRoot, variant), { recursive: true });

    fs.cpSync(path.join(esp32Dir, 'common'), path.join(stageRoot, 'common'), {
      recursive: true,
    });
    // Inject this server's live Ed25519 public key into the firmware package
    fs.writeFileSync(
      path.join(stageRoot, 'common', 'license_pubkey.h'),
      formatPublicKeyHeader(),
      'utf8'
    );
    fs.cpSync(path.join(esp32Dir, variant), path.join(stageRoot, variant), {
      recursive: true,
    });
    const readmeSrc = path.join(projectRoot, 'packaging', 'README-ESP32.md');
    if (fs.existsSync(readmeSrc)) {
      fs.copyFileSync(readmeSrc, path.join(stageRoot, 'README-ESP32.md'));
    }

    await execFileAsync('tar', ['-czf', outArchive, '-C', stageRoot, '.']);
    return outArchive;
  }

  app.get('/downloads/esp32-hybrid.tar.gz', async (_req, res) => {
    try {
      const archivePath = await buildEsp32VariantTarball('hybrid');
      res.setHeader('Cache-Control', 'no-store');
      res.download(archivePath, 'virtapi-esp32-hybrid-1.0.0.tar.gz');
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to build ESP32 hybrid bundle';
      res.status(500).json({ error: message });
    }
  });

  app.get('/downloads/esp32-standalone.tar.gz', async (_req, res) => {
    try {
      const archivePath = await buildEsp32VariantTarball('standalone');
      res.setHeader('Cache-Control', 'no-store');
      res.download(archivePath, 'virtapi-esp32-standalone-1.0.0.tar.gz');
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Failed to build ESP32 standalone bundle';
      res.status(500).json({ error: message });
    }
  });

  app.get('/downloads/esp32-esphome.yaml', (_req, res) => {
    const yamlPath = path.join(projectRoot, 'esp32', 'esphome', 'virtapi-din-contactor.yaml');
    if (!fs.existsSync(yamlPath)) {
      res.status(404).json({ error: 'ESPHome template not found' });
      return;
    }
    res.setHeader('Cache-Control', 'no-store');
    res.download(yamlPath, 'virtapi-din-contactor.yaml');
  });

  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const candidateDist = path.resolve(runtimeDir, 'dist');
    const distPath = fs.existsSync(path.join(candidateDist, 'index.html'))
      ? candidateDist
      : runtimeDir;
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`VirtaPi server listening on http://0.0.0.0:${port}`);
  });
}

startServer();
