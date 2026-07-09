/**
 * Lovense BLE protocol helpers.
 *
 * Lovense toys expose a UART-like GATT service whose UUID starts with the
 * ASCII code of a model letter, e.g. the Lush ("S") advertises
 * 53300001-0023-4bd4-bbd5-a6920e4c5653. The characteristic ending in 0002 is
 * the TX (write) channel and the one ending in 0003 is RX (notify).
 * Commands are plain ASCII strings terminated by ";" (e.g. "Vibrate:10;").
 */

const LOVENSE_SERVICE_SUFFIX = '-0023-4bd4-bbd5-a6920e4c5653';

// One candidate service per model letter A-Z (0x41-0x5a).
export const LOVENSE_SERVICE_UUIDS: string[] = Array.from({ length: 26 }, (_, i) =>
  `${(0x41 + i).toString(16)}300001${LOVENSE_SERVICE_SUFFIX}`
);

// Older Lovense models (first-gen Max/Nora) use a generic fff0 service.
export const LEGACY_LOVENSE_SERVICE = '0000fff0-0000-1000-8000-00805f9b34fb';
// Nordic UART, used by many DIY / clone devices.
export const NORDIC_UART_SERVICE = '6e400001-b5a3-f393-e0a9-e50e24dcca9e';
export const BATTERY_SERVICE = '0000180f-0000-1000-8000-00805f9b34fb';

/** Services requested as `optionalServices` so their characteristics are accessible after connect. */
export const DEFAULT_OPTIONAL_SERVICES: string[] = [
  ...LOVENSE_SERVICE_UUIDS,
  LEGACY_LOVENSE_SERVICE,
  NORDIC_UART_SERVICE,
  BATTERY_SERVICE,
];

export function isLovenseService(serviceUuid: string): boolean {
  return serviceUuid.endsWith(LOVENSE_SERVICE_SUFFIX);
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
