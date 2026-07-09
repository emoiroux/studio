'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  ArrowLeft,
  Bluetooth,
  BluetoothSearching,
  CircleAlert,
  OctagonX,
} from 'lucide-react';
import { CommandConsole } from '@/components/ble/command-console';
import { DeviceCard } from '@/components/ble/device-card';
import { HeartRatePanel } from '@/components/ble/heart-rate-panel';
import { PatternPanel } from '@/components/ble/pattern-panel';
import { useBleManager } from '@/hooks/use-ble-manager';
import { useHeartRate } from '@/hooks/use-heart-rate';
import { usePatternPlayer } from '@/hooks/use-pattern-player';

export default function BleControlPage() {
  const manager = useBleManager();
  const player = usePatternPlayer(manager.setPatternIntensity);
  const heartRate = useHeartRate();
  const [customService, setCustomService] = useState('');
  const [connecting, setConnecting] = useState(false);

  const patternTargets = manager.devices.filter((d) => d.connected && d.inPattern).length;

  const handleConnect = async () => {
    setConnecting(true);
    try {
      await manager.connect(customService || undefined);
    } finally {
      setConnecting(false);
    }
  };

  const emergencyStop = () => {
    player.stop();
    manager.stopAll();
  };

  return (
    <div className="min-h-screen bg-background">
      <header className="border-b">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-4">
          <div className="flex items-center gap-3">
            <Link href="/" className="text-muted-foreground hover:text-foreground">
              <ArrowLeft className="h-5 w-5" />
            </Link>
            <Bluetooth className="h-6 w-6 text-primary" />
            <div>
              <h1 className="text-lg font-semibold leading-tight">Contrôle BLE</h1>
              <p className="text-xs text-muted-foreground">
                Devices Bluetooth, commandes spéciales &amp; rythmes custom
              </p>
            </div>
          </div>
          <Button variant="destructive" onClick={emergencyStop}>
            <OctagonX className="mr-1 h-4 w-4" /> Tout arrêter
          </Button>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-4 px-4 py-6">
        {manager.bluetoothAvailable === false && (
          <Alert variant="destructive">
            <CircleAlert className="h-4 w-4" />
            <AlertTitle>Web Bluetooth indisponible</AlertTitle>
            <AlertDescription>
              Ce navigateur ne supporte pas l&apos;API Web Bluetooth. Utilise Chrome ou Edge
              (desktop ou Android) sur une page servie en HTTPS ou localhost.
            </AlertDescription>
          </Alert>
        )}

        <div className="grid gap-4 lg:grid-cols-2">
          <div className="space-y-4">
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="flex items-center gap-2 text-base">
                  <BluetoothSearching className="h-4 w-4" /> Connexion
                </CardTitle>
                <CardDescription>
                  Les devices Lovense sont détectés automatiquement. Pour un autre device,
                  indique si besoin l&apos;UUID de son service GATT.
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-2 sm:flex-row">
                <Input
                  className="font-mono text-xs"
                  placeholder="UUID service personnalisé (optionnel)"
                  value={customService}
                  onChange={(e) => setCustomService(e.target.value)}
                />
                <Button
                  onClick={handleConnect}
                  disabled={connecting || manager.bluetoothAvailable === false}
                  className="shrink-0"
                >
                  <Bluetooth className="mr-1 h-4 w-4" />
                  {connecting ? 'Recherche…' : 'Ajouter un device'}
                </Button>
              </CardContent>
            </Card>

            {manager.devices.map((device) => (
              <DeviceCard key={device.id} device={device} manager={manager} />
            ))}

            <CommandConsole manager={manager} />
          </div>

          <div className="space-y-4">
            <PatternPanel player={player} targetCount={patternTargets} />
            <HeartRatePanel monitor={heartRate} player={player} />
          </div>
        </div>
      </main>
    </div>
  );
}
