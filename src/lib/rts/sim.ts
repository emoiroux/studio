/**
 * Deterministic lockstep RTS simulation core.
 *
 * Every client runs this exact simulation and only exchanges player
 * *commands* — never unit state. That only works if every client computes
 * bit-identical results from the same command stream, so all game math here
 * is integer-only:
 *
 *  - positions are fixed-point (1 tile = FP = 256 units)
 *  - the RNG is a seeded integer hash (mulberry32)
 *  - square roots use integer Newton iteration
 *  - iteration order is always the units array order (insertion order)
 *
 * A 32-bit FNV-1a hash of the whole state (`hashState`) lets clients detect
 * desyncs: they report it to the relay every SYNC_INTERVAL ticks and the
 * relay compares.
 */

export const FP = 256; // fixed-point scale: 1 tile = 256 units
export const MAP_W = 40; // tiles
export const MAP_H = 24; // tiles
export const TICK_MS = 100; // 10 simulation ticks per second
export const SYNC_INTERVAL = 20; // ticks between state-hash reports

export const AGGRO_RANGE = 6 * FP; // idle units auto-attack enemies this close
export const GOLD_TRICKLE = 1; // gold per tick per player
export const START_GOLD = 120;

export type PlayerId = 0 | 1;
export type UnitKind = 'tc' | 'knight' | 'archer';

export interface UnitStats {
  hp: number;
  speed: number; // FP units per tick
  range: number; // attack range (FP), edge-to-edge
  dmg: number;
  rof: number; // ticks between attacks
  radius: number; // collision radius (FP)
}

export const STATS: Record<UnitKind, UnitStats> = {
  tc: { hp: 600, speed: 0, range: 0, dmg: 0, rof: 0, radius: 320 },
  knight: { hp: 100, speed: 26, range: 32, dmg: 12, rof: 10, radius: 72 },
  archer: { hp: 55, speed: 22, range: 4 * FP, dmg: 7, rof: 12, radius: 64 },
};

export const COST: Record<'knight' | 'archer', number> = {
  knight: 60,
  archer: 40,
};

export interface Unit {
  id: number;
  owner: PlayerId;
  kind: UnitKind;
  x: number; // fixed-point
  y: number; // fixed-point
  hp: number;
  cooldown: number;
  hasMove: boolean; // explicit move order in progress (suppresses combat)
  moveX: number;
  moveY: number;
  moveBest: number; // closest distance achieved toward the move target
  moveStall: number; // ticks without progress; cancels a blocked move
  targetId: number; // auto-acquired enemy, -1 = none
}

export interface GameState {
  tick: number;
  rng: number;
  gold: [number, number];
  nextId: number;
  units: Unit[];
  winner: -1 | PlayerId;
}

export type Command =
  | { t: 'move'; ids: number[]; x: number; y: number }
  | { t: 'spawn'; kind: 'knight' | 'archer' };

export interface StampedCommand {
  p: PlayerId;
  c: Command;
}

/** Integer square root (Newton's method); deterministic for n >= 0. */
export function isqrt(n: number): number {
  if (n <= 0) return 0;
  let x = n;
  let y = Math.floor((x + 1) / 2);
  while (y < x) {
    x = y;
    y = Math.floor((x + Math.floor(n / x)) / 2);
  }
  return x;
}

/** mulberry32 step — pure int32 ops, identical on every JS engine. */
function nextRand(s: GameState): number {
  s.rng = (s.rng + 0x6d2b79f5) | 0;
  let t = Math.imul(s.rng ^ (s.rng >>> 15), 1 | s.rng);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return (t ^ (t >>> 14)) >>> 0;
}

function clampToMap(u: Unit): void {
  const r = STATS[u.kind].radius;
  const maxX = MAP_W * FP - r;
  const maxY = MAP_H * FP - r;
  if (u.x < r) u.x = r;
  if (u.y < r) u.y = r;
  if (u.x > maxX) u.x = maxX;
  if (u.y > maxY) u.y = maxY;
}

function spawnUnit(
  s: GameState,
  owner: PlayerId,
  kind: UnitKind,
  x: number,
  y: number,
): Unit {
  const u: Unit = {
    id: s.nextId++,
    owner,
    kind,
    x,
    y,
    hp: STATS[kind].hp,
    cooldown: 0,
    hasMove: false,
    moveX: 0,
    moveY: 0,
    moveBest: 0,
    moveStall: 0,
    targetId: -1,
  };
  clampToMap(u);
  s.units.push(u);
  return u;
}

export function initGame(seed: number): GameState {
  const s: GameState = {
    tick: 0,
    rng: seed | 0,
    gold: [START_GOLD, START_GOLD],
    nextId: 1,
    units: [],
    winner: -1,
  };
  const midY = Math.floor(MAP_H / 2) * FP;
  const bases: Array<[PlayerId, number, number]> = [
    [0, 4 * FP, midY],
    [1, (MAP_W - 4) * FP, midY],
  ];
  for (const [owner, bx, by] of bases) {
    spawnUnit(s, owner, 'tc', bx, by);
    const dir = owner === 0 ? 1 : -1;
    for (let i = 0; i < 3; i++) {
      const jx = (nextRand(s) % FP) - FP / 2;
      const jy = (nextRand(s) % FP) - FP / 2;
      spawnUnit(s, owner, 'knight', bx + dir * 2 * FP + jx, by + (i - 1) * FP + jy);
    }
  }
  return s;
}

function findUnit(s: GameState, id: number): Unit | undefined {
  for (const u of s.units) if (u.id === id) return u;
  return undefined;
}

function applyCommand(s: GameState, sc: StampedCommand): void {
  const c = sc.c;
  if (c.t === 'move') {
    const x = Math.max(0, Math.min(MAP_W * FP, c.x | 0));
    const y = Math.max(0, Math.min(MAP_H * FP, c.y | 0));
    for (const id of c.ids) {
      const u = findUnit(s, id);
      // Only the owner may command a unit; buildings don't move.
      if (!u || u.owner !== sc.p || STATS[u.kind].speed === 0) continue;
      u.hasMove = true;
      u.moveX = x;
      u.moveY = y;
      u.moveBest = 0x7fffffff;
      u.moveStall = 0;
      u.targetId = -1;
    }
  } else if (c.t === 'spawn') {
    if (c.kind !== 'knight' && c.kind !== 'archer') return;
    if (s.gold[sc.p] < COST[c.kind]) return;
    const tc = s.units.find((u) => u.owner === sc.p && u.kind === 'tc');
    if (!tc) return;
    s.gold[sc.p] -= COST[c.kind];
    const dir = sc.p === 0 ? 1 : -1;
    const jy = (nextRand(s) % (2 * FP)) - FP;
    spawnUnit(s, sc.p, c.kind, tc.x + dir * 2 * FP, tc.y + jy);
  }
}

function stepToward(u: Unit, tx: number, ty: number, maxStep: number): number {
  const dx = tx - u.x;
  const dy = ty - u.y;
  const dist = isqrt(dx * dx + dy * dy);
  if (dist === 0) return 0;
  const step = Math.min(maxStep, dist);
  u.x += Math.floor((dx * step) / dist);
  u.y += Math.floor((dy * step) / dist);
  clampToMap(u);
  return dist - step;
}

/** Advance the simulation exactly one tick. Command order matters and must
 * be identical on every client — the relay defines it. */
export function applyTick(s: GameState, cmds: StampedCommand[]): void {
  if (s.winner !== -1) return;
  for (const sc of cmds) applyCommand(s, sc);

  // Target acquisition and combat/movement, in stable unit order.
  for (const u of s.units) {
    const st = STATS[u.kind];
    if (u.cooldown > 0) u.cooldown--;
    if (st.speed === 0) continue; // buildings

    if (u.hasMove) {
      const remaining = stepToward(u, u.moveX, u.moveY, st.speed);
      if (remaining <= 8) {
        u.hasMove = false;
      } else if (remaining + 4 < u.moveBest) {
        u.moveBest = remaining;
        u.moveStall = 0;
      } else if (++u.moveStall >= 10) {
        // Destination is blocked (e.g. inside a building) — give up so the
        // unit can resume auto-attacking instead of shoving forever.
        u.hasMove = false;
      }
      continue;
    }

    // Validate or acquire an auto-attack target (nearest enemy in aggro range,
    // ties broken by array order).
    let target = u.targetId !== -1 ? findUnit(s, u.targetId) : undefined;
    if (target && (target.hp <= 0 || target.owner === u.owner)) target = undefined;
    if (!target) {
      let bestD = -1;
      for (const e of s.units) {
        if (e.owner === u.owner || e.hp <= 0) continue;
        const dx = e.x - u.x;
        const dy = e.y - u.y;
        const d = isqrt(dx * dx + dy * dy);
        if (d <= AGGRO_RANGE + STATS[e.kind].radius && (bestD === -1 || d < bestD)) {
          bestD = d;
          target = e;
        }
      }
    }
    u.targetId = target ? target.id : -1;
    if (!target) continue;

    const dx = target.x - u.x;
    const dy = target.y - u.y;
    const dist = isqrt(dx * dx + dy * dy);
    const reach = st.range + st.radius + STATS[target.kind].radius;
    if (dist > reach) {
      stepToward(u, target.x, target.y, st.speed);
    } else if (u.cooldown === 0) {
      target.hp -= st.dmg;
      u.cooldown = st.rof;
    }
  }

  // Separation pass so units don't stack into one pixel. Deterministic pair
  // order (i < j in array order); buildings never move.
  const n = s.units.length;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const a = s.units[i];
      const b = s.units[j];
      const minD = STATS[a.kind].radius + STATS[b.kind].radius;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dist = isqrt(dx * dx + dy * dy);
      if (dist >= minD) continue;
      const overlap = minD - dist;
      let px: number;
      let py: number;
      if (dist === 0) {
        px = overlap; // exact overlap: push along +x, same on all clients
        py = 0;
      } else {
        px = Math.floor((dx * overlap) / dist);
        py = Math.floor((dy * overlap) / dist);
      }
      const aMoves = STATS[a.kind].speed !== 0;
      const bMoves = STATS[b.kind].speed !== 0;
      if (aMoves && bMoves) {
        a.x -= px >> 1;
        a.y -= py >> 1;
        b.x += px - (px >> 1);
        b.y += py - (py >> 1);
      } else if (aMoves) {
        a.x -= px;
        a.y -= py;
      } else if (bMoves) {
        b.x += px;
        b.y += py;
      }
      if (aMoves) clampToMap(a);
      if (bMoves) clampToMap(b);
    }
  }

  // Deaths and win condition.
  for (const u of s.units) {
    if (u.hp <= 0 && u.kind === 'tc') {
      s.winner = (1 - u.owner) as PlayerId;
    }
  }
  s.units = s.units.filter((u) => u.hp > 0);

  s.gold[0] += GOLD_TRICKLE;
  s.gold[1] += GOLD_TRICKLE;
  s.tick++;
}

/** FNV-1a over every gameplay-relevant integer. Two clients in sync produce
 * the same hash for the same tick. */
export function hashState(s: GameState): number {
  let h = 0x811c9dc5;
  const mix = (v: number) => {
    h ^= v & 0xff;
    h = Math.imul(h, 0x01000193);
    h ^= (v >>> 8) & 0xff;
    h = Math.imul(h, 0x01000193);
    h ^= (v >>> 16) & 0xff;
    h = Math.imul(h, 0x01000193);
    h ^= (v >>> 24) & 0xff;
    h = Math.imul(h, 0x01000193);
  };
  mix(s.tick);
  mix(s.rng);
  mix(s.gold[0]);
  mix(s.gold[1]);
  mix(s.nextId);
  mix(s.winner);
  for (const u of s.units) {
    mix(u.id);
    mix(u.owner);
    mix(u.kind === 'tc' ? 0 : u.kind === 'knight' ? 1 : 2);
    mix(u.x);
    mix(u.y);
    mix(u.hp);
    mix(u.cooldown);
    mix(u.hasMove ? 1 : 0);
    mix(u.moveX);
    mix(u.moveY);
    mix(u.moveBest);
    mix(u.moveStall);
    mix(u.targetId);
  }
  return h >>> 0;
}
