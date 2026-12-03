export type PracticeDrill = 'free-play' | 'straight-pot' | 'cushion-bank' | 'queen-cover';

export const PRACTICE_DRILLS: Array<{
  id: PracticeDrill;
  title: string;
  description: string;
}> = [
  { id: 'free-play', title: 'Free Practice', description: 'Play the full rack.' },
  { id: 'straight-pot', title: 'Straight Pot', description: 'Line up a clean shot to the corner.' },
  { id: 'cushion-bank', title: 'Cushion Bank', description: 'Use the rail to pot the target.' },
  { id: 'queen-cover', title: 'Queen Cover', description: 'Pocket the queen and cover it.' },
];

export const DRILL_BY_ID = Object.fromEntries(
  PRACTICE_DRILLS.map((drill) => [drill.id, drill]),
) as Record<PracticeDrill, (typeof PRACTICE_DRILLS)[number]>;
