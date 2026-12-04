import { useEffect, useRef, useState } from 'react';
import { RotateCcw, Crown, Loader2, Copy, Check } from 'lucide-react';
import Header from '../components/layout/Header';
import Button from '../components/ui/Button';
import SoundToggle from '../components/ui/SoundToggle';
import { MultiplayerGame } from '../game/MultiplayerGame';
import type { GameState } from 'codacarrom-shared';
import type { GameMode } from 'codacarrom-shared';
import { modeLabel } from '../game/modes';

interface MultiplayerGamePageProps {
  playerName: string;
  mode: GameMode;
  roomId: string;
  onExit: () => void;
}

const PHASE_LABEL: Record<GameState['phase'], string> = {
  waiting: 'Waiting for opponent…',
  aiming: 'Your turn — aim',
  simulating: 'Pieces moving…',
  finished: 'Game over',
};

export default function MultiplayerGamePage({ playerName, mode, roomId, onExit }: MultiplayerGamePageProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const gameRef = useRef<MultiplayerGame | null>(null);
  const [state, setState] = useState<GameState | null>(null);
  const [connected, setConnected] = useState(false);
  const [shotPower, setShotPower] = useState(0);
  const [rematchVotedBy, setRematchVotedBy] = useState<string[]>([]);
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const [copiedRoomCode, setCopiedRoomCode] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const serverUrl = import.meta.env.VITE_SERVER_URL?.trim() ||
      (import.meta.env.DEV ? 'http://localhost:3001' : window.location.origin);
    const game = new MultiplayerGame(
      canvas,
      serverUrl,
      playerName,
      mode,
      setShotPower,
      setConnected,
      setRematchVotedBy,
      roomId,
      setConnectionError,
    );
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
  }, [playerName, mode, roomId]);

  const copyRoomCode = async () => {
    try {
      await navigator.clipboard.writeText(roomId);
      setCopiedRoomCode(true);
      window.setTimeout(() => setCopiedRoomCode(false), 1600);
    } catch {
      setConnectionError('Could not copy the room code. Select it and copy manually.');
    }
  };

  const localPlayer = state?.players.find((p) => p.id === state.localPlayerId);
  const opponent = state?.players.find((p) => p.id !== state?.localPlayerId);
  const isMyTurn = state?.currentPlayerId === state?.localPlayerId;
  const canShoot = state?.phase === 'aiming' && isMyTurn;

  const winner = state?.winnerId
    ? state.players.find((p) => p.id === state.winnerId)
    : null;

  return (
    <>
      <Header title={`CodaCarrom — ${modeLabel(state?.mode ?? mode)} Online`} onHome={onExit} />
      <main className="game">
        <div className="game-board-wrap">
          <canvas ref={canvasRef} className="game-canvas" />
          {state?.phase === 'waiting' && (
            <div className="waiting-overlay">
              <Loader2 size={28} className="spin" />
              <p>Waiting for another player to join…</p>
            </div>
          )}
          {state?.phase === 'finished' && (
            <div className="waiting-overlay">
              {winner && <Crown size={32} color="#f0a830" />}
              <p style={{ fontWeight: 700, fontSize: '1.25rem' }}>
                {winner
                  ? winner.id === state.localPlayerId ? 'You win!' : `${winner.name} wins!`
                  : "It's a draw!"}
              </p>
              <p className="final-score">{localPlayer?.score ?? 0} — {opponent?.score ?? 0}</p>
              {state.localPlayerId && rematchVotedBy.some((id) => id !== state.localPlayerId) &&
                !rematchVotedBy.includes(state.localPlayerId) && (
                  <p className="rematch-note">Your opponent wants a rematch.</p>
                )}
              {gameRef.current && (
                <Button
                  disabled={Boolean(state.localPlayerId && rematchVotedBy.includes(state.localPlayerId))}
                  onClick={() => gameRef.current?.requestRematch()}
                >
                  {state.localPlayerId && rematchVotedBy.includes(state.localPlayerId)
                    ? 'Waiting for opponent…'
                    : 'Rematch'}
                </Button>
              )}
            </div>
          )}
        </div>

        <div className="game-hud">
          <div className="mode-banner"><span>MODE</span><strong>{modeLabel(state?.mode ?? mode)}</strong></div>
          <div className="room-code-card">
            <span>ROOM CODE</span>
            <strong>{roomId}</strong>
            <Button variant="secondary" onClick={copyRoomCode}>
              {copiedRoomCode ? <Check size={15} /> : <Copy size={15} />}
              {copiedRoomCode ? 'Copied' : 'Copy'}
            </Button>
          </div>
          {connectionError && <p className="connection-error" role="alert">{connectionError}</p>}
          <div className="score-row">
            <ScoreCard
              label={localPlayer?.name ?? 'You'}
              dotClass={localPlayer?.team === 'black' ? 'black' : 'white'}
              score={localPlayer?.score ?? 0}
              pocketed={localPlayer?.pocketed ?? 0}
              active={isMyTurn}
            />
            {state?.mode !== 'disc-pool' && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                <Crown size={16} color={state?.queenPocketed ? '#f0a830' : '#475569'} />
              </div>
            )}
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
            {canShoot && (
              <div className="shot-power-control">
                <span className="shot-power-label">POWER</span>
                <div
                  className="power-bar"
                  role="progressbar"
                  aria-label="Shot power"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(shotPower * 100)}
                >
                  <span
                    className={shotPower >= 0.8 ? 'power-high' : shotPower >= 0.45 ? 'power-mid' : 'power-low'}
                    style={{ width: `${Math.round(shotPower * 100)}%` }}
                  />
                </div>
                <strong className="power-value">{Math.round(shotPower * 100)}%</strong>
              </div>
            )}
          </div>

          <div className="controls-row">
            <SoundToggle />
            <Button variant="secondary" onClick={onExit}>
              <RotateCcw size={16} />
              Exit Match
            </Button>
          </div>

          <p className="hint">
            {!connected
              ? 'Connecting to server…'
              : canShoot
              ? 'Tap your baseline to position the striker. Drag backward to aim; drag farther to build power, then release.'
                : state?.phase === 'simulating'
                  ? 'Waiting for all pieces to come to rest…'
                  : state?.phase === 'waiting'
                    ? 'Share the room code above with a friend to start the match.'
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
