import Header from '../components/layout/Header';
import Button from '../components/ui/Button';
import Wordmark from '../components/Wordmark';

interface HomePageProps {
  onStart: () => void;
  onMultiplayer: () => void;
}

export default function HomePage({ onStart, onMultiplayer }: HomePageProps) {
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

        <div className="home-actions">
          <Button onClick={onStart}>Start Practice</Button>
          <Button variant="secondary" onClick={onMultiplayer}>
            Play Online
          </Button>
        </div>
      </main>
    </>
  );
}
