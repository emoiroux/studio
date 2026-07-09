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
 *  - iteration order is always the units/nodes array order (insertion order)
 *
 * A 32-bit FNV-1a hash of the whole state (`hashState`) lets clients detect
 * desyncs: they report it to the relay every SYNC_INTERVAL ticks and the
 * relay compares.
 *
 * Economy: villagers gather gold from mines and wood from trees, carry it
 * back to their Town Center, and deposit. Knights cost gold, archers cost
 * wood. Destroy the enemy Town Center to win.
 */

export const FP = 256; // fixed-point scale: 1 tile = 256 units
export const MAP_W = 40; // tiles
export const MAP_H = 24; // tiles
export const TICK_MS = 100; // 10 simulation ticks per second
export const SYNC_INTERVAL = 20; // ticks between state-hash reports

export const AGGRO_RANGE = 6 * FP; // idle soldiers auto-attack enemies this close
export const GOLD_TRICKLE_EVERY = 10; // safety-net income: 1 gold per N ticks
export const START_GOLD = 150;
export const START_WOOD = 100;

export const CARRY_CAP = 10; // resources a villager carries per trip
export const GATHER_ROF = 2; // ticks per resource gathered
export const GATHER_REACH = 40; // extra reach (FP) beyond radii for gathering
export const RETARGET_RANGE = 6 * FP; // auto-switch to a nearby node on depletion

export type PlayerId = 0 | 1;
export type UnitKind = 'tc' | 'knight' | 'archer' | 'villager';
export type NodeKind = 'mine' | 'tree';
export type ResKind = 0 | 1; // 0 = gold, 1 = wood

export const NODE_RES: Record<NodeKind, ResKind> = { mine: 0, tree: 1 };
export const NODE_RADIUS: Record<NodeKind, number> = { mine: 96, tree: 64 };
export const NODE_AMOUNT: Record<NodeKind, number> = { mine: 400, tree: 80 };

export interface UnitStats {
  hp: number;
  speed: number; // FP units per tick
  range: number; // attack range (FP), edge-to-edge
  dmg: number;
  rof: number; // ticks between attacks
  radius: number; // collision radius (FP)
  los: number; // line of sight (tiles) — used by client fog of war
}

export const STATS: Record<UnitKind, UnitStats> = {
  tc: { hp: 600, speed: 0, range: 0, dmg: 0, rof: 0, radius: 320, los: 8 },
  knight: { hp: 100, speed: 26, range: 32, dmg: 12, rof: 10, radius: 72, los: 5 },
  archer: { hp: 55, speed: 22, range: 4 * FP, dmg: 7, rof: 12, radius: 64, los: 6 },
  villager: { hp: 35, speed: 24, range: 0, dmg: 0, rof: 0, radius: 60, los: 4 },
};

export type SpawnableKind = 'knight' | 'archer' | 'villager';

/** [gold, wood] */
export const COST: Record<SpawnableKind, [number, number]> = {
  villager: [30, 0],
  knight: [60, 0],
  archer: [0, 40],
};

export interface Unit {
  id: number;
  owner: PlayerId;
  kind: UnitKind;
  x: number; // fixed-point
  y: number; // fixed-point
  hp: number;
  cooldown: number;
  hasMove: boolean; // explicit move order in progress (suppresses combat/gather)
  moveX: number;
  moveY: number;
  moveBest: number; // closest distance achieved toward the move target
  moveStall: number; // ticks without progress; cancels a blocked move
  targetId: number; // auto-acquired enemy, -1 = none
  gatherId: number; // resource node being worked, -1 = none (villagers)
  carry: number; // resources carried
  carryRes: ResKind; // what's being carried
}

export interface ResourceNode {
  id: number;
  kind: NodeKind;
  x: number; // fixed-point
  y: number; // fixed-point
  amount: number;
}

export interface GameState {
  tick: number;
  rng: number;
  /** res[player] = [gold, wood] */
  res: [[number, number], [number, number]];
  nextId: number;
  units: Unit[];
  nodes: ResourceNode[];
  winner: -1 | PlayerId;
}

export type Command =
  | { t: 'move'; ids: number[]; x: number; y: number }
  | { t: 'gather'; ids: number[]; nodeId: number }
  | { t: 'spawn'; kind: SpawnableKind };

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

function dist(ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  return isqrt(dx * dx + dy * dy);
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
    gatherId: -1,
    carry: 0,
    carryRes: 0,
  };
  clampToMap(u);
  s.units.push(u);
  return u;
}

function addNode(s: GameState, kind: NodeKind, tx: number, ty: number): void {
  s.nodes.push({
    id: s.nextId++,
    kind,
    x: Math.round(tx * FP),
    y: Math.round(ty * FP),
    amount: NODE_AMOUNT[kind],
  });
}

/** Map layout is mirrored left/right so both players get equal resources. */
function addMirrored(s: GameState, kind: NodeKind, tx: number, ty: number): void {
  addNode(s, kind, tx, ty);
  addNode(s, kind, MAP_W - tx, ty);
}

export function initGame(seed: number): GameState {
  const s: GameState = {
    tick: 0,
    rng: seed | 0,
    res: [
      [START_GOLD, START_WOOD],
      [START_GOLD, START_WOOD],
    ],
    nextId: 1,
    units: [],
    nodes: [],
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
      spawnUnit(s, owner, 'villager', bx + dir * 2 * FP + jx, by + (i - 1) * FP + jy);
    }
    spawnUnit(s, owner, 'knight', bx + dir * 3 * FP, by);
  }

  // Gold mines: one pair near each base, one contested pair mid-map.
  addMirrored(s, 'mine', 4, 6.5);
  addMirrored(s, 'mine', 4, 17.5);
  addMirrored(s, 'mine', 17, 12);
  // Forests: clusters above and below each base's flank.
  for (const fy of [4, 20]) {
    for (let i = 0; i < 6; i++) {
      const ox = ((nextRand(s) % 512) - 256) / FP; // ±1 tile, still integer FP after round
      const oy = ((nextRand(s) % 512) - 256) / FP;
      addMirrored(s, 'tree', 10 + (i % 3) * 1.5 + ox, fy + Math.floor(i / 3) * 1.5 + oy);
    }
  }
  return s;
}

function findUnit(s: GameState, id: number): Unit | undefined {
  for (const u of s.units) if (u.id === id) return u;
  return undefined;
}

function findNode(s: GameState, id: number): ResourceNode | undefined {
  for (const n of s.nodes) if (n.id === id) return n;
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
      u.gatherId = -1;
    }
  } else if (c.t === 'gather') {
    const node = findNode(s, c.nodeId);
    if (!node || node.amount <= 0) return;
    for (const id of c.ids) {
      const u = findUnit(s, id);
      if (!u || u.owner !== sc.p || u.kind !== 'villager') continue;
      // Switching resource type drops whatever was being carried.
      if (u.carry > 0 && u.carryRes !== NODE_RES[node.kind]) u.carry = 0;
      u.gatherId = node.id;
      u.hasMove = false;
      u.targetId = -1;
    }
  } else if (c.t === 'spawn') {
    const cost = COST[c.kind];
    if (!cost) return;
    const bank = s.res[sc.p];
    if (bank[0] < cost[0] || bank[1] < cost[1]) return;
    const tc = s.units.find((u) => u.owner === sc.p && u.kind === 'tc');
    if (!tc) return;
    bank[0] -= cost[0];
    bank[1] -= cost[1];
    const dir = sc.p === 0 ? 1 : -1;
    const jy = (nextRand(s) % (2 * FP)) - FP;
    spawnUnit(s, sc.p, c.kind, tc.x + dir * 2 * FP, tc.y + jy);
  }
}

function stepToward(u: Unit, tx: number, ty: number, maxStep: number): number {
  const dx = tx - u.x;
  const dy = ty - u.y;
  const d = isqrt(dx * dx + dy * dy);
  if (d === 0) return 0;
  const step = Math.min(maxStep, d);
  u.x += Math.floor((dx * step) / d);
  u.y += Math.floor((dy * step) / d);
  clampToMap(u);
  return d - step;
}

/** Villager economy: walk to node, gather, walk back to the TC, deposit. */
function tickVillager(s: GameState, u: Unit): void {
  const st = STATS.villager;
  if (u.gatherId === -1) return;

  if (u.carry >= CARRY_CAP) {
    const tc = s.units.find((t) => t.owner === u.owner && t.kind === 'tc');
    if (!tc) {
      u.gatherId = -1;
      return;
    }
    const reach = STATS.tc.radius + st.radius + GATHER_REACH;
    if (dist(u.x, u.y, tc.x, tc.y) <= reach) {
      s.res[u.owner][u.carryRes] += u.carry;
      u.carry = 0;
    } else {
      stepToward(u, tc.x, tc.y, st.speed);
    }
    return;
  }

  let node = findNode(s, u.gatherId);
  if (!node || node.amount <= 0) {
    // Node ran out: auto-retarget the nearest node of the same kind nearby.
    const wanted = node ? node.kind : undefined;
    let best: ResourceNode | undefined;
    let bestD = -1;
    for (const n of s.nodes) {
      if (n.amount <= 0 || (wanted && n.kind !== wanted)) continue;
      const d = dist(u.x, u.y, n.x, n.y);
      if (d <= RETARGET_RANGE && (bestD === -1 || d < bestD)) {
        bestD = d;
        best = n;
      }
    }
    if (!best) {
      u.gatherId = -1;
      return;
    }
    node = best;
    u.gatherId = node.id;
  }

  const reach = NODE_RADIUS[node.kind] + st.radius + GATHER_REACH;
  if (dist(u.x, u.y, node.x, node.y) > reach) {
    stepToward(u, node.x, node.y, st.speed);
  } else if (u.cooldown === 0) {
    node.amount--;
    u.carry++;
    u.carryRes = NODE_RES[node.kind];
    u.cooldown = GATHER_ROF;
  }
}

/** Advance the simulation exactly one tick. Command order matters and must
 * be identical on every client — the relay defines it. */
export function applyTick(s: GameState, cmds: StampedCommand[]): void {
  if (s.winner !== -1) return;
  for (const sc of cmds) applyCommand(s, sc);

  // Target acquisition, combat, movement, gathering — in stable unit order.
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
        // unit can resume its normal behaviour instead of shoving forever.
        u.hasMove = false;
      }
      continue;
    }

    if (u.kind === 'villager') {
      tickVillager(s, u);
      continue;
    }

    // Soldiers: validate or acquire an auto-attack target (nearest enemy in
    // aggro range, ties broken by array order).
    let target = u.targetId !== -1 ? findUnit(s, u.targetId) : undefined;
    if (target && (target.hp <= 0 || target.owner === u.owner)) target = undefined;
    if (!target) {
      let bestD = -1;
      for (const e of s.units) {
        if (e.owner === u.owner || e.hp <= 0) continue;
        const d = dist(u.x, u.y, e.x, e.y);
        if (d <= AGGRO_RANGE + STATS[e.kind].radius && (bestD === -1 || d < bestD)) {
          bestD = d;
          target = e;
        }
      }
    }
    u.targetId = target ? target.id : -1;
    if (!target) continue;

    const d = dist(u.x, u.y, target.x, target.y);
    const reach = st.range + st.radius + STATS[target.kind].radius;
    if (d > reach) {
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
      const d = isqrt(dx * dx + dy * dy);
      if (d >= minD) continue;
      const overlap = minD - d;
      let px: number;
      let py: number;
      if (d === 0) {
        px = overlap; // exact overlap: push along +x, same on all clients
        py = 0;
      } else {
        px = Math.floor((dx * overlap) / d);
        py = Math.floor((dy * overlap) / d);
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
  s.nodes = s.nodes.filter((nd) => nd.amount > 0);

  // Small safety-net income so a player who loses every villager while broke
  // isn't hard-locked out of the game.
  if (s.tick % GOLD_TRICKLE_EVERY === 0) {
    s.res[0][0] += 1;
    s.res[1][0] += 1;
  }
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
  const KIND_ID: Record<UnitKind, number> = { tc: 0, knight: 1, archer: 2, villager: 3 };
  mix(s.tick);
  mix(s.rng);
  mix(s.res[0][0]);
  mix(s.res[0][1]);
  mix(s.res[1][0]);
  mix(s.res[1][1]);
  mix(s.nextId);
  mix(s.winner);
  for (const u of s.units) {
    mix(u.id);
    mix(u.owner);
    mix(KIND_ID[u.kind]);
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
    mix(u.gatherId);
    mix(u.carry);
    mix(u.carryRes);
  }
  for (const nd of s.nodes) {
    mix(nd.id);
    mix(nd.kind === 'mine' ? 0 : 1);
    mix(nd.x);
    mix(nd.y);
    mix(nd.amount);
  }
  return h >>> 0;
}
