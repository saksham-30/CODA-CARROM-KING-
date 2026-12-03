import { useState } from 'react';
import { Users } from 'lucide-react';
import Header from '../components/layout/Header';
import Button from '../components/ui/Button';
import Wordmark from '../components/Wordmark';
import type { GameMode } from 'codacarrom-shared';
import { modeLabel } from '../game/modes';

interface LobbyPageProps {
  mode: GameMode;
  onJoin: (name: string, roomId: string) => void;
  onBack: () => void;
}

export default function LobbyPage({ mode, onJoin, onBack }: LobbyPageProps) {
  const [name, setName] = useState('');
  const [roomCode, setRoomCode] = useState('');

  const createRoomCode = () => {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const bytes = crypto.getRandomValues(new Uint8Array(6));
    return Array.from(bytes, (byte) => alphabet[byte % alphabet.length]).join('');
  };

  const handleJoin = () => {
    const trimmed = name.trim();
    if (trimmed.length > 0 && (roomCode.length === 0 || roomCode.length === 6)) {
      onJoin(trimmed, roomCode.trim() || createRoomCode());
    }
  };

  return (
    <>
      <Header title={`CodaCarrom — ${modeLabel(mode)} Online`} onHome={onBack} />
      <main className="home">
        <Wordmark />

        <p className="tagline">
          Play against a friend over the network. The server runs the physics
          and rules — just aim, shoot, and clear the board.
        </p>
        <div className="mode-banner lobby-mode"><span>SELECTED MODE</span><strong>{modeLabel(mode)}</strong></div>

        <div className="lobby-form">
          <label className="lobby-label" htmlFor="player-name">
            Your name
          </label>
          <input
            id="player-name"
            className="lobby-input"
            type="text"
            placeholder="Enter your name…"
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && handleJoin()}
            maxLength={20}
            autoFocus
          />
          <label className="lobby-label" htmlFor="room-code">
            Room code <span>(leave blank to create a room)</span>
          </label>
          <input
            id="room-code"
            className="lobby-input"
            type="text"
            placeholder="6 letters or numbers"
            value={roomCode}
            onChange={(e) => setRoomCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6))}
            onKeyDown={(e) => e.key === 'Enter' && handleJoin()}
            maxLength={6}
            autoComplete="off"
          />
          <Button onClick={handleJoin} disabled={name.trim().length === 0 || (roomCode.length > 0 && roomCode.length !== 6)}>
            <Users size={18} />
            Join Match
          </Button>
        </div>

        <p className="hint" style={{ marginTop: '1rem' }}>
          The match starts once two players have joined.
        </p>
      </main>
    </>
  );
}
