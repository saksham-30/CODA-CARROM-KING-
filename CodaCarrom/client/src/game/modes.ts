import type { GameMode } from 'codacarrom-shared';

export const GAME_MODE_LABEL: Record<GameMode, string> = {
  classic: 'Classic',
  freestyle: 'Freestyle',
  'disc-pool': 'Disc Pool',
};

export function modeLabel(mode: GameMode): string {
  return GAME_MODE_LABEL[mode];
}
