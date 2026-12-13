/**
 * Chord service constants.
 *
 * Shared constants used across all chord service modules.
 */

// ============================================================================
// SOLFEGE MAPS
// ============================================================================

export const SOLFEGE_MAP: Record<string, string> = {
  C: 'Do',
  D: 'Re',
  E: 'Mi',
  F: 'Fa',
  G: 'Sol',
  A: 'La',
  B: 'Si',
};

export const SOLFEGE_TO_LETTER: Record<string, string> = {
  Do: 'C',
  Re: 'D',
  Mi: 'E',
  Fa: 'F',
  Sol: 'G',
  La: 'A',
  Si: 'B',
};

// ============================================================================
// ROMAN NUMERAL MAPS
// ============================================================================

export const ROMAN_NUMERALS = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'];

export const ROMAN_TO_DEGREE: Record<string, number> = {
  i: 1,
  ii: 2,
  iii: 3,
  iv: 4,
  v: 5,
  vi: 6,
  vii: 7,
  I: 1,
  II: 2,
  III: 3,
  IV: 4,
  V: 5,
  VI: 6,
  VII: 7,
};

// ============================================================================
// CHORD SPELLINGS
// ============================================================================

/**
 * The many ways to write a chord quality, each with the one spelling the parser works with. They
 * are applied in this order: the words first, then the signs, then what is left of the brackets.
 *
 * A comma sets a tone apart from the number before it: "7(9)", "7/9" and "7,9" all become "7,9".
 */
export const CHORD_SPELLINGS: readonly [RegExp, string][] = [
  [/\s/g, ''],
  [/[([/,]+/g, ','],
  [/[)\]]/g, ''],
  // Minor and major
  [/^-|min(or)?|mi(?=\d)/gi, 'm'],
  [/maj(or)?|ma(?=\d)|\^|Δ(?=\d)/gi, 'maj'],
  [/M/g, 'maj'],
  [/Δ/g, 'maj7'],
  [/7maj/g, 'maj7'],
  [/,maj/g, 'maj'],
  // Diminished (the degree sign, or the ordinal sign typed for it) and half-diminished
  [/[°º]|o(?=7|$)/g, 'dim'],
  [/^[øh]7?/i, 'm7b5'],
  // A plus or minus sign for an accidental, before or after its number
  [/,(\d+)\+/g, ',#$1'],
  [/,(\d+)-/g, ',b$1'],
  [/([\d,])\+(?=\d)/g, '$1#'],
  [/([\d,])-(?=\d)/g, '$1b'],
  [/^(\+5|5\+)$/, '#5'],
  // Augmented
  [/7(\+|aug)/g, '7#5'],
  [/^\+/, 'aug'],
  // Suspended, and added tones in the octave of the chord
  [/^4|,4/g, 'sus4'],
  [/sus(?!\d)/g, 'sus4'],
  [/^2|add2/g, 'add9'],
  [/add4/g, 'add11'],
  [/^add6/, '6'],
  [/add6/g, 'add13'],
  [/#4/g, '#11'],
  [/b6/g, 'b13'],
  // Only a plain number needs its comma
  [/,(?=[b#]|sus|add)/g, ''],
];

/** Qualities that are written as alterations of another one, and their own names. */
export const CHORD_QUALITY_ALIASES: Record<string, string> = {
  '#5': 'aug',
  '7#5': 'aug7',
  mb5: 'dim',
  '6add9': '69',
  m6add9: 'm69',
  mmaj7add9: 'mmaj9',
};

// ============================================================================
// QUALITY NAME MAP
// ============================================================================

/** The spoken name of each quality in {@link MUSICXML_CHORD_KINDS}. */
export const QUALITY_NAMES: Record<string, string> = {
  '': 'major',
  m: 'minor',
  dim: 'diminished',
  aug: 'augmented',
  '5': 'fifth',
  '7': 'dominant seventh',
  maj7: 'major seventh',
  m7: 'minor seventh',
  dim7: 'diminished seventh',
  aug7: 'augmented seventh',
  mmaj7: 'minor major seventh',
  m7b5: 'minor seventh flat five',
  sus4: 'suspended fourth',
  sus2: 'suspended second',
  '6': 'major sixth',
  m6: 'minor sixth',
  '9': 'dominant ninth',
  maj9: 'major ninth',
  m9: 'minor ninth',
  '11': 'eleventh',
  maj11: 'major eleventh',
  m11: 'minor eleventh',
  '13': 'thirteenth',
  maj13: 'major thirteenth',
  m13: 'minor thirteenth',
};

/** The spoken name of each tone a chord symbol adds to its quality. */
export const CHORD_TONE_NAMES: Record<string, string> = {
  b5: 'flat five',
  '#5': 'sharp five',
  b9: 'flat nine',
  '#9': 'sharp nine',
  '#11': 'sharp eleven',
  b13: 'flat thirteen',
  sus2: 'suspended second',
  sus4: 'suspended fourth',
  add9: 'add nine',
  add11: 'add eleven',
  add13: 'add thirteen',
};

// ============================================================================
// MUSICXML CHORD KINDS
// ============================================================================

/**
 * MusicXML `<kind>` of each canonical chord quality. The parser's vocabulary is made of these and
 * of the tones that follow them (`splitChordSuffix`), each of which MusicXML writes as a `<degree>`.
 * The MusicXML exporter writes from this table and the importer reads its inverse, so the two
 * cannot drift apart. Where two suffixes share a kind ('' and 'maj'), the first is canonical.
 */
export const MUSICXML_CHORD_KINDS: Record<string, string> = {
  '': 'major',
  maj: 'major',
  m: 'minor',
  aug: 'augmented',
  dim: 'diminished',
  '7': 'dominant',
  maj7: 'major-seventh',
  m7: 'minor-seventh',
  dim7: 'diminished-seventh',
  aug7: 'augmented-seventh',
  m7b5: 'half-diminished',
  mmaj7: 'major-minor',
  '6': 'major-sixth',
  m6: 'minor-sixth',
  '9': 'dominant-ninth',
  maj9: 'major-ninth',
  m9: 'minor-ninth',
  '11': 'dominant-11th',
  maj11: 'major-11th',
  m11: 'minor-11th',
  '13': 'dominant-13th',
  maj13: 'major-13th',
  m13: 'minor-13th',
  sus2: 'suspended-second',
  sus4: 'suspended-fourth',
  '5': 'power',
};
