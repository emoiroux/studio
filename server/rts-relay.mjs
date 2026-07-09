/**
 * Lockstep relay server for the /rts prototype.
 *
 * The relay never runs the game simulation. It pairs two players into a
 * room, hands out a shared RNG seed, and then drives the lockstep clock:
 * every TICK_MS it broadcasts the batch of commands received since the last
 * tick. Both clients apply the identical batch to their local simulation,
 * which keeps them in sync. Clients periodically report a state hash so the
 * relay can detect desyncs.
 *
 * Run with: npm run rts:server   (listens on ws://localhost:9003)
 */
import { WebSocketServer } from 'ws';

const PORT = Number(process.env.RTS_PORT || 9003);
const TICK_MS = 100; // must match TICK_MS in src/lib/rts/sim.ts
const MAX_CMDS_PER_TICK = 64; // per player, crude flood guard

/** room name -> {seats:[ws|null, ws|null], started, tick, pending, hashes, timer} */
const rooms = new Map();

function getRoom(name) {
  let room = rooms.get(name);
  if (!room) {
    room = {
      name,
      seats: [null, null],
      started: false,
      tick: 0,
      pending: [],
      cmdCounts: [0, 0],
      hashes: new Map(), // tick -> [hash0, hash1]
      timer: null,
    };
    rooms.set(name, room);
  }
  return room;
}

function send(ws, msg) {
  if (ws && ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg));
}

function broadcast(room, msg) {
  for (const ws of room.seats) send(ws, msg);
}

function startGame(room) {
  room.started = true;
  const seed = (Date.now() ^ (Math.random() * 0xffffffff)) | 0;
  broadcast(room, { type: 'start', seed });
  room.timer = setInterval(() => {
    broadcast(room, { type: 'tick', tick: room.tick, cmds: room.pending });
    room.pending = [];
    room.cmdCounts = [0, 0];
    room.tick++;
  }, TICK_MS);
  console.log(`[rts] room "${room.name}" started (seed ${seed})`);
}

function closeRoom(room, reason) {
  if (room.timer) clearInterval(room.timer);
  broadcast(room, { type: 'peer-left' });
  for (const ws of room.seats) {
    if (ws && ws.readyState === ws.OPEN) ws.close();
  }
  rooms.delete(room.name);
  console.log(`[rts] room "${room.name}" closed (${reason})`);
}

function handleMessage(room, seat, raw) {
  let msg;
  try {
    msg = JSON.parse(raw);
  } catch {
    return;
  }
  if (msg && msg.type === 'cmd' && room.started) {
    if (room.cmdCounts[seat] >= MAX_CMDS_PER_TICK) return;
    room.cmdCounts[seat]++;
    // Stamp with the *authenticated* seat — clients can't spoof ownership.
    room.pending.push({ p: seat, c: msg.cmd });
  } else if (msg && msg.type === 'hash') {
    let pair = room.hashes.get(msg.tick);
    if (!pair) {
      pair = [null, null];
      room.hashes.set(msg.tick, pair);
    }
    pair[seat] = msg.hash >>> 0;
    if (pair[0] !== null && pair[1] !== null) {
      if (pair[0] !== pair[1]) {
        console.error(`[rts] DESYNC in room "${room.name}" at tick ${msg.tick}`);
        broadcast(room, { type: 'desync', tick: msg.tick });
      }
      room.hashes.delete(msg.tick);
    }
    // Drop stale entries from a client that stopped reporting.
    for (const t of room.hashes.keys()) {
      if (t < msg.tick - 200) room.hashes.delete(t);
    }
  }
}

const wss = new WebSocketServer({ port: PORT });

wss.on('connection', (ws, req) => {
  const url = new URL(req.url || '/', 'http://localhost');
  const roomName = (url.searchParams.get('room') || 'default').slice(0, 64);
  const room = getRoom(roomName);

  const seat = room.seats[0] === null ? 0 : room.seats[1] === null ? 1 : -1;
  if (seat === -1 || room.started) {
    send(ws, { type: 'room-full' });
    ws.close();
    return;
  }
  room.seats[seat] = ws;
  send(ws, { type: 'welcome', playerId: seat, room: roomName });
  console.log(`[rts] player ${seat} joined room "${roomName}"`);

  if (room.seats[0] && room.seats[1]) startGame(room);

  ws.on('message', (raw) => handleMessage(room, seat, raw));
  ws.on('close', () => {
    if (rooms.get(roomName) !== room) return;
    room.seats[seat] = null;
    closeRoom(room, `player ${seat} left`);
  });
  ws.on('error', () => {});
});

console.log(`[rts] lockstep relay listening on ws://localhost:${PORT}`);
