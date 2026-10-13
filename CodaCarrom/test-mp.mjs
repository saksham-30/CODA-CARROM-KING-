import { io } from 'socket.io-client';
import { EVENT } from './shared/dist/index.js';

const socket = io('http://localhost:3001', { transports: ['websocket', 'polling'] });

socket.on('connect', () => {
  console.log('[Bob] connected, joining...');
  socket.emit(EVENT.client, { type: 'join', name: 'Bob' });
});

socket.on(EVENT.server, (event) => {
  if (event.type === 'joined') {
    console.log('[Bob] joined as playerId:', event.playerId);
  } else if (event.type === 'state') {
    const s = event.state;
    console.log(`[Bob] phase=${s.phase} turn=${s.currentPlayerId?.slice(0,4)} players=${s.players.map(p => `${p.name}(${p.team})=${p.score}`).join(' vs ')}`);
    if (s.phase === 'aiming' && s.currentPlayerId === socket.id) {
      console.log('[Bob] my turn! Shooting...');
      setTimeout(() => {
        socket.emit(EVENT.client, {
          type: 'strike',
          input: { direction: { x: 0, y: -1 }, power: 0.8, strikerX: 400 },
        });
      }, 500);
    }
  } else if (event.type === 'error') {
    console.error('[Bob] error:', event.message);
  }
});

socket.on('disconnect', () => console.log('[Bob] disconnected'));
setTimeout(() => { console.log('[Bob] test done, disconnecting'); socket.disconnect(); process.exit(0); }, 8000);
