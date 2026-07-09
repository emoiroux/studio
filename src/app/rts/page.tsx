'use client';

/**
 * Minimal lockstep RTS prototype client.
 *
 * How to play: run the relay (`npm run rts:server`) and the dev server, then
 * open /rts?room=<name> in two browser windows. Left-drag to select units,
 * right-click to move (or to gather, when villagers are selected and you
 * click a gold mine or tree), V/K/A (or the buttons) to spawn units at your
 * Town Center. Destroy the enemy Town Center to win.
 *
 * The page only sends commands to the relay; the actual game runs in the
 * shared deterministic simulation (src/lib/rts/sim.ts) that both clients
 * execute in lockstep. Fog of war is client-side rendering only — in a
 * lockstep architecture every client necessarily has full state.
 */

import { useEffect, useRef, useState } from 'react';
import {
  applyTick,
  COST,
  FP,
  hashState,
  initGame,
  MAP_H,
  MAP_W,
  NODE_AMOUNT,
  NODE_RADIUS,
  STATS,
  SYNC_INTERVAL,
  TICK_MS,
  type Command,
  type GameState,
  type PlayerId,
  type SpawnableKind,
  type Unit,
} from '@/lib/rts/sim';
import type { ServerMessage } from '@/lib/rts/protocol';

const PX_PER_TILE = 24;
const CANVAS_W = MAP_W * PX_PER_TILE;
const CANVAS_H = MAP_H * PX_PER_TILE;
const PLAYER_COLORS = ['#3b82f6', '#ef4444'] as const;

const fpToPx = (v: number) => (v * PX_PER_TILE) / FP;
const pxToFp = (v: number) => Math.round((v * FP) / PX_PER_TILE);

interface Drag {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export default function RtsPage() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stateRef = useRef<GameState | null>(null);
  const prevPosRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const lastTickAtRef = useRef(0);
  const wsRef = useRef<WebSocket | null>(null);
  const myIdRef = useRef<PlayerId>(0);
  const selectionRef = useRef<Set<number>>(new Set());
  const dragRef = useRef<Drag | null>(null);
  // Fog of war, per tile: 0 = unexplored, 1 = explored, 2 = currently visible.
  const fogRef = useRef<Uint8Array>(new Uint8Array(MAP_W * MAP_H));
  const fogCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const [status, setStatus] = useState('Connecting to relay…');
  const [bank, setBank] = useState<[number, number]>([0, 0]);
  const [myId, setMyId] = useState<PlayerId | null>(null);
  const [winner, setWinner] = useState<-1 | PlayerId>(-1);
  const [room, setRoom] = useState('default');

  const sendCmd = (cmd: Command) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'cmd', cmd }));
    }
  };

  const spawn = (kind: SpawnableKind) => sendCmd({ t: 'spawn', kind });

  /** Recompute visibility from my units' line of sight, then bake the fog
   * overlay into an offscreen canvas (once per sim tick, not per frame). */
  const updateFog = (s: GameState) => {
    const fog = fogRef.current;
    for (let i = 0; i < fog.length; i++) if (fog[i] === 2) fog[i] = 1;
    for (const u of s.units) {
      if (u.owner !== myIdRef.current) continue;
      const los = STATS[u.kind].los;
      const cx = Math.floor(u.x / FP);
      const cy = Math.floor(u.y / FP);
      for (let ty = Math.max(0, cy - los); ty <= Math.min(MAP_H - 1, cy + los); ty++) {
        for (let tx = Math.max(0, cx - los); tx <= Math.min(MAP_W - 1, cx + los); tx++) {
          const dx = tx - cx;
          const dy = ty - cy;
          if (dx * dx + dy * dy <= los * los) fog[ty * MAP_W + tx] = 2;
        }
      }
    }
    let off = fogCanvasRef.current;
    if (!off) {
      off = document.createElement('canvas');
      off.width = CANVAS_W;
      off.height = CANVAS_H;
      fogCanvasRef.current = off;
    }
    const fctx = off.getContext('2d')!;
    fctx.clearRect(0, 0, CANVAS_W, CANVAS_H);
    for (let ty = 0; ty < MAP_H; ty++) {
      for (let tx = 0; tx < MAP_W; tx++) {
        const v = fog[ty * MAP_W + tx];
        if (v === 2) continue;
        fctx.fillStyle = v === 0 ? 'rgba(0,0,0,0.92)' : 'rgba(0,0,0,0.5)';
        fctx.fillRect(tx * PX_PER_TILE, ty * PX_PER_TILE, PX_PER_TILE, PX_PER_TILE);
      }
    }
  };

  const tileVisible = (x: number, y: number) => {
    const tx = Math.floor(x / FP);
    const ty = Math.floor(y / FP);
    return fogRef.current[ty * MAP_W + tx] === 2;
  };

  const tileExplored = (x: number, y: number) => {
    const tx = Math.floor(x / FP);
    const ty = Math.floor(y / FP);
    return fogRef.current[ty * MAP_W + tx] >= 1;
  };

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const roomName = params.get('room') || 'default';
    setRoom(roomName);

    const base =
      process.env.NEXT_PUBLIC_RTS_WS || `ws://${window.location.hostname}:9003`;
    const ws = new WebSocket(`${base}/?room=${encodeURIComponent(roomName)}`);
    wsRef.current = ws;

    ws.onopen = () => setStatus('Connected. Waiting for an opponent…');
    ws.onclose = () => setStatus((s) => (s.startsWith('DESYNC') ? s : 'Disconnected.'));
    ws.onerror = () =>
      setStatus('Could not reach the relay — is `npm run rts:server` running?');

    ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data) as ServerMessage;
      if (msg.type === 'welcome') {
        myIdRef.current = msg.playerId;
        setMyId(msg.playerId);
      } else if (msg.type === 'start') {
        stateRef.current = initGame(msg.seed);
        prevPosRef.current = new Map();
        fogRef.current = new Uint8Array(MAP_W * MAP_H);
        updateFog(stateRef.current);
        lastTickAtRef.current = performance.now();
        setStatus('Fight! Destroy the enemy Town Center.');
      } else if (msg.type === 'tick') {
        const s = stateRef.current;
        if (!s) return;
        const prev = new Map<number, { x: number; y: number }>();
        for (const u of s.units) prev.set(u.id, { x: u.x, y: u.y });
        prevPosRef.current = prev;
        applyTick(s, msg.cmds);
        updateFog(s);
        lastTickAtRef.current = performance.now();
        if (s.tick % SYNC_INTERVAL === 0) {
          ws.send(JSON.stringify({ type: 'hash', tick: s.tick, hash: hashState(s) }));
        }
        setBank([...s.res[myIdRef.current]]);
        if (s.winner !== -1) {
          setWinner(s.winner);
          setStatus(s.winner === myIdRef.current ? 'Victory!' : 'Defeat.');
        }
      } else if (msg.type === 'desync') {
        setStatus(`DESYNC detected at tick ${msg.tick} — simulations diverged.`);
      } else if (msg.type === 'peer-left') {
        setStatus((s) => (s === 'Victory!' || s === 'Defeat.' ? s : 'Opponent left.'));
      } else if (msg.type === 'room-full') {
        setStatus('Room is full (2 players max). Try /rts?room=another-name');
      }
    };

    return () => ws.close();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Render loop: interpolates unit positions between the last two sim ticks
  // so 10 ticks/s looks smooth at 60fps.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d')!;
    let raf = 0;

    const draw = () => {
      raf = requestAnimationFrame(draw);
      ctx.fillStyle = '#1a2e1a';
      ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
      ctx.strokeStyle = 'rgba(255,255,255,0.04)';
      ctx.lineWidth = 1;
      for (let i = 1; i < MAP_W; i++) {
        ctx.beginPath();
        ctx.moveTo(i * PX_PER_TILE, 0);
        ctx.lineTo(i * PX_PER_TILE, CANVAS_H);
        ctx.stroke();
      }
      for (let i = 1; i < MAP_H; i++) {
        ctx.beginPath();
        ctx.moveTo(0, i * PX_PER_TILE);
        ctx.lineTo(CANVAS_W, i * PX_PER_TILE);
        ctx.stroke();
      }

      const s = stateRef.current;
      if (s) {
        const alpha = Math.min(1, (performance.now() - lastTickAtRef.current) / TICK_MS);
        const sel = selectionRef.current;

        // Resource nodes (remembered once explored, like AoE).
        for (const nd of s.nodes) {
          if (!tileExplored(nd.x, nd.y)) continue;
          const x = fpToPx(nd.x);
          const y = fpToPx(nd.y);
          const r = fpToPx(NODE_RADIUS[nd.kind]);
          ctx.globalAlpha = 0.45 + 0.55 * (nd.amount / NODE_AMOUNT[nd.kind]);
          if (nd.kind === 'mine') {
            ctx.fillStyle = '#fbbf24';
            ctx.beginPath();
            ctx.moveTo(x, y - r);
            ctx.lineTo(x + r, y);
            ctx.lineTo(x, y + r);
            ctx.lineTo(x - r, y);
            ctx.closePath();
            ctx.fill();
          } else {
            ctx.fillStyle = '#15803d';
            ctx.beginPath();
            ctx.arc(x, y, r, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.globalAlpha = 1;
        }

        for (const u of s.units) {
          // Enemy units are hidden unless a friendly unit currently sees them.
          if (u.owner !== myIdRef.current && !tileVisible(u.x, u.y)) continue;
          const prev = prevPosRef.current.get(u.id) || u;
          const x = fpToPx(prev.x + (u.x - prev.x) * alpha);
          const y = fpToPx(prev.y + (u.y - prev.y) * alpha);
          const r = fpToPx(STATS[u.kind].radius);
          const color = PLAYER_COLORS[u.owner];

          if (sel.has(u.id)) {
            ctx.strokeStyle = '#ffffff';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(x, y, r + 3, 0, Math.PI * 2);
            ctx.stroke();
          }

          if (u.kind === 'tc') {
            ctx.fillStyle = color;
            ctx.fillRect(x - r, y - r, r * 2, r * 2);
            ctx.strokeStyle = 'rgba(0,0,0,0.4)';
            ctx.strokeRect(x - r, y - r, r * 2, r * 2);
          } else {
            ctx.fillStyle = color;
            ctx.beginPath();
            ctx.arc(x, y, r, 0, Math.PI * 2);
            ctx.fill();
            if (u.kind === 'archer') {
              ctx.fillStyle = 'rgba(255,255,255,0.85)';
              ctx.beginPath();
              ctx.arc(x, y, r * 0.4, 0, Math.PI * 2);
              ctx.fill();
            } else if (u.kind === 'villager') {
              // Carried resources shown as a dot in the resource's color.
              if (u.carry > 0) {
                ctx.fillStyle = u.carryRes === 0 ? '#fbbf24' : '#15803d';
                ctx.beginPath();
                ctx.arc(x + r * 0.7, y - r * 0.7, 3, 0, Math.PI * 2);
                ctx.fill();
              }
            }
          }

          const maxHp = STATS[u.kind].hp;
          if (u.hp < maxHp) {
            const w = Math.max(r * 2, 16);
            ctx.fillStyle = 'rgba(0,0,0,0.6)';
            ctx.fillRect(x - w / 2, y - r - 7, w, 4);
            ctx.fillStyle = '#4ade80';
            ctx.fillRect(x - w / 2, y - r - 7, (w * u.hp) / maxHp, 4);
          }
        }

        const fog = fogCanvasRef.current;
        if (fog) ctx.drawImage(fog, 0, 0);
      }

      const drag = dragRef.current;
      if (drag) {
        ctx.strokeStyle = 'rgba(255,255,255,0.8)';
        ctx.lineWidth = 1;
        ctx.strokeRect(
          Math.min(drag.x0, drag.x1),
          Math.min(drag.y0, drag.y1),
          Math.abs(drag.x1 - drag.x0),
          Math.abs(drag.y1 - drag.y0),
        );
      }
    };
    draw();
    return () => cancelAnimationFrame(raf);
  }, []);

  // Keyboard spawn shortcuts.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (k === 'v') spawn('villager');
      if (k === 'k') spawn('knight');
      if (k === 'a') spawn('archer');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const canvasPoint = (e: React.MouseEvent) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) * CANVAS_W) / rect.width,
      y: ((e.clientY - rect.top) * CANVAS_H) / rect.height,
    };
  };

  const onMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    const p = canvasPoint(e);
    dragRef.current = { x0: p.x, y0: p.y, x1: p.x, y1: p.y };
  };

  const onMouseMove = (e: React.MouseEvent) => {
    if (!dragRef.current) return;
    const p = canvasPoint(e);
    dragRef.current.x1 = p.x;
    dragRef.current.y1 = p.y;
  };

  const onMouseUp = (e: React.MouseEvent) => {
    if (e.button !== 0 || !dragRef.current) return;
    const drag = dragRef.current;
    dragRef.current = null;
    const s = stateRef.current;
    if (!s) return;

    const x0 = Math.min(drag.x0, drag.x1);
    const x1 = Math.max(drag.x0, drag.x1);
    const y0 = Math.min(drag.y0, drag.y1);
    const y1 = Math.max(drag.y0, drag.y1);
    const isClick = x1 - x0 < 5 && y1 - y0 < 5;
    const mine = (u: Unit) => u.owner === myIdRef.current && STATS[u.kind].speed > 0;

    const next = new Set<number>();
    if (isClick) {
      let best: Unit | null = null;
      let bestD = Infinity;
      for (const u of s.units) {
        if (!mine(u)) continue;
        const d = Math.hypot(fpToPx(u.x) - drag.x0, fpToPx(u.y) - drag.y0);
        if (d < fpToPx(STATS[u.kind].radius) + 6 && d < bestD) {
          bestD = d;
          best = u;
        }
      }
      if (best) next.add(best.id);
    } else {
      for (const u of s.units) {
        if (!mine(u)) continue;
        const x = fpToPx(u.x);
        const y = fpToPx(u.y);
        if (x >= x0 && x <= x1 && y >= y0 && y <= y1) next.add(u.id);
      }
    }
    selectionRef.current = next;
  };

  const onContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    const s = stateRef.current;
    const sel = selectionRef.current;
    if (!s || sel.size === 0) return;
    const p = canvasPoint(e);
    const fx = pxToFp(p.x);
    const fy = pxToFp(p.y);

    // Clicked on an explored resource node? Villagers gather, others move.
    let nodeId = -1;
    for (const nd of s.nodes) {
      if (!tileExplored(nd.x, nd.y)) continue;
      const r = fpToPx(NODE_RADIUS[nd.kind]) + 4;
      if (Math.hypot(fpToPx(nd.x) - p.x, fpToPx(nd.y) - p.y) <= r) {
        nodeId = nd.id;
        break;
      }
    }

    const villagers: number[] = [];
    const others: number[] = [];
    for (const u of s.units) {
      if (!sel.has(u.id)) continue;
      (u.kind === 'villager' ? villagers : others).push(u.id);
    }
    if (nodeId !== -1 && villagers.length > 0) {
      sendCmd({ t: 'gather', ids: villagers, nodeId });
      if (others.length > 0) sendCmd({ t: 'move', ids: others, x: fx, y: fy });
    } else {
      sendCmd({ t: 'move', ids: [...villagers, ...others], x: fx, y: fy });
    }
  };

  return (
    <main className="min-h-screen bg-zinc-950 text-zinc-100 flex flex-col items-center gap-3 p-4">
      <h1 className="text-xl font-semibold">
        Lockstep RTS prototype{' '}
        <span className="text-zinc-400 text-sm font-normal">room: {room}</span>
      </h1>

      <div className="flex flex-wrap items-center justify-center gap-4 text-sm">
        {myId !== null && (
          <span className="flex items-center gap-1.5">
            You are
            <span
              className="inline-block w-3 h-3 rounded-full"
              style={{ backgroundColor: PLAYER_COLORS[myId] }}
            />
            player {myId + 1}
          </span>
        )}
        <span className="text-amber-400 font-mono">gold: {bank[0]}</span>
        <span className="text-green-500 font-mono">wood: {bank[1]}</span>
        <button
          className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40"
          disabled={bank[0] < COST.villager[0] || winner !== -1}
          onClick={() => spawn('villager')}
        >
          Villager [V] — {COST.villager[0]}g
        </button>
        <button
          className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40"
          disabled={bank[0] < COST.knight[0] || winner !== -1}
          onClick={() => spawn('knight')}
        >
          Knight [K] — {COST.knight[0]}g
        </button>
        <button
          className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40"
          disabled={bank[1] < COST.archer[1] || winner !== -1}
          onClick={() => spawn('archer')}
        >
          Archer [A] — {COST.archer[1]}w
        </button>
      </div>

      <p className="text-sm text-zinc-300">{status}</p>

      <canvas
        ref={canvasRef}
        width={CANVAS_W}
        height={CANVAS_H}
        className="max-w-full border border-zinc-700 rounded cursor-crosshair"
        onMouseDown={onMouseDown}
        onMouseMove={onMouseMove}
        onMouseUp={onMouseUp}
        onContextMenu={onContextMenu}
      />

      <p className="text-xs text-zinc-500 max-w-2xl text-center">
        Left-drag to select units, right-click to move. Right-click a gold mine
        (yellow diamond) or tree (green circle) with villagers selected to
        gather — they carry loads back to your Town Center. Knights cost gold,
        archers cost wood. Units auto-attack nearby enemies; fog of war hides
        what your units can&apos;t see. Destroy the enemy Town Center to win.
        Open this page in a second window with the same ?room= to play against
        yourself.
      </p>
    </main>
  );
}
