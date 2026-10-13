import { RotateCcw, Home } from 'lucide-react';
import Button from '../ui/Button';

interface HeaderProps {
  title: string;
  onReset?: () => void;
  onHome?: () => void;
}

export default function Header({ title, onReset, onHome }: HeaderProps) {
  return (
    <header className="app-header">
      <h1>{title}</h1>
      <div style={{ display: 'flex', gap: '0.5rem' }}>
        {onReset && (
          <Button variant="secondary" onClick={onReset} aria-label="Reset board">
            <RotateCcw size={16} />
            Reset
          </Button>
        )}
        {onHome && (
          <Button variant="secondary" onClick={onHome} aria-label="Back to home">
            <Home size={16} />
          </Button>
        )}
      </div>
    </header>
  );
}
