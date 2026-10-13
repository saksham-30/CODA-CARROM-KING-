/**
 * Socket message protocol shared between client and server.
 * Uses a discriminated union on `type` for safe event handling.
 */
/** Event name used on the wire for Socket.IO. */
export const EVENT = {
    client: 'client:action',
    server: 'server:update',
};
