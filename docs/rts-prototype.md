# Lockstep RTS prototype (`/rts`)

A minimal Age-of-Empires-style multiplayer RTS running in the browser, built
to demonstrate the core technique real RTS games use for multiplayer:
**deterministic lockstep** — plus the two systems that make it feel like an
RTS: a gathering economy and fog of war.

## How to run

```bash
npm run rts:server   # WebSocket relay on ws://localhost:9003
npm run dev          # Next.js on http://localhost:9002
```

Open `http://localhost:9002/rts?room=test` in **two** browser windows (or on
two machines pointing at the same relay). The game starts as soon as both
players are in the room.

- **Left-drag / click** — select your units
- **Right-click** — move selected units; right-click a **gold mine** (yellow
  diamond) or **tree** (green circle) with villagers selected to gather.
  Villagers carry loads of 10 back to your Town Center and deposit them.
- **V / K / A** (or the buttons) — spawn a Villager (30 gold), Knight
  (60 gold) or Archer (40 wood) at your Town Center
- **Win** by destroying the enemy Town Center

To point the client at a remote relay, set `NEXT_PUBLIC_RTS_WS`
(e.g. `wss://my-relay.example.com`).

## Architecture

```
src/lib/rts/sim.ts        deterministic simulation (shared by both clients)
src/lib/rts/protocol.ts   client <-> relay message types
server/rts-relay.mjs      lockstep relay (never simulates, only relays)
src/app/rts/page.tsx      canvas renderer + input + WebSocket client
```

### Why lockstep?

Sending the position of every unit over the network doesn't scale (this is
the problem described in the classic AoE networking paper, *"1500 Archers on
a 28.8"*). Instead:

1. Both clients initialise the identical simulation from a shared RNG seed.
2. Only player **commands** cross the network ("move units 3,7,9 to (x,y)").
3. The relay batches commands on a fixed 100ms clock and broadcasts the same
   batch, in the same order, to both clients.
4. Each client applies the batch and advances its local simulation one tick.

Because the simulation is deterministic, both clients stay bit-identical
forever while exchanging only a few bytes per tick.

### What determinism requires (see `sim.ts`)

- **Integer-only math**: positions are fixed-point (1 tile = 256 units),
  square roots use integer Newton iteration, no floats in game logic.
- **Seeded integer RNG** (mulberry32 with `Math.imul`).
- **Stable iteration order** everywhere (units array order).
- **Desync detection**: clients hash their whole state (FNV-1a) every 20
  ticks and report it; the relay compares and broadcasts `desync` on
  mismatch. One un-hashed divergence anywhere and the players silently play
  two different games — this is the classic failure mode of lockstep RTS.

### Economy

The map spawns mirrored resource nodes (gold mines and tree clusters) so
both players get equal access. Villagers walk to a node, gather 1 resource
every 2 ticks up to a carry capacity of 10, walk home, and deposit. When a
node runs dry they automatically retarget the nearest node of the same kind
within 6 tiles. A tiny trickle (1 gold / 10 ticks) prevents a player with no
villagers and no gold from being hard-locked.

### Fog of war

Each of your units reveals tiles within its line of sight; unexplored tiles
are black, explored-but-unseen tiles are dimmed and enemy units in them are
hidden (resource nodes stay visible once explored, like AoE). Note this is
*client-side rendering only*: in a lockstep architecture every client runs
the full simulation, so a modified client can always reveal the map —
maphacks are inherent to lockstep, which is why real RTS games fight them
with detection rather than prevention.

### Rendering

The sim runs at 10 ticks/second; the canvas renders at 60fps by
interpolating unit positions between the previous and current tick. The fog
overlay is baked to an offscreen canvas once per tick.

## Deliberate limitations (this is a prototype)

- No pathfinding — units walk straight lines with a simple pairwise
  separation pass (real RTS group movement is one of the hardest parts).
- No reconnect/resume, no spectators, no replays.
- The relay trusts command *shape* (it stamps the authenticated player id so
  ownership can't be spoofed, and the sim validates affordability/ownership).
- Rooms are exactly 2 players and die when either player leaves.
- The relay is a single Node process; production would want one room per
  Durable Object / process with health checks.

## Tested

- Two independent sim instances fed the same command log — including
  gathering, deposits, and unit production — stay bit-identical for a full
  ~2000-tick game through to a win condition, with 800 gold mined.
- Two real WebSocket clients through the relay complete 120 ticks (with
  gather/move/spawn commands) with matching state hashes and no desync
  report.
