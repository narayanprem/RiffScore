/**
 * ChordAccessibility - Screen reader friendly chord names.
 *
 * Converts chord symbols to spoken text for accessibility.
 *
 * @tested src/__tests__/services/ChordService.test.ts
 */

import { CHORD_TONE_NAMES, QUALITY_NAMES } from './constants';
import { normalizeChordSuffix } from './ChordParser';
import { splitChordSuffix, splitChordSymbol } from './utils';

// ============================================================================
// ACCESSIBILITY
// ============================================================================

/**
 * Convert chord symbol to screen-reader-friendly name.
 *
 * @param symbol - Chord symbol (e.g., 'C#maj7', 'Bbm7')
 * @returns Spoken text (e.g., 'C sharp major seventh', 'B flat minor seventh')
 */
export const getAccessibleChordName = (symbol: string): string => {
  const { root, suffix, bass } = splitChordSymbol(symbol);
  const canonical = normalizeChordSuffix(suffix);
  if (!root || canonical === null) return symbol;

  // Expand root accidentals
  const rootName = root.replace(/#/g, ' sharp').replace(/b/g, ' flat');

  // The quality, then every tone the symbol changes or adds
  const { quality, tones } = splitChordSuffix(canonical);
  const chordName = [QUALITY_NAMES[quality], ...tones.map((tone) => CHORD_TONE_NAMES[tone])];

  // Handle bass note
  const bassName = bass ? ` over ${bass.replace(/#/g, ' sharp').replace(/b/g, ' flat')}` : '';

  return `${rootName} ${chordName.join(' ')}${bassName}`;
};
