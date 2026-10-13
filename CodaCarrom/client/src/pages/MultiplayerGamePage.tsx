import { useEffect, useRef, useState } from 'react';
import { RotateCcw, Crown, Loader2 } from 'lucide-react';
import Header from '../components/layout/Header';
import Button from '../components/ui/Button';
import { MultiplayerGame } from '../game/MultiplayerGame';
import type { GameState } from 'codacarrom-shared';

interface MultiplayerGamePageProps {
  playerName: string;
  onExit: () => void;
}

const PHASE_LABEL: Record<GameState['phase'], string> = {
  waiting: 'Waiting for opponent…',
  aiming: 'Your turn — aim',
  simulating: 'Pieces moving…',
  finished: 'Game over',
};

export default function MultiplayerGamePage({ playerName, onExit }: MultiplayerGamePageProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const gameRef = useRef<MultiplayerGame | null>(null);
  const [state, setState] = useState<GameState | null>(null);
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const serverUrl = import.meta.env.VITE_SERVER_URL ?? 'http://localhost:3001';
    const game = new MultiplayerGame(canvas, serverUrl, playerName);
    gameRef.current = game;

    const unsub = game.onState((s) => {
      setState(s);
      setConnected(true);
    });
    game.start();

    const onResize = () => game.resize();
    window.addEventListener('resize', onResize);

    return () => {
      window.removeEventListener('resize', onResize);
      unsub();
      game.destroy();
      gameRef.current = null;
    };
  }, [playerName]);

  const localPlayer = state?.players.find((p) => p.id === state.localPlayerId);
  const opponent = state?.players.find((p) => p.id !== state?.localPlayerId);
  const isMyTurn = state?.currentPlayerId === state?.localPlayerId;
  const canShoot = state?.phase === 'aiming' && isMyTurn;

  const winner = state?.winnerId
    ? state.players.find((p) => p.id === state.winnerId)
    : null;

  return (
    <>
      <Header title="CodaCarrom — Online" onHome={onExit} />
      <main className="game">
        <div className="game-board-wrap">
          <canvas ref={canvasRef} className="game-canvas" />
          {state?.phase === 'waiting' && (
            <div className="waiting-overlay">
              <Loader2 size={28} className="spin" />
              <p>Waiting for another player to join…</p>
            </div>
          )}
          {state?.phase === 'finished' && winner && (
            <div className="waiting-overlay">
              <Crown size={32} color="#f0a830" />
              <p style={{ fontWeight: 700, fontSize: '1.25rem' }}>
                {winner.id === state.localPlayerId ? 'You win!' : `${winner.name} wins!`}
              </p>
            </div>
          )}
        </div>

        <div className="game-hud">
          <div className="score-row">
            <ScoreCard
              label={localPlayer?.name ?? 'You'}
              dotClass={localPlayer?.team === 'black' ? 'black' : 'white'}
              score={localPlayer?.score ?? 0}
              pocketed={localPlayer?.pocketed ?? 0}
              active={isMyTurn}
            />
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
              <Crown size={16} color={state?.queenPocketed ? '#f0a830' : '#475569'} />
            </div>
            <ScoreCard
              label={opponent?.name ?? 'Opponent'}
              dotClass={opponent?.team === 'black' ? 'black' : 'white'}
              score={opponent?.score ?? 0}
              pocketed={opponent?.pocketed ?? 0}
              active={state?.currentPlayerId === opponent?.id}
            />
          </div>

          <div className="status-bar">
            <div className="phase">
              <span className={`phase-pill ${state?.phase ?? ''}`}>
                {PHASE_LABEL[state?.phase ?? 'waiting']}
              </span>
              {connected && (
                <span>
                  {isMyTurn ? (
                    <strong style={{ color: 'var(--accent)' }}>Your turn</strong>
                  ) : (
                    <span>{opponent?.name ?? 'Opponent'}'s turn</span>
                  )}
                </span>
              )}
            </div>
          </div>

          <div className="controls-row">
            <Button variant="secondary" onClick={onExit}>
              <RotateCcw size={16} />
              Exit Match
            </Button>
          </div>

          <p className="hint">
            {!connected
              ? 'Connecting to server…'
              : canShoot
                ? 'Tap your baseline to move the striker, then drag backward and release to shoot.'
                : state?.phase === 'simulating'
                  ? 'Waiting for all pieces to come to rest…'
                  : state?.phase === 'waiting'
                    ? 'Share the lobby with a friend to start.'
                    : 'Waiting for your turn…'}
          </p>
        </div>
      </main>
    </>
  );
}

interface ScoreCardProps {
  label: string;
  dotClass: 'white' | 'black';
  score: number;
  pocketed: number;
  active: boolean;
}

function ScoreCard({ label, dotClass, score, pocketed, active }: ScoreCardProps) {
  return (
    <div className={`score-card ${active ? 'active' : ''}`}>
      <span className={`coin-dot ${dotClass}`} />
      <div className="score-info">
        <span className="score-label">{label} · {pocketed} pocketed</span>
        <span className="score-value">{score}</span>
      </div>
    </div>
  );
}
