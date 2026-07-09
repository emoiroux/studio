'use client';

import { useCallback, useRef, useState } from 'react';

/**
 * Connects to a standard BLE Heart Rate Profile device (service 0x180d,
 * measurement characteristic 0x2a37) — chest straps, sport watches in
 * broadcast mode (e.g. Fitbit Charge 6 "broadcast heart rate")…
 */

const HEART_RATE_SERVICE = 'heart_rate';

/** Per the HR profile: bit 0 of the flags byte selects 8- vs 16-bit BPM. */
function parseHeartRate(view: DataView): number {
  const flags = view.getUint8(0);
  return flags & 0x01 ? view.getUint16(1, true) : view.getUint8(1);
}

export function useHeartRate() {
  const [connected, setConnected] = useState(false);
  const [name, setName] = useState<string | null>(null);
  const [bpm, setBpm] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const deviceRef = useRef<BluetoothDevice | null>(null);
  const smoothRef = useRef<number | null>(null);

  const connect = useCallback(async () => {
    if (typeof navigator === 'undefined' || !navigator.bluetooth) {
      setError("Web Bluetooth n'est pas disponible dans ce navigateur.");
      return;
    }
    setError(null);
    let device: BluetoothDevice;
    try {
      device = await navigator.bluetooth.requestDevice({
        filters: [{ services: [HEART_RATE_SERVICE] }],
      });
    } catch {
      return; // chooser cancelled
    }
    try {
      const server = await device.gatt!.connect();
      const services = await server.getPrimaryServices();
      let measurement: BluetoothRemoteGATTCharacteristic | null = null;
      for (const service of services) {
        const chars = await service.getCharacteristics();
        measurement =
          chars.find((c) => c.uuid.startsWith('00002a37')) ?? measurement;
      }
      if (!measurement) {
        setError('Characteristic Heart Rate Measurement introuvable.');
        device.gatt?.disconnect();
        return;
      }
      await measurement.startNotifications();
      measurement.addEventListener('characteristicvaluechanged', (event) => {
        const value = (event.target as BluetoothRemoteGATTCharacteristic).value;
        if (!value) return;
        const raw = parseHeartRate(value);
        // Light exponential smoothing so the speed doesn't jitter.
        smoothRef.current =
          smoothRef.current === null ? raw : smoothRef.current * 0.7 + raw * 0.3;
        setBpm(Math.round(smoothRef.current));
      });
      device.addEventListener('gattserverdisconnected', () => {
        setConnected(false);
        setBpm(null);
        smoothRef.current = null;
      });
      deviceRef.current = device;
      setName(device.name ?? 'Capteur cardiaque');
      setConnected(true);
    } catch (err: unknown) {
      setError(`Connexion échouée : ${String(err)}`);
      device.gatt?.disconnect();
    }
  }, []);

  const disconnect = useCallback(() => {
    deviceRef.current?.gatt?.disconnect();
  }, []);

  return { connected, name, bpm, error, connect, disconnect };
}

export type HeartRateMonitor = ReturnType<typeof useHeartRate>;
