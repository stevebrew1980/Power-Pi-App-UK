import {
  Activity,
  CalendarClock,
  Cpu,
  CreditCard,
  Edit3,
  Moon,
  Plus,
  Settings,
  Sliders,
  Sun,
  Table2,
  Zap,
} from 'lucide-react';
import { type User, onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
import {
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ApplianceModal } from './components/ApplianceModal';
import { AppliancePlannerView } from './components/AppliancePlannerView';
import { BillingView } from './components/BillingView';
import { DayAheadEditorModal } from './components/DayAheadEditorModal';
import { IoConfigView } from './components/IoConfigView';
import { LoginGate } from './components/LoginGate';
import { OverviewView } from './components/OverviewView';
import { ScheduleLedgerView } from './components/ScheduleLedgerView';
import { SettingsView } from './components/SettingsView';
import { OperationType, auth, db, googleProvider, handleFirestoreError } from './firebase';
import type {
  Appliance,
  HorizonFilter,
  IoConfig,
  IoStatusResponse,
  NavTab,
  PaidPlanTier,
  PriceApiResponse,
  PriceResolution,
  RawPriceSlot,
  RelayChannelConfig,
  TariffSettings,
  UserBillingAccount,
} from './types';
import { generateLocalDayAheadSlots } from './utils/dayAheadPresets';
import { DEFAULT_APPLIANCES, DEFAULT_TARIFF_SETTINGS } from './utils/defaults';
import { DEFAULT_IO_CONFIG } from './utils/ioPresets';
import {
  buildPricedSlots,
  computeAppliancePlans,
  formatUkClock,
  formatUkDate,
  formatUkDayLabel,
} from './utils/pricing';

const STORAGE_KEYS = {
  appliances: 'virtapi.appliances.uk.v1',
  tariff: 'virtapi.tariff.uk.v1',
  io: 'virtapi.io.v1',
  dayAhead: 'virtapi.dayahead.uk.v1',
  dayAheadSource: 'virtapi.dayahead.source.uk.v1',
  theme: 'virtapi.theme.v1',
  resolution: 'virtapi.resolution.v1',
};

function readStoredJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function isAdminEmail(email: string | null | undefined): boolean {
  return email === 'brew.stephen@gmail.com' || email === 'brew.stephen@googlemail.com';
}

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('overview');
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    const saved = localStorage.getItem(STORAGE_KEYS.theme);
    return saved === 'dark' ? 'dark' : 'light';
  });
  const [resolution, setResolution] = useState<PriceResolution>(() => {
    const saved = localStorage.getItem(STORAGE_KEYS.resolution);
    return saved === '15' ? '15' : '60';
  });
  const [horizon, setHorizon] = useState<HorizonFilter>('48h');

  const [appliances, setAppliances] = useState<Appliance[]>(() => {
    const stored = readStoredJson(STORAGE_KEYS.appliances, DEFAULT_APPLIANCES);
    return stored.map((a) => ({
      ...a,
      relayChannel: a.relayChannel === undefined ? null : a.relayChannel,
    }));
  });
  const [tariff, setTariff] = useState<TariffSettings>(() =>
    readStoredJson(STORAGE_KEYS.tariff, DEFAULT_TARIFF_SETTINGS)
  );
  const [ioConfig, setIoConfig] = useState<IoConfig>(() =>
    readStoredJson(STORAGE_KEYS.io, DEFAULT_IO_CONFIG)
  );

  const [rawSlots, setRawSlots] = useState<RawPriceSlot[]>(() => {
    const now = Date.now();
    const todayStr = formatUkDate(now);
    const stored = readStoredJson<RawPriceSlot[] | null>(STORAGE_KEYS.dayAhead, null);
    if (
      stored &&
      stored.length > 0 &&
      stored.some((s) => formatUkDate(new Date(s.start).getTime()) === todayStr)
    ) {
      return stored;
    }
    return generateLocalDayAheadSlots('winter-weekday', now);
  });
  const [priceSourceLabel, setPriceSourceLabel] = useState<string>(() => {
    return localStorage.getItem(STORAGE_KEYS.dayAheadSource) || 'Local Day-Ahead Schedule (Offline)';
  });
  const [ioStatus, setIoStatus] = useState<IoStatusResponse | null>(null);
  const [syncingIo, setSyncingIo] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [billing, setBilling] = useState<UserBillingAccount | null>(null);
  const [savingBilling, setSavingBilling] = useState(false);
  const [fatalError, setFatalError] = useState<Error | null>(null);
  const workspaceHydratedRef = useRef(false);
  const lastSyncedWorkspaceRef = useRef<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingAppliance, setEditingAppliance] = useState<Appliance | null>(null);
  const [dayAheadModalOpen, setDayAheadModalOpen] = useState(false);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (!nextUser) {
        setBilling(null);
        workspaceHydratedRef.current = false;
      }
    });
    return unsubscribe;
  }, []);

  // Load or bootstrap user profile, private billing entitlement, and workspace config on login
  useEffect(() => {
    if (!authReady || !user) return;
    let cancelled = false;

    async function loadAccountAndWorkspace(currentUser: User) {
      const accountPath = `users/${currentUser.uid}/private/account`;
      const userPath = `users/${currentUser.uid}`;
      const workspacePath = `users/${currentUser.uid}/workspaces/default`;

      let accountData: UserBillingAccount | null = null;
      let accountSnap;
      try {
        accountSnap = await getDoc(doc(db, 'users', currentUser.uid, 'private', 'account'));
      } catch (err) {
        handleFirestoreError(err, OperationType.GET, accountPath);
      }

      if (accountSnap.exists()) {
        const d = accountSnap.data();
        accountData = {
          uid: String(d.uid),
          email: String(d.email),
          planTier: d.planTier,
          requestedPlanTier: d.requestedPlanTier,
          subscriptionStatus: d.subscriptionStatus,
          autoRenew: Boolean(d.autoRenew),
          currentPeriodEnd: String(d.currentPeriodEnd),
          piDeviceLabel: String(d.piDeviceLabel),
        };
      } else {
        let userExists = false;
        try {
          const userSnap = await getDoc(doc(db, 'users', currentUser.uid));
          userExists = userSnap.exists();
        } catch (err) {
          handleFirestoreError(err, OperationType.GET, userPath);
        }

        const trialEnd = new Date(Date.now() + 7 * 86400000).toISOString();
        const email = (currentUser.email || 'user@virtapi.local').slice(0, 200);
        const displayName = (currentUser.displayName || email).slice(0, 120);
        const role = isAdminEmail(email) ? 'admin' : 'member';

        try {
          if (userExists) {
            await setDoc(doc(db, 'users', currentUser.uid, 'private', 'account'), {
              uid: currentUser.uid,
              email,
              planTier: 'trial',
              requestedPlanTier: 'monthly',
              subscriptionStatus: 'trialing',
              autoRenew: true,
              currentPeriodEnd: trialEnd,
              piDeviceLabel: 'pi400-home',
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          } else {
            const batch = writeBatch(db);
            batch.set(doc(db, 'users', currentUser.uid), {
              uid: currentUser.uid,
              displayName,
              role,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
            batch.set(doc(db, 'users', currentUser.uid, 'private', 'account'), {
              uid: currentUser.uid,
              email,
              planTier: 'trial',
              requestedPlanTier: 'monthly',
              subscriptionStatus: 'trialing',
              autoRenew: true,
              currentPeriodEnd: trialEnd,
              piDeviceLabel: 'pi400-home',
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
            await batch.commit();
          }
        } catch (err) {
          handleFirestoreError(
            err,
            OperationType.WRITE,
            userExists ? accountPath : `${userPath} / ${accountPath}`
          );
        }

        accountData = {
          uid: currentUser.uid,
          email,
          planTier: 'trial',
          requestedPlanTier: 'monthly',
          subscriptionStatus: 'trialing',
          autoRenew: true,
          currentPeriodEnd: trialEnd,
          piDeviceLabel: 'pi400-home',
        };
      }

      if (!cancelled && accountData) {
        setBilling(accountData);
      }

      try {
        const wsSnap = await getDoc(doc(db, 'users', currentUser.uid, 'workspaces', 'default'));
        if (!cancelled && wsSnap.exists()) {
          const ws = wsSnap.data();
          const nextTariff =
            ws.tariff && typeof ws.tariff === 'object' ? (ws.tariff as TariffSettings) : null;
          const nextAppliances = Array.isArray(ws.appliances)
            ? (ws.appliances as Appliance[])
            : null;
          const nextIoConfig =
            ws.ioConfig && typeof ws.ioConfig === 'object' ? (ws.ioConfig as IoConfig) : null;

          if (nextTariff && nextAppliances && nextIoConfig) {
            lastSyncedWorkspaceRef.current = JSON.stringify({
              tariff: nextTariff,
              appliances: nextAppliances.slice(0, 25),
              ioConfig: nextIoConfig,
            });
          }
          if (nextTariff) setTariff(nextTariff);
          if (nextAppliances) setAppliances(nextAppliances);
          if (nextIoConfig) setIoConfig(nextIoConfig);
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.GET, workspacePath);
      } finally {
        if (!cancelled) {
          workspaceHydratedRef.current = true;
        }
      }
    }

    loadAccountAndWorkspace(user).catch((err) => {
      if (!cancelled) {
        setFatalError(err instanceof Error ? err : new Error(String(err)));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [authReady, user]);

  // Debounced sync of workspace configuration to Firestore when authenticated
  useEffect(() => {
    if (!authReady || !user || !workspaceHydratedRef.current) return;
    const payload = {
      tariff,
      appliances: appliances.slice(0, 25),
      ioConfig,
    };
    const serialized = JSON.stringify(payload);
    if (lastSyncedWorkspaceRef.current === serialized) {
      return;
    }

    const uid = user.uid;
    const timer = setTimeout(async () => {
      const workspacePath = `users/${uid}/workspaces/default`;
      try {
        await setDoc(
          doc(db, 'users', uid, 'workspaces', 'default'),
          {
            uid,
            ...payload,
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
        lastSyncedWorkspaceRef.current = serialized;
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, workspacePath);
      }
    }, 1500);
    return () => clearTimeout(timer);
  }, [authReady, user, tariff, appliances, ioConfig]);

  // Sync dark mode class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    localStorage.setItem(STORAGE_KEYS.theme, theme);
  }, [theme]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.appliances, JSON.stringify(appliances));
  }, [appliances]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.tariff, JSON.stringify(tariff));
  }, [tariff]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.io, JSON.stringify(ioConfig));
  }, [ioConfig]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.dayAhead, JSON.stringify(rawSlots));
  }, [rawSlots]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.dayAheadSource, priceSourceLabel);
  }, [priceSourceLabel]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.resolution, resolution);
  }, [resolution]);

  // Real-time 1-second clock in Europe/London
  useEffect(() => {
    const timer = setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  // Optional one-off pull only when explicitly triggered from the Day-Ahead Editor
  const pullOptionalPublicFeed = useCallback(async () => {
    const res = await fetch('/api/prices?force=1');
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const json = (await res.json()) as PriceApiResponse;
    if (!json.slots || json.slots.length === 0) {
      throw new Error('No slots returned');
    }
    setRawSlots(json.slots);
    setPriceSourceLabel(json.source);
  }, []);

  // Minute-precision bucket for heavy price/plan memoization so UI doesn't recompute 1x/sec
  const minuteBucketMs = Math.floor(nowMs / 60000) * 60000;

  const tomorrowPublished = useMemo(() => {
    const tomorrowStr = formatUkDate(minuteBucketMs + 24 * 3600000);
    return rawSlots.some(
      (s) => formatUkDate(new Date(s.start).getTime()) === tomorrowStr
    );
  }, [rawSlots, minuteBucketMs]);

  const displaySlots = useMemo(() => {
    return buildPricedSlots(rawSlots, resolution, tariff, minuteBucketMs);
  }, [rawSlots, resolution, tariff, minuteBucketMs]);

  const fineSlotsForPlanner = useMemo(() => {
    return buildPricedSlots(rawSlots, '15', tariff, minuteBucketMs);
  }, [rawSlots, tariff, minuteBucketMs]);

  const hourlySlotsForGantt = useMemo(() => {
    return buildPricedSlots(rawSlots, '60', tariff, minuteBucketMs).filter((s) => !s.isPast);
  }, [rawSlots, tariff, minuteBucketMs]);

  const visibleSlots = useMemo(() => {
    const todayStr = formatUkDate(minuteBucketMs);
    const tomorrowStr = formatUkDate(minuteBucketMs + 24 * 60 * 60 * 1000);

    if (horizon === 'today') {
      return displaySlots.filter((s) => s.helsinkiDate === todayStr);
    }
    if (horizon === 'tomorrow') {
      return displaySlots.filter((s) => s.helsinkiDate === tomorrowStr);
    }
    // 48h: today + tomorrow (exclude yesterday's older slots)
    return displaySlots.filter(
      (s) => s.helsinkiDate === todayStr || s.helsinkiDate === tomorrowStr
    );
  }, [displaySlots, horizon, minuteBucketMs]);

  const appliancePlans = useMemo(
    () => computeAppliancePlans(appliances, fineSlotsForPlanner, minuteBucketMs),
    [appliances, fineSlotsForPlanner, minuteBucketMs]
  );

  const syncRelaysToBackend = useCallback(async () => {
    setSyncingIo(true);
    try {
      const items = ioConfig.channels.map((ch) => {
        const assignedApp = appliances.find((a) => a.relayChannel === ch.channelNumber);
        const plan = assignedApp
          ? appliancePlans.find((p) => p.appliance.id === assignedApp.id)
          : undefined;
        const scheduleWantsOn = Boolean(plan && plan.status === 'run-now' && assignedApp?.enabled);

        return {
          channelNumber: ch.channelNumber,
          gpioPin: ch.gpioPin,
          override: ch.override,
          minHoldMinutes: ch.minHoldMinutes,
          scheduleWantsOn,
          applianceName: assignedApp?.name ?? ch.label,
        };
      });

      const res = await fetch('/api/io/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          polarity: ioConfig.polarity,
          autoDispatchEnabled: ioConfig.autoDispatchEnabled,
          items,
        }),
      });
      if (res.ok) {
        const statusJson = (await res.json()) as IoStatusResponse;
        setIoStatus(statusJson);
      }
    } catch {
      // Keep UI responsive if backend sync is temporarily unreachable
    } finally {
      setSyncingIo(false);
    }
  }, [ioConfig, appliances, appliancePlans]);

  useEffect(() => {
    fetch('/api/io/status')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: IoStatusResponse | null) => {
        if (data) setIoStatus(data);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    syncRelaysToBackend();
  }, [syncRelaysToBackend]);

  const handleManualChannelToggle = async (
    channel: RelayChannelConfig,
    targetEnergized: boolean
  ) => {
    const assignedApp = appliances.find((a) => a.relayChannel === channel.channelNumber);
    const nextOverride = targetEnergized ? 'force-on' : 'force-off';
    setIoConfig((prev) => ({
      ...prev,
      channels: prev.channels.map((c) =>
        c.channelNumber === channel.channelNumber ? { ...c, override: nextOverride } : c
      ),
    }));

    try {
      const res = await fetch('/api/io/channel', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          channelNumber: channel.channelNumber,
          gpioPin: channel.gpioPin,
          polarity: ioConfig.polarity,
          energized: targetEnergized,
          applianceName: assignedApp?.name ?? channel.label,
          reason: targetEnergized ? 'Manual Pulse ON' : 'Manual Cut OFF',
        }),
      });
      if (res.ok) {
        const statusJson = (await res.json()) as IoStatusResponse;
        setIoStatus(statusJson);
      }
    } catch {
      // Ignored on transient failure
    }
  };

  const handleAllRelaysOff = async () => {
    setIoConfig((prev) => ({
      ...prev,
      channels: prev.channels.map((c) => ({ ...c, override: 'force-off' })),
    }));
    try {
      const res = await fetch('/api/io/all-off', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          polarity: ioConfig.polarity,
          channels: ioConfig.channels.map((c) => ({
            channelNumber: c.channelNumber,
            gpioPin: c.gpioPin,
          })),
        }),
      });
      if (res.ok) {
        const statusJson = (await res.json()) as IoStatusResponse;
        setIoStatus(statusJson);
      }
    } catch {
      // Ignored on transient failure
    }
  };

  const handleAssignApplianceChannel = (applianceId: string | null, channelNumber: number) => {
    setAppliances((prev) =>
      prev.map((app) => {
        if (applianceId && app.id === applianceId) {
          return { ...app, relayChannel: channelNumber };
        }
        if (app.relayChannel === channelNumber) {
          return { ...app, relayChannel: null };
        }
        return app;
      })
    );
  };

  const handleToggleAppliance = (id: string) => {
    setAppliances((prev) =>
      prev.map((app) => (app.id === id ? { ...app, enabled: !app.enabled } : app))
    );
  };

  const handleSaveAppliance = (saved: Appliance) => {
    setAppliances((prev) => {
      const cleaned = prev.map((a) =>
        saved.relayChannel !== null && a.id !== saved.id && a.relayChannel === saved.relayChannel
          ? { ...a, relayChannel: null }
          : a
      );
      const exists = cleaned.some((a) => a.id === saved.id);
      if (exists) {
        return cleaned.map((a) => (a.id === saved.id ? saved : a));
      }
      return [...cleaned, saved];
    });
    setModalOpen(false);
    setEditingAppliance(null);
  };

  const handleDeleteAppliance = (id: string) => {
    setAppliances((prev) => prev.filter((a) => a.id !== id));
  };

  const handleResetDefaults = () => {
    setTariff(DEFAULT_TARIFF_SETTINGS);
    setAppliances(DEFAULT_APPLIANCES);
    setIoConfig(DEFAULT_IO_CONFIG);
    setRawSlots(generateLocalDayAheadSlots('winter-weekday', Date.now()));
    setPriceSourceLabel('Local Day-Ahead Schedule (Offline)');
  };

  const handleSignIn = async () => {
    await signInWithPopup(auth, googleProvider);
  };

  const handleSignOut = async () => {
    await signOut(auth);
  };

  const handleSelectRequestedPlan = async (tier: PaidPlanTier) => {
    if (!user || !billing) return;
    setSavingBilling(true);
    const path = `users/${user.uid}/private/account`;
    try {
      await updateDoc(doc(db, 'users', user.uid, 'private', 'account'), {
        requestedPlanTier: tier,
        updatedAt: serverTimestamp(),
      });
      setBilling((prev) => (prev ? { ...prev, requestedPlanTier: tier } : prev));
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, path);
    } finally {
      setSavingBilling(false);
    }
  };

  const handleToggleAutoRenew = async (enabled: boolean) => {
    if (!user || !billing) return;
    setSavingBilling(true);
    const path = `users/${user.uid}/private/account`;
    try {
      await updateDoc(doc(db, 'users', user.uid, 'private', 'account'), {
        autoRenew: enabled,
        updatedAt: serverTimestamp(),
      });
      setBilling((prev) => (prev ? { ...prev, autoRenew: enabled } : prev));
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, path);
    } finally {
      setSavingBilling(false);
    }
  };

  const handleUpdatePiLabel = async (label: string) => {
    if (!user || !billing) return;
    setSavingBilling(true);
    const path = `users/${user.uid}/private/account`;
    try {
      await updateDoc(doc(db, 'users', user.uid, 'private', 'account'), {
        piDeviceLabel: label.slice(0, 80),
        updatedAt: serverTimestamp(),
      });
      setBilling((prev) => (prev ? { ...prev, piDeviceLabel: label.slice(0, 80) } : prev));
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, path);
    } finally {
      setSavingBilling(false);
    }
  };

  const handleAdminActivatePlan = async (tier: PaidPlanTier) => {
    if (!user || !billing) return;
    setSavingBilling(true);
    const days = tier === 'weekly' ? 7 : tier === 'monthly' ? 30 : 365;
    const nextEnd = new Date(Date.now() + days * 86400000).toISOString();
    const path = `users/${user.uid}/private/account`;
    try {
      await updateDoc(doc(db, 'users', user.uid, 'private', 'account'), {
        planTier: tier,
        requestedPlanTier: tier,
        subscriptionStatus: 'active',
        currentPeriodEnd: nextEnd,
        updatedAt: serverTimestamp(),
      });
      setBilling((prev) =>
        prev
          ? {
              ...prev,
              planTier: tier,
              requestedPlanTier: tier,
              subscriptionStatus: 'active',
              currentPeriodEnd: nextEnd,
            }
          : prev
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, path);
    } finally {
      setSavingBilling(false);
    }
  };

  const handlePublishEsp32Schedule = useCallback(
    async (mac: string): Promise<{ ok: boolean; message: string }> => {
      if (!user) {
        return { ok: false, message: 'Sign in required' };
      }
      try {
        const idToken = await user.getIdToken();
        const todayStr = formatUkDate(minuteBucketMs);
        const today15Slots = fineSlotsForPlanner.filter((s) => s.helsinkiDate === todayStr);

        const channelsPayload = ioConfig.channels.map((ch) => {
          const assignedApp = appliances.find((a) => a.relayChannel === ch.channelNumber);
          const plan = assignedApp
            ? appliancePlans.find((p) => p.appliance.id === assignedApp.id)
            : undefined;

          const maskBits: string[] = [];
          for (let idx = 0; idx < 96; idx += 1) {
            if (ch.override === 'force-on') {
              maskBits.push('1');
            } else if (ch.override === 'force-off' || !ioConfig.autoDispatchEnabled) {
              maskBits.push('0');
            } else {
              const slot = today15Slots[idx];
              const isSelected =
                slot &&
                plan &&
                assignedApp?.enabled &&
                plan.selectedSlots.some((sel) => sel.startMs === slot.startMs);
              maskBits.push(isSelected ? '1' : '0');
            }
          }

          return {
            channelNumber: ch.channelNumber,
            gpioPin: ch.gpioPin,
            label: assignedApp?.name ?? ch.label,
            mask96: maskBits.join(''),
          };
        });

        const res = await fetch('/api/esp32/publish-schedule', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({
            deviceMac: mac,
            channels: channelsPayload,
          }),
        });
        const json = (await res.json()) as { ok?: boolean; mac?: string; error?: string };
        if (!res.ok || !json.ok) {
          return { ok: false, message: json.error || `HTTP ${res.status}` };
        }
        return {
          ok: true,
          message: `Signed 96-slot schedule published for ${json.mac ?? mac}.`,
        };
      } catch (err) {
        return {
          ok: false,
          message: err instanceof Error ? err.message : 'Failed to publish schedule',
        };
      }
    },
    [user, minuteBucketMs, fineSlotsForPlanner, ioConfig, appliances, appliancePlans]
  );

  const navItems: Array<{ id: NavTab; label: string; icon: typeof Activity }> = [
    { id: 'overview', label: 'Day-Ahead Prices', icon: Activity },
    { id: 'planner', label: 'Appliance Planner', icon: CalendarClock },
    { id: 'io', label: 'IO & Relays', icon: Cpu },
    { id: 'schedule', label: 'Daily Schedule', icon: Table2 },
    { id: 'settings', label: 'Tariff & Pi Setup', icon: Sliders },
    { id: 'billing', label: 'Account & Billing', icon: CreditCard },
  ];

  const activeNavLabel = navItems.find((n) => n.id === activeTab)?.label ?? 'Day-Ahead Prices';
  const isAdminUser = isAdminEmail(user?.email) && user?.emailVerified === true;

  if (fatalError) {
    throw fatalError;
  }

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex items-center justify-center p-6">
        <div className="text-sm font-medium text-slate-500 dark:text-slate-400">
          Verifying account session…
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <LoginGate
        theme={theme}
        onToggleTheme={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
        onSignIn={handleSignIn}
      />
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col lg:flex-row">
      {/* Sidebar Navigation */}
      <aside className="lg:w-64 lg:shrink-0 bg-white dark:bg-slate-900 border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-slate-800 flex flex-col justify-between">
        <div>
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <a
              href="#top"
              onClick={(e) => {
                e.preventDefault();
                setActiveTab('overview');
              }}
              className="flex items-center gap-2 text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0"
            >
              <Zap className="w-5 h-5 text-sky-600 dark:text-sky-400 shrink-0" />
              <span>VirtaPi</span>
            </a>

            <button
              type="button"
              onClick={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
              aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
              className="lg:hidden p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>

          <nav
            aria-label="Primary navigation"
            className="p-3 flex lg:flex-col gap-1 overflow-x-auto"
          >
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`flex items-center gap-2.5 px-3 py-2 text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-sky-500 ${
                    isActive
                      ? 'bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        {/* Sidebar Bottom Clock & Source Context */}
        <div className="hidden lg:block p-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">
              UK Local Time (GMT/BST)
            </div>
            <div className="mt-1 text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {formatUkClock(nowMs)}
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400">
              {formatUkDayLabel(nowMs)}
            </div>
          </div>

          <div className="pt-3 border-t border-slate-100 dark:border-slate-800/80 text-xs text-slate-500 dark:text-slate-400 space-y-1">
            <div>Area: UK · GBP</div>
            <div className="truncate" title={priceSourceLabel}>
              Source: {priceSourceLabel}
            </div>
            <div>
              Tomorrow:{' '}
              <span
                className={
                  tomorrowPublished
                    ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                    : 'text-slate-600 dark:text-slate-300'
                }
              >
                {tomorrowPublished ? 'Loaded (24h)' : 'Not entered yet'}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
            className="w-full flex items-center justify-between px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors"
          >
            <span>{theme === 'dark' ? 'Dark Display' : 'Light Display'}</span>
            {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
          </button>
        </div>
      </aside>

      {/* Main Content Viewport */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar Contract: Context Breadcrumb on left + Single primary action on right */}
        <header className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-6 py-3.5 flex items-center justify-between gap-8">
          <div className="flex items-center gap-2 text-sm min-w-0">
            <span className="text-slate-500 dark:text-slate-400 whitespace-nowrap">
              United Kingdom (UK)
            </span>
            <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
              /
            </span>
            <h1 className="font-semibold text-slate-900 dark:text-slate-100 truncate">
              {activeNavLabel}
            </h1>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <span className="hidden md:inline text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 lg:hidden">
              {formatUkClock(nowMs)} UK
            </span>

            {activeTab === 'planner' ? (
              <button
                type="button"
                onClick={() => {
                  setEditingAppliance(null);
                  setModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-sky-600 hover:bg-sky-700 rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-sky-500"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Appliance
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setDayAheadModalOpen(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-sky-600 hover:bg-sky-700 rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-sky-500"
              >
                <Edit3 className="w-3.5 h-3.5" />
                Edit Day-Ahead
              </button>
            )}
          </div>
        </header>

        <main className="flex-1 p-5 sm:p-6 max-w-[1400px] w-full mx-auto">
          {activeTab === 'overview' ? (
            <OverviewView
              visibleSlots={visibleSlots}
              allSlots={displaySlots}
              plans={appliancePlans}
              tariff={tariff}
              ioStatus={ioStatus}
              resolution={resolution}
              horizon={horizon}
              tomorrowPublished={tomorrowPublished}
              onResolutionChange={setResolution}
              onHorizonChange={setHorizon}
              onToggleVat={() => setTariff((t) => ({ ...t, includeVat: !t.includeVat }))}
              onToggleGridFee={() => setTariff((t) => ({ ...t, includeGridFee: !t.includeGridFee }))}
              onToggleAppliance={handleToggleAppliance}
              onNavigateToPlanner={() => setActiveTab('planner')}
            />
          ) : activeTab === 'planner' ? (
            <AppliancePlannerView
              plans={appliancePlans}
              upcomingHourlySlots={hourlySlotsForGantt}
              tariff={tariff}
              ioConfig={ioConfig}
              ioStatus={ioStatus}
              onAddClick={() => {
                setEditingAppliance(null);
                setModalOpen(true);
              }}
              onEditClick={(app) => {
                setEditingAppliance(app);
                setModalOpen(true);
              }}
              onDeleteClick={handleDeleteAppliance}
              onToggleAppliance={handleToggleAppliance}
            />
          ) : activeTab === 'io' ? (
            <IoConfigView
              ioConfig={ioConfig}
              ioStatus={ioStatus}
              appliances={appliances}
              plans={appliancePlans}
              planTier={billing?.planTier ?? 'trial'}
              syncingIo={syncingIo}
              onUpdateIoConfig={setIoConfig}
              onAssignApplianceChannel={handleAssignApplianceChannel}
              onManualChannelToggle={handleManualChannelToggle}
              onSyncNow={syncRelaysToBackend}
              onAllOff={handleAllRelaysOff}
              onGetAuthToken={async () => (user ? user.getIdToken() : null)}
              onPublishEsp32Schedule={handlePublishEsp32Schedule}
            />
          ) : activeTab === 'schedule' ? (
            <ScheduleLedgerView slots={visibleSlots} plans={appliancePlans} tariff={tariff} />
          ) : activeTab === 'billing' ? (
            <BillingView
              billing={billing}
              displayName={user.displayName || user.email || 'VirtaPi User'}
              isAdmin={isAdminUser}
              savingBilling={savingBilling}
              onSelectRequestedPlan={handleSelectRequestedPlan}
              onToggleAutoRenew={handleToggleAutoRenew}
              onUpdatePiLabel={handleUpdatePiLabel}
              onAdminActivatePlan={handleAdminActivatePlan}
              onSignOut={handleSignOut}
            />
          ) : (
            <SettingsView
              tariff={tariff}
              onUpdateTariff={setTariff}
              onResetDefaults={handleResetDefaults}
            />
          )}
        </main>

        {/* Quiet Footer */}
        <footer className="px-6 py-4 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center justify-between gap-2">
          <span>VirtaPi · Nord Pool Day-Ahead United Kingdom (UK · GBP)</span>
          <button
            type="button"
            onClick={() => setActiveTab('settings')}
            className="inline-flex items-center gap-1.5 hover:text-slate-900 dark:hover:text-slate-200 transition-colors"
          >
            <Settings className="w-3.5 h-3.5" />
            Tariff & Raspberry Pi 400 Setup
          </button>
        </footer>
      </div>

      {modalOpen ? (
        <ApplianceModal
          initial={editingAppliance}
          relayChannels={ioConfig.channels}
          onSave={handleSaveAppliance}
          onClose={() => {
            setModalOpen(false);
            setEditingAppliance(null);
          }}
        />
      ) : null}

      {dayAheadModalOpen ? (
        <DayAheadEditorModal
          slots={rawSlots}
          nowMs={nowMs}
          onSaveSlots={(nextSlots, label) => {
            setRawSlots(nextSlots);
            setPriceSourceLabel(label);
          }}
          onOptionalWebFetch={pullOptionalPublicFeed}
          onClose={() => setDayAheadModalOpen(false)}
        />
      ) : null}
    </div>
  );
}
