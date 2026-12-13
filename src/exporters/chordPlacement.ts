/**
 * Where each chord symbol goes in an ABC or MusicXML export.
 *
 * In the editor a chord symbol may sit on any beat where ANY staff starts a note or rest
 * (`getValidChordQuants`). ABC and MusicXML have no free-standing harmony line: a symbol is
 * written into one staff's stream of notes, in front of the event it sits over. Writing symbols
 * only while walking the top staff loses every chord whose beat the top staff holds through — a
 * whole note in the right hand over a left hand that moves.
 *
 * So each chord is given to the first staff, top down, that starts an event on its beat. A
 * chord the top staff can carry stays on the top staff, exactly as before; the others travel in
 * the staff that has the beat, and both importers read them back from there. Each chord is
 * written once, however many staves share its beat.
 *
 * A chord inside a held note, on a beat no staff starts an event on, has a place in MusicXML only:
 * in front of that note, with an `<offset>`. It goes to the first staff that sounds there.
 *
 * @tested src/__tests__/exporters/chordPlacement.test.ts
 */
import type { ChordSymbol, Measure, Score, ScoreEvent } from '@/types';
import { getMeasureCapacity } from '@/constants';
import { getNoteDuration } from '@/utils/core';
import { quantizeChordAnchor } from '@/services/chord/ChordQuants';
import { getMeasureTiming } from '@/services/MeasureTiming';
import { abcBarEvents, padMeasureForExport } from './exportNormalize';

export interface ChordExportPlan {
  /** The chord to write in front of the event starting at `quant` in this staff's bar, if any. */
  chordAt(staffIndex: number, measureIndex: number, quant: number): ChordSymbol | undefined;
  /** The chords to write inside the event starting at `quant` (none if the format cannot). */
  chordsInside(staffIndex: number, measureIndex: number, quant: number): ChordSymbol[];
  /** Chords that cannot be written: no staff has an event to carry them. */
  unplaced: ChordSymbol[];
  /** Chords that are not written because a later chord stands on the same beat. */
  displaced: ChordSymbol[];
}

/**
 * ABC writes a chord symbol between double quotes and has no way to write a quote inside them:
 * one in the symbol would end it early and spill the rest into the tune.
 */
export const canWriteAbcChord = (symbol: string): boolean => !/["\r\n]/.test(symbol);

const slot = (staffIndex: number, measureIndex: number, quant: number): string =>
  `${staffIndex}:${measureIndex}:${quantizeChordAnchor(quant)}`;

/**
 * Plan the chord symbols of `score` for an exporter.
 *
 * @param eventsFor - The events the exporter will actually write for a bar (after any padding),
 *   since those are the places a symbol can be attached to.
 * @param emptyBar - What the exporter writes for a bar with no events: one `'rest'` (which
 *   starts on beat 0 and can carry a symbol) or `'nothing'`.
 * @param canOffset - Whether the format can place a symbol inside the event it is written before.
 */
export const planChordExport = (
  score: Score,
  eventsFor: (measure: Measure, measureIndex: number) => ScoreEvent[],
  emptyBar: 'rest' | 'nothing',
  canOffset = false
): ChordExportPlan => {
  const staves = score.staves ?? [];
  const placed = new Map<string, ChordSymbol>();
  const inside = new Map<string, Set<string>>(); // by the event they start in, keys of `placed`
  const unplaced: ChordSymbol[] = [];
  const displaced: ChordSymbol[] = [];
  const barSpans = getMeasureTiming(score, true).spans;

  // The beats each staff starts an event on, with the beat it lasts to, per bar, worked out only
  // for bars with a chord.
  const starts = new Map<string, Map<number, number>>();
  const startsOf = (staffIndex: number, measureIndex: number): Map<number, number> | null => {
    const measure = staves[staffIndex]?.measures[measureIndex];
    if (!measure) return null;
    const key = `${staffIndex}:${measureIndex}`;
    let known = starts.get(key);
    if (!known) {
      known = new Map<number, number>();
      const events = eventsFor(measure, measureIndex);
      if (events.length === 0 && emptyBar === 'rest') known.set(0, barSpans[measureIndex]);
      let at = 0;
      for (const event of events) {
        const start = quantizeChordAnchor(at);
        at += getNoteDuration(event.duration, event.dotted, event.tuplet);
        known.set(start, quantizeChordAnchor(at));
      }
      starts.set(key, known);
    }
    return known;
  };

  /** The staff that carries a chord, and the start of the event it is written in front of. */
  const findCarrier = (
    measureIndex: number,
    quant: number
  ): { staffIndex: number; start: number } | null => {
    const onStart = staves.findIndex((_, index) => startsOf(index, measureIndex)?.has(quant));
    if (onStart !== -1) return { staffIndex: onStart, start: quant };
    if (!canOffset) return null;
    for (let staffIndex = 0; staffIndex < staves.length; staffIndex++) {
      for (const [start, end] of startsOf(staffIndex, measureIndex) ?? []) {
        if (start < quant && quant < end) return { staffIndex, start };
      }
    }
    return null;
  };

  for (const chord of score.chordTrack ?? []) {
    const quant = quantizeChordAnchor(chord.quant);
    const carrier = findCarrier(chord.measure, quant);
    if (!carrier) {
      unplaced.push(chord);
      continue;
    }
    // Two chords on one beat: the later one is written, as before.
    const key = slot(carrier.staffIndex, chord.measure, quant);
    const earlier = placed.get(key);
    if (earlier && earlier !== chord) displaced.push(earlier);
    placed.set(key, chord);
    if (carrier.start !== quant) {
      const event = slot(carrier.staffIndex, chord.measure, carrier.start);
      inside.set(event, (inside.get(event) ?? new Set()).add(key));
    }
  }

  // A chord object listed more than once can be displaced and then written after all.
  const written = new Set(placed.values());
  return {
    chordAt: (staffIndex, measureIndex, quant) => placed.get(slot(staffIndex, measureIndex, quant)),
    chordsInside: (staffIndex, measureIndex, quant) =>
      [...(inside.get(slot(staffIndex, measureIndex, quant)) ?? [])].map((key) => placed.get(key)!),
    unplaced,
    displaced: [...new Set(displaced)].filter((chord) => !written.has(chord)),
  };
};

/**
 * The plan each exporter writes from. MusicXML can place a symbol inside a held note, and ABC only
 * in front of one. They also differ in an empty bar: MusicXML writes it as one whole-bar rest,
 * where ABC writes rests of the bar's length (or, for a pickup or an unmetered bar every staff
 * leaves empty, nothing at all).
 */
export const chordExportPlan = (score: Score, format: 'abc' | 'musicxml'): ChordExportPlan => {
  if (format === 'abc') return planChordExport(score, abcBarEvents(score), 'nothing');
  const capacity = getMeasureCapacity(score.timeSignature || '4/4');
  return planChordExport(
    score,
    (measure) => (measure.events.length === 0 ? [] : padMeasureForExport(measure, capacity)),
    'rest',
    true
  );
};
