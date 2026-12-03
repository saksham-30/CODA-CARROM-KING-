import { useState } from 'react';
import HomePage from './pages/HomePage';
import GamePage from './pages/GamePage';
import LobbyPage from './pages/LobbyPage';
import MultiplayerGamePage from './pages/MultiplayerGamePage';
import type { GameMode } from 'codacarrom-shared';
import type { PracticeDrill } from './game/drills';

type Route = 'home' | 'practice' | 'lobby' | 'multiplayer';

export default function App() {
  const [route, setRoute] = useState<Route>('home');
  const [playerName, setPlayerName] = useState('');
  const [gameMode, setGameMode] = useState<GameMode>('classic');
  const [practiceDrill, setPracticeDrill] = useState<PracticeDrill>('free-play');
  const [roomId, setRoomId] = useState('');

  return (
    <div className="app">
      {route === 'home' && (
        <HomePage
          onStart={(mode, drill) => {
            setGameMode(mode);
            setPracticeDrill(drill);
            setRoute('practice');
          }}
          onMultiplayer={(mode) => {
            setGameMode(mode);
            setRoute('lobby');
          }}
        />
      )}
      {route === 'practice' && <GamePage mode={gameMode} drill={practiceDrill} onExit={() => setRoute('home')} />}
      {route === 'lobby' && (
        <LobbyPage
          mode={gameMode}
          onJoin={(name, nextRoomId) => {
            setPlayerName(name);
            setRoomId(nextRoomId);
            setRoute('multiplayer');
          }}
          onBack={() => setRoute('home')}
        />
      )}
      {route === 'multiplayer' && (
        <MultiplayerGamePage
          playerName={playerName}
          mode={gameMode}
          roomId={roomId}
          onExit={() => setRoute('home')}
        />
      )}
    </div>
  );
}
