'use client';

import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { ScrollArea } from '@/components/ui/scroll-area';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Send, Terminal, Trash2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { BleManager } from '@/hooks/use-ble-manager';
import { lovense } from '@/lib/ble/lovense';

const DIR_STYLES: Record<string, string> = {
  tx: 'text-blue-600 dark:text-blue-400',
  rx: 'text-green-600 dark:text-green-400',
  info: 'text-muted-foreground',
  err: 'text-destructive',
};

const DIR_LABELS: Record<string, string> = {
  tx: '→',
  rx: '←',
  info: 'ℹ',
  err: '✕',
};

const QUICK_COMMANDS = [
  { label: 'DeviceType;', command: lovense.deviceType() },
  { label: 'Battery;', command: lovense.battery() },
  { label: 'Status:1;', command: 'Status:1;' },
  { label: 'Stop', command: lovense.vibrate(0) },
];

interface CommandConsoleProps {
  manager: BleManager;
}

export function CommandConsole({ manager }: CommandConsoleProps) {
  const [mode, setMode] = useState<'text' | 'hex'>('text');
  const [input, setInput] = useState('');
  const [target, setTarget] = useState<string>('all');
  const [error, setError] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  const connected = manager.devices.filter((d) => d.connected);

  useEffect(() => {
    // Keep the log scrolled to the latest entry.
    const viewport = scrollRef.current?.querySelector('[data-radix-scroll-area-viewport]');
    if (viewport) viewport.scrollTop = viewport.scrollHeight;
  }, [manager.log]);

  const send = (payload?: string, forcedMode?: 'text' | 'hex') => {
    const value = payload ?? input;
    if (!value.trim()) return;
    const effectiveMode = forcedMode ?? mode;
    const targets = target === 'all' ? connected.map((d) => d.id) : [target];
    if (targets.length === 0) {
      setError('Aucun device connecté.');
      return;
    }
    for (const id of targets) {
      if (effectiveMode === 'text') {
        manager.sendText(id, value);
      } else if (!manager.sendHex(id, value)) {
        setError('Hex invalide. Exemple : "aa 04 ff" ou "0xAA04FF".');
        return;
      }
    }
    setError(null);
    if (!payload) setInput('');
  };

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-base">
          <Terminal className="h-4 w-4" /> Console de commandes
        </CardTitle>
        <CardDescription>
          Envoie des commandes brutes (texte ou hex) sur la characteristic TX du device.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <ScrollArea ref={scrollRef} className="h-48 rounded-md border bg-muted/30 p-2">
          {manager.log.length === 0 ? (
            <p className="p-2 text-sm text-muted-foreground">
              Aucun échange pour l&apos;instant. Connecte un device pour commencer.
            </p>
          ) : (
            <div className="space-y-0.5 font-mono text-xs">
              {manager.log.map((entry) => (
                <div key={entry.id} className={cn('flex gap-2', DIR_STYLES[entry.dir])}>
                  <span className="shrink-0 text-muted-foreground">{entry.time}</span>
                  <span className="shrink-0">{DIR_LABELS[entry.dir]}</span>
                  <span className="shrink-0 max-w-24 truncate">{entry.device}</span>
                  <span className="break-all">{entry.text}</span>
                </div>
              ))}
            </div>
          )}
        </ScrollArea>

        <div className="flex flex-wrap items-center gap-2">
          <Tabs value={mode} onValueChange={(v) => setMode(v as 'text' | 'hex')}>
            <TabsList className="h-9">
              <TabsTrigger value="text">Texte</TabsTrigger>
              <TabsTrigger value="hex">Hex</TabsTrigger>
            </TabsList>
          </Tabs>
          <Select value={target} onValueChange={setTarget}>
            <SelectTrigger className="w-40">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Tous les devices</SelectItem>
              {connected.map((d) => (
                <SelectItem key={d.id} value={d.id}>
                  {d.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button
            variant="ghost"
            size="icon"
            className="ml-auto h-9 w-9"
            onClick={manager.clearLog}
            title="Vider le journal"
          >
            <Trash2 className="h-4 w-4" />
          </Button>
        </div>

        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            send();
          }}
        >
          <Input
            className="font-mono"
            placeholder={mode === 'text' ? 'Vibrate:10;' : 'aa 04 ff 00'}
            value={input}
            onChange={(e) => setInput(e.target.value)}
          />
          <Button type="submit" disabled={connected.length === 0}>
            <Send className="mr-1 h-4 w-4" /> Envoyer
          </Button>
        </form>
        {error && <p className="text-xs text-destructive">{error}</p>}

        <div className="flex flex-wrap gap-2">
          {QUICK_COMMANDS.map((qc) => (
            <Button
              key={qc.label}
              variant="secondary"
              size="sm"
              disabled={connected.length === 0}
              onClick={() => send(qc.command, 'text')}
            >
              {qc.label}
            </Button>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}
