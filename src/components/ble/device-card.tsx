'use client';

import { useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import { Slider } from '@/components/ui/slider';
import { Switch } from '@/components/ui/switch';
import {
  Battery,
  BluetoothConnected,
  BluetoothOff,
  Lightbulb,
  LightbulbOff,
  Power,
  RefreshCw,
  Wind,
} from 'lucide-react';
import type { BleManager, ManagedDevice } from '@/hooks/use-ble-manager';
import { lovense } from '@/lib/ble/lovense';

interface DeviceCardProps {
  device: ManagedDevice;
  manager: BleManager;
}

export function DeviceCard({ device, manager }: DeviceCardProps) {
  const [vibrate, setVibrate] = useState(0);
  const [rotate, setRotate] = useState(0);
  const [pump, setPump] = useState(0);

  const isLovense = device.protocol === 'lovense';
  const writableChars = device.characteristics.filter((c) => c.write || c.writeNoResp);

  return (
    <Card className={device.connected ? '' : 'opacity-60'}>
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2 text-base">
            {device.connected ? (
              <BluetoothConnected className="h-4 w-4 text-primary" />
            ) : (
              <BluetoothOff className="h-4 w-4 text-muted-foreground" />
            )}
            {device.name}
          </CardTitle>
          <div className="flex items-center gap-2">
            <Badge variant={isLovense ? 'default' : 'secondary'}>
              {isLovense ? 'Lovense' : 'Générique'}
            </Badge>
            {device.battery !== null && (
              <Badge variant="outline" className="gap-1">
                <Battery className="h-3 w-3" />
                {device.battery}%
              </Badge>
            )}
          </div>
        </div>
        <CardDescription className="flex items-center justify-between">
          <span>{device.connected ? 'Connecté' : 'Déconnecté'}</span>
          {device.connected && (
            <Button
              variant="ghost"
              size="sm"
              className="h-6 px-2 text-xs"
              onClick={() => manager.disconnect(device.id)}
            >
              Déconnecter
            </Button>
          )}
        </CardDescription>
      </CardHeader>
      {device.connected && (
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label>Vibration</Label>
              <span className="text-sm text-muted-foreground">{vibrate}%</span>
            </div>
            <Slider
              value={[vibrate]}
              min={0}
              max={100}
              step={5}
              onValueChange={([v]) => {
                setVibrate(v);
                if (isLovense) {
                  manager.lovenseVibrate(device.id, v);
                } else {
                  manager.setIntensity(device.id, v);
                }
              }}
            />
          </div>

          {isLovense && (
            <>
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label>Rotation</Label>
                  <span className="text-sm text-muted-foreground">{rotate}%</span>
                </div>
                <Slider
                  value={[rotate]}
                  min={0}
                  max={100}
                  step={5}
                  onValueChange={([v]) => {
                    setRotate(v);
                    manager.lovenseRotate(device.id, v);
                  }}
                />
              </div>
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label className="flex items-center gap-1">
                    <Wind className="h-3 w-3" /> Pompe
                  </Label>
                  <span className="text-sm text-muted-foreground">{pump}/4</span>
                </div>
                <Slider
                  value={[pump]}
                  min={0}
                  max={4}
                  step={1}
                  onValueChange={([v]) => {
                    setPump(v);
                    manager.lovensePump(device.id, v);
                  }}
                />
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => manager.sendText(device.id, lovense.rotateChangeDirection())}
                >
                  <RefreshCw className="mr-1 h-3 w-3" /> Sens rotation
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => manager.sendText(device.id, lovense.lightOn())}
                >
                  <Lightbulb className="mr-1 h-3 w-3" /> LED on
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => manager.sendText(device.id, lovense.lightOff())}
                >
                  <LightbulbOff className="mr-1 h-3 w-3" /> LED off
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => manager.sendText(device.id, lovense.battery())}
                >
                  <Battery className="mr-1 h-3 w-3" /> Batterie
                </Button>
                <Button
                  variant="destructive"
                  size="sm"
                  onClick={() => manager.sendText(device.id, lovense.powerOff())}
                >
                  <Power className="mr-1 h-3 w-3" /> Éteindre
                </Button>
              </div>
            </>
          )}

          <Separator />

          <div className="flex items-center justify-between">
            <Label htmlFor={`pattern-${device.id}`} className="text-sm">
              Suit les rythmes
            </Label>
            <Switch
              id={`pattern-${device.id}`}
              checked={device.inPattern}
              onCheckedChange={(checked) => manager.setInPattern(device.id, checked)}
            />
          </div>

          <div className="space-y-2">
            <Label className="text-sm">Characteristic d&apos;écriture (TX)</Label>
            <Select
              value={device.txUuid ?? undefined}
              onValueChange={(uuid) => manager.setTxCharacteristic(device.id, uuid)}
            >
              <SelectTrigger className="font-mono text-xs">
                <SelectValue placeholder="Choisir une characteristic" />
              </SelectTrigger>
              <SelectContent>
                {writableChars.map((c) => (
                  <SelectItem key={c.uuid} value={c.uuid} className="font-mono text-xs">
                    {c.uuid}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {!isLovense && (
            <div className="space-y-2 rounded-md border p-3">
              <Label className="text-sm font-medium">Commande d&apos;intensité</Label>
              <p className="text-xs text-muted-foreground">
                Template envoyé quand l&apos;intensité change. <code>{'{v}'}</code> est remplacé
                par la valeur (0 à max).
              </p>
              <div className="flex gap-2">
                <Select
                  value={device.intensityConfig.mode}
                  onValueChange={(mode) =>
                    manager.setIntensityConfig(device.id, {
                      ...device.intensityConfig,
                      mode: mode as 'text' | 'hex',
                    })
                  }
                >
                  <SelectTrigger className="w-24">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="hex">Hex</SelectItem>
                    <SelectItem value="text">Texte</SelectItem>
                  </SelectContent>
                </Select>
                <Input
                  className="flex-1 font-mono text-xs"
                  value={device.intensityConfig.template}
                  onChange={(e) =>
                    manager.setIntensityConfig(device.id, {
                      ...device.intensityConfig,
                      template: e.target.value,
                    })
                  }
                />
                <Input
                  className="w-20"
                  type="number"
                  min={1}
                  max={65535}
                  value={device.intensityConfig.max}
                  onChange={(e) =>
                    manager.setIntensityConfig(device.id, {
                      ...device.intensityConfig,
                      max: Number(e.target.value) || 255,
                    })
                  }
                />
              </div>
            </div>
          )}
        </CardContent>
      )}
    </Card>
  );
}
