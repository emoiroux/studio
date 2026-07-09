/**
 * Wire protocol between clients and the lockstep relay (server/rts-relay.mjs).
 * The relay is game-agnostic: it never simulates, it only stamps commands
 * with the sender's player id, batches them per tick, and broadcasts the
 * batch on a fixed 100ms clock.
 */
import type { Command, PlayerId, StampedCommand } from './sim';

export type ClientMessage =
  | { type: 'cmd'; cmd: Command }
  | { type: 'hash'; tick: number; hash: number };

export type ServerMessage =
  | { type: 'welcome'; playerId: PlayerId; room: string }
  | { type: 'start'; seed: number }
  | { type: 'tick'; tick: number; cmds: StampedCommand[] }
  | { type: 'desync'; tick: number }
  | { type: 'peer-left' }
  | { type: 'room-full' };
