/**
 * Entry API Methods
 *
 * Factory for creating programmatic API methods for note/rest creation,
 * tuplets, and ties. Used by the MusicEditorAPI.
 *
 * @see MusicEditorAPI
 */
import { MusicEditorAPI } from '@/api.types';
import { APIContext } from './types';
import { Measure, ScoreEvent } from '@/types';
import { AddEventCommand } from '@/commands/AddEventCommand';
import { AddNoteToEventCommand } from '@/commands/AddNoteToEventCommand';
import { DeleteEventCommand } from '@/commands/DeleteEventCommand';
import { EventBatchCommand } from '@/commands/EventBatchCommand';
import { FillReservedSlotCommand } from '@/commands/FillReservedSlotCommand';
import { InsertTupletMemberCommand } from '@/commands/InsertTupletMemberCommand';
import { InsertEventCommand } from '@/commands/InsertEventCommand';
import { getTupletRun, eventsWithoutTuplet } from '@/utils/tupletEdit';
import { ApplyTupletCommand } from '@/commands/TupletCommands';
import { RemoveTupletCommand } from '@/commands/RemoveTupletCommand';
import { UpdateNoteCommand } from '@/commands/UpdateNoteCommand';
import { AddMeasureCommand } from '@/commands/MeasureCommands';
import type { Command } from '@/commands/types';
import { isBag, isValidPitch, parseDuration, show } from '@/utils/validation';
import { refuse, type RefusalCode } from '@/refusals';
import { noteId, eventId as createEventId } from '@/utils/id';
import { createNotePayload } from '@/utils/entry';
import {
  calculateInsertionQuant,
  getRemainingCapacity,
  getOverwritePlan,
  createRestsForRange,
} from '@/utils/entry/insertion';
import { getBreakdownOfQuants, getNoteDuration } from '@/utils/core';
import { isValidTupletRatio, isUniformTupletSelection, sumQuants } from '@/utils/tuplet';
import { hasTieTarget } from '@/utils/ties';
import { getMeasureCapacity } from '@/constants';

/**
 * Entry method names provided by this factory
 */
type EntryMethodNames =
  | 'addNote'
  | 'addRest'
  | 'addTone'
  | 'makeTuplet'
  | 'unmakeTuplet'
  | 'toggleTie'
  | 'setTie'
  | 'setInputMode'
  | 'setEntry';

// ============================================================================
// Internal Types
// ============================================================================

interface InsertEventConfig {
  isRest: boolean;
  pitch: string | null;
  duration: string;
  dotted: boolean;
  mode: 'overwrite' | 'insert';
}

interface InsertionLoopState {
  /**
   * What is left of the value after it ran over a barline, in quants; null on the first pass,
   * which writes the value as it was asked for.
   */
  remainder: number | null;
  warnings: string[];
  info: string[];
  /** When true, next iteration should start at quant 0 (not append) */
  isOverflowContinuation: boolean;
}

// ============================================================================
// Core Insertion Logic (DRY - shared by addNote and addRest)
// ============================================================================

/**
 * Computes the start quant for insertion based on current selection.
 *
 * With the "advance cursor" model:
 * - If event is selected → insert AT that position (overwrite mode)
 * - If no event selected → append to end of measure
 *
 * After insertion, the cursor is advanced to the NEXT position,
 * enabling natural sequential chaining (addNote().addNote()).
 */
function computeStartQuant(measure: Measure, selectedEventId: string | null): number {
  if (selectedEventId) {
    // Insert AT the selected event's position (overwrite mode)
    return calculateInsertionQuant(measure, selectedEventId) ?? 0;
  }

  // No event selected - append to end of measure
  const events = measure.events;
  if (events.length === 0) {
    return 0;
  }

  const lastEvent = events[events.length - 1];
  const lastStart = calculateInsertionQuant(measure, lastEvent.id) ?? 0;
  return lastStart + getNoteDuration(lastEvent.duration, lastEvent.dotted, lastEvent.tuplet);
}

/**
 * Container-aware fill of a tuplet's RESERVED free slot (#242), shared by addNote/addRest. Uses the
 * same path as the UI (InsertTupletMemberCommand end-fill) so it always packs to the FIRST free slot
 * and renumbers — the old in-place FillReservedSlotCommand left a hole when a non-first reserved slot
 * was targeted. Returns the command plus the ids to select.
 */
const buildReservedFill = (
  measure: Measure,
  slot: ScoreEvent,
  note: { id: string; pitch: string | null; isRest?: boolean },
  measureIndex: number,
  staffIndex: number
): { command: InsertTupletMemberCommand; eventId: string; noteId: string } => {
  const slotIdx = measure.events.findIndex((e) => e.id === slot.id);
  const run = getTupletRun(measure.events, slotIdx)!;
  const realCount = measure.events.slice(run.start, run.end + 1).filter((e) => !e.reserved).length;
  const evId = createEventId();
  const newMember: ScoreEvent = {
    id: evId,
    duration: slot.duration,
    dotted: slot.dotted,
    isRest: note.pitch === null,
    notes: [note],
  };
  return {
    command: new InsertTupletMemberCommand(measureIndex, slot.id, realCount, newMember, staffIndex),
    eventId: evId,
    noteId: note.id,
  };
};

/**
 * The refusal for a note value `parseDuration` does not know. Entry methods return it before they
 * open a transaction or move the selection, so a refused call leaves nothing behind.
 */
const invalidDuration = (method: 'addNote' | 'addRest', duration: unknown) => ({
  method,
  ...refuse('INVALID_DURATION', {
    message: `Invalid duration: ${show(duration)}`,
    details: { duration },
  }),
});

/**
 * `quants` as note values that add up to exactly that, largest first. A span off the 64th-note
 * grid (half of a dotted sixty-fourth, say) has no such spelling: the entry is refused rather
 * than written short.
 */
const UNSPLITTABLE =
  'This value cannot be split across the barline here: a part would be shorter than a sixty-fourth note';

/** `quants` as note values, or null when it is off the 64th-note grid. */
const spell = (quants: number) => {
  // A bar of tuplets adds up a hair off the grid (seven 7:4 eighths make 31.999999999999993).
  const onGrid = Math.round(quants);
  if (Math.abs(onGrid - quants) > 1e-6) return null;
  const parts = getBreakdownOfQuants(onGrid);
  return parts.reduce((sum, part) => sum + part.quants, 0) === onGrid ? parts : null;
};

const exactParts = (quants: number) => {
  const parts = spell(quants);
  if (!parts) throw new Error(UNSPLITTABLE);
  return parts;
};

/**
 * The room left in a bar, with a bar that is full but for a rounding error counted as full:
 * tuplets add up a hair short of the grid (two 7:4 septuplets come to 63.99999999999998).
 */
const roomLeft = (capacity: number) => (capacity < 1e-6 ? 0 : capacity);

/**
 * Why the value cannot be entered at the cursor, or null: it would have to be split at the
 * barline into a part with no spelling. Asked BEFORE anything is written or the cursor moves, so
 * a refusal leaves the score, the selection and any transaction the host has open as they were.
 */
const findSplitProblem = (ctx: APIContext, duration: string, dotted: boolean): string | null => {
  const sel = ctx.getSelection();
  const score = ctx.getScore();
  const staff = score.staves[sel.measureIndex === null ? 0 : sel.staffIndex];
  const measure = staff?.measures[sel.measureIndex ?? 0];
  if (!measure) return null; // the entry itself reports a missing staff or measure
  const capacity = roomLeft(
    getRemainingCapacity(
      measure,
      computeStartQuant(measure, sel.eventId),
      getMeasureCapacity(score.timeSignature)
    )
  );
  const noteQuants = getNoteDuration(duration, dotted);
  // It fits, or the bar is full and the whole value goes to the next one: nothing to split.
  if (noteQuants <= capacity || capacity <= 0) return null;
  return spell(capacity) && spell(noteQuants - capacity) ? null : UNSPLITTABLE;
};

/**
 * Unified event insertion logic shared by addNote and addRest.
 * This eliminates the 95% code duplication between the two methods.
 *
 * Returns the state (warnings, info) so caller can set result AFTER commit.
 */
function executeInsertion(
  ctx: APIContext,
  api: MusicEditorAPI,
  config: InsertEventConfig
): InsertionLoopState {
  const { getScore, getSelection, syncSelection, dispatch } = ctx;

  const state: InsertionLoopState = {
    remainder: null,
    warnings: [],
    info: [],
    isOverflowContinuation: false,
  };

  // Overflow loop - handles note splitting across measures
  while (true) {
    const sel = getSelection();
    let staffIndex = sel.staffIndex;
    let measureIndex = sel.measureIndex;

    if (measureIndex === null) {
      staffIndex = 0;
      measureIndex = 0;
    }

    const staff = getScore().staves[staffIndex];
    if (!staff) throw new Error('No staff found');

    // Capture original measure state BEFORE any modifications
    const originalMeasure = staff.measures[measureIndex];
    if (!originalMeasure) throw new Error(`Measure ${measureIndex} not found`);

    // Capture and clear overflow continuation flag to avoid relying on mutable shared state
    const isOverflowContinuation = state.isOverflowContinuation;
    state.isOverflowContinuation = false; // Reset flag after use

    // Compute insertion point
    // If this is an overflow continuation, start at quant 0 to overwrite existing content
    const startQuant = isOverflowContinuation ? 0 : computeStartQuant(originalMeasure, sel.eventId);

    const capacity = roomLeft(
      getRemainingCapacity(
        originalMeasure,
        startQuant,
        getMeasureCapacity(getScore().timeSignature)
      )
    );
    const noteQuants = state.remainder ?? getNoteDuration(config.duration, config.dotted);

    // Determine what to insert in this measure
    const eventsToInsert: { duration: string; dotted: boolean; tied: boolean }[] = [];
    let remainingQuants = noteQuants;

    if (noteQuants > capacity) {
      if (capacity > 0) {
        const headParts = exactParts(capacity);
        headParts.forEach((p) =>
          eventsToInsert.push({
            duration: p.duration,
            dotted: p.dotted,
            tied: !config.isRest, // Notes get tied, rests don't
          })
        );
        remainingQuants -= capacity;
        state.info.push(
          config.isRest ? 'Rest split across measures' : 'Note split across measures'
        );
      }
      // If capacity is 0, we insert nothing here and move to next measure
    } else if (state.remainder === null) {
      eventsToInsert.push({ duration: config.duration, dotted: config.dotted, tied: false });
      remainingQuants = 0;
    } else {
      // The tail of a value that crossed the barline. It need not be one note value: a whole
      // note entered with a dotted quarter's room left in the bar leaves a half tied to an
      // eighth. Every part is written, each tied to the next.
      const tailParts = exactParts(noteQuants);
      tailParts.forEach((p, index) =>
        eventsToInsert.push({
          duration: p.duration,
          dotted: p.dotted,
          tied: !config.isRest && index < tailParts.length - 1,
        })
      );
      remainingQuants = 0;
    }

    // Process each event to insert
    let currentInsertQuant = startQuant;

    for (const evt of eventsToInsert) {
      const evtQuants = getNoteDuration(evt.duration, evt.dotted);

      // What is removed, the rests that fill a gap and the new event go in as one edit, so that a
      // chord symbol over an overwritten note stays on its beat.
      const steps: Command[] = [];
      const removedIds = new Set<string>();

      // FIX: Store overwrite plan ONCE before any modifications
      if (config.mode === 'overwrite') {
        const overwritePlan = getOverwritePlan(originalMeasure, currentInsertQuant, evtQuants);

        // Delete conflicting events — vanish: true so a tuplet member's quant space actually
        // frees up for the overwriting note, instead of being repacked into a reserved slot
        // (which would leave the bar overfull) (#242).
        if (overwritePlan.toRemove.length > 0) {
          overwritePlan.toRemove.forEach((id) => {
            steps.push(new DeleteEventCommand(measureIndex, id, staffIndex, { vanish: true }));
            removedIds.add(id);
          });
          state.warnings.push(`Overwrote ${overwritePlan.toRemove.length} event(s)`);
        }
      }

      // The fresh measure state, as the deletions will leave it
      const currentEvents = getScore().staves[staffIndex].measures[measureIndex].events.filter(
        (e) => !removedIds.has(e.id)
      );

      // Find insertion index
      let insertIndex = 0;
      let scannedQuant = 0;
      while (insertIndex < currentEvents.length && scannedQuant < currentInsertQuant) {
        const e = currentEvents[insertIndex];
        scannedQuant += getNoteDuration(e.duration, e.dotted, e.tuplet);
        insertIndex++;
      }

      // Fill gap if needed
      if (scannedQuant < currentInsertQuant) {
        const gap = currentInsertQuant - scannedQuant;
        const gapRests = createRestsForRange(gap, createEventId);
        gapRests.forEach((r) => {
          steps.push(
            new AddEventCommand(
              measureIndex,
              true,
              null,
              r.duration,
              r.dotted,
              insertIndex,
              r.id,
              staffIndex
            )
          );
          insertIndex++;
        });
      }

      // Insert the event
      const eventId = createEventId();
      let insertedNoteId: string | null = null;

      if (config.isRest) {
        steps.push(
          new AddEventCommand(
            measureIndex,
            true,
            null,
            evt.duration,
            evt.dotted,
            insertIndex,
            eventId,
            staffIndex
          )
        );
      } else {
        insertedNoteId = noteId();
        const note = createNotePayload({
          pitch: config.pitch!,
          tied: evt.tied,
          id: insertedNoteId,
        });
        steps.push(
          new AddEventCommand(
            measureIndex,
            false,
            note,
            evt.duration,
            evt.dotted,
            insertIndex,
            eventId,
            staffIndex
          )
        );
      }

      dispatch(steps.length > 1 ? new EventBatchCommand(steps) : steps[0]);

      // ADVANCE CURSOR MODEL: Set cursor to the NEXT position after insertion
      // This enables natural sequential chaining: addNote().addNote() appends
      // If no next event exists, clear selection to trigger append mode on next insertion
      const measureAfterEvent = getScore().staves[staffIndex].measures[measureIndex];
      const nextEventIndex = insertIndex + 1;
      const nextEvent = measureAfterEvent?.events[nextEventIndex];

      syncSelection({
        staffIndex,
        measureIndex,
        eventId: nextEvent?.id ?? null,
        noteId: nextEvent?.notes[0]?.id ?? null,
        selectedNotes: [],
        anchor: null,
      });

      currentInsertQuant += evtQuants;

      // INSERT MODE: Handle overflow of displaced events
      if (config.mode === 'insert') {
        const measureAfterInsert = getScore().staves[staffIndex].measures[measureIndex];
        const measureCapacity = getMeasureCapacity(getScore().timeSignature);

        // Calculate total measure duration
        let totalQuants = 0;
        for (const e of measureAfterInsert.events) {
          totalQuants += getNoteDuration(e.duration, e.dotted, e.tuplet);
        }

        // If overfilled, move excess events to next measure
        if (totalQuants > measureCapacity) {
          const overflowQuants = totalQuants - measureCapacity;

          // STEP 1: Collect initial events to move (from the end, working backwards)
          let quantsToMove = 0;
          const initialEventsToMove: ScoreEvent[] = [];
          for (
            let i = measureAfterInsert.events.length - 1;
            i >= 0 && quantsToMove < overflowQuants;
            i--
          ) {
            const e = measureAfterInsert.events[i];
            const eQuants = getNoteDuration(e.duration, e.dotted, e.tuplet);
            initialEventsToMove.unshift(e);
            quantsToMove += eQuants;
          }

          // STEP 2: Expand to include complete tuplet groups (atomic tuplet handling)
          // Collect all tuplet IDs from initial overflow events
          const tupletIdsInOverflow = new Set<string>();
          for (const e of initialEventsToMove) {
            if (e.tuplet?.id) {
              tupletIdsInOverflow.add(e.tuplet.id);
            }
          }

          // Find ALL events belonging to those tuplet groups
          const eventsToMove: ScoreEvent[] = [];
          const eventIdsToMove = new Set<string>();

          // First pass: add all events from tuplet groups that have any event in overflow
          for (const e of measureAfterInsert.events) {
            if (e.tuplet?.id && tupletIdsInOverflow.has(e.tuplet.id)) {
              if (!eventIdsToMove.has(e.id)) {
                eventsToMove.push(e);
                eventIdsToMove.add(e.id);
              }
            }
          }

          // Second pass: add remaining non-tuplet events from initial overflow
          for (const e of initialEventsToMove) {
            if (!eventIdsToMove.has(e.id)) {
              eventsToMove.push(e);
              eventIdsToMove.add(e.id);
            }
          }

          // Sort by original measure order (important for correct re-insertion)
          eventsToMove.sort((a, b) => {
            const aIdx = measureAfterInsert.events.findIndex((e) => e.id === a.id);
            const bIdx = measureAfterInsert.events.findIndex((e) => e.id === b.id);
            return aIdx - bIdx;
          });

          // Track if we expanded due to tuplet atomicity
          const tupletExpansion = eventsToMove.length > initialEventsToMove.length;
          if (tupletExpansion && tupletIdsInOverflow.size > 0) {
            state.info.push(
              `Moved entire tuplet group(s) to preserve atomicity (${tupletIdsInOverflow.size} group(s))`
            );
          }

          // Ensure next measure exists
          const currentStaff = getScore().staves[staffIndex];
          if (measureIndex + 1 >= currentStaff.measures.length) {
            dispatch(new AddMeasureCommand());
            state.info.push(`Created measure ${measureIndex + 2} for insert overflow`);
          }

          // Delete events from current measure and re-add to next — vanish: true so a moved
          // tuplet member is removed outright (relocated), not left as a reserved slot (#242).
          // One edit, so that their chord symbols go to the next measure with them.
          const removals = eventsToMove.map(
            (movedEvent) =>
              new DeleteEventCommand(measureIndex, movedEvent.id, staffIndex, { vanish: true })
          );

          // Re-add at start of next measure using InsertEventCommand to preserve ALL properties:
          // it accepts the complete ScoreEvent, preserving tuplet, tied, etc.
          const insertions = eventsToMove.map(
            (movedEvent, idx) =>
              new InsertEventCommand(measureIndex + 1, movedEvent, idx, staffIndex)
          );
          dispatch(new EventBatchCommand([...removals, ...insertions]));

          state.warnings.push(
            `Insert overflow: ${eventsToMove.length} event(s) moved to next measure`
          );
        }
      }
    }

    // Handle overflow to next measure
    if (remainingQuants > 0) {
      const nextMeasureIndex = measureIndex + 1;

      if (nextMeasureIndex >= staff.measures.length) {
        dispatch(new AddMeasureCommand());
        state.info.push(`Created measure ${nextMeasureIndex + 1}`);
      }

      syncSelection({
        staffIndex,
        measureIndex: nextMeasureIndex,
        eventId: null,
        noteId: null,
        selectedNotes: [],
        anchor: null,
      });

      // With no room left in this bar nothing of the value has been written yet: it goes into
      // the next bar whole, as asked, not re-spelled as the tail of a split.
      const started = state.remainder !== null || eventsToInsert.length > 0;
      state.remainder = started ? remainingQuants : null;
      state.isOverflowContinuation = true; // Signal next iteration to start at quant 0

      // Continue loop to handle next measure
    } else {
      // Done
      break;
    }
  }

  return state;
}

// ============================================================================
// Factory
// ============================================================================

/**
 * Factory for creating Entry API methods.
 * Handles note/rest creation, tuplets, and ties.
 *
 * Uses ThisType<MusicEditorAPI> so `this` is correctly typed without explicit casts.
 *
 * @param ctx - Shared API context
 * @returns Partial API implementation for entry
 */
export const createEntryMethods = (
  ctx: APIContext
): Pick<MusicEditorAPI, EntryMethodNames> & ThisType<MusicEditorAPI> => {
  const { getScore, getSelection, syncSelection, dispatch, setResult } = ctx;

  return {
    addNote(pitch, requestedDuration = 'quarter', requestedDotted = false, options = { mode: 'overwrite' }) {
      // Validate pitch format
      if (!isValidPitch(pitch)) {
        setResult({
          ok: false,
          status: 'error',
          method: 'addNote',
          message: `Invalid pitch format '${pitch}'. Expected format: 'C4', 'F#5', 'Bb3', etc.`,
          code: 'INVALID_PITCH',
          details: { pitch },
        });
        return this;
      }

      const duration = parseDuration(requestedDuration);
      if (!duration) {
        setResult(invalidDuration('addNote', requestedDuration));
        return this;
      }
      const dotted = !!requestedDotted;
      const mode = options?.mode === 'insert' ? 'insert' : 'overwrite';

      // Tuplet input (#242): typing a pitch onto a tuplet MEMBER sets it at the tuplet's fixed
      // rhythm — fills a reserved slot or replaces a real member's pitch — keeping the group
      // coherent (the normal insert ran a duration-based overwrite that dropped the tuplet and
      // consumed the reserved slot). The rhythm is fixed, so this can never overflow the group.
      // Any non-tuplet target falls through to the normal insert.
      const tupletSel = getSelection();
      if (tupletSel.measureIndex !== null && tupletSel.eventId) {
        const measure = getScore().staves[tupletSel.staffIndex]?.measures[tupletSel.measureIndex];
        const slot = measure?.events.find((e) => e.id === tupletSel.eventId);
        // A RESERVED slot is the tuplet's free space → always fill it. A REAL member → replace its
        // pitch on overwrite, but leave INSERT to the inserter (it pushes a whole tuplet to overflow).
        if (slot?.tuplet && measure && (slot.reserved || mode !== 'insert')) {
          const note = createNotePayload({ pitch });
          // Reserved free slot → container-aware end-fill (no gap); real member → set pitch in place.
          let selEventId = slot.id;
          if (slot.reserved) {
            const fill = buildReservedFill(measure, slot, note, tupletSel.measureIndex, tupletSel.staffIndex);
            dispatch(fill.command);
            selEventId = fill.eventId;
          } else {
            dispatch(new FillReservedSlotCommand(tupletSel.measureIndex, slot.id, note, tupletSel.staffIndex));
          }
          syncSelection({
            staffIndex: tupletSel.staffIndex,
            measureIndex: tupletSel.measureIndex,
            eventId: selEventId,
            noteId: note.id,
            selectedNotes: [],
            anchor: null,
          });
          // The tuplet's rhythm is fixed (the slot's own duration/dotted), so a DIFFERENT requested
          // duration is intentionally ignored — surface that for parity with the rest of the API.
          const warnings =
            duration !== slot.duration || dotted !== !!slot.dotted
              ? [`Requested duration '${duration}'${dotted ? ' dotted' : ''} ignored; tuplet rhythm is fixed`]
              : [];
          setResult({
            ok: true,
            status: warnings.length ? 'warning' : 'info',
            method: 'addNote',
            message: `Set tuplet note to ${pitch}`,
            details: { pitch, warnings },
          });
          return this;
        }
      }

      const unsplittable = findSplitProblem(ctx, duration, dotted);
      if (unsplittable) {
        setResult({ ok: false, status: 'error', method: 'addNote', message: unsplittable, code: 'ADD_NOTE_FAILED' });
        return this;
      }

      const selectionBefore = ctx.getSelection();
      this.beginTransaction();

      try {
        const result = executeInsertion(ctx, this, {
          isRest: false,
          pitch,
          duration,
          dotted,
          mode,
        });

        this.commitTransaction();

        // Set result AFTER commit so it doesn't get overwritten
        setResult({
          ok: true,
          status: result.warnings.length > 0 ? 'warning' : 'info',
          method: 'addNote',
          message: `Added note ${pitch}`,
          details: {
            pitch,
            duration,
            dotted,
            warnings: result.warnings,
            info: result.info,
          },
        });
      } catch (e) {
        this.rollbackTransaction();
        // The entry may have moved the cursor on before it failed; put it back.
        ctx.syncSelection(selectionBefore);
        setResult({
          ok: false,
          status: 'error',
          method: 'addNote',
          message: e instanceof Error ? e.message : 'Unknown error',
          code: 'ADD_NOTE_FAILED',
        });
      }

      return this;
    },

    addRest(requestedDuration = 'quarter', requestedDotted = false, options = { mode: 'overwrite' }) {
      const duration = parseDuration(requestedDuration);
      if (!duration) {
        setResult(invalidDuration('addRest', requestedDuration));
        return this;
      }
      const dotted = !!requestedDotted;
      const mode = options?.mode === 'insert' ? 'insert' : 'overwrite';

      // Tuplet input (#242): entering a rest onto a RESERVED slot fills it as a notated rest
      // (symmetric with addNote), keeping the slot's fixed rhythm. Other targets fall through.
      const restSel = getSelection();
      if (restSel.measureIndex !== null && restSel.eventId) {
        const measure = getScore().staves[restSel.staffIndex]?.measures[restSel.measureIndex];
        const slot = measure?.events.find((e) => e.id === restSel.eventId);
        if (slot?.tuplet && measure && (slot.reserved || mode !== 'insert')) {
          const restNote = { id: noteId(), pitch: null, isRest: true };
          let selEventId = slot.id;
          if (slot.reserved) {
            const fill = buildReservedFill(measure, slot, restNote, restSel.measureIndex, restSel.staffIndex);
            dispatch(fill.command);
            selEventId = fill.eventId;
          } else {
            dispatch(new FillReservedSlotCommand(restSel.measureIndex, slot.id, restNote, restSel.staffIndex));
          }
          syncSelection({
            staffIndex: restSel.staffIndex,
            measureIndex: restSel.measureIndex,
            eventId: selEventId,
            noteId: restNote.id,
            selectedNotes: [],
            anchor: null,
          });
          setResult({ ok: true, status: 'info', method: 'addRest', message: 'Set tuplet note to a rest' });
          return this;
        }
      }

      const unsplittable = findSplitProblem(ctx, duration, dotted);
      if (unsplittable) {
        setResult({ ok: false, status: 'error', method: 'addRest', message: unsplittable, code: 'ADD_REST_FAILED' });
        return this;
      }

      const selectionBefore = ctx.getSelection();
      this.beginTransaction();

      try {
        const result = executeInsertion(ctx, this, {
          isRest: true,
          pitch: null,
          duration,
          dotted,
          mode,
        });

        this.commitTransaction();

        // Set result AFTER commit so it doesn't get overwritten
        setResult({
          ok: true,
          status: result.warnings.length > 0 ? 'warning' : 'info',
          method: 'addRest',
          message: 'Added rest',
          details: {
            duration,
            dotted,
            warnings: result.warnings,
            info: result.info,
          },
        });
      } catch (e) {
        this.rollbackTransaction();
        // The entry may have moved the cursor on before it failed; put it back.
        ctx.syncSelection(selectionBefore);
        setResult({
          ok: false,
          status: 'error',
          method: 'addRest',
          message: e instanceof Error ? e.message : 'Unknown error',
          code: 'ADD_REST_FAILED',
        });
      }

      return this;
    },

    addTone(pitch) {
      // Validate pitch format
      if (!isValidPitch(pitch)) {
        setResult({
          ok: false,
          status: 'error',
          method: 'addTone',
          message: `Invalid pitch format '${pitch}'. Expected format: 'C4', 'F#5', 'Bb3', etc.`,
          code: 'INVALID_PITCH',
          details: { pitch },
        });
        return this;
      }

      const sel = getSelection();
      if (sel.measureIndex === null || sel.eventId === null) {
        setResult({
          ok: false,
          status: 'error',
          method: 'addTone',
          message: 'No event selected to add tone to',
          code: 'NO_SELECTION',
        });
        return this;
      }

      const staffIndex = sel.staffIndex;
      const measureIndex = sel.measureIndex;
      const eventId = sel.eventId;

      // Create note using shared utility
      const note = createNotePayload({ pitch, id: noteId() });

      // Dispatch AddNoteToEventCommand
      dispatch(new AddNoteToEventCommand(measureIndex, eventId, note, staffIndex));

      // Update selection to include new note
      const newSelection = {
        ...sel,
        noteId: note.id,
        selectedNotes: [{ staffIndex, measureIndex, eventId, noteId: note.id }],
      };
      syncSelection(newSelection);

      setResult({
        ok: true,
        status: 'info',
        method: 'addTone',
        message: `Added tone ${pitch} to chord`,
        details: { pitch, eventId },
      });

      return this;
    },

    makeTuplet(numNotes = 3, inSpaceOf = 2) {
      const sel = getSelection();
      if (sel.measureIndex === null || sel.eventId === null) {
        setResult({
          ok: false,
          status: 'error',
          method: 'makeTuplet',
          message: 'No selection to make tuplet from',
          code: 'NO_SELECTION',
        });
        return this;
      }

      const staff = getScore().staves[sel.staffIndex];
      const measure = staff?.measures[sel.measureIndex];
      if (!measure) {
        setResult({
          ok: false,
          status: 'error',
          method: 'makeTuplet',
          message: 'Measure not found',
          code: 'MEASURE_NOT_FOUND',
        });
        return this;
      }

      // Find the index of the selected event
      const eventIndex = measure.events.findIndex((e) => e.id === sel.eventId);
      if (eventIndex === -1) {
        setResult({
          ok: false,
          status: 'error',
          method: 'makeTuplet',
          message: 'Event not found',
          code: 'EVENT_NOT_FOUND',
        });
        return this;
      }

      // Check if we have enough events for the tuplet
      if (eventIndex + numNotes > measure.events.length) {
        setResult({
          ok: false,
          status: 'error',
          method: 'makeTuplet',
          message: `Not enough events (need ${numNotes}, have ${measure.events.length - eventIndex})`,
          code: 'INSUFFICIENT_EVENTS',
        });
        return this;
      }

      // Check if any target events are already in a tuplet
      for (let i = 0; i < numNotes; i++) {
        if (measure.events[eventIndex + i]?.tuplet) {
          setResult({
            ok: false,
            status: 'error',
            method: 'makeTuplet',
            message: 'Target events already contain a tuplet',
            code: 'NESTED_TUPLET_NOT_SUPPORTED',
          });
          return this;
        }
      }

      // Integrality guard (#237/#242): the ratio must tile an integer number of quants, so a
      // caller can't mint a zero-length or non-tiling tuplet (e.g. inSpaceOf 0). The base is
      // the first selected event's duration — the tuplet's unit.
      const baseDuration = measure.events[eventIndex].duration;
      if (!isValidTupletRatio(baseDuration, [numNotes, inSpaceOf])) {
        setResult({
          ok: false,
          status: 'error',
          method: 'makeTuplet',
          message: `Invalid tuplet ratio ${numNotes}:${inSpaceOf}`,
          code: 'INVALID_TUPLET_RATIO',
        });
        return this;
      }

      // Members must share one duration: the group is stamped with a single baseDuration, so a
      // mixed selection would mint an incoherent, permanently-invalid group. Refuse with feedback.
      if (!isUniformTupletSelection(measure.events.slice(eventIndex, eventIndex + numNotes))) {
        setResult({
          ok: false,
          status: 'error',
          method: 'makeTuplet',
          message: 'Select notes of the same duration to form a tuplet',
          code: 'NON_UNIFORM_TUPLET',
        });
        return this;
      }

      dispatch(
        new ApplyTupletCommand(
          sel.measureIndex,
          eventIndex,
          numNotes,
          [numNotes, inSpaceOf] as [number, number],
          sel.staffIndex
        )
      );

      setResult({
        ok: true,
        status: 'info',
        method: 'makeTuplet',
        message: `Created ${numNotes}:${inSpaceOf} tuplet`,
        details: { numNotes, inSpaceOf, measureIndex: sel.measureIndex },
      });

      return this;
    },

    unmakeTuplet() {
      const sel = getSelection();
      if (sel.measureIndex === null || sel.eventId === null) {
        setResult({
          ok: false,
          status: 'error',
          method: 'unmakeTuplet',
          message: 'No selection',
          code: 'NO_SELECTION',
        });
        return this;
      }

      const staff = getScore().staves[sel.staffIndex];
      const measure = staff?.measures[sel.measureIndex];
      if (!measure) {
        setResult({
          ok: false,
          status: 'error',
          method: 'unmakeTuplet',
          message: 'Measure not found',
          code: 'MEASURE_NOT_FOUND',
        });
        return this;
      }

      // Find the selected event and its index
      const eventIndex = measure.events.findIndex((e) => e.id === sel.eventId);
      const event = eventIndex >= 0 ? measure.events[eventIndex] : null;
      if (!event?.tuplet) {
        setResult({
          ok: true, // Warning, not error (idempotent-ish)
          status: 'warning',
          method: 'unmakeTuplet',
          message: 'Selected event is not part of a tuplet',
          code: 'NOT_A_TUPLET',
        });
        return this;
      }

      // Removing a tuplet restores each member's FULL nominal duration (members shrink when grouped),
      // so it overflows the bar if the freed space was since filled. Refuse rather than silently
      // create an overfull, invalid bar (#242 "overflow is never silent"). The command also fails
      // closed, but pre-checking lets the API report honestly instead of a no-op ok:true.
      // Shares the exact removal logic with RemoveTupletCommand (real members de-tuplet, reserved
      // slots dropped) so the precheck can't disagree with the command. Pickups are validated at
      // full-bar capacity too — guard them the same (no isPickup exemption).
      const candidate = eventsWithoutTuplet(measure.events, eventIndex);
      if (sumQuants(candidate).quants > getMeasureCapacity(getScore().timeSignature)) {
        setResult({
          ok: false,
          status: 'error',
          method: 'unmakeTuplet',
          message: 'Cannot remove tuplet: the notes’ full duration would overflow the measure',
          code: 'DURATION_OVERFLOW',
        });
        return this;
      }

      dispatch(new RemoveTupletCommand(sel.measureIndex, eventIndex, sel.staffIndex));

      setResult({
        ok: true,
        status: 'info',
        method: 'unmakeTuplet',
        message: 'Removed tuplet',
        details: { measureIndex: sel.measureIndex },
      });

      return this;
    },

    toggleTie() {
      const sel = getSelection();
      if (sel.measureIndex === null || sel.eventId === null || sel.noteId === null) {
        setResult({
          ok: false,
          status: 'error',
          method: 'toggleTie',
          message: 'No note selected',
          code: 'NO_NOTE_SELECTED',
        });
        return this;
      }

      const staff = getScore().staves[sel.staffIndex];
      const measure = staff?.measures[sel.measureIndex];
      const event = measure?.events.find((e) => e.id === sel.eventId);
      const note = event?.notes?.find((n) => n.id === sel.noteId);

      if (!note) {
        setResult({
          ok: false,
          status: 'error',
          method: 'toggleTie',
          message: 'Note not found',
          code: 'NOTE_NOT_FOUND',
        });
        return this;
      }

      // Lane E: gate the turn-ON transition — a tie must connect to a same-pitch successor.
      // Turning a tie OFF is always allowed (it's the repair path).
      const resultingTied = !note.tied;
      if (
        resultingTied &&
        (note.pitch === null ||
          !hasTieTarget(staff!.measures, {
            measureIndex: sel.measureIndex,
            eventIndex: measure!.events.findIndex((e) => e.id === sel.eventId),
            pitch: note.pitch,
          }))
      ) {
        setResult({
          ok: false,
          status: 'error',
          method: 'toggleTie',
          message: 'No matching note to tie to',
          code: 'NO_TIE_TARGET',
        });
        return this;
      }

      dispatch(
        new UpdateNoteCommand(
          sel.measureIndex,
          sel.eventId,
          sel.noteId,
          { tied: resultingTied },
          sel.staffIndex
        )
      );

      setResult({
        ok: true,
        status: 'info',
        method: 'toggleTie',
        message: `Tie ${resultingTied ? 'added' : 'removed'}`,
        details: { tied: resultingTied, noteId: sel.noteId },
      });

      return this;
    },

    setTie(tied) {
      const sel = getSelection();
      if (sel.measureIndex === null || sel.eventId === null || sel.noteId === null) {
        setResult({
          ok: false,
          status: 'error',
          method: 'setTie',
          message: 'No note selected',
          code: 'NO_NOTE_SELECTED',
        });
        return this;
      }

      const staff = getScore().staves[sel.staffIndex];
      const measure = staff?.measures[sel.measureIndex];
      const event = measure?.events.find((e) => e.id === sel.eventId);
      const note = event?.notes?.find((n) => n.id === sel.noteId);

      if (!note) {
        setResult({
          ok: false,
          status: 'error',
          method: 'setTie',
          message: 'Note not found',
          code: 'NOTE_NOT_FOUND',
        });
        return this;
      }

      // Lane E: gate setting a tie ON — it must connect to a same-pitch successor.
      if (
        tied === true &&
        (note.pitch === null ||
          !hasTieTarget(staff!.measures, {
            measureIndex: sel.measureIndex,
            eventIndex: measure!.events.findIndex((e) => e.id === sel.eventId),
            pitch: note.pitch,
          }))
      ) {
        setResult({
          ok: false,
          status: 'error',
          method: 'setTie',
          message: 'No matching note to tie to',
          code: 'NO_TIE_TARGET',
        });
        return this;
      }

      dispatch(
        new UpdateNoteCommand(sel.measureIndex, sel.eventId, sel.noteId, { tied }, sel.staffIndex)
      );

      setResult({
        ok: true,
        status: 'info',
        method: 'setTie',
        message: `Tie set to ${tied}`,
        details: { tied, noteId: sel.noteId },
      });

      return this;
    },

    setInputMode(mode) {
      if (ctx.setInputMode) {
        // useScoreAPI handles the result for this delegation
        ctx.setInputMode(mode);
      }
      return this;
    },

    setEntry(entry) {
      /** @tested src/__tests__/ScoreAPI.setEntry.test.tsx */
      const refuseEntry = (message: string, code: RefusalCode = 'INVALID_DURATION') => {
        setResult({ method: 'setEntry', ...refuse(code, { message, details: { entry } }) });
        return this;
      };
      if (!isBag(entry)) {
        return refuseEntry(`Expected { duration?, dotted?, accidental? }, got ${show(entry)}`);
      }

      // All fields are checked before any is set.
      const duration = entry.duration === undefined ? undefined : parseDuration(entry.duration);
      if (duration === null) return refuseEntry(`Invalid duration: ${show(entry.duration)}`);
      const { dotted, accidental } = entry;
      if (dotted !== undefined && typeof dotted !== 'boolean') {
        return refuseEntry(`Invalid dot: ${show(dotted)}. Expected true or false.`);
      }
      if (accidental !== undefined && !['sharp', 'flat', 'natural', null].includes(accidental)) {
        return refuseEntry(
          `Invalid accidental: ${show(accidental)}. Expected 'sharp', 'flat', 'natural' or null.`,
          'INVALID_PITCH'
        );
      }

      ctx.setEntry({ duration, dotted, accidental });
      const { activeDuration, isDotted, activeAccidental } = ctx.getEntryState();
      setResult({
        ok: true,
        status: 'info',
        method: 'setEntry',
        message: `Next note set to ${isDotted ? 'dotted ' : ''}${activeDuration}${activeAccidental ? `, ${activeAccidental}` : ''}`,
        details: { duration: activeDuration, dotted: isDotted, accidental: activeAccidental },
      });
      return this;
    },
  };
};
