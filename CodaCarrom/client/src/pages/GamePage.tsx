import { useEffect, useRef, useState } from 'react';
import { RotateCcw, Crown, Trophy } from 'lucide-react';
import Header from '../components/layout/Header';
import Button from '../components/ui/Button';
import SoundToggle from '../components/ui/SoundToggle';
import { CarromGame } from '../game/CarromGame';
import type { GameSnapshot } from '../game/types';
import type { GameMode } from 'codacarrom-shared';
import { modeLabel } from '../game/modes';
import { DRILL_BY_ID, type PracticeDrill } from '../game/drills';

interface GamePageProps {
  mode: GameMode;
  drill: PracticeDrill;
  onExit: () => void;
}

const PHASE_LABEL: Record<GameSnapshot['phase'], string> = {
  aiming: 'Your turn — aim',
  shooting: 'Pieces moving…',
  settled: 'Ready',
  finished: 'Game over',
};

export default function GamePage({ mode, drill, onExit }: GamePageProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const gameRef = useRef<CarromGame | null>(null);
  const [snap, setSnap] = useState<GameSnapshot | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const game = new CarromGame(canvas, mode, drill);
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
  }, [mode, drill]);

  const canShoot = snap?.phase === 'aiming';
  const drillComplete = snap?.drillComplete ?? false;

  return (
    <>
      <Header
        title={`CodaCarrom — ${modeLabel(mode)} Practice`}
        onReset={() => gameRef.current?.reset()}
        onHome={onExit}
      />
      <main className="game game-layout">
        <div className="game-board-wrap">
          <canvas ref={canvasRef} className="game-canvas" />
          {snap?.phase === 'finished' && (
            <div className="game-over-overlay">
              <Trophy size={40} color="#f0a830" />
              <h2>
                {snap.winner
                  ? `${mode === 'freestyle' ? (snap.winner === 'white' ? 'Player 1' : 'Player 2') : capitalize(snap.winner)} wins!`
                  : "It's a draw!"}
              </h2>
              <p className="final-score">
                {mode === 'freestyle' ? 'Player 1' : 'White'} {snap.whiteScore} — {snap.blackScore} {mode === 'freestyle' ? 'Player 2' : 'Black'}
              </p>
              <Button onClick={() => gameRef.current?.reset()}>Play Again</Button>
            </div>
          )}
        </div>

        <div className="game-hud">
          <div className="mode-banner"><span>{drill === 'free-play' ? 'MODE' : 'PRACTICE DRILL'}</span><strong>
            {drill === 'free-play' ? modeLabel(mode) : DRILL_BY_ID[drill].title}
          </strong></div>
          {drill !== 'free-play' && (
            <p className="hint">
              {drillComplete
                ? 'Drill complete! Reset the board to try it again.'
                : drill === 'straight-pot'
                  ? 'Pot the lone white coin directly into the top-left pocket.'
                  : drill === 'cushion-bank'
                    ? 'Use a cushion rebound to guide the white coin into a corner pocket.'
                    : 'Pocket the queen, then cover it with a white coin in the same turn.'}
            </p>
          )}
          <div className="score-row">
            <ScoreCard
              label={mode === 'freestyle' ? 'Player 1' : 'White'}
              dotClass="white"
              score={snap?.whiteScore ?? 0}
              pocketed={snap?.whitePocketed ?? 0}
              active={snap?.activePlayer === 'white'}
              turnLabel={snap?.activePlayer === 'white' ? 'TO SHOOT' : undefined}
              progressTotal={mode === 'freestyle' ? undefined : 9}
            />
            {mode !== 'disc-pool' && (
              <div
                className={`queen-indicator ${snap?.queenPocketed ? 'queen-pocketed' : ''}`}
                aria-label={snap?.queenPocketed ? 'Queen pocketed' : 'Queen in play'}
                title={snap?.queenPocketed ? 'Queen pocketed' : 'Queen in play'}
              >
                <Crown size={15} />
                <span>QUEEN</span>
              </div>
            )}
            <ScoreCard
              label={mode === 'freestyle' ? 'Player 2' : 'Black'}
              dotClass="black"
              score={snap?.blackScore ?? 0}
              pocketed={snap?.blackPocketed ?? 0}
              active={snap?.activePlayer === 'black'}
              turnLabel={snap?.activePlayer === 'black' ? 'TO SHOOT' : undefined}
              progressTotal={mode === 'freestyle' ? undefined : 9}
            />
          </div>

          <div className={`status-bar status-${snap?.phase ?? 'aiming'}`}>
            <div className="phase">
              <span className={`phase-pill ${snap?.phase ?? ''}`} aria-live="polite">
                {PHASE_LABEL[snap?.phase ?? 'aiming']}
              </span>
              {snap?.activePlayer && (
                <span>
                  Playing: <strong style={{ color: 'var(--text)' }}>{mode === 'freestyle' ? (snap.activePlayer === 'white' ? 'Player 1' : 'Player 2') : snap.activePlayer}</strong>
                </span>
              )}
            </div>
            <div className={`shot-power-control ${canShoot ? 'power-ready' : ''}`}>
              <span className="shot-power-label">POWER</span>
              <div
                className="power-bar"
                role="progressbar"
                aria-label="Shot power"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round((snap?.power ?? 0) * 100)}
              >
                <span className={powerLevel(snap?.power ?? 0)} style={{ width: `${Math.round((snap?.power ?? 0) * 100)}%` }} />
              </div>
              <strong className="power-value">{Math.round((snap?.power ?? 0) * 100)}%</strong>
            </div>
          </div>

          <div className="controls-row">
            <SoundToggle />
            <Button variant="secondary" disabled={snap?.phase === 'shooting'} onClick={() => gameRef.current?.rerack()}>
              Rerack
            </Button>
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
              ? 'Tap your baseline to position the striker. Drag backward to aim; drag farther to build power, then release.'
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

function powerLevel(power: number): string {
  return power >= 0.8 ? 'power-high' : power >= 0.45 ? 'power-mid' : 'power-low';
}

interface ScoreCardProps {
  label: string;
  dotClass: 'white' | 'black';
  score: number;
  pocketed: number;
  active: boolean;
  turnLabel?: string;
  progressTotal?: number;
}

function ScoreCard({ label, dotClass, score, pocketed, active, turnLabel, progressTotal }: ScoreCardProps) {
  return (
    <div className={`score-card ${active ? 'active' : ''}`}>
      <span className={`coin-dot ${dotClass}`} />
      <div className="score-info">
        <div className="score-name-row">
          <span className="score-label">{label}</span>
          {turnLabel && <span className="score-turn-tag">{turnLabel}</span>}
        </div>
        <div className="score-result">
          <span className="score-value">{score}</span>
          <span className="pocket-count">{pocketed} pocketed</span>
        </div>
        {progressTotal !== undefined && (
          <div
            className={`score-progress ${dotClass}`}
            role="img"
            aria-label={`${Math.min(pocketed, progressTotal)} of ${progressTotal} pieces pocketed`}
          >
            {Array.from({ length: progressTotal }, (_, index) => (
              <span className={index < pocketed ? 'pocketed' : ''} key={index} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
