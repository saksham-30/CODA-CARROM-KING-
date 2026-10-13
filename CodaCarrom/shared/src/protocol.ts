/**
 * Socket message protocol shared between client and server.
 * Uses a discriminated union on `type` for safe event handling.
 */

import type { GameState, Player, StrikeInput } from './types.js';

/** Client -> Server events. */
export type ClientEvent =
  | { type: 'join'; name: string }
  | { type: 'strike'; input: StrikeInput }
  | { type: 'leave' };

/** Server -> Client events. */
export type ServerEvent =
  | { type: 'joined'; playerId: string }
  | { type: 'state'; state: GameState }
  | { type: 'error'; message: string };

/** Event name used on the wire for Socket.IO. */
export const EVENT = {
  client: 'client:action',
  server: 'server:update',
} as const;
