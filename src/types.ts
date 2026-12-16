export interface RawPriceSlot {
  start: string;
  end: string;
  spotCentsPerKwh: number;
  eurPerMwh: number;
}

export interface PriceApiResponse {
  area: 'UK';
  currency: 'GBP';
  source: string;
  updatedAt: string;
  fetchedAt: string;
  resolutionMinutes: number;
  tomorrowPublished: boolean;
  slots: RawPriceSlot[];
}

export type PriceResolution = '60' | '15';
export type HorizonFilter = 'today' | 'tomorrow' | '48h';
export type NavTab = 'overview' | 'planner' | 'io' | 'schedule' | 'settings' | 'billing';

export type PriceTier = 'low' | 'moderate' | 'peak';

export interface PricedSlot {
  start: string;
  end: string;
  startMs: number;
  endMs: number;
  durationHours: number;
  spotCentsPerKwh: number;
  eurPerMwh: number;
  spotWithVatCents: number;
  allInCents: number;
  displayCents: number;
  tier: PriceTier;
  helsinkiDate: string;
  helsinkiTime: string;
  helsinkiEndTime: string;
  isCurrent: boolean;
  isPast: boolean;
  isTomorrow: boolean;
}

export type ApplianceCategory = 'ev' | 'heating' | 'kitchen' | 'laundry' | 'custom';
export type ScheduleMode = 'contiguous' | 'flexible';

export interface Appliance {
  id: string;
  name: string;
  category: ApplianceCategory;
  powerKw: number;
  durationMinutes: number;
  mode: ScheduleMode;
  earliestHour: number; // 0..23 in UK local time
  latestFinishHour: number; // 0..23 in UK local time (if <= earliestHour, wraps to tomorrow)
  maxPriceCents: number | null; // Optional ceiling in display p/kWh
  relayChannel: number | null; // Assigned Pi IO HAT relay channel (1..8) or null for advisory-only
  enabled: boolean;
}

export interface ScheduledSlotRef {
  startMs: number;
  endMs: number;
  helsinkiTime: string;
  helsinkiEndTime: string;
  displayCents: number;
  slotCostEur: number;
}

export interface AppliancePlan {
  appliance: Appliance;
  status: 'run-now' | 'scheduled' | 'above-cap' | 'no-window' | 'disabled';
  windowStartMs: number | null;
  windowEndMs: number | null;
  selectedSlots: ScheduledSlotRef[];
  avgDisplayCents: number | null;
  totalKwh: number;
  optimalCostEur: number | null;
  runNowCostEur: number | null;
  savingsVsNowEur: number | null;
  savingsVsPeakEur: number | null;
  startsInLabel: string;
  windowLabel: string;
  exceedsPriceCap: boolean;
}

export interface TariffSettings {
  vatPercent: number; // Default 5% (UK domestic electricity VAT)
  includeVat: boolean;
  includeGridFee: boolean;
  retailerMarginCents: number; // e.g. 1.50 p/kWh
  gridTransferAndTaxCents: number; // e.g. 8.50 p/kWh (DNO distribution + network levies)
  lowThresholdCents: number; // threshold in spot/VAT display units (p/kWh)
  peakThresholdCents: number;
  mainFuseLimitKw: number; // e.g. 23.0 kW (1x100A in UK)
  autoRefreshMinutes: number;
}

export type ControllerPlatform = 'raspberry-pi' | 'esp32';
export type Esp32FirmwareVariant = 'esp32-hybrid' | 'esp32-standalone';

export type IoHatProfileId =
  | 'waveshare-3ch'
  | 'waveshare-8ch'
  | 'sequent-4ch'
  | 'automation-hat'
  | 'custom-gpio'
  | 'esp32-din-4ch'
  | 'esp32-din-8ch'
  | 'esp32-din-2ch-heavy'
  | 'esp32-custom';

export type RelayLogicPolarity = 'active-low' | 'active-high';
export type RelayOverrideMode = 'auto' | 'force-on' | 'force-off';
export type RelayContactType = 'NO' | 'NC';

export interface RelayChannelConfig {
  channelNumber: number;
  label: string;
  gpioPin: number;
  contactType: RelayContactType;
  minHoldMinutes: number;
  override: RelayOverrideMode;
}

export interface IoConfig {
  controllerPlatform?: ControllerPlatform;
  esp32Variant?: Esp32FirmwareVariant;
  esp32DeviceMac?: string;
  contactorRatingAmps?: number;
  hatProfile: IoHatProfileId;
  polarity: RelayLogicPolarity;
  autoDispatchEnabled: boolean;
  safeFallbackOff: boolean;
  channels: RelayChannelConfig[];
}

export interface IoRuntimeChannelState {
  channelNumber: number;
  gpioPin: number;
  energized: boolean;
  gpioLevel: 0 | 1;
  lastChangedAt: string | null;
  lastReason: string;
}

export interface IoEventLogEntry {
  id: string;
  timestamp: string;
  channelNumber: number;
  gpioPin: number;
  applianceName: string;
  state: 'ON' | 'OFF';
  reason: string;
  driver: string;
}

export interface IoStatusResponse {
  hardwareAvailable: boolean;
  driver: 'pinctrl' | 'gpioset' | 'simulation';
  hostArch: string;
  channels: IoRuntimeChannelState[];
  events: IoEventLogEntry[];
}

export type PlanTier = 'trial' | 'weekly' | 'monthly' | 'annual';
export type PaidPlanTier = 'weekly' | 'monthly' | 'annual';
export type SubscriptionStatus = 'trialing' | 'active' | 'past_due' | 'canceled';

export interface UserBillingAccount {
  uid: string;
  email: string;
  planTier: PlanTier;
  requestedPlanTier: PaidPlanTier;
  subscriptionStatus: SubscriptionStatus;
  autoRenew: boolean;
  currentPeriodEnd: string;
  piDeviceLabel: string;
}

