import Header from '../components/layout/Header';
import Button from '../components/ui/Button';
import Wordmark from '../components/Wordmark';
import { useState } from 'react';
import type { GameMode } from 'codacarrom-shared';
import { PRACTICE_DRILLS, type PracticeDrill } from '../game/drills';

interface HomePageProps {
  onStart: (mode: GameMode, drill: PracticeDrill) => void;
  onMultiplayer: (mode: GameMode) => void;
}

export default function HomePage({ onStart, onMultiplayer }: HomePageProps) {
  const [mode, setMode] = useState<GameMode>('classic');
  const [drill, setDrill] = useState<PracticeDrill>('free-play');

  const selectMode = (nextMode: GameMode) => {
    setMode(nextMode);
    if (nextMode !== 'classic' && drill === 'queen-cover') setDrill('free-play');
  };

  return (
    <>
      <Header title="CodaCarrom" />
      <main className="home">
        <Wordmark />

        <p className="tagline">
          A premium carrom experience. Practice your shots solo, or challenge a
          friend online with server-authoritative physics.
        </p>

        <ul className="instructions">
          <li>
            <span className="dot" />
            Tap anywhere on your baseline to move the striker left or right.
          </li>
          <li>
            <span className="dot" />
            Drag backward from the striker to aim and set power, then release to shoot.
          </li>
          <li>
            <span className="dot" />
            Pocket your coloured coins to score. The red queen is worth extra points.
          </li>
          <li>
            <span className="dot" />
            Wait for all pieces to settle before taking your next shot.
          </li>
        </ul>

        <section className="mode-picker" aria-label="Choose a game mode">
          <h2>Choose your mode</h2>
          <div className="mode-options">
            <ModeOption mode="classic" selected={mode === 'classic'} onSelect={selectMode} title="Classic" description="Teams, queen cover and traditional fouls." />
            <ModeOption mode="freestyle" selected={mode === 'freestyle'} onSelect={selectMode} title="Freestyle" description="Pocket any piece and score points." />
            <ModeOption mode="disc-pool" selected={mode === 'disc-pool'} onSelect={selectMode} title="Disc Pool" description="Clear your colour. No queen." />
          </div>
        </section>

        <section className="mode-picker drill-picker" aria-label="Choose a practice drill">
          <h2>Practice drill</h2>
          <div className="mode-options">
            {PRACTICE_DRILLS.map((option) => (
              <ModeOption
                key={option.id}
                mode={option.id}
                selected={drill === option.id}
                onSelect={setDrill}
                title={option.title}
                description={option.description}
                disabled={option.id === 'queen-cover' && mode !== 'classic'}
              />
            ))}
          </div>
        </section>

        <div className="home-actions">
          <Button onClick={() => onStart(mode, drill)}>Start Practice</Button>
          <Button variant="secondary" onClick={() => onMultiplayer(mode)}>
            Play Online
          </Button>
        </div>
      </main>
    </>
  );
}

interface ModeOptionProps<T extends string = GameMode> {
  mode: T;
  selected: boolean;
  title: string;
  description: string;
  disabled?: boolean;
  onSelect: (mode: T) => void;
}

function ModeOption<T extends string>({ mode, selected, title, description, onSelect, disabled = false }: ModeOptionProps<T>) {
  return (
    <button
      type="button"
      className={`mode-option ${selected ? 'selected' : ''}`}
      aria-pressed={selected}
      disabled={disabled}
      onClick={() => onSelect(mode)}
    >
      <strong>{title}</strong>
      <span>{description}</span>
    </button>
  );
}
