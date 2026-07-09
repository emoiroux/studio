'use client';

import { useEffect, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Slider } from '@/components/ui/slider';
import { Switch } from '@/components/ui/switch';
import { Heart, HeartPulse } from 'lucide-react';
import type { HeartRateMonitor } from '@/hooks/use-heart-rate';
import type { PatternPlayer } from '@/hooks/use-pattern-player';

interface HeartRatePanelProps {
  monitor: HeartRateMonitor;
  player: PatternPlayer;
}

const SPEED_MIN = 0.05;
const SPEED_MAX = 4;

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

export function HeartRatePanel({ monitor, player }: HeartRatePanelProps) {
  const [enabled, setEnabled] = useState(false);
  // BPM range mapped onto the speed range.
  const [bpmRange, setBpmRange] = useState<[number, number]>([60, 140]);
  // Speed applied at the low end of the BPM range and at the high end.
  const [speedAtLow, setSpeedAtLow] = useState(2);
  const [speedAtHigh, setSpeedAtHigh] = useState(0.25);

  const { bpm } = monitor;
  const { setSpeed } = player;

  useEffect(() => {
    if (!enabled || bpm === null) return;
    const [low, high] = bpmRange;
    const t = clamp01((bpm - low) / Math.max(1, high - low));
    const speed = speedAtLow + t * (speedAtHigh - speedAtLow);
    setSpeed(Math.round(speed * 100) / 100);
  }, [enabled, bpm, bpmRange, speedAtLow, speedAtHigh, setSpeed]);

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <HeartPulse className="h-4 w-4 text-red-500" /> Mode cardio
          </CardTitle>
          {monitor.connected && bpm !== null && (
            <Badge variant="outline" className="gap-1 text-base">
              <Heart className="h-4 w-4 animate-pulse text-red-500" />
              {bpm} bpm
            </Badge>
          )}
        </div>
        <CardDescription>
          Un capteur cardiaque BLE (Fitbit Charge 6 en mode « diffusion », ceinture
          Polar/Garmin…) pilote la vitesse du rythme en direct.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {monitor.connected ? (
          <div className="flex items-center justify-between">
            <span className="text-sm text-muted-foreground">{monitor.name}</span>
            <Button variant="ghost" size="sm" onClick={monitor.disconnect}>
              Déconnecter
            </Button>
          </div>
        ) : (
          <Button variant="outline" className="w-full" onClick={monitor.connect}>
            <HeartPulse className="mr-1 h-4 w-4" /> Connecter un capteur cardiaque
          </Button>
        )}
        {monitor.error && <p className="text-xs text-destructive">{monitor.error}</p>}

        <div className="flex items-center justify-between">
          <Label htmlFor="hr-drive" className="text-sm">
            Le cœur pilote la vitesse
          </Label>
          <Switch
            id="hr-drive"
            checked={enabled}
            onCheckedChange={setEnabled}
            disabled={!monitor.connected}
          />
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <Label className="text-sm">Plage cardiaque</Label>
            <span className="text-sm text-muted-foreground">
              {bpmRange[0]}–{bpmRange[1]} bpm
            </span>
          </div>
          <Slider
            value={bpmRange}
            min={40}
            max={200}
            step={5}
            onValueChange={(v) => setBpmRange([v[0], v[1]] as [number, number])}
          />
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <Label className="text-sm">Vitesse à {bpmRange[0]} bpm (repos)</Label>
            <span className="text-sm text-muted-foreground">×{speedAtLow}</span>
          </div>
          <Slider
            value={[speedAtLow]}
            min={SPEED_MIN}
            max={SPEED_MAX}
            step={0.05}
            onValueChange={([v]) => setSpeedAtLow(v)}
          />
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <Label className="text-sm">Vitesse à {bpmRange[1]} bpm (effort)</Label>
            <span className="text-sm text-muted-foreground">×{speedAtHigh}</span>
          </div>
          <Slider
            value={[speedAtHigh]}
            min={SPEED_MIN}
            max={SPEED_MAX}
            step={0.05}
            onValueChange={([v]) => setSpeedAtHigh(v)}
          />
        </div>

        <p className="text-xs text-muted-foreground">
          Par défaut le mouvement ralentit quand ton cœur s&apos;accélère (×{speedAtLow} →{' '}
          ×{speedAtHigh}). Inverse les deux vitesses pour l&apos;effet contraire.
        </p>
      </CardContent>
    </Card>
  );
}
