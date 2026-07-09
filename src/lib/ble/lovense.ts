/**
 * Lovense BLE protocol helpers.
 *
 * Lovense toys expose a UART-like GATT service whose first two bytes are the
 * ASCII codes of a model code (one or two letters), e.g. the Lush ("S")
 * advertises 53300001-0023-4bd4-bbd5-a6920e4c5653 and the Edge ("ED")
 * 45440001-0023-4bd4-bbd5-a6920e4c5653. The characteristic ending in 0002 is
 * the TX (write) channel and the one ending in 0003 is RX (notify); the
 * Edge 2 uses a 0011/0012/0013 variant. Commands are plain ASCII strings
 * terminated by ";" (e.g. "Vibrate:10;").
 *
 * UUID list cross-checked against the buttplug.io device database
 * (buttplugio/buttplug, crates/buttplug_server_device_config/device-config/
 * protocols/lovense.yml).
 */

const LOVENSE_UUID_TAIL = '4bd4-bbd5-a6920e4c5653';

// Single-letter model families, generated for every letter A-Z (0x41-0x5a)
// so future models are covered too.
const SINGLE_LETTER_SERVICES: string[] = Array.from({ length: 26 }, (_, i) =>
  `${(0x41 + i).toString(16)}300001-0023-${LOVENSE_UUID_TAIL}`
);

// Families listed in the buttplug.io database that the generator above does
// not produce: two-letter model codes (Edge, Lapis, Solace…), the "-0024-"
// suffix variant, and the Edge 2 paired service (0011).
const EXTRA_LOVENSE_SERVICES: string[] = [
  '50300001-0024-' + LOVENSE_UUID_TAIL,
  '5a300001-0024-' + LOVENSE_UUID_TAIL,
  '50300011-0023-' + LOVENSE_UUID_TAIL,
  ...[
    '4c41', '4544', '4542', '4549', '4541', '4546', '454c', '5344', '4653',
    '4241', '4341', '4f43', '455a', '5744', '414e', '5a41', '4342',
  ].map((prefix) => `${prefix}0001-0023-${LOVENSE_UUID_TAIL}`),
];

export const LOVENSE_SERVICE_UUIDS: string[] = [
  ...new Set([...SINGLE_LETTER_SERVICES, ...EXTRA_LOVENSE_SERVICES]),
];

// Older Lovense models (first-gen Max/Nora) use a generic fff0 service
// (tx fff2, rx fff1).
export const LEGACY_LOVENSE_SERVICE = '0000fff0-0000-1000-8000-00805f9b34fb';
// Nordic UART, used by some Lovense firmwares and many DIY / clone devices.
export const NORDIC_UART_SERVICE = '6e400001-b5a3-f393-e0a9-e50e24dcca9e';
export const BATTERY_SERVICE = '0000180f-0000-1000-8000-00805f9b34fb';

// Control services of other common brands (from the buttplug.io database).
// Requesting them makes their characteristics visible in generic mode; their
// binary protocols still need a custom command/intensity template.
export const OTHER_BRAND_SERVICES: string[] = [
  'f000bb03-0451-4000-b000-000000000000', // WeVibe
  '78667579-7b48-43db-b8c5-7928a6b0a335', // Magic Motion
  '51361500-c5e7-47c7-8a6e-47ebc99d80e8', // Satisfyer
  '0000180a-0000-1000-8000-00805f9b34fb', // Device Information (Satisfyer model id)
  '00001900-0000-1000-8000-00805f9b34fb', // Kiiroo / OhMiBod v2.1
  'a0d70001-4c16-4ba7-977a-d394920e13a3', // Kiiroo v2.1 (alt)
];

/** Services requested as `optionalServices` so their characteristics are accessible after connect. */
export const DEFAULT_OPTIONAL_SERVICES: string[] = [
  ...LOVENSE_SERVICE_UUIDS,
  LEGACY_LOVENSE_SERVICE,
  NORDIC_UART_SERVICE,
  BATTERY_SERVICE,
  ...OTHER_BRAND_SERVICES,
];

export function isLovenseService(serviceUuid: string): boolean {
  return serviceUuid.endsWith(LOVENSE_UUID_TAIL);
}

export function isLovenseDeviceName(name: string | undefined): boolean {
  return /^(LVS-|LOVE-)/i.test(name ?? '');
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Math.round(value)));
}

export const lovense = {
  /** level: 0-20, motor: undefined = all motors, 1 or 2 for dual-motor toys (Edge...). */
  vibrate: (level: number, motor?: 1 | 2) =>
    `Vibrate${motor ?? ''}:${clamp(level, 0, 20)};`,
  /** level: 0-20 (Nora). */
  rotate: (level: number) => `Rotate:${clamp(level, 0, 20)};`,
  rotateChangeDirection: () => 'RotateChange;',
  /** level: 0-4 (Max pump). */
  pump: (level: number) => `Air:Level:${clamp(level, 0, 4)};`,
  battery: () => 'Battery;',
  deviceType: () => 'DeviceType;',
  powerOff: () => 'PowerOff;',
  lightOn: () => 'Light:on;',
  lightOff: () => 'Light:off;',
};

/** Maps a 0-100 UI intensity to the 0-20 Lovense scale. */
export function toLovenseLevel(percent: number): number {
  return clamp((percent / 100) * 20, 0, 20);
}
