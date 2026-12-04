import { useState } from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import Button from './Button';
import { gameSoundEffects } from '../../game/SoundEffects';

export default function SoundToggle() {
  const [enabled, setEnabled] = useState(gameSoundEffects.isEnabled);

  const toggle = () => {
    const nextEnabled = !enabled;
    gameSoundEffects.setEnabled(nextEnabled);
    setEnabled(nextEnabled);
  };

  return (
    <Button
      type="button"
      variant="secondary"
      className="sound-toggle"
      aria-label={enabled ? 'Mute sound effects' : 'Enable sound effects'}
      aria-pressed={enabled}
      onClick={toggle}
    >
      {enabled ? <Volume2 size={16} /> : <VolumeX size={16} />}
      Sound {enabled ? 'on' : 'off'}
    </Button>
  );
}
