import { useEffect, useRef, useState } from 'react';
import { RotateCcw, Crown, Trophy } from 'lucide-react';
import Header from '../components/layout/Header';
import Button from '../components/ui/Button';
import { CarromGame } from '../game/CarromGame';
import type { GameSnapshot } from '../game/types';

interface GamePageProps {
  onExit: () => void;
}

const PHASE_LABEL: Record<GameSnapshot['phase'], string> = {
  aiming: 'Your turn — aim',
  shooting: 'Pieces moving…',
  settled: 'Ready',
  finished: 'Game over',
};

export default function GamePage({ onExit }: GamePageProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const gameRef = useRef<CarromGame | null>(null);
  const [snap, setSnap] = useState<GameSnapshot | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const game = new CarromGame(canvas);
    gameRef.current = game;
    // Dev-only physics debug overlay: append ?debug to the URL.
    if (new URLSearchParams(window.location.search).has('debug')) {
      game.setDebug(true);
    }
    const unsub = game.onState(setSnap);
    game.start();

    const onResize = () => game.resize();
    window.addEventListener('resize', onResize);

    return () => {
      window.removeEventListener('resize', onResize);
      unsub();
      game.destroy();
      gameRef.current = null;
    };
  }, []);

  const canShoot = snap?.phase === 'aiming';

  return (
    <>
      <Header
        title="CodaCarrom — Practice"
        onReset={() => gameRef.current?.reset()}
        onHome={onExit}
      />
      <main className="game">
        <div className="game-board-wrap">
          <canvas ref={canvasRef} className="game-canvas" />
          {snap?.phase === 'finished' && (
            <div className="game-over-overlay">
              <Trophy size={40} color="#f0a830" />
              <h2>
                {snap.winner ? `${capitalize(snap.winner)} wins!` : "It's a draw!"}
              </h2>
              <p className="final-score">
                White {snap.whiteScore} — {snap.blackScore} Black
              </p>
              <Button onClick={() => gameRef.current?.reset()}>Play Again</Button>
            </div>
          )}
        </div>

        <div className="game-hud">
          <div className="score-row">
            <ScoreCard
              label="White"
              dotClass="white"
              score={snap?.whiteScore ?? 0}
              pocketed={snap?.whitePocketed ?? 0}
              active={snap?.activePlayer === 'white'}
            />
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
              <Crown size={16} color={snap?.queenPocketed ? '#f0a830' : '#475569'} />
            </div>
            <ScoreCard
              label="Black"
              dotClass="black"
              score={snap?.blackScore ?? 0}
              pocketed={snap?.blackPocketed ?? 0}
              active={snap?.activePlayer === 'black'}
            />
          </div>

          <div className="status-bar">
            <div className="phase">
              <span className={`phase-pill ${snap?.phase ?? ''}`}>{PHASE_LABEL[snap?.phase ?? 'aiming']}</span>
              {snap?.activePlayer && (
                <span>
                  Playing: <strong style={{ color: 'var(--text)' }}>{snap.activePlayer}</strong>
                </span>
              )}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <span style={{ fontSize: '0.75rem', color: 'var(--text-dim)' }}>POWER</span>
              <div className="power-bar" aria-hidden="true">
                <span style={{ width: `${Math.round((snap?.power ?? 0) * 100)}%` }} />
              </div>
            </div>
          </div>

          <div className="controls-row">
            <Button variant="secondary" onClick={() => gameRef.current?.reset()}>
              <RotateCcw size={16} />
              Reset Board
            </Button>
            <Button variant="secondary" onClick={onExit}>
              Exit to Menu
            </Button>
          </div>

          <p className="hint">
            {snap?.phase === 'finished'
              ? 'Game over. Click Play Again to start a new match.'
              : canShoot
              ? 'Tap your baseline to move the striker, then drag backward and release to shoot.'
              : 'Waiting for all pieces to come to rest…'}
          </p>
        </div>
      </main>
    </>
  );
}

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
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
