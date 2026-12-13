/**
 * ChordQuants - Valid position calculation and orphan detection.
 *
 * Handles chord positioning relative to score events.
 * Returns measure-local positions for robust measure operations.
 *
 * @tested src/__tests__/services/ChordService.test.ts
 */

import type { ChordSymbol, Measure, Score } from '@/types';
import { getNoteDuration, isReservedSlot } from '@/utils/core';
import type { ChordPosition } from '@/utils/chord/queries';
import { getMeasureCapacity } from '@/constants';

/**
 * Snap a running quant sum to a fine grid to kill IEEE-754 drift from accumulating tuplet-member
 * durations (e.g. 16/3 + 16/3 + 16/3), while preserving genuine fractional tuplet anchors. The
 * anchor grid and the position probe both go through this so a chord just after a tuplet isn't
 * dropped as orphaned over a sub-nanoquant mismatch.
 */
export const quantizeChordAnchor = (q: number): number => Math.round(q * 1000) / 1000;

// ============================================================================
// MEASURE CAPACITY (TILING)
// ============================================================================

/**
 * Computes the total quant span occupied by a measure's events.
 *
 * This is the sum of every event's duration in quants. Chord-anchor positions
 * within a measure are the running prefix-sums of these same durations, so a
 * measure's anchor grid tiles exactly `[0, getMeasureSpan)` with no gaps and no
 * overlap — provided each event duration is itself an exact quant value.
 *
 * @param measure - The measure to measure
 * @returns Total event span in quants (0 for an empty measure)
 */
export const getMeasureSpan = (measure: Measure): number => {
  let span = 0;
  for (const event of measure.events) {
    span += getNoteDuration(event.duration, event.dotted, event.tuplet);
  }
  return span;
};

/**
 * Computes the nominal quant capacity of a measure for a given time signature.
 *
 * Capacity is the time signature's measure width (e.g. 64 for 4/4, 48 for 3/4
 * and 6/8). A correctly-filled (non-pickup) measure's events must tile this
 * capacity exactly: `getMeasureSpan(measure) === getMeasureQuantCapacity(ts)`.
 *
 * @param timeSignature - Time signature string (e.g. '4/4')
 * @returns Measure capacity in quants
 */
export const getMeasureQuantCapacity = (timeSignature: string): number =>
  getMeasureCapacity(timeSignature);

// ============================================================================
// VALID POSITION CALCULATION
// ============================================================================

/**
 * Get the positions the editor offers for a chord: every one where at least one staff has an event
 * (note or rest) starting. A chord may also stand inside a held note (`isValidChordPosition`), but
 * those positions have no end, and nothing on the page marks them.
 *
 * @param score - The score to analyze
 * @returns Map of measure index to set of valid local quants within that measure
 */
export const getValidChordQuants = (score: Score): Map<number, Set<number>> => {
  const validPositions = new Map<number, Set<number>>();

  for (const staff of score.staves) {
    for (let measureIndex = 0; measureIndex < staff.measures.length; measureIndex++) {
      const measure = staff.measures[measureIndex];
      let localQuant = 0;

      // Ensure measure entry exists
      if (!validPositions.has(measureIndex)) {
        validPositions.set(measureIndex, new Set<number>());
      }
      const measureQuants = validPositions.get(measureIndex)!;

      for (const event of measure.events) {
        // All events (notes and notated rests) are valid chord anchor points — but NOT a
        // reserved tuplet slot (#242): it draws nothing, so a chord must not float over it.
        // It still advances localQuant (it occupies its footprint).
        if (!isReservedSlot(event)) measureQuants.add(quantizeChordAnchor(localQuant));
        localQuant += getNoteDuration(event.duration, event.dotted, event.tuplet);
      }
    }
  }

  return validPositions;
};

/**
 * Check if a chord may stand at a position: some staff has a note or rest there, on its start or
 * held through it. A reserved tuplet slot is neither.
 */
export const isValidChordPosition = (score: Score, measure: number, quant: number): boolean => {
  const stood = quantizeChordAnchor(quant);
  return score.staves.some((staff) => {
    let end = 0;
    return staff.measures[measure]?.events.some((event) => {
      const start = end;
      end += getNoteDuration(event.duration, event.dotted, event.tuplet);
      return (
        !isReservedSlot(event) &&
        quantizeChordAnchor(start) <= stood &&
        stood < quantizeChordAnchor(end)
      );
    });
  });
};

// ============================================================================
// STRUCTURAL RE-ANCHORING (#242)
// ============================================================================

/**
 * Re-anchor chords when a measure is INSERTED at `insertedIndex`: every chord at or after that
 * bar moves one bar later so the harmony stays over the same music. Anchors are measure-local,
 * so this is an exact index shift — no global-quant round-trip needed.
 */
export const shiftChordsForInsertedMeasure = (
  chordTrack: ChordSymbol[] | undefined,
  insertedIndex: number
): ChordSymbol[] | undefined => {
  if (!chordTrack?.length) return chordTrack;
  return chordTrack.map((chord) =>
    chord.measure >= insertedIndex ? { ...chord, measure: chord.measure + 1 } : chord
  );
};

/**
 * Re-anchor chords when the measure at `deletedIndex` is REMOVED: chords anchored in that bar
 * are dropped (their anchor is gone); chords after it move one bar earlier.
 */
export const shiftChordsForDeletedMeasure = (
  chordTrack: ChordSymbol[] | undefined,
  deletedIndex: number
): ChordSymbol[] | undefined => {
  if (!chordTrack?.length) return chordTrack;
  return chordTrack
    .filter((chord) => chord.measure !== deletedIndex)
    .map((chord) =>
      chord.measure > deletedIndex ? { ...chord, measure: chord.measure - 1 } : chord
    );
};

/** Where each measure of a staff starts in its music, in quants; the end of the last one closes. */
const getMusicStarts = (measures: Measure[]): number[] =>
  measures.reduce(
    (starts, measure, index) => [
      ...starts,
      quantizeChordAnchor(starts[index] + getMeasureSpan(measure)),
    ],
    [0]
  );

/**
 * Move the chords with the music after it is re-barred. New bar lines change neither the order nor
 * the length of the events, so a chord that stood so many quants into the music of a staff stands
 * there still. One over a measure with no music at its position goes: re-barring closes such gaps.
 *
 * @param before - Score before the change; its chord track is the one that is moved
 * @param after - Score with the same events in new measures
 * @returns `after` with the chord track of `before`, moved
 *
 * @tested src/__tests__/commands/chordReanchor.test.ts
 */
export const moveChordsWithBarlines = (before: Score, after: Score): Score => {
  if (!before.chordTrack?.length) return after;

  const startsBefore = before.staves.map((staff) => getMusicStarts(staff.measures));
  const startsAfter = after.staves.map((staff) => getMusicStarts(staff.measures));

  const chordTrack = before.chordTrack.flatMap((chord) => {
    const staffIndex = startsBefore.findIndex(
      (starts) => starts[chord.measure] + chord.quant < starts[chord.measure + 1]
    );
    if (staffIndex === -1) return [];
    const stood = quantizeChordAnchor(startsBefore[staffIndex][chord.measure] + chord.quant);
    const starts = startsAfter[staffIndex];
    const measure = starts.findIndex((start, index) => start <= stood && stood < starts[index + 1]);
    return [{ ...chord, measure, quant: quantizeChordAnchor(stood - starts[measure]) }];
  });
  return { ...after, chordTrack };
};

// ============================================================================
// FOLLOWING EVENTS INSIDE A MEASURE
// ============================================================================

/** Each event of a measure with the anchor position it starts on, in order. */
const getEventStarts = (measure: Measure): { id: string; start: number }[] => {
  let quant = 0;
  return measure.events.map((event) => {
    const start = quantizeChordAnchor(quant);
    quant += getNoteDuration(event.duration, event.dotted, event.tuplet);
    return { id: event.id, start };
  });
};

/**
 * Where a chord over the music of `measure` goes once the events of that measure start at
 * `landed`: it keeps its distance from the last surviving event before it (from the bar line, if
 * there is none). When the next surviving event now starts there or earlier, the time the chord
 * stood on is gone, and it goes to that event.
 */
const followEvents = (
  chord: ChordSymbol,
  measure: Measure,
  landed: Map<string, ChordPosition>
): ChordPosition => {
  const stood = quantizeChordAnchor(chord.quant);
  const survivors = getEventStarts(measure).filter(({ id }) => landed.has(id));
  const before = survivors.filter(({ start }) => start <= stood).pop();
  const after = survivors.find(({ start }) => start > stood);

  const origin = before ? landed.get(before.id)! : { measure: chord.measure, quant: 0 };
  const quant = quantizeChordAnchor(origin.quant + stood - (before?.start ?? 0));
  const next = after && landed.get(after.id)!;
  return next?.measure === origin.measure && next.quant <= quant
    ? next
    : { measure: origin.measure, quant };
};

/**
 * Move the chords with the notes after an edit inside a measure.
 *
 * Anchors are measure-local, so an edit that moves the later events of a measure (a delete, a new
 * length, an insert, a tuplet made or removed) would leave every later chord over other notes, or
 * over none. The rule is that each note which survives keeps the harmony that sounded over it:
 * - a chord goes where its event goes, and one inside a held note keeps its distance from the
 *   start of that note;
 * - a chord whose time is gone (its note was deleted, or no longer lasts that long) goes to the
 *   event that now stands there, unless that one brings its own chord: of several, the last counts;
 * - a chord over the empty room at the end of a measure stays on its beat, as nothing moves there,
 *   but gives way to one that comes with a note. The chord of a deleted last note ends up so;
 * - where another staff has notes in the measure and was not edited, the beats have not moved, and
 *   neither does any chord.
 *
 * @param before - Score before the edit; its chord track is the one that is moved
 * @param after - Score after the edit, with the same staves
 * @returns `after` with the chord track of `before`, moved (the very same track if nothing moved)
 *
 * @tested src/__tests__/commands/chordReanchor.test.ts
 */
export const moveChordsWithEvents = (before: Score, after: Score): Score => {
  const { chordTrack } = before;
  if (!chordTrack?.length) return after;

  const isEdited = (staffIndex: number, measureIndex: number): boolean =>
    before.staves[staffIndex].measures[measureIndex] !==
    after.staves[staffIndex].measures[measureIndex];

  // Where each event of the edited measures starts now, by its id: it may be in another measure.
  const landedByStaff = after.staves.map((staff, staffIndex) => {
    const landed = new Map<string, ChordPosition>();
    staff.measures.forEach((measure, measureIndex) => {
      if (!isEdited(staffIndex, measureIndex)) return;
      for (const { id, start } of getEventStarts(measure)) {
        if (id) landed.set(id, { measure: measureIndex, quant: start });
      }
    });
    return landed;
  });

  const untouched: ChordSymbol[] = []; // chords of measures whose beats have not moved
  const placed = new Map<string, ChordSymbol>(); // the others, by the position they come to

  for (const chord of chordTrack) {
    const bars = before.staves.map((staff) => staff.measures[chord.measure]);
    const edited = bars.findIndex((_, staffIndex) => isEdited(staffIndex, chord.measure));
    const isHeld = bars.some(
      (bar, staffIndex) =>
        !isEdited(staffIndex, chord.measure) && bar?.events.some((event) => !event.isRest)
    );
    if (edited === -1 || isHeld) {
      untouched.push(chord);
      continue;
    }

    const stood = { measure: chord.measure, quant: quantizeChordAnchor(chord.quant) };
    const isOverMusic = stood.quant < quantizeChordAnchor(getMeasureSpan(bars[edited]));
    const { measure, quant } = isOverMusic
      ? followEvents(chord, bars[edited], landedByStaff[edited])
      : stood;
    const key = `${measure}:${quant}`;
    if (!isOverMusic && placed.has(key)) continue;
    const stays = measure === stood.measure && quant === stood.quant;
    placed.set(key, stays ? chord : { ...chord, measure, quant });
  }

  const moved = [...untouched, ...placed.values()].sort(
    (a, b) => a.measure - b.measure || a.quant - b.quant
  );
  const isSame =
    moved.length === chordTrack.length && moved.every((chord, i) => chord === chordTrack[i]);
  const next = isSame ? chordTrack : moved;
  return next === after.chordTrack ? after : { ...after, chordTrack: next };
};
