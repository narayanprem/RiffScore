import type { ChordRecognitionConfig } from '@/types';
/**
 * useScoreLogic Hook
 *
 * Main orchestration hook for the score editor. Composes multiple
 * specialized hooks and exposes a unified API for score manipulation.
 *
 * Groups functionality into:
 * - state: Score and selection state
 * - navigation: Movement and selection handlers
 * - entry: Note/chord/rest creation and deletion
 * - modifiers: Duration, accidentals, dots, ties
 * - measures: Add/remove measures
 * - tuplets: Tuplet creation and removal
 * - repeats: Repeat signs and endings
 * - historyAPI: Undo/redo operations
 * - engines: Low-level engine access
 *
 * @see ScoreLogicReturn for full API
 */

import { useState, useRef, useCallback, useMemo, useEffect } from 'react';
import { getMeasureCapacity } from '@/constants';
import { useScoreEngine, useTransactionBatching, useSelection } from './score';
import { useEditorTools } from './editor';
import { useMeasureActions } from './useMeasureActions';
import { useNoteActions } from './note';
import { useModifiers, useEditorMode } from './editor';
import { useInteraction } from './interaction';
import { useTupletActions } from './useTupletActions';
import { useRepeatActions } from './useRepeatActions';

import { createDefaultScore, getActiveStaff, PreviewNote, Score } from '@/types';
import { resolvePitch } from '@/utils/entry';
import { readSeedScore } from '@/utils/scoreStructure';
import { logger, LogLevel } from '@/utils/debug';
import type { RefusalSeverity } from '@/refusals';
import { repairSelection, resolveTarget } from '@/utils/selectionRepair';

// Extracted score modules
import { useDerivedSelection } from './score/useDerivedSelection';
import { useToolsSync } from './score/useToolsSync';
import type {
  ScoreStateGroup,
  ScoreToolsGroup,
  ScoreNavigationGroup,
  ScoreEntryGroup,
  ScoreModifiersGroup,
  ScoreMeasuresGroup,
  ScoreTupletsGroup,
  ScoreHistoryGroup,
  ScoreEnginesGroup,
  ScoreDerivedGroup,
} from './score/types';

/**
 * useScoreLogic
 *
 * Main orchestrator hook that composes all focused domain hooks into a unified
 * score editing interface. Manages state synchronization between:
 * - ScoreEngine (undo/redo, state mutations)
 * - SelectionEngine (cursor, multi-select)
 * - Editor tools (duration, accidental, tie state)
 * - Preview/ghost note rendering
 *
 * @see useScoreEngine - Core state engine
 * @see useSelection - Selection management
 * @see useNavigation - Keyboard navigation
 * @see useNoteActions - Note entry/modification
 * @see useModifiers - Duration/accidental changes
 */

/**
 * Main score logic hook providing the complete editing API.
 *
 * Composes focused hooks for measure, note, modifier, navigation, and tuplet
 * actions into a single unified interface. Handles state synchronization between
 * the score engine, selection engine, and editor tool state.
 *
 * @param initialScore - Optional partial score to initialize with. If not provided,
 *                       creates a default score. Scores are migrated to current schema.
 * @returns Complete score editing interface including:
 *   - score: Current score state
 *   - selection: Current selection state
 *   - dispatch: Command dispatcher for score mutations
 *   - Navigation, entry, and modifier handlers
 *   - Undo/redo functionality
 *   - Transaction batching for atomic operations
 *
 * @example
 * ```tsx
 * const logic = useScoreLogic(savedScore);
 * logic.dispatch(new AddEventCommand({ ... }));
 * logic.undo();
 * ```
 *
 * @see ScoreContext - Context provider that wraps this hook
 * @internal Orchestrator hook, use via ScoreContext in most cases
 */
export const useScoreLogic = (
  initialScore?: Partial<Score>,
  recognition?: ChordRecognitionConfig
) => {
  // --- STATE ---
  // Memoize migration to prevent re-execution on every render
  // Uses useMemo since initialScore may change (though typically only once at mount)
  const migratedInitialScore = useMemo(() => {
    if (!initialScore) return createDefaultScore();
    // The seed is checked like any other score from outside: one the editor cannot hold would
    // take the whole tree down on first render. It is set aside for an empty score, and said.
    const read = readSeedScore(initialScore);
    if (read.ok) return read.score;
    logger.log(`initial score ignored: ${read.error}`, undefined, LogLevel.WARN);
    return createDefaultScore();
  }, [initialScore]);

  // --- ENGINE INTEGRATION ---
  const { score, engine } = useScoreEngine(migratedInitialScore, recognition);
  const { dispatch, beginTransaction, commitTransaction, rollbackTransaction } =
    useTransactionBatching(engine);

  const undo = useCallback(() => engine.undo(), [engine]);
  const redo = useCallback(() => engine.redo(), [engine]);

  const history = engine.getHistory();
  const redoStack = engine.getRedoStack();

  // --- REFS ---
  // Keep ref synced with score for use in event handlers (not during render)
  const scoreRef = useRef(score);
  useEffect(() => {
    scoreRef.current = score;
  }, [score]);

  // --- EDITOR TOOLS ---
  const tools = useEditorTools();
  const {
    activeDuration,
    setActiveDuration,
    isDotted,
    setIsDotted,
    activeAccidental,
    setActiveAccidental,
    activeTie,
    setActiveTie,
    inputMode,
    setInputMode,
    toggleInputMode,
  } = tools;

  const {
    selection,
    select,
    clearSelection,
    lastSelection,
    engine: selectionEngine,
  } = useSelection({ score, scoreGetter: () => engine.getState() });
  const [previewNote, setPreviewNote] = useState<PreviewNote | null>(null);

  /** Sets what the next note takes, also for a ghost that already shows it. */
  const setEntry: ScoreToolsGroup['setEntry'] = ({ duration, dotted, accidental }) => {
    tools.setEntry({ duration, dotted, accidental });
    setPreviewNote((ghost) => {
      if (!ghost) return null;
      const current = engine.getState(); // scoreRef still has the old key in the turn that sets one
      const staffKey = getActiveStaff(current, ghost.staffIndex).keySignature;
      return {
        ...ghost,
        duration: duration ?? ghost.duration,
        dotted: dotted ?? ghost.dotted,
        pitch:
          accidental === undefined
            ? ghost.pitch
            : resolvePitch({
                rawPitch: ghost.pitch,
                accidental,
                keySignature: staffKey || current.keySignature || 'C',
              }),
      };
    });
  };

  // #242 Lane D: transient user-facing feedback (e.g. an overflow rejection). Carries a severity so
  // the banner can render a gentle refusal (amber) rather than always a hard error (red). The nonce
  // lets a repeated identical message re-trigger the banner and its auto-dismiss timer.
  const [feedback, setFeedbackState] = useState<{
    message: string;
    severity: RefusalSeverity;
    nonce: number;
  } | null>(null);
  const setFeedback = useCallback((message: string | null, severity: RefusalSeverity = 'error') => {
    setFeedbackState((prev) =>
      message === null ? null : { message, severity, nonce: (prev?.nonce ?? 0) + 1 }
    );
  }, []);

  // #242 Lane G: after any structural score change (delete / reflow / tuplet-pack), prune selection
  // coordinates that no longer resolve so later commands can't act on a phantom selection.
  // repairSelection returns the SAME reference when nothing is stale, and this effect keys on
  // `score` (not `selection`), so it never loops on its own write-back.
  useEffect(() => {
    const current = selectionEngine.getState();
    const repaired = repairSelection(current, score);
    if (repaired !== current) selectionEngine.setState(repaired);
  }, [score, selectionEngine]);

  // #257: a delete that emptied the selection stashed its pre-delete coord. When a later undo
  // re-materializes that exact event (ids are stable across undo), re-select it — the repair effect
  // above only prunes, never re-anchors, so without this the restored event sits unselected. Keyed on
  // `score` like the repair effect; runs after the prune so it sets the final, live coordinate.
  //
  // Only honor the stash while the selection is STILL empty (the delete left it so): if the user
  // deliberately selected something in the meantime, don't clobber it — and a fresh single selection
  // is built (primary + selectedNotes + anchor all on the restored note) so the state stays coherent
  // rather than a primary that disagrees with a stale selectedNotes/anchor (#257 review).
  useEffect(() => {
    const pending = selectionEngine.getPendingRestore();
    if (!pending) return;
    const current = selectionEngine.getState();
    // "Moved on" = the user established ANY real selection since the delete — a note (eventId) OR the
    // chord track (chordTrackFocused/chordId, both of which leave eventId null). Drop the stash so it
    // can't later clobber that deliberate selection. (Merely returning would leave it alive to
    // re-resolve on a future empty-selection score change — Codex P2 on #266; the chord-track case is
    // the QA follow-up.)
    if (current.eventId !== null || current.chordTrackFocused || current.chordId) {
      selectionEngine.clearPendingRestore();
      return;
    }
    if (!resolveTarget(score, pending).ok) return; // not yet re-materialized (or never will be)

    const coord = {
      staffIndex: pending.staffIndex,
      measureIndex: pending.measureIndex,
      eventId: pending.eventId,
      noteId: pending.noteId,
    };
    // Build a fully coherent single-note selection — clear chord fields explicitly rather than
    // spreading them, so the restored note can't coexist with a stale chord focus.
    selectionEngine.setState({
      ...current,
      ...coord,
      selectedNotes: [coord],
      anchor: coord,
      chordId: null,
      chordTrackFocused: false,
    });
    selectionEngine.clearPendingRestore();
  }, [score, selectionEngine]);

  // --- COMPUTED VALUES ---
  // Fail-fast: throw for Error Boundary instead of logging and continuing
  if (!score || !score.staves) {
    throw new Error(
      `Score state corruption detected in useScoreLogic: ${
        !score ? 'score is null/undefined' : 'score.staves is undefined'
      }`
    );
  }

  const currentQuantsPerMeasure = useMemo(
    () => getMeasureCapacity(score.timeSignature ?? '4/4'),
    [score.timeSignature]
  );

  // --- SYNC TOOLBAR STATE ---
  // Uses extracted hook for cleaner separation
  useToolsSync({
    score,
    selection,
    inputMode,
    setActiveAccidental,
    setActiveTie,
    setInputMode,
  });

  // --- COMPOSED HOOKS ---

  // Measure Actions: time/key signature, add/remove measures
  const measureActions = useMeasureActions({
    score,
    selection,
    selectionEngine,
    getScore: () => engine.getState(),
    clearSelection,
    setPreviewNote,
    dispatch,
    setFeedback,
  });

  // Note Actions: add/delete notes, chords
  const noteActions = useNoteActions({
    scoreRef,
    selection,
    select,
    setPreviewNote,
    activeDuration,
    isDotted,
    activeAccidental,
    activeTie,
    currentQuantsPerMeasure,
    dispatch,
    inputMode,
    selectionEngine,
  });

  // Modifiers: duration, dots, accidentals, ties
  const modifiers = useModifiers({
    scoreRef,
    selection,
    currentQuantsPerMeasure,
    tools,
    dispatch,
    setFeedback,
  });

  // Tuplet Actions: apply/remove tuplets
  const tupletActions = useTupletActions(scoreRef, selection, dispatch);

  // Repeat Actions: repeat signs and endings
  const repeatsGroup = useRepeatActions(score, selection, dispatch);

  // --- EDITOR MODE ---
  const { editorState } = useEditorMode({ selection, previewNote });

  // --- DERIVED SELECTION PROPERTIES ---
  // Uses extracted hook for selection metadata computation
  const { selectedDurations, selectedDots, selectedTies, selectedAccidentals } =
    useDerivedSelection(score, selection, editorState);

  // --- INTERACTION: Navigation + Focus (Composition Hook) ---
  // Bundles useNavigation + useFocusScore to reduce prop drilling
  const interaction = useInteraction({
    score,
    scoreRef,
    selection,
    lastSelection,
    selectionEngine,
    select,
    previewNote,
    setPreviewNote,
    activeDuration,
    isDotted,
    inputMode,
    currentQuantsPerMeasure,
    setActiveDuration,
    editorState,
    modifiers,
    dispatch: engine.dispatch.bind(engine),
  });

  // --- EXPORTS ---
  // Grouped domain objects for organized API access
  const state: ScoreStateGroup = {
    score,
    selection,
    editorState,
    previewNote,
    history,
    redoStack,
  };

  const toolsGroup: ScoreToolsGroup = {
    activeDuration,
    setActiveDuration,
    isDotted,
    setIsDotted,
    setEntry,
    activeAccidental,
    activeTie,
    inputMode,
    setInputMode,
    toggleInputMode,
  };

  const navigationGroup: ScoreNavigationGroup = {
    move: interaction.moveSelection,
    select: interaction.handleNoteSelection,
    transpose: interaction.transposeSelection,
    switchStaff: interaction.switchStaff,
    focus: interaction.focusScore,
  };

  const entryGroup: ScoreEntryGroup = {
    addNote: noteActions.addNoteToMeasure,
    addChord: noteActions.addChordToMeasure,
    delete: noteActions.deleteSelected,
    handleMeasureHover: noteActions.handleMeasureHover,
    updatePitch: noteActions.updateNotePitch,
  };

  const modifiersGroup: ScoreModifiersGroup = {
    duration: interaction.handleDurationInput,
    dot: modifiers.handleDotToggle,
    accidental: modifiers.handleAccidentalToggle,
    tie: modifiers.handleTieToggle,
    checkDurationValidity: modifiers.checkDurationValidity,
    checkDotValidity: modifiers.checkDotValidity,
  };

  const measuresGroup: ScoreMeasuresGroup = {
    add: measureActions.addMeasure,
    remove: measureActions.removeMeasure,
    setTimeSignature: measureActions.handleTimeSignatureChange,
    setKeySignature: measureActions.handleKeySignatureChange,
    togglePickup: measureActions.togglePickup,
    setGrandStaff: measureActions.setGrandStaff,
  };

  const tupletsGroup: ScoreTupletsGroup = {
    apply: tupletActions.applyTuplet,
    remove: tupletActions.removeTuplet,
    canApply: tupletActions.canApplyTuplet,
    activeRatio: tupletActions.getActiveTupletRatio(),
  };

  const historyGroup: ScoreHistoryGroup = {
    undo,
    redo,
    begin: beginTransaction,
    commit: commitTransaction,
    rollback: rollbackTransaction,
  };

  const enginesGroup: ScoreEnginesGroup = {
    dispatch,
    selectionEngine,
    engine,
    scoreRef,
  };

  const derivedGroup: ScoreDerivedGroup = {
    selectedDurations,
    selectedDots,
    selectedTies,
    selectedAccidentals,
  };

  return {
    // --- GROUPED API ---
    state,
    tools: toolsGroup,
    navigation: navigationGroup,
    entry: entryGroup,
    modifiers: modifiersGroup,
    measures: measuresGroup,
    tuplets: tupletsGroup,
    repeats: repeatsGroup,
    historyAPI: historyGroup,
    engines: enginesGroup,
    derived: derivedGroup,

    // --- ADDITIONAL EXPORTS (not yet grouped) ---
    // These are commonly needed and will be grouped in future refactors
    setPreviewNote,
    clearSelection,
    currentQuantsPerMeasure,
    feedback,
    setFeedback,
  };
};
