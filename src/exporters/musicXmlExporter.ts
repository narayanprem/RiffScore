import {
  NOTE_TYPES,
  KEY_SIGNATURES,
  REPEAT_TIMES,
  getMeasureCapacity,
  getTimeSymbol,
} from '@/constants';
import { getBarLengths, type BarLength } from '@/services/MeasureTiming';
import {
  findEndingAt,
  findRepeatSign,
  formatEndingNumbers,
  getSectionBounds,
  isEndingClosed,
} from '@/services/repeats/RepeatStructure';
import { exportBarEvents, metadataForExport } from './exportNormalize';
import { chordExportPlan } from './chordPlacement';
import {
  getActiveStaff,
  Score,
  Staff,
  Measure,
  ScoreEvent,
  ChordSymbol,
  ScoreMetadata,
} from '@/types';
import { isRestEvent, getNoteDuration } from '@/utils/core';
import { findTieTarget } from '@/utils/ties';
import { Note } from 'tonal';
import { canonicalizeKeySignature } from '@/utils/keyResolution';
import { getClefReference } from '@/utils/clef';
import { normalizeChordSuffix, parseChord } from '@/services/ChordService';
import { MUSICXML_CHORD_KINDS } from '@/services/chord/constants';
import { quantizeChordAnchor } from '@/services/chord/ChordQuants';
import { splitChordSuffix, splitChordSymbol } from '@/services/chord/utils';
import { MeasureAccidentalState, keySignatureAltForLetter } from '@/utils/accidentalContext';

/** Maps an alteration to its MusicXML <accidental> glyph name. 0 is natural. */
const xmlAccidentalName = (alt: number): string => {
  switch (alt) {
    case 2:
      return 'double-sharp';
    case 1:
      return 'sharp';
    case -1:
      return 'flat';
    case -2:
      return 'flat-flat';
    case 0:
    default:
      return 'natural';
  }
};

// ============================================================================
// RHYTHM / DIVISIONS
// ============================================================================

/**
 * The base number of MusicXML <divisions> per quarter note for non-tuplet
 * content. NOTE_TYPES uses sixtyfourth=1 .. quarter=16, so a quarter note is
 * 16 internal quants. Using 16 divisions-per-quarter makes every plain and
 * dotted duration (down to a dotted 64th = 1.5 -> but see scaling below) an
 * integer once multiplied by the tuplet-driven scale factor.
 */
const BASE_DIVISIONS_PER_QUARTER = NOTE_TYPES.quarter.duration; // 16

/** Greatest common divisor. */
const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));

/** Least common multiple. */
const lcm = (a: number, b: number): number => (a * b) / gcd(a, b);

/**
 * Collect the distinct "actual-notes" tuplet denominators present anywhere in
 * the score. For a triplet ratio [3, 2] the divisor that introduces a fraction
 * into getNoteDuration (base * normal / actual) is `actual` (= ratio[0] = 3).
 */
const collectTupletDivisors = (score: Score): number[] => {
  const divisors = new Set<number>();
  const staves = score.staves || [getActiveStaff(score)];
  for (const staff of staves) {
    for (const measure of staff.measures) {
      if (!measure) continue;
      for (const event of measure.events) {
        if (event.tuplet) {
          const actual = event.tuplet.ratio[0];
          if (actual > 0) divisors.add(actual);
        }
      }
    }
  }
  return [...divisors];
};

/**
 * Compute a per-score <divisions> value (divisions per quarter note) such that
 * EVERY event duration in the score — plain, dotted, and tuplet — is an exact
 * positive integer number of divisions.
 *
 * divisions = BASE_DIVISIONS_PER_QUARTER * 2 * LCM(all tuplet actual-notes)
 *
 * - The factor 2 absorbs the 1.5 multiplier from dotted notes at the finest
 *   grid (a dotted 64th = 1.5 base quants), so dotted durations stay integers.
 * - The LCM of every tuplet's actual-notes count makes the division by
 *   `actual` in getNoteDuration exact for every tuplet present.
 */
const computeDivisions = (score: Score): number => {
  const divisors = collectTupletDivisors(score);
  const tupletLcm = divisors.reduce((acc, d) => lcm(acc, d), 1);
  // Factor of 2 guarantees dotted finest-grain (1.5 quant) durations are integers.
  return BASE_DIVISIONS_PER_QUARTER * 2 * tupletLcm;
};

/**
 * Convert an event's duration (in internal quants) to an integer number of
 * MusicXML <duration> divisions, given the per-score divisions value.
 *
 * scale = divisions / BASE_DIVISIONS_PER_QUARTER, applied to the exact rational
 * quant value (base * normal / actual * dotFactor). Because `divisions` is built
 * from 2 * LCM(actual), the result is always an exact integer.
 */
const eventDivisions = (event: ScoreEvent, divisions: number): number => {
  const scale = divisions / BASE_DIVISIONS_PER_QUARTER;
  const base = NOTE_TYPES[event.duration]?.duration ?? 0;
  // Use exact rational arithmetic, then scale — avoids float floor corruption.
  let numerator = base * scale;
  if (event.dotted) numerator *= 1.5;
  if (event.tuplet) {
    numerator = (numerator * event.tuplet.ratio[1]) / event.tuplet.ratio[0];
  }
  return Math.round(numerator);
};

// ============================================================================
// XML UTILITIES
// ============================================================================

/**
 * Escape special XML characters.
 */
const escapeXml = (str: string): string => {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
};

/**
 * Format date as YYYY-MM-DD.
 */
const formatDate = (date: Date): string => {
  return date.toISOString().split('T')[0];
};

/**
 * Export score metadata to MusicXML elements.
 */
const exportMetadataToXML = (metadata: ScoreMetadata): string => {
  let xml = '';

  // <work> element
  xml += '  <work>\n';
  xml += `    <work-title>${escapeXml(metadata.title)}</work-title>\n`;
  xml += '  </work>\n';

  // <identification> element
  xml += '  <identification>\n';

  // Composer
  if (metadata.composer) {
    xml += `    <creator type="composer">${escapeXml(metadata.composer)}</creator>\n`;
  }

  // Lyricist
  if (metadata.lyricist) {
    xml += `    <creator type="lyricist">${escapeXml(metadata.lyricist)}</creator>\n`;
  }

  // Copyright
  if (metadata.copyright) {
    xml += `    <rights>${escapeXml(metadata.copyright)}</rights>\n`;
  }

  // Encoding info
  xml += '    <encoding>\n';
  xml += '      <software>RiffScore</software>\n';
  xml += `      <encoding-date>${formatDate(new Date())}</encoding-date>\n`;
  xml += '    </encoding>\n';

  xml += '  </identification>\n';

  return xml;
};

// ============================================================================
// CHORD SYMBOL TO MUSICXML HARMONY MAPPING
// ============================================================================

type MusicXmlDegreeType = 'add' | 'alter' | 'subtract';

interface MusicXmlDegree {
  value: number;
  alter: number;
  type: MusicXmlDegreeType;
}

interface MusicXmlPitchClass {
  step: string;
  alter: number;
}

interface MusicXmlHarmony {
  root: MusicXmlPitchClass;
  kind: string;
  /** What RiffScore shows after the root. */
  text: string;
  bass?: MusicXmlPitchClass;
  degrees: MusicXmlDegree[];
}

const toPitchClass = (name: string): MusicXmlPitchClass => {
  const { letter, alt } = Note.get(name);
  return { step: letter, alter: alt };
};

/** The `<degree>` elements of one tone of a chord symbol ("b9", "sus4", "add9"). */
const toneToDegrees = (tone: string): MusicXmlDegree[] => {
  const value = Number(tone.replace(/\D+/, ''));
  if (tone.startsWith('add')) return [{ value, alter: 0, type: 'add' }];
  if (tone.startsWith('sus')) {
    return [
      { value, alter: 0, type: 'add' },
      { value: 3, alter: 0, type: 'subtract' },
    ];
  }
  return [{ value, alter: tone.startsWith('#') ? 1 : -1, type: 'alter' }];
};

/**
 * Parse a chord symbol into MusicXML harmony components.
 * Returns null if the chord has no root to write.
 */
const parseChordForMusicXML = (symbol: string): MusicXmlHarmony | null => {
  const written = splitChordSymbol(symbol);
  if (!written.root) return null;

  // A score from elsewhere may spell its symbols in another way than the parser writes them
  const parsed = parseChord(symbol);
  const { root, suffix, bass } = parsed.ok ? splitChordSymbol(parsed.symbol) : written;
  const bassNote = Note.get(bass);
  // The spelling of the score is kept, unless the slash in it was not one before a bass: "C7(13/9)"
  const isWhole = !written.bass || !Note.get(written.bass).empty;
  const harmony = {
    root: toPitchClass(root),
    text:
      isWhole && normalizeChordSuffix(written.suffix) === suffix ? written.suffix.trim() : suffix,
    bass: bassNote.empty ? undefined : toPitchClass(bassNote.name),
  };

  const { quality, tones } = splitChordSuffix(suffix);
  if (!parsed.ok && suffix !== `${quality}${tones.join('')}`) {
    return { ...harmony, kind: 'other', degrees: [] };
  }
  return {
    ...harmony,
    kind: MUSICXML_CHORD_KINDS[quality],
    degrees: tones.flatMap(toneToDegrees),
  };
};

/**
 * Generate MusicXML <harmony> element for a chord symbol.
 */
/** Whether a chord symbol can be written as a `<harmony>`: one that cannot is left out. */
export const canWriteHarmony = (symbol: string): boolean => parseChordForMusicXML(symbol) !== null;

const generateHarmonyElement = (chord: ChordSymbol, offset: number): string => {
  const parsed = parseChordForMusicXML(chord.symbol);
  if (!parsed) return '';

  // The text a file gave the kind wins over the symbol's own. Degrees that the text already names
  // are not printed beside it.
  const text = chord.kindText ?? parsed.text;
  const toCanonical = (name: string): string => normalizeChordSuffix(name) ?? name;
  const namesDegrees = toCanonical(text) === toCanonical(parsed.text);

  let xml = `
    <harmony>
      <root>
        <root-step>${parsed.root.step}</root-step>${
          parsed.root.alter !== 0
            ? `
        <root-alter>${parsed.root.alter}</root-alter>`
            : ''
        }
      </root>
      <kind text="${escapeXml(text)}">${parsed.kind}</kind>`;

  if (parsed.bass) {
    xml += `
      <bass>
        <bass-step>${parsed.bass.step}</bass-step>${
          parsed.bass.alter !== 0
            ? `
        <bass-alter>${parsed.bass.alter}</bass-alter>`
            : ''
        }
      </bass>`;
  }

  for (const degree of parsed.degrees) {
    xml += `
      <degree${namesDegrees ? ' print-object="no"' : ''}>
        <degree-value>${degree.value}</degree-value>
        <degree-alter>${degree.alter}</degree-alter>
        <degree-type>${degree.type}</degree-type>
      </degree>`;
  }

  if (offset) {
    xml += `
      <offset>${offset}</offset>`;
  }

  xml += `
    </harmony>`;

  return xml;
};

// ============================================================================
// CLEF GEOMETRY
// ============================================================================

/** MusicXML <sign> for a riffscore clef: the letter of its reference pitch (unknown → treble). */
const getClefSign = (c: string): string => getClefReference(c).referencePitch[0];

/** MusicXML clef <line> for a riffscore clef: the line its reference pitch sits on. */
const getClefLine = (c: string): string => String(getClefReference(c).referenceLine);

// ============================================================================
// NOTE / EVENT RENDERING
// ============================================================================

/**
 * Render the <note> element(s) for a single event (rest, note, or chord) into
 * MusicXML. Shared by every staff so the rhythm/accidental/tie/tuplet behavior
 * is identical regardless of which staff a note lives on.
 *
 * `staffNumber`, when provided, tags every emitted note with <staff>N</staff>
 * (required when a single <part> carries multiple staves, e.g. a grand staff).
 * It is omitted entirely for a single-staff part.
 */
const renderEvent = (
  event: ScoreEvent,
  divisions: number,
  accidentalState: MeasureAccidentalState,
  measureKey: string,
  activeTies: Set<string>,
  measures: Measure[],
  measureIndex: number,
  eventIndex: number,
  measureSpanQuants: number,
  staffNumber?: number
): string => {
  let xml = '';

  // Exact integer <duration> in per-score divisions (no float floor).
  const duration = eventDivisions(event, divisions);
  const xmlType = NOTE_TYPES[event.duration].xmlType;
  const staffTag = staffNumber === undefined ? '' : `\n      <staff>${staffNumber}</staff>`;

  // <time-modification> is shared by every note in a tuplet event.
  // actual-notes / normal-notes come from the tuplet ratio [actual, normal];
  // normal-type is the note value the tuplet is "in the time of" (the base
  // duration of the tuplet members).
  let timeModTag = '';
  if (event.tuplet) {
    const [actual, normal] = event.tuplet.ratio;
    const normalType = NOTE_TYPES[event.tuplet.baseDuration ?? event.duration]?.xmlType ?? xmlType;
    timeModTag = `
      <time-modification>
        <actual-notes>${actual}</actual-notes>
        <normal-notes>${normal}</normal-notes>
        <normal-type>${normalType}</normal-type>
      </time-modification>`;
  }

  if (isRestEvent(event)) {
    // A rest can be a tuplet member — including a reserved trailing slot at position
    // groupSize-1 (#242). Emit its bracket start/stop so the tuplet bracket stays balanced;
    // without this, deleting a tuplet member yields a <tuplet start> with no matching stop.
    let restTupletTag = '';
    if (event.tuplet) {
      if (event.tuplet.position === 0) restTupletTag = '<tuplet type="start" bracket="yes"/>';
      else if (event.tuplet.position === event.tuplet.groupSize - 1)
        restTupletTag = '<tuplet type="stop"/>';
    }
    const restNotations = restTupletTag ? `\n      <notations>${restTupletTag}</notations>` : '';
    const isMeasureRest =
      !event.tuplet && duration === measureSpanDivisions(measureSpanQuants, divisions);
    const restTag = isMeasureRest ? '<rest measure="yes"/>' : '<rest/>';
    // REST — DTD order: <rest/> <duration> <type> <dot> <time-modification> <staff> <notations>
    xml += `
    <note>
      ${restTag}
      <duration>${duration}</duration>
      <type>${xmlType}</type>
      ${event.dotted ? '<dot/>' : ''}
      ${timeModTag}${staffTag}${restNotations}
    </note>`;
    return xml;
  }

  // NOTES / CHORDS
  event.notes.forEach((note: ScoreEvent['notes'][number], nIndex: number) => {
    // Skip notes without a valid pitch (e.g., unpitched percussion)
    if (!note.pitch) {
      return;
    }

    const isChord = nIndex > 0;

    // PITCH is the single source of truth (contract C1).
    // step / octave / alter are all derived from the SPN spelling via Tonal.
    const parsed = Note.get(note.pitch);
    const step = parsed.letter || note.pitch.charAt(0);
    // oct may be undefined for malformed input; fall back to trailing
    // digits, then to 4 (a sane default octave) if even that fails.
    const fallbackOct = parseInt(note.pitch.replace(/[^0-9-]/g, ''), 10);
    const octave = parsed.oct ?? (Number.isFinite(fallbackOct) ? fallbackOct : 4);
    // <alter> is the SOUNDING alteration derived from pitch spelling
    // (-1 flat, +1 sharp, +-2 double). Emitted ALWAYS when nonzero,
    // independent of whether a visible accidental glyph is shown.
    const alter = Number.isFinite(parsed.alt) ? parsed.alt : 0;
    const alterTag = alter !== 0 ? `\n        <alter>${alter}</alter>` : '';

    // <accidental> is the VISIBLE glyph and follows standard engraving
    // context (NOT the legacy note.accidental field): suppress a glyph the
    // key signature or an earlier accidental in this measure already
    // implies, and emit a natural to cancel one. Derived from pitch via the
    // shared resolver so MusicXML, ABC, and the renderer all agree. (<alter>
    // above still carries the SOUNDING alteration unconditionally.)
    // The note's display policy (#236) can force, hide, or parenthesize the glyph
    // — orthogonal to <alter> (the sounding alteration) above.
    const keyAlt = keySignatureAltForLetter(step, measureKey);
    const decision = accidentalState.resolve(step, octave, alter, keyAlt, note.accidentalDisplay);
    const accidentalTag =
      decision === null
        ? ''
        : `<accidental${decision.parenthesized ? ' parentheses="yes"' : ''}>${xmlAccidentalName(decision.alt)}</accidental>`;

    // Tie Logic
    let tieTags = '';
    let tiedNotations = '';
    const pitchKey = note.pitch;

    if (activeTies.has(pitchKey)) {
      tieTags += '<tie type="stop"/>';
      tiedNotations += '<tied type="stop"/>';
    }

    // Lane E: only START a tie when it resolves to a same-pitch successor in the model. Padding
    // only appends trailing rests (never removes the real successor) and activeTies persists
    // across measures, so gating the START here guarantees every start gets a matching stop —
    // no orphaned/unbalanced <tie> from a deleted/rested/last-note target.
    if (note.tied && findTieTarget(measures, { measureIndex, eventIndex, pitch: pitchKey })) {
      tieTags += '<tie type="start"/>';
      tiedNotations += '<tied type="start"/>';
      activeTies.add(pitchKey);
    } else {
      if (activeTies.has(pitchKey)) {
        activeTies.delete(pitchKey);
      }
    }

    if (tiedNotations) {
      tiedNotations = `<notations>${tiedNotations}</notations>`;
    }

    // Tuplet bracket notations (start/stop) — separate from time-modification.
    let tupletNotations = '';
    if (!isChord && event.tuplet) {
      if (event.tuplet.position === 0) {
        const tupTag = '<tuplet type="start" bracket="yes"/>';
        if (tiedNotations) {
          tupletNotations = tupTag;
        } else {
          tupletNotations = `<notations>${tupTag}</notations>`;
        }
      } else if (event.tuplet.position === event.tuplet.groupSize - 1) {
        const tupTag = '<tuplet type="stop"/>';
        if (tiedNotations) {
          tupletNotations = tupTag;
        } else {
          tupletNotations = `<notations>${tupTag}</notations>`;
        }
      }
    }

    // Merge notations
    let finalNotations = tiedNotations;
    if (tupletNotations) {
      if (finalNotations) {
        const content = tupletNotations.replace('<notations>', '').replace('</notations>', '');
        finalNotations = finalNotations.replace('</notations>', `${content}</notations>`);
      } else {
        finalNotations = tupletNotations;
      }
    }

    // DTD child order for <note>:
    //   (chord?) pitch duration tie* type dot* accidental time-modification staff notations
    xml += `
    <note>
      ${isChord ? '<chord/>' : ''}
      <pitch>
        <step>${step}</step>${alterTag}
        <octave>${octave}</octave>
      </pitch>
      <duration>${duration}</duration>
      ${tieTags}
      <type>${xmlType}</type>
      ${event.dotted ? '<dot/>' : ''}
      ${accidentalTag}
      ${timeModTag}${staffTag}
      ${finalNotations}
    </note>`;
  });

  return xml;
};

/**
 * Sum of an event list's durations in MusicXML divisions. Used to rewind the
 * cursor with a <backup> between staves of a grand-staff part so staff 2 starts
 * at the same time position as staff 1.
 */
const measureDivisionSum = (events: ScoreEvent[], divisions: number): number =>
  events.reduce((sum, event) => sum + eventDivisions(event, divisions), 0);

const measureSpanDivisions = (measureSpanQuants: number, divisions: number): number =>
  Math.round((measureSpanQuants / BASE_DIVISIONS_PER_QUARTER) * divisions);

/**
 * A distance in quants as an <offset>, in divisions. Chord positions are snapped to a fine grid, so
 * one in a tuplet is a hair off the division it stands on: that division is written. A position
 * between two divisions is written as a decimal, which <offset> allows.
 */
const offsetDivisions = (quants: number, divisions: number): number => {
  const exact = (quants / BASE_DIVISIONS_PER_QUARTER) * divisions;
  const whole = Math.round(exact);
  const drift = ((whole - exact) / divisions) * BASE_DIVISIONS_PER_QUARTER;
  return quantizeChordAnchor(drift) === 0 ? whole : Number(exact.toFixed(3));
};

const renderFullMeasureRest = (
  measureSpanQuants: number,
  divisions: number,
  staffNumber?: number
): string => {
  // A zero-length unmetered bar has no rhythmic content to represent as a rest.
  if (measureSpanQuants === 0) return '';
  const staffTag = staffNumber === undefined ? '' : `\n      <staff>${staffNumber}</staff>`;
  return `
    <note>
      <rest measure="yes"/>
      <duration>${measureSpanDivisions(measureSpanQuants, divisions)}</duration>${staffTag}
    </note>`;
};

/**
 * The `number` of each measure, with `implicit` on those that are not counted.
 *
 * The pickup is 0 and the next measure 1. Where a repeat sign or the edge of an ending cuts a bar in
 * two, only the first part is counted; what completes the bar is X1, X2, … as the MusicXML documentation of
 * `implicit` has it ("the last half of mid-measure repeats").
 */
const measureNumberAttributes = (score: Score, bars: BarLength[], capacity: number): string[] => {
  const cuts = getSectionBounds(score, bars.length);
  let counted = 0;
  let uncounted = 0;
  let filled = 0; // how much of a cut bar is written so far
  return bars.map(({ span, isShort }, index) => {
    if (index === 0 && isShort) return 'number="0" implicit="yes"';
    const completesBar = isShort && cuts.includes(index) && filled > 0 && filled + span <= capacity;
    filled = isShort ? span + (completesBar ? filled : 0) : 0;
    return completesBar ? `number="X${++uncounted}" implicit="yes"` : `number="${++counted}"`;
  });
};

/** A <barline> with these children, or nothing for an ordinary bar line. */
const renderBarline = (location: 'left' | 'right', children: string[]): string =>
  children.length === 0
    ? ''
    : `
    <barline location="${location}">
      ${children.join('\n      ')}
    </barline>`;

/** The start of an ending and a `|:`, which open a measure. */
const renderLeftBarline = (score: Score, mIndex: number): string => {
  const sign = findRepeatSign(score, 'start', mIndex);
  const ending = findEndingAt(score, mIndex);
  const children: string[] = [];
  if (sign) children.push('<bar-style>heavy-light</bar-style>');
  if (ending?.startMeasureIndex === mIndex) {
    const label = formatEndingNumbers(ending.numbers);
    children.push(`<ending number="${ending.numbers.join(', ')}" type="start">${label}</ending>`);
  }
  if (sign) children.push('<repeat direction="forward"/>');
  return renderBarline('left', children);
};

/** The end of an ending and a `:|`, which close a measure. The last one closes every ending. */
const renderRightBarline = (score: Score, mIndex: number, measureCount: number): string => {
  const sign = findRepeatSign(score, 'end', mIndex);
  const ending = findEndingAt(score, mIndex);
  const children: string[] = [];
  if (sign) children.push('<bar-style>light-heavy</bar-style>');
  if (ending && Math.min(ending.endMeasureIndex, measureCount - 1) === mIndex) {
    const type = isEndingClosed(score, ending) ? 'stop' : 'discontinue';
    children.push(`<ending number="${ending.numbers.join(', ')}" type="${type}"/>`);
  }
  if (sign) {
    const times = sign.times ?? REPEAT_TIMES.DEFAULT;
    const timesAttr = times > REPEAT_TIMES.DEFAULT ? ` times="${times}"` : '';
    children.push(`<repeat direction="backward"${timesAttr}/>`);
  }
  return renderBarline('right', children);
};

export const generateMusicXML = (score: Score): string => {
  const staves = score.staves || [getActiveStaff(score)];
  const timeSig = score.timeSignature || '4/4';
  const measureCapacity = getMeasureCapacity(timeSig);
  const timeSymbol = getTimeSymbol(score);

  // Per-score <divisions>: derived from tuplet content so every duration is an
  // exact integer number of divisions (no floor/truncation of tuplet rhythm).
  const divisions = computeDivisions(score);

  // GRAND-STAFF MODEL FINDING: riffscore has no notion of independent instruments.
  // A score with >= 2 staves is ALWAYS a piano grand staff (treble at index 0,
  // bass at index 1) — see SetGrandStaffCommand, useCursorLayout (isGrandStaff =
  // numStaves > 1) and ScoreCanvas. So a multi-staff score exports as ONE <part>
  // with <staves>N</staves>, per-staff <staff> tags, and a <backup> between staves;
  // the part-list wraps it in a braced <part-group>.
  const isGrandStaff = staves.length >= 2;

  // All staves share one measure timeline. A score whose staves differ in length still loads (it
  // is reported, not refused), so the longest staff sets the count: a bar a shorter staff does
  // not have is written as a whole-bar rest there, never dropped with the music and chord
  // symbols the other staves have in it.
  const measureCount = Math.max(0, ...staves.map((staff) => staff.measures.length));

  // SHORT BARS: a measure marked as short (the pickup, a part of a bar cut by a repeat sign) is
  // written at the length of its longest staff; under-full bars without the mark are padded with
  // rests (#242). Never mutates state.
  const bars = getBarLengths(score);
  const barEvents = exportBarEvents(score);
  const measureNumbers = measureNumberAttributes(score, bars, measureCapacity);
  const measureSpanQuantsFor = (mIndex: number): number => {
    const { span } = bars[mIndex];
    // A pickup every staff leaves empty has no length of its own: it is a whole bar of rest.
    return span === 0 && timeSig !== 'none' ? measureCapacity : span;
  };

  const metadata = metadataForExport(score);

  // Each chord symbol is written into the staff that starts a note or rest on its beat: the top
  // staff whenever it can carry it, otherwise the first staff that has the beat (see
  // chordPlacement). A <harmony> takes its time from where it stands in the measure, so one
  // written after the <backup> into a lower staff still sounds, and reads back, on its own beat.
  // One inside a held note goes in front of that note, with an <offset>. An empty bar is written
  // as one whole-bar rest, which carries symbols like any other.
  const chordPlan = chordExportPlan(score, 'musicxml');

  // Calculate Key Signature Fifths (Global). Canonicalize first so a theoretical
  // flat-minor spelling (Db/Gb/Cb minor) exports its representable enharmonic
  // signature (C#m/F#m/Bm -> fifths 4/3/2) instead of silently falling back to 0.
  const measureKey = canonicalizeKeySignature(score.keySignature || 'C');
  const keySigData = KEY_SIGNATURES[measureKey];
  let fifths = 0;
  if (keySigData) {
    fifths = keySigData.type === 'sharp' ? keySigData.count : -keySigData.count;
  }

  /** The symbols that go in front of an event: the one on its start, then those inside it. */
  const harmonyBefore = (staffIndex: number, mIndex: number, quant: number): string => {
    const onStart = chordPlan.chordAt(staffIndex, mIndex, quant);
    const inside = chordPlan.chordsInside(staffIndex, mIndex, quant);
    return [...(onStart ? [onStart] : []), ...inside]
      .map((chord) =>
        generateHarmonyElement(chord, offsetDivisions(chord.quant - quant, divisions))
      )
      .join('');
  };

  let xml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">
<score-partwise version="4.0">
`;

  // Metadata
  xml += exportMetadataToXML(metadata);

  // ---- PART LIST ----
  // One logical instrument => one <score-part id="P1">. For a grand staff we
  // wrap it in a braced <part-group> so importers render the connecting brace.
  xml += `  <part-list>`;
  if (isGrandStaff) {
    xml += `
    <part-group type="start" number="1">
      <group-symbol>brace</group-symbol>
      <group-barline>yes</group-barline>
    </part-group>`;
  }
  xml += `
    <score-part id="P1">
      <part-name>${isGrandStaff ? 'Piano' : 'Staff 1'}</part-name>
    </score-part>`;
  if (isGrandStaff) {
    xml += `
    <part-group type="stop" number="1"/>`;
  }
  xml += `
  </part-list>`;

  // ---- PART ----
  // Ties persist across measures within the part; track per staff so a tie on
  // staff 1 cannot accidentally close a like-pitched note on staff 2.
  const activeTiesByStaff = staves.map(() => new Set<string>());

  xml += `
  <part id="P1">`;

  for (let mIndex = 0; mIndex < measureCount; mIndex++) {
    const measureSpanQuants = measureSpanQuantsFor(mIndex);
    xml += `\n    <measure ${measureNumbers[mIndex]}>`;
    xml += renderLeftBarline(score, mIndex);

    // Attributes appear on the first measure (pickup or first full measure).
    if (mIndex === 0) {
      xml += `
    <attributes>
      <divisions>${divisions}</divisions>
      <key>
        <fifths>${fifths}</fifths>
        <mode>${keySigData?.mode ?? 'major'}</mode>
      </key>
      <time${timeSymbol ? ` symbol="${timeSymbol.musicXml}"` : ''}>
        ${
          timeSig === 'none'
            ? '<senza-misura/>'
            : `<beats>${escapeXml(timeSig.split('/')[0])}</beats>
        <beat-type>${escapeXml(timeSig.split('/')[1] ?? '')}</beat-type>`
        }
      </time>`;
      if (isGrandStaff) {
        xml += `
      <staves>${staves.length}</staves>`;
      }
      staves.forEach((staff: Staff, staffIndex: number) => {
        const clef = staff.clef || 'treble';
        const clefNumberAttr = isGrandStaff ? ` number="${staffIndex + 1}"` : '';
        xml += `
      <clef${clefNumberAttr}>
        <sign>${getClefSign(clef)}</sign>
        <line>${getClefLine(clef)}</line>
      </clef>`;
      });
      xml += `
    </attributes>`;

      // Tempo: a metronome mark for readers and <sound tempo> for playback, both in quarter
      // notes per minute (the score's `bpm` unit). A score without a tempo is written without one.
      if (score.bpm !== undefined && Number.isFinite(score.bpm) && score.bpm > 0) {
        xml += `
    <direction placement="above">
      <direction-type>
        <metronome>
          <beat-unit>quarter</beat-unit>
          <per-minute>${score.bpm}</per-minute>
        </metronome>
      </direction-type>
      <sound tempo="${score.bpm}"/>
    </direction>`;
      }
    }

    // Each staff renders its events in sequence; between staves we rewind the
    // cursor with <backup> equal to the previous staff's measure duration so the
    // next staff starts at the same time position (proper grand-staff layout).
    staves.forEach((staff: Staff, staffIndex: number) => {
      const measure: Measure | undefined = staff.measures[mIndex];
      const events = measure ? barEvents(measure, mIndex) : [];

      if (staffIndex > 0) {
        // Rewind to the start of the measure for the next staff. Pad the previous staff's bar
        // the same way so the <backup> duration matches the padded measure (grand-staff align).
        const prevMeasure = staves[staffIndex - 1].measures[mIndex];
        const prevEvents = prevMeasure ? barEvents(prevMeasure, mIndex) : [];
        const backup =
          prevMeasure && prevEvents.length > 0
            ? measureDivisionSum(prevEvents, divisions)
            : measureSpanDivisions(measureSpanQuants, divisions);
        if (backup > 0) {
          xml += `
    <backup>
      <duration>${backup}</duration>
    </backup>`;
        }
      }

      // Measure-local accidental memory: decides the visible <accidental> glyph
      // using the SAME shared rules as the ABC exporter and the on-screen renderer
      // (key-sig suppression, persistence to the barline, natural cancellation).
      // Fresh per measure AND per staff = reset at the barline and independent
      // between staves. The key is the global score key (consistent with <fifths>).
      const accidentalState = new MeasureAccidentalState();
      const activeTies = activeTiesByStaff[staffIndex];
      const staffNumber = isGrandStaff ? staffIndex + 1 : undefined;

      if (!measure || measure.events.length === 0) {
        xml += harmonyBefore(staffIndex, mIndex, 0);
        xml += renderFullMeasureRest(measureSpanQuants, divisions, staffNumber);
        return;
      }

      // Local quant position within the measure, to find the chord symbol placed on each event.
      let localQuant = 0;

      events.forEach((event: ScoreEvent, eventIndex: number) => {
        xml += harmonyBefore(staffIndex, mIndex, localQuant);

        xml += renderEvent(
          event,
          divisions,
          accidentalState,
          measureKey,
          activeTies,
          staff.measures,
          mIndex,
          eventIndex,
          measureSpanQuants,
          staffNumber
        );

        // Advance quant position for chord placement tracking
        localQuant += getNoteDuration(event.duration, event.dotted, event.tuplet);
      });
    });

    xml += renderRightBarline(score, mIndex, measureCount);
    xml += `\n    </measure>`;
  }

  xml += `\n  </part>`;
  xml += `\n</score-partwise>`;
  return xml;
};
