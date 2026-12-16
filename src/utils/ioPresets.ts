import type { IoConfig, IoHatProfileId, RelayChannelConfig, RelayLogicPolarity } from '../types';

export interface GpioPinSpec {
  bcm: number;
  boardPin: number;
  note: string;
}

export const RASPBERRY_PI_SAFE_GPIO_PINS: GpioPinSpec[] = [
  { bcm: 4, boardPin: 7, note: 'GPCLK0' },
  { bcm: 5, boardPin: 29, note: 'General IO' },
  { bcm: 6, boardPin: 31, note: 'General IO' },
  { bcm: 12, boardPin: 32, note: 'PWM0' },
  { bcm: 13, boardPin: 33, note: 'PWM1' },
  { bcm: 16, boardPin: 36, note: 'General IO' },
  { bcm: 17, boardPin: 11, note: 'General IO' },
  { bcm: 18, boardPin: 12, note: 'PCM_CLK' },
  { bcm: 19, boardPin: 35, note: 'PCM_FS' },
  { bcm: 20, boardPin: 38, note: 'PCM_DIN' },
  { bcm: 21, boardPin: 40, note: 'PCM_DOUT' },
  { bcm: 22, boardPin: 15, note: 'General IO' },
  { bcm: 23, boardPin: 16, note: 'General IO' },
  { bcm: 24, boardPin: 18, note: 'General IO' },
  { bcm: 25, boardPin: 22, note: 'General IO' },
  { bcm: 26, boardPin: 37, note: 'General IO' },
  { bcm: 27, boardPin: 13, note: 'General IO' },
];

export const ESP32_SAFE_GPIO_PINS: GpioPinSpec[] = [
  { bcm: 4, boardPin: 26, note: 'Relay / Opto' },
  { bcm: 13, boardPin: 16, note: 'Safe Output' },
  { bcm: 14, boardPin: 13, note: 'Safe Output' },
  { bcm: 16, boardPin: 27, note: 'DIN CH1 Default' },
  { bcm: 17, boardPin: 28, note: 'DIN CH2 Default' },
  { bcm: 18, boardPin: 30, note: 'DIN CH3 Default' },
  { bcm: 19, boardPin: 31, note: 'DIN CH4 Default' },
  { bcm: 21, boardPin: 33, note: 'DIN CH5 Default' },
  { bcm: 22, boardPin: 36, note: 'DIN CH6 Default' },
  { bcm: 23, boardPin: 37, note: 'DIN CH7 Default' },
  { bcm: 25, boardPin: 10, note: 'DIN CH8 Default' },
  { bcm: 26, boardPin: 11, note: 'Contactor Pilot' },
  { bcm: 27, boardPin: 12, note: 'Contactor Pilot' },
  { bcm: 32, boardPin: 8, note: 'Zero-Glitch IO' },
  { bcm: 33, boardPin: 9, note: 'Zero-Glitch IO' },
];

export function getBoardPinForBcm(bcm: number): number {
  return (
    RASPBERRY_PI_SAFE_GPIO_PINS.find((p) => p.bcm === bcm)?.boardPin ??
    ESP32_SAFE_GPIO_PINS.find((p) => p.bcm === bcm)?.boardPin ??
    0
  );
}

export interface IoHatPreset {
  id: IoHatProfileId;
  name: string;
  description: string;
  defaultPolarity: RelayLogicPolarity;
  channelCount: number;
  pins: number[];
}

export const IO_HAT_PRESETS: IoHatPreset[] = [
  {
    id: 'waveshare-3ch',
    name: 'Waveshare RPi Relay Board (3-Ch)',
    description: '3 × SPDT 5A relays on BCM 26, 20, 21 (Active-LOW opto-isolated)',
    defaultPolarity: 'active-low',
    channelCount: 3,
    pins: [26, 20, 21],
  },
  {
    id: 'waveshare-8ch',
    name: 'Waveshare RPi Relay Board (B) (8-Ch)',
    description: '8 × SPDT relays on BCM 5, 6, 13, 16, 19, 20, 21, 26 (Active-LOW)',
    defaultPolarity: 'active-low',
    channelCount: 8,
    pins: [5, 6, 13, 16, 19, 20, 21, 26],
  },
  {
    id: 'sequent-4ch',
    name: 'DIN / Opto 4-Channel Relay HAT',
    description: '4 × DIN contactor pilot channels on BCM 17, 27, 22, 23 (Active-HIGH)',
    defaultPolarity: 'active-high',
    channelCount: 4,
    pins: [17, 27, 22, 23],
  },
  {
    id: 'automation-hat',
    name: 'Pimoroni Automation HAT (3-Ch)',
    description: '3 × 24V relays on BCM 13, 19, 16 (Active-HIGH)',
    defaultPolarity: 'active-high',
    channelCount: 3,
    pins: [13, 19, 16],
  },
  {
    id: 'custom-gpio',
    name: 'Custom Pi 400 40-Pin GPIO Mapping',
    description: 'User-defined BCM GPIO pin assignments for custom relay boards',
    defaultPolarity: 'active-low',
    channelCount: 4,
    pins: [17, 27, 22, 23],
  },
];

export const ESP32_DIN_PRESETS: IoHatPreset[] = [
  {
    id: 'esp32-din-4ch',
    name: 'ESP32 4-Ch DIN Contactor Controller',
    description: '4 × opto-isolated pilot relays (GPIO 16–19) driving 230V/400V DIN contactors',
    defaultPolarity: 'active-high',
    channelCount: 4,
    pins: [16, 17, 18, 19],
  },
  {
    id: 'esp32-din-8ch',
    name: 'ESP32 8-Ch Consumer Unit Relay Board',
    description: '8 × distribution board channels (GPIO 16,17,18,19,21,22,23,25) for multi-zone heating',
    defaultPolarity: 'active-high',
    channelCount: 8,
    pins: [16, 17, 18, 19, 21, 22, 23, 25],
  },
  {
    id: 'esp32-din-2ch-heavy',
    name: 'ESP32 2-Ch Heavy Load (Boiler + EV)',
    description: '2 × dual-pilot outputs (GPIO 16, 17) for 40A modular contactors',
    defaultPolarity: 'active-high',
    channelCount: 2,
    pins: [16, 17],
  },
  {
    id: 'esp32-custom',
    name: 'Custom ESP32 Safe GPIO Mapping',
    description: 'User-defined ESP32 output pins (excludes SPI flash & strapping pins)',
    defaultPolarity: 'active-high',
    channelCount: 4,
    pins: [16, 17, 18, 19],
  },
];

export function buildChannelsFromPreset(
  hatProfile: IoHatProfileId,
  existingChannels?: RelayChannelConfig[]
): RelayChannelConfig[] {
  const allPresets = [...IO_HAT_PRESETS, ...ESP32_DIN_PRESETS];
  const preset = allPresets.find((p) => p.id === hatProfile) ?? IO_HAT_PRESETS[0];
  return preset.pins.map((gpioPin, idx) => {
    const channelNumber = idx + 1;
    const prev = existingChannels?.find((c) => c.channelNumber === channelNumber);
    return {
      channelNumber,
      label: prev?.label || `Relay CH ${channelNumber}`,
      gpioPin,
      contactType: prev?.contactType ?? 'NO',
      minHoldMinutes: prev?.minHoldMinutes ?? 15,
      override: prev?.override ?? 'auto',
    };
  });
}

export const DEFAULT_IO_CONFIG: IoConfig = {
  controllerPlatform: 'raspberry-pi',
  esp32Variant: 'esp32-hybrid',
  esp32DeviceMac: 'A4:CF:12:9B:44:10',
  contactorRatingAmps: 25,
  hatProfile: 'waveshare-3ch',
  polarity: 'active-low',
  autoDispatchEnabled: true,
  safeFallbackOff: true,
  channels: [
    {
      channelNumber: 1,
      label: 'EV Contactor Pilot',
      gpioPin: 26,
      contactType: 'NO',
      minHoldMinutes: 15,
      override: 'auto',
    },
    {
      channelNumber: 2,
      label: 'Boiler Contactor',
      gpioPin: 20,
      contactType: 'NO',
      minHoldMinutes: 15,
      override: 'auto',
    },
    {
      channelNumber: 3,
      label: 'Auxiliary Load Relay',
      gpioPin: 21,
      contactType: 'NO',
      minHoldMinutes: 15,
      override: 'auto',
    },
  ],
};
