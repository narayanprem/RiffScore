/**
 * ChordParser - Parse and normalize chord symbols.
 *
 * Handles multiple input notations (letter, roman, nashville, solfege)
 * and normalizes to canonical letter-name format.
 *
 * @tested src/__tests__/services/ChordService.test.ts
 */

import { Note } from 'tonal';
import type { ChordParseResult, ChordComponents } from './types';
import { CHORD_QUALITY_ALIASES, CHORD_SPELLINGS, SOLFEGE_TO_LETTER } from './constants';
import { fromRomanNumeral, fromNashville } from './ChordNotationConverter';
import { getTonalChord } from './utils';

// ============================================================================
// NOTATION DETECTION
// ============================================================================

/**
 * Detect the notation system of input string.
 */
export const detectNotation = (input: string): 'letter' | 'roman' | 'nashville' | 'solfege' => {
  // Roman numerals - match valid numerals I-VII with optional accidentals
  const romanPattern = /^(bb?|#)?(VII|VI|IV|V|III|II|I|vii|vi|iv|v|iii|ii|i)/i;
  if (romanPattern.test(input)) return 'roman';

  // Nashville - starts with 1-7
  if (/^[1-7]/.test(input)) return 'nashville';

  // Solfege - Do, Re, Mi, Fa, Sol, La, Si (but "Fadd9" and "Faug" are chords on F)
  if (/^(Do|Re|Mi|Fa(?!dd|ug)|Sol|La|Si)/i.test(input)) return 'solfege';

  return 'letter';
};

// ============================================================================
// INPUT CONVERSION
// ============================================================================

/**
 * Convert solfege to letter-name notation.
 */
const fromSolfege = (input: string): string => {
  const match = input.match(/^(Do|Re|Mi|Fa|Sol|La|Si)(#|b)?(.*)$/i);
  if (!match) return input;

  const [, syllable, accidental = '', suffix] = match;
  // Normalize to title-case to match SOLFEGE_TO_LETTER keys (Do, Re, Mi...)
  const normalizedSyllable = syllable.charAt(0).toUpperCase() + syllable.slice(1).toLowerCase();
  const letter = SOLFEGE_TO_LETTER[normalizedSyllable] || 'C';

  return `${letter}${accidental}${suffix}`;
};

/**
 * Convert non-letter notation to letter notation.
 */
const convertToLetter = (
  input: string,
  notation: 'roman' | 'nashville' | 'solfege',
  keySignature: string
): string => {
  switch (notation) {
    case 'roman':
      return fromRomanNumeral(input, keySignature);
    case 'nashville':
      return fromNashville(input, keySignature);
    case 'solfege':
      return fromSolfege(input);
    default:
      return input;
  }
};

// ============================================================================
// NORMALIZATION
// ============================================================================

/** Third and fifth, kind of seventh, highest number, and the tones after them. */
const SUFFIX_PATTERN = /^(m(?!aj)|dim|aug)?(maj)?(13|11|9|7|69|6|5)?(.*)$/;
const TONE_PATTERN = /([b#](?:5|9|11|13))|(sus[24])|(add|,)(7|9|11|13)/g;

/** Altered tones in the order of their numbers, a flat before a sharp. */
const compareAlterations = (a: string, b: string): number =>
  Number(a.slice(1)) - Number(b.slice(1)) || b.localeCompare(a);

/**
 * Normalize what follows the root of a chord symbol to its canonical form.
 *
 * Every part of it is accounted for: a suffix with something left over, or one that names no chord
 * tonal can spell out in notes, is not read as a simpler chord.
 *
 * @param suffix - The chord symbol after its root, in any spelling
 * @returns The canonical suffix, or null if it is not a chord the vocabulary holds
 *
 * @example
 * normalizeChordSuffix('7(b13/9)') // '9b13'
 * normalizeChordSuffix('7M')       // 'maj7'
 * normalizeChordSuffix('7no5')     // null
 */
export const normalizeChordSuffix = (suffix: string): string | null => {
  const spelled = CHORD_SPELLINGS.reduce(
    (text, [spelling, written]) => text.replace(spelling, written),
    suffix
  );
  const [, third = '', major = '', number = '', rest] = SUFFIX_PATTERN.exec(spelled)!;
  const tones = [...rest.matchAll(TONE_PATTERN)];
  if (tones.map(([tone]) => tone).join('') !== rest) return null;

  let extension = number === '69' ? 6 : Number(number);
  // Sets: a file may name a tone twice, in the text of a chord and in its degrees.
  const altered = new Set<string>();
  const suspended = new Set<string>();
  const added = new Set(number === '69' ? ['add9'] : []);
  for (const [, alteration, suspension, how, tone] of tones) {
    if (alteration) altered.add(alteration);
    else if (suspension) suspended.add(suspension);
    // "dimadd7" does not say which seventh is added to the triad.
    else if (tone === '7' && !extension && (how === ',' || third !== 'dim')) extension = 7;
    // On a seventh chord a ninth is the next extension, and so is whatever stands in brackets.
    else if (extension >= 7 && (how === ',' || tone === '9' || extension > 7)) {
      extension = Math.max(extension, Number(tone));
    } else added.add(`add${tone}`);
  }

  const isSeventh = extension >= 7;
  if (third && major && !isSeventh) return null; // "m(maj)" names a seventh it does not have
  const isAugmentedSeventh = third === 'aug' && isSeventh;
  if (isAugmentedSeventh) altered.add('#5');
  const canonical = [
    isAugmentedSeventh ? '' : third,
    isSeventh ? major : '',
    extension || '',
    ...[...altered].sort(compareAlterations),
    ...suspended,
    ...added,
  ].join('');
  const named = CHORD_QUALITY_ALIASES[canonical] ?? canonical;

  // An accidental straight after the root would belong to the root: "C(b5)" is not "Cb5".
  if (/^[b#]/.test(named) || getTonalChord(`C${named}`).empty) return null;
  return named;
};

/** Break a canonical suffix down for callers that need its parts. */
const extractComponents = (root: string, suffix: string, bass: string | null): ChordComponents => {
  const [, quality = '', major = '', number = '', rest] = SUFFIX_PATTERN.exec(suffix)!;
  return {
    root,
    quality,
    extension: `${major}${number}`,
    alterations: rest.match(/[b#]\d+/g) ?? [],
    bass,
  };
};

// ============================================================================
// MAIN PARSER
// ============================================================================

/** Letter, accidental, and everything after them. */
const ROOT_PATTERN = /^([A-G])(x|#{1,2}|b{1,2})?(.*)$/i;

/**
 * Parse user input into canonical chord format.
 * Accepts multiple input notations and normalizes to letter-name.
 *
 * @param input - User input chord string
 * @param keySignature - Key signature for relative notation (default 'C')
 * @returns Parse result with canonical symbol and components, or error
 */
export const parseChord = (input: string, keySignature: string = 'C'): ChordParseResult => {
  const trimmed = input.trim();
  if (!trimmed) {
    return { ok: false, code: 'CHORD_EMPTY', message: 'Enter a chord symbol' };
  }

  // Handle slash chords. A slash before a tone ("C7/9", "Cm/maj7") does not start a bass note.
  const [chordPart, ...bassParts] = trimmed.replace(/\/(?=[b#+-]?\d|ma|M)/g, ',').split('/');
  const bassPart = bassParts.join('/');
  const bass = bassPart ? Note.get(bassPart).pc : null;
  if (bass === '') {
    return { ok: false, code: 'CHORD_INVALID_BASS', message: 'Invalid bass note' };
  }

  // Detect notation system
  const notation = detectNotation(chordPart);

  // Convert to letter-name if needed
  const letterInput =
    notation === 'letter' ? chordPart : convertToLetter(chordPart, notation, keySignature);

  const [, letter, accidental = '', spelled] = ROOT_PATTERN.exec(letterInput) ?? [];
  if (!letter) {
    return { ok: false, code: 'CHORD_INVALID_ROOT', message: 'Unrecognized chord' };
  }
  const root = Note.get(`${letter}${accidental}`).pc;

  const suffix = normalizeChordSuffix(spelled);
  if (suffix === null) {
    return {
      ok: false,
      code: 'CHORD_INVALID_QUALITY',
      message: `Unrecognized chord quality "${spelled.trim()}"`,
    };
  }

  return {
    ok: true,
    symbol: `${root}${suffix}${bass ? `/${bass}` : ''}`,
    components: extractComponents(root, suffix, bass),
  };
};
