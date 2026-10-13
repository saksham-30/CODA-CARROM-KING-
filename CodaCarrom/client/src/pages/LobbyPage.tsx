import { useState } from 'react';
import { Users } from 'lucide-react';
import Header from '../components/layout/Header';
import Button from '../components/ui/Button';
import Wordmark from '../components/Wordmark';

interface LobbyPageProps {
  onJoin: (name: string) => void;
  onBack: () => void;
}

export default function LobbyPage({ onJoin, onBack }: LobbyPageProps) {
  const [name, setName] = useState('');

  const handleJoin = () => {
    const trimmed = name.trim();
    if (trimmed.length > 0) onJoin(trimmed);
  };

  return (
    <>
      <Header title="CodaCarrom — Multiplayer" onHome={onBack} />
      <main className="home">
        <Wordmark />

        <p className="tagline">
          Play against a friend over the network. The server runs the physics
          and rules — just aim, shoot, and clear the board.
        </p>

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
          <Button onClick={handleJoin} disabled={name.trim().length === 0}>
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
