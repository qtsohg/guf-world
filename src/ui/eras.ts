import type { EraView } from '../gen/api';

/** One colour per kind of age, shared by the timeline bands and the History page. */
export const MOOD_COLOUR: Record<EraView['mood'], string> = {
  founding: '#7d9a5c',
  war: '#a8483a',
  peace: '#5f8aa6',
  ruin: '#6f655a',
  rise: '#b08a35',
  sundering: '#8a5a8a',
};

export const MOOD_LABEL: Record<EraView['mood'], string> = {
  founding: 'an age of founding',
  war: 'an age of war',
  peace: 'an age of peace',
  ruin: 'an age of ruin',
  rise: 'an age of conquest',
  sundering: 'an age of division',
};

/** "the Long Peace" → "The Long Peace" at the start of a heading. */
export const capFirst = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
