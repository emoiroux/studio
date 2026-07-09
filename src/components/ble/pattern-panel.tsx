'use client';

import { useEffect, useMemo, useState } from 'react';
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
import { Separator } from '@/components/ui/separator';
import { Slider } from '@/components/ui/slider';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';
import {
  Activity,
  Copy,
  Play,
  Plus,
  Repeat,
  Square,
  Trash2,
} from 'lucide-react';
import {
  loadCustomPatterns,
  newPatternId,
  patternDurationMs,
  PRESET_PATTERNS,
  saveCustomPatterns,
  type Pattern,
  type PatternStep,
} from '@/lib/ble/patterns';
import type { PatternPlayer } from '@/hooks/use-pattern-player';

interface PatternPanelProps {
  player: PatternPlayer;
  /** Number of connected devices following the pattern. */
  targetCount: number;
}

function PatternPreview({
  pattern,
  activeStep,
}: {
  pattern: Pattern;
  activeStep: number | null;
}) {
  const total = patternDurationMs(pattern) || 1;
  return (
    <div className="flex h-16 w-full items-end gap-px overflow-hidden rounded-md border bg-muted/30 p-1">
      {pattern.steps.map((step, i) => (
        <div
          key={i}
          className={cn(
            'rounded-sm transition-colors',
            i === activeStep ? 'bg-primary' : 'bg-primary/40'
          )}
          style={{
            height: `${Math.max(4, step.intensity)}%`,
            width: `${(step.ms / total) * 100}%`,
            minWidth: 3,
          }}
          title={`${step.intensity}% · ${step.ms} ms`}
        />
      ))}
    </div>
  );
}

export function PatternPanel({ player, targetCount }: PatternPanelProps) {
  const [customPatterns, setCustomPatterns] = useState<Pattern[]>([]);
  const [selectedId, setSelectedId] = useState<string>(PRESET_PATTERNS[0].id);

  useEffect(() => {
    setCustomPatterns(loadCustomPatterns());
  }, []);

  const allPatterns = useMemo(
    () => [...PRESET_PATTERNS, ...customPatterns],
    [customPatterns]
  );
  const selected = allPatterns.find((p) => p.id === selectedId) ?? PRESET_PATTERNS[0];
  const isCustom = !selected.preset;
  const isPlayingSelected = player.state.playing && player.state.pattern?.id === selected.id;

  const persist = (patterns: Pattern[]) => {
    setCustomPatterns(patterns);
    saveCustomPatterns(patterns);
  };

  const updateSelected = (patch: Partial<Pattern>) => {
    persist(
      customPatterns.map((p) => (p.id === selected.id ? { ...p, ...patch } : p))
    );
  };

  const updateStep = (index: number, patch: Partial<PatternStep>) => {
    updateSelected({
      steps: selected.steps.map((s, i) => (i === index ? { ...s, ...patch } : s)),
    });
  };

  const duplicateSelected = () => {
    const copy: Pattern = {
      id: newPatternId(),
      name: `${selected.name} (copie)`,
      steps: selected.steps.map((s) => ({ ...s })),
    };
    persist([...customPatterns, copy]);
    setSelectedId(copy.id);
  };

  const createPattern = () => {
    const pattern: Pattern = {
      id: newPatternId(),
      name: `Rythme ${customPatterns.length + 1}`,
      steps: [
        { intensity: 50, ms: 300 },
        { intensity: 0, ms: 300 },
      ],
    };
    persist([...customPatterns, pattern]);
    setSelectedId(pattern.id);
  };

  const deleteSelected = () => {
    if (isPlayingSelected) player.stop();
    persist(customPatterns.filter((p) => p.id !== selected.id));
    setSelectedId(PRESET_PATTERNS[0].id);
  };

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-base">
          <Activity className="h-4 w-4" /> Rythmes
        </CardTitle>
        <CardDescription>
          {targetCount > 0
            ? `Le rythme est envoyé à ${targetCount} device${targetCount > 1 ? 's' : ''}.`
            : 'Connecte un device pour jouer un rythme.'}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap gap-2">
          {allPatterns.map((p) => (
            <Button
              key={p.id}
              variant={p.id === selectedId ? 'default' : 'outline'}
              size="sm"
              onClick={() => setSelectedId(p.id)}
            >
              {p.name}
              {p.preset && (
                <Badge variant="secondary" className="ml-2 px-1 text-[10px]">
                  preset
                </Badge>
              )}
            </Button>
          ))}
          <Button variant="secondary" size="sm" onClick={createPattern}>
            <Plus className="mr-1 h-3 w-3" /> Nouveau
          </Button>
        </div>

        <PatternPreview
          pattern={selected}
          activeStep={isPlayingSelected ? player.state.stepIndex : null}
        />

        <div className="flex flex-wrap items-center gap-3">
          {isPlayingSelected ? (
            <Button variant="destructive" onClick={player.stop}>
              <Square className="mr-1 h-4 w-4" /> Stop
            </Button>
          ) : (
            <Button onClick={() => player.play(selected)} disabled={targetCount === 0}>
              <Play className="mr-1 h-4 w-4" /> Jouer
            </Button>
          )}
          <div className="flex items-center gap-2">
            <Repeat className="h-4 w-4 text-muted-foreground" />
            <Switch checked={player.state.loop} onCheckedChange={player.setLoop} />
            <span className="text-sm text-muted-foreground">Boucle</span>
          </div>
          <div className="flex min-w-40 flex-1 items-center gap-2">
            <span className="text-sm text-muted-foreground" title="×0.05 = 20 fois plus lent">
              Vitesse
            </span>
            <Slider
              value={[player.state.speed]}
              min={0.05}
              max={4}
              step={0.05}
              onValueChange={([v]) => player.setSpeed(v)}
            />
            <span className="w-12 text-sm text-muted-foreground">
              ×{Number(player.state.speed.toFixed(2))}
            </span>
          </div>
        </div>

        <Separator />

        <div className="flex items-center justify-between gap-2">
          {isCustom ? (
            <Input
              className="max-w-56"
              value={selected.name}
              onChange={(e) => updateSelected({ name: e.target.value })}
            />
          ) : (
            <p className="text-sm text-muted-foreground">
              Les presets ne sont pas modifiables — duplique-les pour créer une variante.
            </p>
          )}
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={duplicateSelected}>
              <Copy className="mr-1 h-3 w-3" /> Dupliquer
            </Button>
            {isCustom && (
              <Button variant="destructive" size="sm" onClick={deleteSelected}>
                <Trash2 className="mr-1 h-3 w-3" /> Supprimer
              </Button>
            )}
          </div>
        </div>

        {isCustom && (
          <div className="space-y-2">
            <Label className="text-sm font-medium">
              Pas du rythme ({selected.steps.length})
            </Label>
            <div className="space-y-2">
              {selected.steps.map((step, i) => (
                <div key={i} className="flex items-center gap-3 rounded-md border p-2">
                  <span className="w-6 text-center text-xs text-muted-foreground">
                    {i + 1}
                  </span>
                  <div className="flex flex-1 items-center gap-2">
                    <Slider
                      value={[step.intensity]}
                      min={0}
                      max={100}
                      step={5}
                      onValueChange={([v]) => updateStep(i, { intensity: v })}
                    />
                    <span className="w-10 text-right text-xs text-muted-foreground">
                      {step.intensity}%
                    </span>
                  </div>
                  <div className="flex items-center gap-1">
                    <Input
                      className="h-8 w-20 text-xs"
                      type="number"
                      min={50}
                      max={60000}
                      step={50}
                      value={step.ms}
                      onChange={(e) =>
                        updateStep(i, { ms: Math.max(20, Number(e.target.value) || 20) })
                      }
                    />
                    <span className="text-xs text-muted-foreground">ms</span>
                  </div>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8"
                    disabled={selected.steps.length <= 1}
                    onClick={() =>
                      updateSelected({ steps: selected.steps.filter((_, j) => j !== i) })
                    }
                  >
                    <Trash2 className="h-3 w-3" />
                  </Button>
                </div>
              ))}
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                updateSelected({ steps: [...selected.steps, { intensity: 50, ms: 300 }] })
              }
            >
              <Plus className="mr-1 h-3 w-3" /> Ajouter un pas
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
