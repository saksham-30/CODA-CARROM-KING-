import { useState } from 'react';
import HomePage from './pages/HomePage';
import GamePage from './pages/GamePage';
import LobbyPage from './pages/LobbyPage';
import MultiplayerGamePage from './pages/MultiplayerGamePage';

type Route = 'home' | 'practice' | 'lobby' | 'multiplayer';

export default function App() {
  const [route, setRoute] = useState<Route>('home');
  const [playerName, setPlayerName] = useState('');

  return (
    <div className="app">
      {route === 'home' && (
        <HomePage
          onStart={() => setRoute('practice')}
          onMultiplayer={() => setRoute('lobby')}
        />
      )}
      {route === 'practice' && <GamePage onExit={() => setRoute('home')} />}
      {route === 'lobby' && (
        <LobbyPage
          onJoin={(name) => {
            setPlayerName(name);
            setRoute('multiplayer');
          }}
          onBack={() => setRoute('home')}
        />
      )}
      {route === 'multiplayer' && (
        <MultiplayerGamePage
          playerName={playerName}
          onExit={() => setRoute('home')}
        />
      )}
    </div>
  );
}
