import { NOTE_TYPES, KEY_SIGNATURES, REPEAT_TIMES, getTimeSymbol } from '@/constants';
import { findEndingAt, findRepeatSign } from '@/services/repeats/RepeatStructure';
import { exportBarEvents, metadataForExport } from './exportNormalize';
import { canWriteAbcChord, chordExportPlan } from './chordPlacement';
import {
  getActiveStaff,
  Score,
  ScoreEvent,
  Measure,
  Staff,
  Note,
  ScoreMetadata,
} from '@/types';
import { isRestEvent, getNoteDuration } from '@/utils/core';
import { hasTieTarget } from '@/utils/ties';
import { Note as TonalNote } from 'tonal';
import { canonicalizeKeySignature } from '@/utils/keyResolution';
import { MeasureAccidentalState, keySignatureAltForLetter } from '@/utils/accidentalContext';
import { sumQuants } from '@/utils/tuplet';

/**
 * Convert an internal key string ('C', 'G', 'Bb', 'F#', 'Em', 'Dm') to a valid
 * ABC K: field value. Internal minor keys carry an 'm' suffix; ABC accepts the
 * bare letter form (e.g. 'Em', 'Dm') directly. Unknown keys fall back to 'C'.
 */
const abcKeySignature = (keySig: string): string => {
  return KEY_SIGNATURES[keySig] ? keySig : 'C';
};

/**
 * Maps an alteration to its ABC accidental token. 0 is a cancelling natural.
 */
const abcAccidentalToken = (alt: number): string => {
  switch (alt) {
    case 2:
      return '^^';
    case 1:
      return '^';
    case -1:
      return '_';
    case -2:
      return '__';
    case 0:
    default:
      return '='; // natural cancels a prior sharp/flat (key sig or earlier note)
  }
};

/**
 * Export score metadata to ABC header fields.
 */
const exportMetadata = (metadata: ScoreMetadata): string[] => {
  const lines: string[] = [];

  // T: - Title (required)
  lines.push(`T:${metadata.title}`);

  // C: - Composer (optional)
  if (metadata.composer) {
    lines.push(`C:${metadata.composer}`);
  }

  // Z: - Transcription (used for lyricist)
  if (metadata.lyricist) {
    lines.push(`Z:Lyricist: ${metadata.lyricist}`);
  }

  // N: - Notes (used for copyright)
  if (metadata.copyright) {
    lines.push(`N:${metadata.copyright}`);
  }

  return lines;
};

const gcd = (a: number, b: number): number => (b === 0 ? Math.abs(a) : gcd(b, a % b));

const meterForQuants = (quants: number): string | null => {
  if (!Number.isFinite(quants) || quants <= 0) return null;

  // Internal quants use 64 per whole note. Reduce the occupied pickup span to
  // the ABC M:n/d meter fraction; e.g. 16 quants -> M:1/4, 24 -> M:3/8.
  const numerator = Math.round(quants);
  if (Math.abs(numerator - quants) > 1e-6) return null;
  const divisor = gcd(numerator, NOTE_TYPES.whole.duration);
  return `${numerator / divisor}/${NOTE_TYPES.whole.duration / divisor}`;
};

/** The meter a pickup bar is written under: the length of what is written in it. */
const pickupMeterFor = (events: ScoreEvent[]): string | null => {
  const { quants, partialTuplet } = sumQuants(events);
  if (partialTuplet) return null;
  return meterForQuants(quants);
};

/** Measures written on one line of the tune body. */
const MEASURES_PER_LINE = 4;

/** The colons of a repeat sign: one for a section played twice, one more for every time after. */
const repeatColons = (times: number = REPEAT_TIMES.DEFAULT): string => ':'.repeat(times - 1);

/**
 * The `|:` in front of a measure, or nothing. It has as many colons as the `:|` that closes its
 * section (`|:: … ::|`), which is the next sign after it unless that opens another section.
 */
const startRepeatSign = (score: Score, measureIndex: number): string => {
  if (!findRepeatSign(score, 'start', measureIndex)) return '';
  const [next] = [...(score.repeatSigns ?? [])]
    .filter((sign) => sign.measureIndex + (sign.type === 'end' ? 1 : 0) > measureIndex)
    .sort((a, b) => a.measureIndex - b.measureIndex || (a.type === 'start' ? -1 : 1));
  return `|${repeatColons(next?.times)}`;
};

/**
 * The bar line after a measure, with the `|:` of the next one if that is on the same line. An
 * ending that the music runs out of is closed with `||`: ABC has no other way to say where it ends.
 */
const barLineAfter = (score: Score, measureIndex: number, isLastMeasure: boolean): string => {
  const endSign = findRepeatSign(score, 'end', measureIndex);
  const endsLine = isLastMeasure || (measureIndex + 1) % MEASURES_PER_LINE === 0;
  const startSign = endsLine ? '' : startRepeatSign(score, measureIndex + 1);
  if (endSign) {
    const bar = `${repeatColons(endSign.times)}|${startSign.slice(1)}`;
    return bar === ':|:' ? '::' : bar; // the usual spelling, which every reader knows
  }
  if (startSign) return startSign;
  if (isLastMeasure) return '|]';
  return findEndingAt(score, measureIndex)?.endMeasureIndex === measureIndex ? '||' : '|';
};

// ABC notation pitch mapping - Algorithmic
const toAbcPitch = (pitch: string, _clef: string = 'treble'): string => {
  // Parse via Tonal (the same parser formatNote uses) rather than a hand-rolled
  // regex, so every spelling Tonal accepts — including 'x' double-sharps (Fx4) and
  // double-flats — yields the correct letter+octave instead of falling back to 'C'.
  const n = TonalNote.get(pitch);
  if (n.empty || !n.letter || n.oct == null) return 'C'; // Fallback

  const letter = n.letter;
  const octave = n.oct;

  // ABC Logic:
  // C4 (Middle C) -> C
  // c (C5) -> c
  // c' (C6) -> c'
  // C, (C3) -> C,

  let abcPitch = '';

  if (octave >= 5) {
    abcPitch = letter.toLowerCase();
    if (octave > 5) {
      abcPitch += "'".repeat(octave - 5);
    }
  } else {
    abcPitch = letter.toUpperCase();
    if (octave < 4) {
      abcPitch += ','.repeat(4 - octave);
    }
  }

  return abcPitch;
};

export const generateABC = (score: Score, bpm: number | undefined): string => {
  // Phase 2: Iterate over all staves
  const staves = score.staves || [getActiveStaff(score)]; // Fallback for safety
  const meterField = getTimeSymbol(score)?.abc ?? (score.timeSignature || '4/4');
  // Canonicalize so a theoretical flat-minor spelling (Db/Gb/Cb minor) emits its
  // representable enharmonic K: field (C#m/F#m/Bm) and drives measure-local
  // accidentals correctly, instead of falling back to C. Feeds both the K: field
  // and keySignatureAltForLetter below so they can never disagree.
  const keySig = canonicalizeKeySignature(score.keySignature || 'C');

  // Each chord symbol goes to the first voice that starts a note or rest on its beat: the top
  // voice whenever it can carry it, otherwise the voice that has the beat (see chordPlacement).
  const chordPlan = chordExportPlan(score, 'abc');
  // What is written for each bar: under-full bars padded with rests (#242), and a short or
  // unmetered bar filled to the length it has in the other voices, so that every voice has the
  // same bars. Never mutates state.
  const barEvents = exportBarEvents(score);

  const metadata = metadataForExport(score);

  // Header
  // Per the ABC standard the K: (key) field is the LAST field of the tune
  // header and signals the start of the tune body. Tempo (Q:) must therefore
  // precede it. Field order: X, T, C/Z/N, M, L, Q, then K last. Without a tempo there is no Q:.
  const lines: string[] = [];
  lines.push('X:1');
  lines.push(...exportMetadata(metadata));
  lines.push(`M:${meterField}`);
  lines.push('L:1/4');
  if (bpm !== undefined && Number.isFinite(bpm) && bpm > 0) lines.push(`Q:1/4=${bpm}`);
  lines.push(`K:${abcKeySignature(keySig)}`);
  let abc = lines.join('\n') + '\n';

  // Staves definition if multiple
  if (staves.length > 1) {
    abc += `%%staves {${staves.map((_, i) => i + 1).join(' ')}}\n`;
  }

  staves.forEach((staff: Staff, staffIndex: number) => {
    const clef = staff.clef || 'treble';
    // ABC notation supports: treble, bass, alto, tenor
    const getAbcClef = (c: string) => {
      switch (c) {
        case 'bass':
          return 'bass';
        case 'alto':
          return 'alto';
        case 'tenor':
          return 'tenor';
        default:
          return 'treble';
      }
    };
    const abcClef = getAbcClef(clef);
    const voiceId = staffIndex + 1;

    // Voice Header
    abc += `V:${voiceId} clef=${abcClef}\n`;

    staff.measures.forEach((measure: Measure, measureIndex: number) => {
      // Track local quant position within the measure
      let localQuant = 0;
      const events = barEvents(measure, measureIndex);
      const isPickup = measure.isPickup === true && measureIndex === 0;
      const pickupMeter = isPickup ? pickupMeterFor(events) : null;
      const shouldRestoreMeter =
        measureIndex === 1 &&
        staff.measures[0]?.isPickup === true &&
        pickupMeterFor(barEvents(staff.measures[0], 0)) != null;

      // Measure-local accidental ledger: accidentals persist to the barline and
      // are cancelled with '='; reset for every new measure.
      const accidentalState = new MeasureAccidentalState();

      const startSign =
        measureIndex % MEASURES_PER_LINE === 0 ? startRepeatSign(score, measureIndex) : '';
      if (startSign) abc += `${startSign} `;
      const ending = findEndingAt(score, measureIndex);
      if (ending?.startMeasureIndex === measureIndex) abc += `[${ending.numbers.join(',')} `;

      if (pickupMeter) {
        abc += `[M:${pickupMeter}]`;
      } else if (shouldRestoreMeter) {
        abc += `[M:${meterField}]`;
      }

      events.forEach((event: ScoreEvent, eventIndex: number) => {
        // Calculate Duration
        let durationString = '';
        const base = NOTE_TYPES[event.duration]?.abcDuration || '';

        if (event.dotted) {
          // Handle dotted durations explicitly
          switch (event.duration) {
            case 'whole':
              durationString = '6';
              break;
            case 'half':
              durationString = '3';
              break;
            case 'quarter':
              durationString = '3/2';
              break;
            case 'eighth':
              durationString = '3/4';
              break;
            case 'sixteenth':
              durationString = '3/8';
              break;
            case 'thirtysecond':
              durationString = '3/16';
              break;
            case 'sixtyfourth':
              durationString = '3/32';
              break;
            default:
              durationString = base;
          }
        } else {
          durationString = base;
        }

        let prefix = '';

        // Chord symbol placed on this event (see chordPlacement).
        const chord = chordPlan.chordAt(staffIndex, measureIndex, localQuant);
        if (chord && canWriteAbcChord(chord.symbol)) prefix += `"${chord.symbol}"`;

        // Handle Tuplets. Use the explicit (p:q:r form so non-triplet ratios
        // export correctly: (5:4:5 = 5 notes in the time of 4, for 5 notes.
        // The bare (5 shorthand would mean "5 in the time of 2", which is wrong.
        if (event.tuplet && event.tuplet.position === 0) {
          const [actual, normal] = event.tuplet.ratio;
          prefix += `(${actual}:${normal}:${event.tuplet.groupSize}`;
        }

        if (isRestEvent(event)) {
          // Rest
          abc += `${prefix}z${durationString} `;
        } else {
          // Notes/Chords.
          // The accidental prefix is derived from the PITCH spelling (contract
          // C1) together with the key signature and the measure-local ledger.
          const formatNote = (n: Note) => {
            if (!n.pitch) return '';

            // Derive sounding alteration + letter/octave from the SPN spelling.
            const parsed = TonalNote.get(n.pitch);
            const letter = parsed.letter || n.pitch.charAt(0);
            const fallbackOct = parseInt(n.pitch.replace(/[^0-9-]/g, ''), 10);
            const octave = parsed.oct ?? (Number.isFinite(fallbackOct) ? fallbackOct : 4);
            const alt = Number.isFinite(parsed.alt) ? parsed.alt : 0;

            // The note's display policy (#236) can force or hide the glyph.
            // In ABC the accidental token IS what conveys the pitch (there is no
            // structural <alter>), so 'hide' cannot suppress it without silently
            // turning e.g. C#4 into C-natural — we therefore fall back to 'auto'
            // for 'hide' (best-effort: the policy is not honored, but the sounding
            // pitch is never lost). 'courtesy' has no standard ABC parenthesized
            // form, so it degrades to a plain forced accidental.
            const abcDisplay = n.accidentalDisplay === 'hide' ? 'auto' : n.accidentalDisplay;
            const keyAlt = keySignatureAltForLetter(letter, keySig);
            const decision = accidentalState.resolve(letter, octave, alt, keyAlt, abcDisplay);
            const acc = decision === null ? '' : abcAccidentalToken(decision.alt);

            const pitch = toAbcPitch(n.pitch, clef);
            return `${acc}${pitch}`;
          };

          // Ties: in ABC the hyphen follows the complete note token (pitch +
          // duration), e.g. C2- or [CEG]2-. A single-note event is tied when its
          // note is tied; a chord event is tied when any of its notes is tied.
          // Lane E: emit the tie hyphen only when a tied note actually resolves to a same-pitch
          // successor. ABC has one tie token per event, so partial chord ties flatten to a single
          // '-' (an accepted ABC-spec limitation, not a regression).
          const tieResolves = (n: Note) =>
            !!n.tied &&
            n.pitch != null &&
            hasTieTarget(staff.measures, { measureIndex, eventIndex, pitch: n.pitch });
          if (event.notes.length > 1) {
            const chordContent = event.notes.map(formatNote).join('');
            const tie = event.notes.some(tieResolves) ? '-' : '';
            abc += `${prefix}[${chordContent}]${durationString}${tie} `;
          } else {
            const note = event.notes[0];
            const noteContent = formatNote(note);
            const tie = note && tieResolves(note) ? '-' : '';
            abc += `${prefix}${noteContent}${durationString}${tie} `;
          }
        }

        // Advance local quant position for next event
        localQuant += getNoteDuration(event.duration, event.dotted, event.tuplet);
      });
      // Barline. The final measure of the voice gets a final barline '|]', or its repeat sign.
      const isLastMeasure = measureIndex === staff.measures.length - 1;
      abc += barLineAfter(score, measureIndex, isLastMeasure);
      if (!isLastMeasure) abc += ' ';
      if ((measureIndex + 1) % MEASURES_PER_LINE === 0) abc += '\n';
    });
    // End the voice block on exactly one newline. A blank line ends the tune in ABC, so a voice
    // whose bar count is a multiple of four used to cut every later voice off for other readers.
    if (!abc.endsWith('\n')) abc += '\n';
  });

  return abc;
};
