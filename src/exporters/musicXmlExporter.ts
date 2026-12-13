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
import { MUSICXML_CHORD_KINDS } from '@/services/chord/constants';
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

/** Chord quality suffix → MusicXML <kind>: the table shared with the importer. */
const CHORD_KIND_MAP = MUSICXML_CHORD_KINDS;

type MusicXmlDegreeType = 'add' | 'alter' | 'subtract';

interface MusicXmlDegree {
  value: number;
  alter: number;
  type: MusicXmlDegreeType;
}

/**
 * Parse a chord symbol into MusicXML harmony components.
 * Returns null if the chord cannot be parsed.
 */
const parseChordForMusicXML = (
  symbol: string
): {
  root: string;
  alter: number;
  kind: string;
  bass?: { step: string; alter: number };
  degrees: MusicXmlDegree[];
} | null => {
  // Handle slash chords (e.g., "C/E")
  let chordPart = symbol;
  let bassPart: string | null = null;

  if (symbol.includes('/')) {
    const parts = symbol.split('/');
    chordPart = parts[0];
    bassPart = parts[1] || null;
  }

  // Extract root note (letter + optional accidental)
  const rootMatch = chordPart.match(/^([A-G])([#b]?)/);
  if (!rootMatch) return null;

  const rootStep = rootMatch[1];
  const rootAccidental = rootMatch[2];
  const rootAlter = rootAccidental === '#' ? 1 : rootAccidental === 'b' ? -1 : 0;

  // Extract quality/kind from the rest of the symbol
  const qualityPart = chordPart.slice(rootMatch[0].length);
  const qualityKey = qualityPart.replace(/^M/, 'maj');

  // Find the matching kind (try longer suffixes first)
  const sortedKinds = Object.keys(CHORD_KIND_MAP).sort((a, b) => b.length - a.length);
  let kind = 'major';
  let matchedSuffix = '';
  for (const suffix of sortedKinds) {
    if (suffix && qualityKey.startsWith(suffix)) {
      kind = CHORD_KIND_MAP[suffix];
      matchedSuffix = suffix;
      break;
    }
  }
  // If no suffix matched but qualityPart is empty, it's major
  if (qualityKey === '') {
    kind = 'major';
  }

  const degrees: MusicXmlDegree[] = [];
  const residualQuality = qualityKey.slice(matchedSuffix.length);
  for (const match of residualQuality.matchAll(/add(9|11|13)|sus([24])|([#b])([59]|11|13)/g)) {
    if (match[1]) {
      degrees.push({ value: Number(match[1]), alter: 0, type: 'add' });
    } else if (match[2]) {
      degrees.push({ value: Number(match[2]), alter: 0, type: 'add' });
    } else {
      degrees.push({
        value: Number(match[4]),
        alter: match[3] === '#' ? 1 : -1,
        type: 'alter',
      });
    }
  }

  const result: {
    root: string;
    alter: number;
    kind: string;
    bass?: { step: string; alter: number };
    degrees: MusicXmlDegree[];
  } = {
    root: rootStep,
    alter: rootAlter,
    kind,
    degrees,
  };

  // Parse bass note if present
  if (bassPart) {
    const bassMatch = bassPart.match(/^([A-G])([#b]?)/);
    if (bassMatch) {
      const bassStep = bassMatch[1];
      const bassAccidental = bassMatch[2];
      const bassAlter = bassAccidental === '#' ? 1 : bassAccidental === 'b' ? -1 : 0;
      result.bass = { step: bassStep, alter: bassAlter };
    }
  }

  return result;
};

/**
 * Generate MusicXML <harmony> element for a chord symbol.
 */
/** Whether a chord symbol can be written as a `<harmony>`: one that cannot is left out. */
export const canWriteHarmony = (symbol: string): boolean => parseChordForMusicXML(symbol) !== null;

const generateHarmonyElement = (chord: ChordSymbol): string => {
  const parsed = parseChordForMusicXML(chord.symbol);
  if (!parsed) return '';

  let xml = `
    <harmony>
      <root>
        <root-step>${parsed.root}</root-step>${
          parsed.alter !== 0
            ? `
        <root-alter>${parsed.alter}</root-alter>`
            : ''
        }
      </root>
      <kind>${parsed.kind}</kind>`;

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
      <degree>
        <degree-value>${degree.value}</degree-value>
        <degree-alter>${degree.alter}</degree-alter>
        <degree-type>${degree.type}</degree-type>
      </degree>`;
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
  // An empty bar is written as one whole-bar rest, which can carry a symbol on beat 0.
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
        const chord = chordPlan.chordAt(staffIndex, mIndex, 0);
        if (chord) xml += generateHarmonyElement(chord);
        xml += renderFullMeasureRest(measureSpanQuants, divisions, staffNumber);
        return;
      }

      // Local quant position within the measure, to find the chord symbol placed on each event.
      let localQuant = 0;

      events.forEach((event: ScoreEvent, eventIndex: number) => {
        const chord = chordPlan.chordAt(staffIndex, mIndex, localQuant);
        if (chord) xml += generateHarmonyElement(chord);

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
