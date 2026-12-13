/**
 * Chord service shared utilities.
 *
 * DRY extraction of commonly used patterns across chord service modules.
 *
 * @tested src/__tests__/services/ChordService.test.ts
 */

import { Chord } from 'tonal';
import { getMeasureCapacity } from '@/constants';
import { parseKey, getEffectiveScale } from '@/utils/keyResolution';
import { MUSICXML_CHORD_KINDS } from './constants';

// ============================================================================
// PARTS OF A SYMBOL
// ============================================================================

/**
 * The parts of a chord symbol in letter notation.
 *
 * @returns Root, suffix and bass; the root is empty when the symbol does not start with one
 *
 * @example
 * splitChordSymbol('Dbm7/F') // { root: 'Db', suffix: 'm7', bass: 'F' }
 */
export const splitChordSymbol = (
  symbol: string
): { root: string; suffix: string; bass: string } => {
  const [chord, bass = ''] = symbol.split('/');
  const root = /^[A-G](#{1,2}|b{1,2})?/.exec(chord)?.[0] ?? '';
  return { root, suffix: chord.slice(root.length), bass };
};

/**
 * The quality a canonical suffix starts with (a key of `MUSICXML_CHORD_KINDS`), and the altered,
 * suspended and added tones that follow it.
 *
 * @example
 * splitChordSuffix('13b9') // { quality: '13', tones: ['b9'] }
 */
export const splitChordSuffix = (suffix: string): { quality: string; tones: string[] } => {
  // Two names that run an added tone into the quality
  const spelled = suffix.replace('69', '6add9').replace('mmaj9', 'mmaj7add9');
  const quality = Object.keys(MUSICXML_CHORD_KINDS)
    .filter((known) => spelled.startsWith(known))
    .reduce((longest, known) => (known.length > longest.length ? known : longest));
  const tones = spelled.slice(quality.length).match(/(?:[b#]|sus|add)\d+/g) ?? [];
  return { quality, tones };
};

/**
 * tonal's reading of a chord symbol, without its bass (`empty` when it does not know the chord).
 * Where tonal has no name with "maj" or "aug" ("Cmaj7sus4") it has one with "M" or "+".
 */
export const getTonalChord = (symbol: string): ReturnType<typeof Chord.get> => {
  const [name] = symbol.split('/');
  const chord = Chord.get(name);
  return chord.empty ? Chord.get(name.replace('maj', 'M').replace('aug', '+')) : chord;
};

// ============================================================================
// QUALITY DETECTION (DRY - used in 7+ places)
// ============================================================================

/**
 * Check if a chord symbol represents a minor chord.
 * Handles edge cases like 'maj7' and 'dim' not being minor.
 */
export const isMinorChord = (symbol: string): boolean =>
  /^m(?!aj)/.test(splitChordSymbol(symbol).suffix);

/**
 * Check if a chord symbol represents a diminished chord.
 */
export const isDiminishedChord = (symbol: string): boolean => {
  return symbol.includes('dim') || symbol.includes('°');
};

// ============================================================================
// SCALE LOOKUP (DRY - used in 5+ places)
// ============================================================================

/**
 * Parse a key signature to extract root and mode.
 *
 * Delegates to the shared mode-aware resolver (`@/utils/keyResolution`) so the
 * chord module and the core theory path can never diverge. The previous
 * `keySignature.replace('m', ...)` heuristic mis-handled keys whose tonic
 * contains 'm'-like substrings; the shared parser only treats a TRAILING 'm'
 * (not part of 'maj') as minor.
 */
export const parseKeySignature = (keySignature: string): { keyRoot: string; isMinor: boolean } => {
  const { tonic, mode } = parseKey(keySignature);
  return { keyRoot: tonic, isMinor: mode === 'minor' };
};

/**
 * Get the scale for a key signature.
 * Uses natural minor for minor keys (via the shared resolver).
 */
export const getScaleForKey = (keySignature: string): readonly string[] =>
  getEffectiveScale(keySignature);

// ============================================================================
// QUANTS PER MEASURE (DRY - duplicated in hooks/api/chords.ts)
// ============================================================================

/**
 * Calculate quants per measure for a time signature.
 *
 * @param timeSignature - Time signature string (e.g., '4/4', '3/4')
 * @returns Number of quants per measure
 */
export const getQuantsPerMeasure = (timeSignature: string): number => {
  return getMeasureCapacity(timeSignature);
};
