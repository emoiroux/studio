'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  DEFAULT_OPTIONAL_SERVICES,
  isLovenseDeviceName,
  isLovenseService,
  lovense,
  toLovenseLevel,
} from '@/lib/ble/lovense';

export interface CharacteristicInfo {
  serviceUuid: string;
  uuid: string;
  read: boolean;
  write: boolean;
  writeNoResp: boolean;
  notify: boolean;
}

/**
 * How a 0-100 % intensity is turned into a command for a device.
 * `{v}` in the template is replaced by the scaled value (decimal for text
 * templates, one hex byte for hex templates).
 */
export interface IntensityConfig {
  mode: 'text' | 'hex';
  template: string;
  /** Value sent at 100 % (20 for Lovense, 255 for many raw protocols). */
  max: number;
}

export interface ManagedDevice {
  id: string;
  name: string;
  connected: boolean;
  protocol: 'lovense' | 'generic';
  battery: number | null;
  characteristics: CharacteristicInfo[];
  /** UUID of the characteristic used for writes. */
  txUuid: string | null;
  intensityConfig: IntensityConfig;
  /** Whether this device follows the pattern player. */
  inPattern: boolean;
  lastIntensity: number;
}

export interface LogEntry {
  id: number;
  time: string;
  device: string;
  dir: 'tx' | 'rx' | 'info' | 'err';
  text: string;
}

interface GattEntry {
  device: BluetoothDevice;
  chars: Map<string, BluetoothRemoteGATTCharacteristic>;
  txUuid: string | null;
  intensityConfig: IntensityConfig;
  inPattern: boolean;
  queue: Promise<void>;
}

const LOVENSE_INTENSITY: IntensityConfig = {
  mode: 'text',
  template: 'Vibrate:{v};',
  max: 20,
};

const GENERIC_INTENSITY: IntensityConfig = {
  mode: 'hex',
  template: '{v}',
  max: 255,
};

let logCounter = 0;

export function parseHexString(input: string): Uint8Array | null {
  const cleaned = input.replace(/0x/gi, '').replace(/[\s,;:-]/g, '');
  if (cleaned.length === 0 || cleaned.length % 2 !== 0 || /[^0-9a-fA-F]/.test(cleaned)) {
    return null;
  }
  const bytes = new Uint8Array(cleaned.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(cleaned.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

function bytesToHex(view: DataView): string {
  return Array.from({ length: view.byteLength }, (_, i) =>
    view.getUint8(i).toString(16).padStart(2, '0')
  ).join(' ');
}

function decodePayload(view: DataView): string {
  const bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
  const isPrintable = bytes.every((b) => b >= 0x20 && b <= 0x7e);
  if (isPrintable && bytes.length > 0) {
    return new TextDecoder().decode(bytes);
  }
  return `0x ${bytesToHex(view)}`;
}

export function useBleManager() {
  const [devices, setDevices] = useState<ManagedDevice[]>([]);
  const [log, setLog] = useState<LogEntry[]>([]);
  const [bluetoothAvailable, setBluetoothAvailable] = useState<boolean | null>(null);
  const gattRef = useRef<Map<string, GattEntry>>(new Map());

  useEffect(() => {
    setBluetoothAvailable(typeof navigator !== 'undefined' && !!navigator.bluetooth);
  }, []);

  const addLog = useCallback((device: string, dir: LogEntry['dir'], text: string) => {
    setLog((prev) => {
      const entry: LogEntry = {
        id: ++logCounter,
        time: new Date().toLocaleTimeString(),
        device,
        dir,
        text,
      };
      // Keep the log bounded.
      return [...prev.slice(-199), entry];
    });
  }, []);

  const updateDevice = useCallback((id: string, patch: Partial<ManagedDevice>) => {
    setDevices((prev) => prev.map((d) => (d.id === id ? { ...d, ...patch } : d)));
  }, []);

  const writeBytes = useCallback(
    (deviceId: string, bytes: Uint8Array, logText: string) => {
      const entry = gattRef.current.get(deviceId);
      if (!entry) return;
      const deviceName = entry.device.name ?? deviceId;
      if (!entry.txUuid) {
        addLog(deviceName, 'err', 'Aucune characteristic TX sélectionnée.');
        return;
      }
      const char = entry.chars.get(entry.txUuid);
      if (!char) {
        addLog(deviceName, 'err', `Characteristic ${entry.txUuid} introuvable.`);
        return;
      }
      // Serialize writes: overlapping GATT operations throw in Web Bluetooth.
      entry.queue = entry.queue
        .then(async () => {
          if (char.properties.write && char.writeValueWithResponse) {
            await char.writeValueWithResponse(bytes);
          } else if (!char.properties.write && char.writeValueWithoutResponse) {
            await char.writeValueWithoutResponse(bytes);
          } else {
            await char.writeValue(bytes);
          }
          addLog(deviceName, 'tx', logText);
        })
        .catch((err: unknown) => {
          addLog(deviceName, 'err', `Écriture échouée : ${String(err)}`);
        });
    },
    [addLog]
  );

  const sendText = useCallback(
    (deviceId: string, text: string) => {
      writeBytes(deviceId, new TextEncoder().encode(text), text);
    },
    [writeBytes]
  );

  const sendHex = useCallback(
    (deviceId: string, hex: string): boolean => {
      const bytes = parseHexString(hex);
      if (!bytes) return false;
      writeBytes(deviceId, bytes, `0x ${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join(' ')}`);
      return true;
    },
    [writeBytes]
  );

  /** Sends a 0-100 % intensity to one device using its intensity config. */
  const setIntensity = useCallback(
    (deviceId: string, percent: number) => {
      const entry = gattRef.current.get(deviceId);
      if (!entry) return;
      const config = entry.intensityConfig;
      const value = Math.round((Math.min(100, Math.max(0, percent)) / 100) * config.max);
      if (config.mode === 'text') {
        sendText(deviceId, config.template.replaceAll('{v}', String(value)));
      } else {
        const hex = config.template.replaceAll('{v}', value.toString(16).padStart(2, '0'));
        if (!sendHex(deviceId, hex)) {
          addLog(entry.device.name ?? deviceId, 'err', `Template hex invalide : ${config.template}`);
        }
      }
      updateDevice(deviceId, { lastIntensity: percent });
    },
    [sendText, sendHex, addLog, updateDevice]
  );

  /** Sends an intensity to every device flagged `inPattern`. */
  const setPatternIntensity = useCallback(
    (percent: number) => {
      for (const [id, entry] of gattRef.current) {
        if (entry.inPattern && entry.device.gatt?.connected) {
          setIntensity(id, percent);
        }
      }
    },
    [setIntensity]
  );

  const stopAll = useCallback(() => {
    for (const [id] of gattRef.current) {
      setIntensity(id, 0);
    }
  }, [setIntensity]);

  const disconnect = useCallback((deviceId: string) => {
    const entry = gattRef.current.get(deviceId);
    entry?.device.gatt?.disconnect();
  }, []);

  const setTxCharacteristic = useCallback(
    (deviceId: string, uuid: string) => {
      const entry = gattRef.current.get(deviceId);
      if (entry) entry.txUuid = uuid;
      updateDevice(deviceId, { txUuid: uuid });
    },
    [updateDevice]
  );

  const setIntensityConfig = useCallback(
    (deviceId: string, config: IntensityConfig) => {
      const entry = gattRef.current.get(deviceId);
      if (entry) entry.intensityConfig = config;
      updateDevice(deviceId, { intensityConfig: config });
    },
    [updateDevice]
  );

  const setInPattern = useCallback(
    (deviceId: string, inPattern: boolean) => {
      const entry = gattRef.current.get(deviceId);
      if (entry) entry.inPattern = inPattern;
      updateDevice(deviceId, { inPattern });
    },
    [updateDevice]
  );

  const connect = useCallback(
    async (customServiceUuid?: string) => {
      if (typeof navigator === 'undefined' || !navigator.bluetooth) {
        addLog('système', 'err', "Web Bluetooth n'est pas disponible dans ce navigateur.");
        return;
      }
      const optionalServices = [...DEFAULT_OPTIONAL_SERVICES];
      const custom = customServiceUuid?.trim().toLowerCase();
      if (custom) optionalServices.push(custom);

      let device: BluetoothDevice;
      try {
        device = await navigator.bluetooth.requestDevice({
          acceptAllDevices: true,
          optionalServices,
        });
      } catch (err: unknown) {
        // User cancelled the chooser or no device found: not an error worth shouting about.
        addLog('système', 'info', `Sélection annulée (${String(err)})`);
        return;
      }

      const name = device.name ?? device.id;
      try {
        addLog(name, 'info', 'Connexion GATT…');
        const server = await device.gatt!.connect();
        const services = await server.getPrimaryServices();

        const chars = new Map<string, BluetoothRemoteGATTCharacteristic>();
        const infos: CharacteristicInfo[] = [];
        for (const service of services) {
          let serviceChars: BluetoothRemoteGATTCharacteristic[] = [];
          try {
            serviceChars = await service.getCharacteristics();
          } catch {
            continue;
          }
          for (const c of serviceChars) {
            chars.set(c.uuid, c);
            infos.push({
              serviceUuid: service.uuid,
              uuid: c.uuid,
              read: c.properties.read,
              write: c.properties.write,
              writeNoResp: c.properties.writeWithoutResponse,
              notify: c.properties.notify,
            });
          }
        }

        const isLovense =
          infos.some((c) => isLovenseService(c.serviceUuid)) || isLovenseDeviceName(device.name);

        // Pick the TX characteristic: Lovense command channel first, then any writable one.
        const lovenseTx = infos.find(
          (c) => isLovenseService(c.serviceUuid) && (c.write || c.writeNoResp)
        );
        const anyTx = infos.find((c) => c.write || c.writeNoResp);
        const txUuid = (lovenseTx ?? anyTx)?.uuid ?? null;

        const intensityConfig = isLovense ? { ...LOVENSE_INTENSITY } : { ...GENERIC_INTENSITY };
        gattRef.current.set(device.id, {
          device,
          chars,
          txUuid,
          intensityConfig,
          inPattern: true,
          queue: Promise.resolve(),
        });

        device.addEventListener('gattserverdisconnected', () => {
          addLog(name, 'info', 'Déconnecté.');
          updateDevice(device.id, { connected: false });
        });

        // Subscribe to every notify characteristic so responses show up in the console.
        for (const info of infos) {
          if (!info.notify) continue;
          const c = chars.get(info.uuid);
          if (!c) continue;
          try {
            await c.startNotifications();
            c.addEventListener('characteristicvaluechanged', (event) => {
              const target = event.target as BluetoothRemoteGATTCharacteristic;
              if (!target.value) return;
              const text = decodePayload(target.value);
              addLog(name, 'rx', text);
              // Lovense "Battery;" answers with e.g. "85;".
              const batteryMatch = /^(\d{1,3});?$/.exec(text.trim());
              if (batteryMatch) {
                const value = parseInt(batteryMatch[1], 10);
                if (value <= 100) updateDevice(device.id, { battery: value });
              }
            });
          } catch {
            // Some characteristics advertise notify but refuse subscriptions; ignore.
          }
        }

        const managed: ManagedDevice = {
          id: device.id,
          name,
          connected: true,
          protocol: isLovense ? 'lovense' : 'generic',
          battery: null,
          characteristics: infos,
          txUuid,
          intensityConfig,
          inPattern: true,
          lastIntensity: 0,
        };
        setDevices((prev) => [...prev.filter((d) => d.id !== device.id), managed]);
        addLog(
          name,
          'info',
          `Connecté (${infos.length} characteristics, protocole ${managed.protocol}).`
        );

        if (isLovense && txUuid) {
          // Identify the toy and grab its battery level.
          sendText(device.id, lovense.deviceType());
          sendText(device.id, lovense.battery());
        }
      } catch (err: unknown) {
        addLog(name, 'err', `Connexion échouée : ${String(err)}`);
        device.gatt?.disconnect();
      }
    },
    [addLog, sendText, updateDevice]
  );

  // Vibrate/rotate/pump helpers for Lovense devices.
  const lovenseVibrate = useCallback(
    (deviceId: string, percent: number, motor?: 1 | 2) => {
      sendText(deviceId, lovense.vibrate(toLovenseLevel(percent), motor));
      updateDevice(deviceId, { lastIntensity: percent });
    },
    [sendText, updateDevice]
  );

  const lovenseRotate = useCallback(
    (deviceId: string, percent: number) => {
      sendText(deviceId, lovense.rotate(toLovenseLevel(percent)));
    },
    [sendText]
  );

  const lovensePump = useCallback(
    (deviceId: string, level: number) => {
      sendText(deviceId, lovense.pump(level));
    },
    [sendText]
  );

  const clearLog = useCallback(() => setLog([]), []);

  return {
    devices,
    log,
    bluetoothAvailable,
    connect,
    disconnect,
    sendText,
    sendHex,
    setIntensity,
    setPatternIntensity,
    stopAll,
    setTxCharacteristic,
    setIntensityConfig,
    setInPattern,
    lovenseVibrate,
    lovenseRotate,
    lovensePump,
    clearLog,
  };
}

export type BleManager = ReturnType<typeof useBleManager>;
