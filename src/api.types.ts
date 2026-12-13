/**
 * Machine-Addressable API Type Definitions
 *
 * This file defines the public contract for external script control.
 * Kept separate from data model types for clarity and maintainability.
 *
 * ## Indexing Convention
 *
 * All indices in the API are **0-based** (array indices):
 * - measureIndex: 0 = first measure
 * - staffIndex: 0 = first staff (treble in grand staff)
 * - eventIndex: 0 = first event in measure
 * - noteIndex: 0 = first note in chord
 * - position.measure: 0 = first measure
 * - quant: 0 = start of measure
 *
 * For user-facing display, use `toDisplayMeasureNumber()` from `@/utils/measureIndex`.
 *
 * @see docs/migration/api_reference_draft.md
 */

import type {
  Score,
  ScoreEvent,
  Measure,
  Selection,
  RiffScoreConfig,
  ChordSymbol,
  ChordDisplayConfig,
  ChordPlaybackConfig,
  RepeatSign,
  LayoutConfig,
  ScoreMetadata,
  AccidentalDisplay,
  StaffTemplate,
} from './types';
import type { RefusalCode, RefusalSeverity } from './refusals';

// ========== UTILITY TYPES ==========

/** Unsubscribe function returned by event subscriptions */
export type Unsubscribe = () => void;

import type { ImportContent, ImportFormat } from './importers';

/** Formats {@link MusicEditorAPI.import} accepts, and what it takes as content. */
export type { ImportContent, ImportFormat };

/** Reactive transport snapshot. Positions use zero-based measures and 64 quants per whole note. */
export interface PlaybackState {
  isPlaying: boolean;
  measureIndex: number | null;
  quant: number | null;
  duration: number;
  /** Which time through a repeated section, from 1. Absent unless playback set the position. */
  pass?: number;
}

/** Supported API event types */
export type APIEventType = 'score' | 'selection' | 'playback' | 'batch' | 'operation' | 'error';

/**
 * Payload for 'batch' events, providing a digest of composite operations.
 */
export interface BatchEventPayload {
  type: 'batch';
  label?: string;
  timestamp: number;
  commands: { type: string; summary?: string }[];
  affectedMeasures: number[];
}

/**
 * Result of a single API operation.
 */
export interface Result {
  /** True when status is 'info' or 'warning' (false for 'error') */
  ok: boolean;
  /** 'info' = success, 'warning' = success w/ caveat, 'error' = failure */
  status: RefusalSeverity;
  /** Name of the method that produced this result */
  method: string;
  /** Human-readable message */
  message: string;
  /** Timestamp of the operation */
  timestamp: number;
  /**
   * Optional machine-readable status code from the closed {@link RefusalCode} vocabulary. The code's
   * canonical severity + message live in the refusal registry (src/refusals.ts), shared with the UI.
   */
  code?: RefusalCode;
  /** Additional context (counts, measures affected, etc.) */
  details?: Record<string, unknown>;
}

/**
 * Whole measures to put in place of existing ones on one staff, one for one.
 * See {@link MusicEditorAPI.replaceMeasures}.
 */
export interface MeasureReplacement {
  /** Zero-based staff index. */
  staffIndex: number;
  /** Zero-based index of the first measure replaced. */
  measureIndex: number;
  /** Complete measures; `measures[n]` replaces the measure at `measureIndex + n`. */
  measures: Measure[];
  /**
   * The {@link MusicEditorAPI.getRevision} value read together with the score these measures
   * were prepared from. When given, the replacement is refused if the score has changed since.
   */
  baseRevision?: number;
}

/**
 * Result of a batch collection.
 */
export interface BatchResult {
  /** True if all operations were warning/info (no errors) */
  ok: boolean;
  /** All captured results */
  results: Result[];
  /** Subset of results with status='warning' */
  warnings: Result[];
  /** Subset of results with status='error' */
  errors: Result[];
}

// ========== REGISTRY ==========

/**
 * Global registry for multiple RiffScore instances.
 * Access via `window.riffScore`.
 */
export interface RiffScoreRegistry {
  instances: Map<string, MusicEditorAPI>;
  get(id: string): MusicEditorAPI | undefined;
  active: MusicEditorAPI | null;
}

// ========== MUSIC EDITOR API ==========

/**
 * Machine-Addressable API for external script control.
 * All mutation/navigation methods return `this` for chaining.
 *
 * @example
 * ```typescript
 * window.riffScore.active
 *   .select(1)
 *   .addNote('C4', 'quarter')
 *   .move('right')
 *   .addNote('D4');
 * ```
 */
export interface MusicEditorAPI {
  // --- Navigation ---
  /**
   * Move cursor in the specified direction.
   * @status implemented
   */
  move(direction: 'left' | 'right' | 'up' | 'down'): this;
  /**
   * Jump to a specific position in the score.
   * @status implemented
   */
  jump(target: 'start-score' | 'end-score' | 'start-measure' | 'end-measure'): this;
  /**
   * Select an event by measure index and optional indices.
   * @param measureIndex - 0-based measure index (array index)
   * @param staffIndex - 0-based staff index (default: 0)
   * @param eventIndex - 0-based event index within the measure (default: 0)
   * @param noteIndex - 0-based note index within the event (default: 0)
   * @status implemented
   */
  select(measureIndex: number, staffIndex?: number, eventIndex?: number, noteIndex?: number): this;
  /**
   * Select by rhythmic position within a measure.
   * @param measureIndex - 0-based measure index (array index)
   * @param quant - Local quant position within the measure (0 = start of measure)
   * @param staffIndex - 0-based staff index (default: 0)
   * @status implemented
   */
  selectAtQuant(measureIndex: number, quant: number, staffIndex?: number): this;
  /**
   * Select by internal event/note IDs.
   * @status implemented
   */
  selectById(eventId: string, noteId?: string): this;

  // --- Feedback & Status ---
  /**
   * Result of the last operation.
   * @status implemented
   */
  readonly result: Result;
  /**
   * True if the last operation succeeded (info or warning).
   * @status implemented
   */
  readonly ok: boolean;
  /**
   * True if ANY error has occurred since the last clearStatus().
   * @status implemented
   */
  readonly hasError: boolean;
  /**
   * Clear the sticky error state and reset result to generic success.
   * @status implemented
   */
  clearStatus(): this;
  /**
   * Enable/disable verbose debug logging to console.
   * @status implemented
   */
  debug(enabled: boolean): this;
  /**
   * Collect results from a batch of operations without affecting global state history.
   * Useful for validating chains or "dry runs".
   * @status implemented
   */
  collect(callback: (api: MusicEditorAPI) => void): BatchResult;

  // --- Selection (Multi-Select) ---
  /**
   * Add an event to the current selection (Cmd+Click toggle behavior).
   * @param measureIndex - 0-based measure index (array index)
   * @param staffIndex - 0-based staff index
   * @param eventIndex - 0-based event index within the measure
   * @param noteIndex - 0-based note index within the event (optional)
   * @status implemented
   */
  addToSelection(
    measureIndex: number,
    staffIndex: number,
    eventIndex: number,
    noteIndex?: number
  ): this;
  /**
   * Extend selection from anchor to target (Shift+Click range behavior).
   * @param measureIndex - 0-based measure index (array index)
   * @param staffIndex - 0-based staff index
   * @param eventIndex - 0-based event index within the measure
   * @param noteIndex - 0-based note index within the event (optional)
   * @status implemented
   */
  selectRangeTo(
    measureIndex: number,
    staffIndex: number,
    eventIndex: number,
    noteIndex?: number
  ): this;
  /**
   * Select all events in the specified scope.
   * @status implemented
   */
  selectAll(scope?: 'score' | 'measure' | 'staff' | 'event'): this;
  /**
   * Select all notes in an event (chord).
   * @param measureIndex - 0-based measure index (optional, uses current if not provided)
   * @param staffIndex - 0-based staff index (optional)
   * @param eventIndex - 0-based event index (optional)
   * @status implemented
   */
  selectEvent(measureIndex?: number, staffIndex?: number, eventIndex?: number): this;
  /**
   * Clear all selections.
   * @status implemented
   */
  deselectAll(): this;
  /**
   * Select all notes in all touched events (fill partial chords).
   * @status implemented
   */
  selectFullEvents(): this;
  /**
   * Extend selection vertically to staff above (anchor-based).
   * @status implemented
   */
  extendSelectionUp(): this;
  /**
   * Extend selection vertically to staff below (anchor-based).
   * @status implemented
   */
  extendSelectionDown(): this;
  /**
   * Extend selection vertically to all staves.
   * @status implemented
   */
  extendSelectionAllStaves(): this;

  // --- Entry (Create) ---
  /**
   * Add a note at the cursor position.
   *
   * @param duration - A note value: `'whole'`, `'half'`, `'quarter'`, `'eighth'`, `'sixteenth'`,
   *   `'thirtysecond'` or `'sixtyfourth'` (default `'quarter'`). Shorthand is accepted and stored
   *   under the canonical name: `w h q`, `1n`–`64n`, `8th 16th 32nd 64th`. Anything else is
   *   refused with `INVALID_DURATION` before the score, selection or history changes.
   * @status implemented
   */
  addNote(
    pitch: string,
    duration?: string,
    dotted?: boolean,
    options?: { mode?: 'overwrite' | 'insert' }
  ): this;

  /**
   * Adds a rest at the current cursor position.
   *
   * @param duration - A note value, as for {@link MusicEditorAPI.addNote} (default: 'quarter').
   *   An unknown one is refused with `INVALID_DURATION` and nothing changes.
   * @param dotted - Whether the rest is dotted (default: false)
   * @param options - Entry options
   * @status implemented
   */
  addRest(duration?: string, dotted?: boolean, options?: { mode?: 'overwrite' | 'insert' }): this;
  /**
   * Add a pitch to the current chord.
   * @status implemented
   */
  addTone(pitch: string): this;
  /**
   * Convert selected notes to a tuplet.
   * @status implemented
   */
  makeTuplet(numNotes: number, inSpaceOf: number): this;
  /**
   * Remove tuplet grouping from selected notes.
   * @status implemented
   */
  unmakeTuplet(): this;
  /**
   * Toggle tie on the selected note.
   * @status implemented
   */
  toggleTie(): this;
  /**
   * Set tie state explicitly.
   * @status implemented
   */
  setTie(tied: boolean): this;
  /**
   * Set input mode for next entry.
   * @status implemented
   */
  setInputMode(mode: 'note' | 'rest'): this;
  /**
   * Set the length and the dot of the next note entered in the editor (a click on the staff, Enter,
   * MIDI) and the accidental of the next clicked one, as the toolbar's buttons do. A field left out
   * stays as it is. Never changes the score, the history or the selection: for selected notes use
   * {@link MusicEditorAPI.setDuration} and {@link MusicEditorAPI.setAccidental}.
   *
   * @param entry.duration - A note value, as for {@link MusicEditorAPI.addNote}. An unknown one, or a
   *   `dotted` that is not a boolean, is refused with `INVALID_DURATION` and neither field changes.
   * @param entry.dotted - Whether the note is dotted
   * @param entry.accidental - `null` leaves the pitch to the key signature. It stays until it is set
   *   again or a note is selected: a selected note sets it to its own sharp or flat, or to `null`,
   *   and again at each change of the score, so call this after `deselectAll()`. A ghost already
   *   shown takes it; one that the arrow keys make or move later, and a MIDI key, have a pitch of
   *   their own. Any other value is refused with `INVALID_PITCH`.
   * @status implemented
   */
  setEntry(entry: {
    duration?: string;
    dotted?: boolean;
    accidental?: 'sharp' | 'flat' | 'natural' | null;
  }): this;

  // --- Modification (Update) ---
  /**
   * Update pitch of selected note(s).
   * @status implemented
   */
  setPitch(pitch: string): this;
  /**
   * Update duration of selected event(s). Takes the same note values as
   * {@link MusicEditorAPI.addNote}.
   * @status implemented
   */
  setDuration(duration: string, dotted?: boolean): this;
  /**
   * Set accidental on selected note(s).
   * @status implemented
   */
  setAccidental(type: 'sharp' | 'flat' | 'natural' | null): this;
  /**
   * Cycle through accidental states.
   * @status implemented
   */
  toggleAccidental(): this;
  /**
   * Set the accidental DISPLAY policy on selected note(s) — orthogonal to the
   * sounding pitch (#236). 'auto' lets engraving rules decide, 'show' forces the
   * glyph, 'hide' suppresses it, 'courtesy' shows it parenthesized.
   * @status implemented
   */
  setAccidentalDisplay(policy: AccidentalDisplay): this;
  /**
   * Transpose selected notes by semitones (chromatic).
   * @status implemented
   */
  transpose(semitones: number): this;
  /**
   * Transpose selected notes by scale degrees (diatonic).
   * @status implemented
   */
  transposeDiatonic(steps: number): this;
  /**
   * Generic event update (escape hatch).
   *
   * A `duration` in `props` is checked like `setDuration`'s: shorthand is stored under its
   * canonical name and an unknown value is refused with `INVALID_DURATION`.
   * @status implemented
   */
  updateEvent(props: Partial<ScoreEvent>): this;

  // --- Structure ---
  /**
   * Add a measure at the specified index (default: end).
   * @status implemented
   */
  addMeasure(atIndex?: number): this;
  /**
   * Delete a measure by index (default: selected).
   * @status implemented
   */
  deleteMeasure(measureIndex?: number): this;
  /**
   * Delete selected events intelligently.
   * @status implemented
   */
  deleteSelected(): this;
  /**
   * Change the key signature.
   * @status implemented
   */
  setKeySignature(key: string): this;
  /**
   * Change the time signature.
   *
   * `symbol: true` writes the meter as its sign: C for `'4/4'`, cut C for `'2/2'` (other meters
   * have none and stay in numbers). Without it the meter is written in numbers.
   * @status implemented
   */
  setTimeSignature(sig: string, options?: { symbol?: boolean }): this;
  /**
   * Mark/unmark a measure as pickup.
   * @status implemented
   */
  setMeasurePickup(isPickup: boolean): this;
  /**
   * Put a repeat sign on a measure: `'start'` (`|:`) on its left bar line, `'end'` (`:|`) on its
   * right one. On a measure that has the sign this sets its play count.
   * @param type - Which sign
   * @param measureIndex - Defaults to the selection: its first measure for a start, its last for an end
   * @param times - How often the section is played in all, for an `'end'` (default: 2)
   * @status implemented
   */
  setRepeatSign(type: RepeatSign['type'], measureIndex?: number, times?: number): this;
  /**
   * Take a repeat sign off a measure (default: the selection, as for {@link setRepeatSign}).
   * @status implemented
   */
  removeRepeatSign(type: RepeatSign['type'], measureIndex?: number): this;
  /**
   * Put an ending (volta) bracket over a run of measures, in place of any ending it overlaps.
   * @param numbers - The passes that play it: `[1]`, or `[1, 2]` for one bracket over two passes
   * @param startMeasureIndex - First measure under the bracket (default: the selected measures)
   * @param endMeasureIndex - Last measure, inclusive (default: `startMeasureIndex`)
   * @status implemented
   */
  setEnding(numbers: number[], startMeasureIndex?: number, endMeasureIndex?: number): this;
  /**
   * Remove the ending that covers a measure (default: the first selected one).
   * @status implemented
   */
  removeEnding(measureIndex?: number): this;

  // --- Configuration ---
  /**
   * Change the clef.
   * @status implemented
   */
  setClef(clef: 'treble' | 'bass' | 'alto' | 'tenor' | 'grand'): this;
  /**
   * Update the score title.
   * @status implemented
   */
  setScoreTitle(title: string): this;
  /**
   * Set the tempo in BPM.
   * @status implemented
   */
  setBpm(bpm: number): this;
  /**
   * Change the visual theme.
   * @status implemented
   */
  setTheme(theme: string): this;
  /**
   * Set the zoom scale.
   * @status implemented
   */
  setScale(scale: number): this;
  /**
   * Switch between grand and single staff layouts.
   * @status implemented
   */
  setStaffLayout(type: 'grand' | 'single'): this;

  // --- Layout API ---
  /**
   * Get the current view mode (scroll or page).
   * @status implemented
   */
  getViewMode(): LayoutConfig['viewMode'];
  /**
   * Set the view mode.
   * @status implemented
   */
  setViewMode(mode: LayoutConfig['viewMode']): this;
  /**
   * Toggle between scroll and page view modes.
   * @status implemented
   */
  toggleViewMode(): this;
  /**
   * Get the current layout configuration.
   * @status implemented
   */
  getLayoutConfig(): LayoutConfig;
  /**
   * Update layout configuration.
   * @status implemented
   */
  setLayoutConfig(config: Partial<LayoutConfig>): this;
  /**
   * Reset layout configuration to defaults.
   * @status implemented
   */
  resetLayoutConfig(): this;

  // --- Metadata API ---
  /**
   * Get the score metadata.
   * @status implemented
   */
  getMetadata(): ScoreMetadata;
  /**
   * Update score metadata.
   * @status implemented
   */
  setMetadata(metadata: Partial<ScoreMetadata>): this;
  /**
   * Get the score title.
   * @status implemented
   */
  getTitle(): string;
  /**
   * Set the score title.
   * @status implemented
   */
  setTitle(title: string): this;
  /**
   * Get the composer name.
   * @status implemented
   */
  getComposer(): string | undefined;
  /**
   * Set the composer name.
   * @status implemented
   */
  setComposer(composer: string): this;
  /**
   * Get the lyricist name.
   * @status implemented
   */
  getLyricist(): string | undefined;
  /**
   * Set the lyricist name.
   * @status implemented
   */
  setLyricist(lyricist: string): this;
  /**
   * Get the copyright notice.
   * @status implemented
   */
  getCopyright(): string | undefined;
  /**
   * Set the copyright notice.
   * @status implemented
   */
  setCopyright(copyright: string): this;

  // --- Navigation (from Metadata) ---
  /**
   * Select the first element in the score.
   * Used for Tab navigation from metadata fields.
   * @status implemented
   */
  selectFirstElement(): this;
  /**
   * Select the last element in the score.
   * Used for Shift+Tab navigation from metadata fields.
   * @status implemented
   */
  selectLastElement(): this;

  // --- Lifecycle & IO ---
  /**
   * Load or replace the current score.
   *
   * The score's shape is checked first. One the editor cannot hold (a staff without a `measures`
   * array, an event with an unknown `duration`, a malformed tuplet, …) is refused with
   * `INVALID_SCORE`, the reason in `result.message`, and the current score, selection and
   * history are left as they were. A well-formed score with musical problems (an over-full bar)
   * still loads, with `SCORE_VALIDATION_WARNINGS`.
   * @status implemented
   */
  loadScore(score: Score): this;
  /**
   * Reset to a blank score.
   * @param template - Staff layout: 'grand' (treble+bass) or a single-clef staff
   *   ('treble' | 'bass' | 'alto' | 'tenor'). Defaults to 'grand'.
   * @param measures - Number of measures to generate. Defaults to 4.
   * @status implemented
   */
  reset(template?: StaffTemplate, measures?: number): this;
  /**
   * Export the score in the specified format.
   *
   * In ABC and MusicXML a chord symbol is written into whichever staff starts a note or rest on
   * its beat (the top staff when it can). A symbol that cannot be written (nothing starts on its
   * beat, a later symbol shares its beat, or MusicXML cannot name it) is left out: the export
   * still returns its text, with `EXPORT_WARNINGS` and the symbols it left out in
   * `result.details.warnings`.
   * @status implemented
   */
  export(format: 'json' | 'abc' | 'musicxml'): string;
  /**
   * Import a score and replace the current one (undoable, like {@link loadScore}).
   * `'abc'` parses ABC notation (see docs/ABC_IMPORT.md for the supported subset),
   * `'musicxml'` parses MusicXML (docs/MUSICXML_IMPORT.md) — as text, or as the bytes of a
   * `.musicxml` or compressed `.mxl` file — and `'json'` accepts the JSON that {@link export}
   * writes. Input that cannot be represented faithfully still loads and reports a `warning`
   * result whose `details.warnings` lists what was changed or dropped; unparseable input leaves
   * the current score untouched and reports `IMPORT_FAILED`.
   * @status implemented
   */
  import(format: ImportFormat, content: ImportContent): this;
  /**
   * Replace a run of whole measures on one staff, as one undoable step.
   *
   * For music prepared outside the editor — a generated accompaniment, a transformed passage.
   * The change is all or nothing: it is refused, leaving score, selection and undo/redo history
   * exactly as they were, when
   *  - `baseRevision` is given and the score has changed since (`STALE_REVISION`),
   *  - the staff or measure range does not exist (`INVALID_STAFF`, `INVALID_MEASURE_INDEX`),
   *  - any measure is malformed, over-full, holds an incomplete tuplet, changes a pickup flag or
   *    reuses an id (`INVALID_MEASURE_CONTENT`, with every problem in `details.errors`), or
   *  - an active edit policy refuses it (`CHANGE_REFUSED`).
   *
   * Other staves, the chord track and the measure count are never touched. With chord
   * recognition enabled, symbols are re-derived from the recognized staff as after any edit.
   * A selection inside the replaced measures is cleared. Check `api.ok` / `api.result` after.
   * @status implemented
   */
  replaceMeasures(change: MeasureReplacement): this;

  // --- Playback ---
  /** Pause and position the transport without starting audio. Measures are zero-based. */
  seek(measureIndex: number, quant?: number): this;
  /** Synchronous snapshot shared with the toolbar, custom controls and playback events. */
  getPlaybackState(): PlaybackState;
  /**
   * Start playback from specified position (or current/beginning).
   * Plays the melody together with the score's chord track (same transport as
   * the UI's Play button), so accompaniment is included automatically. Honors the
   * configured chord playback (`config.chord.playback` — what {@link MusicEditorAPI.getChordPlayback}
   * reports), so `enabled: false` or a custom velocity is respected. Refused with
   * `AUDIO_DISABLED` while `interaction.enableAudio` is false.
   * @param startMeasure - Optional measure index to start from
   * @param startQuant - Optional quant position within measure
   * @status implemented
   */
  play(startMeasure?: number, startQuant?: number): Promise<this>;
  /**
   * Pause playback (retains position for resume).
   * @status implemented
   */
  pause(): this;
  /**
   * Stop playback and reset to beginning.
   * @status implemented
   */
  stop(): this;
  /**
   * Jump playback to a specific measure.
   * @status implemented
   */
  rewind(measureNum?: number): this;
  /**
   * Change the playback instrument.
   * @param instrumentId - One of: 'bright', 'mellow', 'organ', 'piano'
   * @status implemented
   */
  setInstrument(instrumentId: string): this;

  // --- Data (Queries) ---
  /**
   * Get the current score state (read-only).
   *
   * **Synchronous and authoritative.** `getScore()` reads engine state directly, so
   * it reflects every mutation issued so far in the current tick — including one you
   * just made imperatively (e.g. `api.addNote('C4'); api.getScore()` sees the note).
   * To confirm the result of an imperative call, read it back with `getScore()`, not
   * by waiting for an `on('score')` event — see {@link MusicEditorAPI.on} for the
   * coherence contract between the two.
   * @status implemented
   */
  getScore(): Score;
  /**
   * The document revision: a number that advances every time the score changes — an edit, an
   * undo or redo, a load — and never goes back. Read it together with {@link getScore}, then
   * pass it as `baseRevision` to {@link replaceMeasures} so work prepared from that snapshot is
   * refused if the score moved on in the meantime. It is local to this editor instance and is
   * not saved with the score.
   * @status implemented
   */
  getRevision(): number;
  /**
   * Get the current configuration.
   * @status implemented
   */
  getConfig(): RiffScoreConfig;
  /** Effective per-view interaction settings, including synchronous API overrides. */
  getInteractionConfig(): RiffScoreConfig['interaction'];
  /** Merge boolean UI permissions for this view without changing score data or history. */
  setInteractionConfig(config: Partial<RiffScoreConfig['interaction']>): this;
  /** Remove API overrides and restore the latest interaction config props. */
  resetInteractionConfig(): this;
  /**
   * Get the current selection state.
   * @status implemented
   */
  getSelection(): Selection;

  // --- History & Clipboard ---
  /**
   * Undo the last mutation.
   * @status implemented
   */
  undo(): this;
  /**
   * Redo the last undone mutation.
   * @status implemented
   */
  redo(): this;
  /**
   * Begin a transaction (batch mutations).
   * @status implemented
   */
  beginTransaction(): this;
  /**
   * Commit the transaction with optional label.
   * The label is delivered on the `'batch'` event payload (`payload.label`) and
   * defaults to `'Batch Action'` when omitted.
   * @status implemented
   */
  commitTransaction(label?: string): this;
  /**
   * Rollback the current transaction.
   * @status implemented
   */
  rollbackTransaction(): this;
  /**
   * Copy selected events to clipboard.
   * @status stub
   */
  copy(): this;
  /**
   * Cut selected events to clipboard.
   * @status stub
   */
  cut(): this;
  /**
   * Paste from clipboard at cursor.
   * @status stub
   */
  paste(): this;

  // --- Events ---
  /**
   * Subscribe to state changes.
   *
   * **Coherence contract — events are asynchronous; reads are synchronous.**
   * `on('score')` / `on('selection')` callbacks fire *after* React commits the
   * corresponding state update (they ride a `useEffect`), not at the moment you call
   * a mutating method. So directly after an imperative call the subscriber has not
   * necessarily run yet, and a tight burst of mutations may coalesce into fewer
   * `'score'` notifications than calls. Two consequences:
   *  - To read the result of a mutation you just issued, call {@link MusicEditorAPI.getScore}
   *    (synchronous, authoritative) — do not block on an `on('score')` event.
   *  - Use `on('score')` / `on('selection')` for *reacting* to changes (re-render,
   *    sync external UI), where eventual, post-commit delivery is exactly what you want.
   * Every delivered `'score'` payload is internally consistent (a real committed state),
   * never a partial one.
   * @status implemented
   * @returns Unsubscribe function
   */
  on(event: 'score', callback: (state: Score) => void): Unsubscribe;
  on(event: 'selection', callback: (state: Selection) => void): Unsubscribe;
  on(event: 'playback', callback: (state: PlaybackState) => void): Unsubscribe;
  on(event: 'operation', callback: (result: Result) => void): Unsubscribe;
  on(event: 'error', callback: (result: Result) => void): Unsubscribe;
  on(event: 'batch', callback: (payload: BatchEventPayload) => void): Unsubscribe;
  on(event: APIEventType, callback: (state: unknown) => void): Unsubscribe;

  // --- Chord CRUD Operations ---
  /**
   * Add a chord symbol at the specified position.
   * @param position - Position object:
   *   - measure: 0-based measure index (array index, not display number)
   *   - quant: Local quant position within measure (0 = start of measure)
   * @param symbol - Chord symbol string (e.g., 'Cmaj7', 'Dm', 'G7')
   * @status implemented
   */
  addChord(position: { measure: number; quant: number }, symbol: string): this;
  /**
   * Update an existing chord symbol.
   * @param chordId - ID of the chord to update
   * @param symbol - New chord symbol string
   * @status implemented
   */
  updateChord(chordId: string, symbol: string): this;
  /**
   * Remove a chord symbol by ID.
   * @param chordId - ID of the chord to remove
   * @status implemented
   */
  removeChord(chordId: string): this;
  /**
   * Get all chord symbols in the score.
   * @returns Array of chord symbols sorted by position ascending
   * @status implemented
   */
  getChords(): ChordSymbol[];
  /**
   * Get a specific chord by ID.
   * @param chordId - ID of the chord to retrieve
   * @returns The chord symbol or null if not found
   * @status implemented
   */
  getChord(chordId: string): ChordSymbol | null;
  /**
   * Get the chord at a specific position.
   * @param position - Position object:
   *   - measure: 0-based measure index (array index, not display number)
   *   - quant: Local quant position within measure (0 = start of measure)
   * @returns The chord at that position or null if none exists
   * @status implemented
   */
  getChordAt(position: { measure: number; quant: number }): ChordSymbol | null;
  /**
   * Get the positions the editor offers for a chord: those where some staff starts a note or
   * rest. `addChord` also takes a position inside a held one.
   * @returns Map of 0-based measure index to set of valid local quants
   * @status implemented
   */
  getValidChordPositions(): Map<number, Set<number>>;

  // --- Chord Selection ---
  /**
   * Select a chord by ID.
   * @param chordId - ID of the chord to select
   * @status implemented
   */
  selectChord(chordId: string): this;
  /**
   * Select the chord at a specific position.
   * @param position - Position object:
   *   - measure: 0-based measure index (array index, not display number)
   *   - quant: Local quant position within measure (0 = start of measure)
   * @status implemented
   */
  selectChordAt(position: { measure: number; quant: number }): this;
  /**
   * Deselect the currently selected chord.
   * @status implemented
   */
  deselectChord(): this;
  /**
   * Get the currently selected chord.
   * @returns The selected chord or null if none selected
   * @status implemented
   */
  getSelectedChord(): ChordSymbol | null;
  /**
   * Check if a chord is currently selected.
   * @returns True if a chord is selected
   * @status implemented
   */
  hasChordSelection(): boolean;

  // --- Chord Navigation ---
  /**
   * Select the next chord in sequence.
   * @status implemented
   */
  selectNextChord(): this;
  /**
   * Select the previous chord in sequence.
   * @status implemented
   */
  selectPrevChord(): this;
  /**
   * Select the first chord in the score.
   * @status implemented
   */
  selectFirstChord(): this;
  /**
   * Select the last chord in the score.
   * @status implemented
   */
  selectLastChord(): this;
  /**
   * Focus the chord track for keyboard input.
   * @status implemented
   */
  focusChordTrack(): this;
  /**
   * Blur the chord track, optionally selecting a note at the current quant.
   * @param options - Optional configuration
   * @param options.selectNoteAtQuant - If true, select the note at the chord's quant position
   * @status implemented
   */
  blurChordTrack(options?: { selectNoteAtQuant?: boolean }): this;
  /**
   * Check if the chord track is currently focused.
   * @returns True if the chord track has focus
   * @status implemented
   */
  isChordTrackFocused(): boolean;

  // --- Chord Editing ---
  /**
   * Delete the currently selected chord.
   * @status implemented
   */
  deleteSelectedChord(): this;

  // --- Chord Configuration ---
  /**
   * Set chord display configuration.
   * @param config - Partial display configuration to merge
   * @status stub
   */
  setChordDisplay(config: Partial<ChordDisplayConfig>): this;
  /**
   * Get the current chord display configuration.
   * @returns Current display configuration
   * @status implemented
   */
  getChordDisplay(): ChordDisplayConfig;
  /**
   * Set chord playback configuration.
   * @param config - Partial playback configuration to merge
   * @status stub
   */
  setChordPlayback(config: Partial<ChordPlaybackConfig>): this;
  /**
   * Get the current chord playback configuration.
   * @returns Current playback configuration
   * @status implemented
   */
  getChordPlayback(): ChordPlaybackConfig;
}
