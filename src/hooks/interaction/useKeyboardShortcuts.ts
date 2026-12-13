import { useEffect, useCallback, useRef } from 'react';
import { handlePlayback } from '../handlers/handlePlayback';
import { handleNavigation } from '../handlers/handleNavigation';
import { handleMutation } from '../handlers/handleMutation';
import { getActiveStaff, ScoreEvent, Note, SelectedNote } from '@/types';
import { UseScoreLogicGroupedReturn } from '@/hooks/score/types';
import { UsePlaybackReturn } from '../audio';
import {
  SelectAllInEventCommand,
  ClearSelectionCommand,
  SelectAllCommand,
  ExtendSelectionVerticallyCommand,
} from '@/commands/selection';
import { SetViewModeCommand } from '@/commands/layout';
import { openPrintDialog } from '@/services/PrintService';
import { DEFAULT_LAYOUT_CONFIG } from '@/config';

/**
 * Hook to handle global keyboard shortcuts.
 * Delegates actions to the provided logic and playback controllers.
 *
 * @param {Object} logic - The score logic object (from useScoreLogic or useGrandStaffLogic)
 * @param {Object} playback - The playback control object (from usePlayback)
 * @param {Object} meta - Meta state (isEditingTitle, etc.)
 * @param {Object} handlers - Specific handlers (handleTitleCommit, etc.)
 */
interface UIState {
  isEditingTitle: boolean;
  isHoveringScore: boolean;
  scoreContainerRef: React.RefObject<HTMLDivElement | null>;
  isAnyMenuOpen?: () => boolean;
  isDisabled?: boolean;
  enablePlayback?: boolean;
  showChordSymbols?: boolean;
}

interface ChordTrackHandlers {
  /** Navigate to next/previous valid chord position and start editing */
  navigateAndEdit?: (direction: 'next' | 'previous') => void;
  /** ESC from selected chord - return focus to topmost note at chord's quant */
  escapeToNotes?: () => void;
}

interface ViewControlHandlers {
  /** Toggle the Score Setup dialog */
  toggleScoreSetup?: () => void;
  /** Toggle fullscreen mode */
  toggleFullscreen?: () => void;
}

/** Whether a key pressed while the pointer rests over a score belongs to the focused element. */
const focusKeepsKey = (key: string, focused: Element | null, editor: Element | null): boolean => {
  if (!focused || focused.contains(editor)) return false; // the page, or a region around the editor
  if (!editor?.contains(focused)) return true; // a control of the host, or another score
  return (key === 'Enter' || key === ' ') && focused.matches('button, a[href], [role="button"]');
};

export const useKeyboardShortcuts = (
  logic: UseScoreLogicGroupedReturn,
  playback: UsePlaybackReturn,
  meta: UIState,
  handlers: { handleTitleCommit: () => void },
  chordTrack?: ChordTrackHandlers,
  viewControls?: ViewControlHandlers
) => {
  // Access grouped API from logic
  const { selection } = logic.state;
  const score = logic.state.score;
  const { move, switchStaff } = logic.navigation;
  const showChordSymbols = meta.showChordSymbols !== false;
  const enablePlayback = meta.enablePlayback !== false;
  const moveSelection = useCallback(
    (direction: string, isShift: boolean) => move(direction, isShift, showChordSymbols),
    [move, showChordSymbols]
  );
  const { selectionEngine, scoreRef, dispatch } = logic.engines;

  const { isEditingTitle, isHoveringScore, scoreContainerRef, isAnyMenuOpen, isDisabled } = meta;
  const { handleTitleCommit } = handlers;

  // ─────────────────────────────────────────────────────────────────────────────
  // Refs for non-critical state (reduces dependency array size)
  // These values are only used for guard checks and don't need to trigger
  // callback recreation when they change.
  // ─────────────────────────────────────────────────────────────────────────────
  const isHoveringScoreRef = useRef(isHoveringScore);
  const isAnyMenuOpenRef = useRef(isAnyMenuOpen);
  const chordTrackRef = useRef(chordTrack);
  const viewControlsRef = useRef(viewControls);

  // Keep refs in sync with current values
  useEffect(() => {
    isHoveringScoreRef.current = isHoveringScore;
  }, [isHoveringScore]);

  useEffect(() => {
    isAnyMenuOpenRef.current = isAnyMenuOpen;
  }, [isAnyMenuOpen]);

  useEffect(() => {
    chordTrackRef.current = chordTrack;
  }, [chordTrack]);

  useEffect(() => {
    viewControlsRef.current = viewControls;
  }, [viewControls]);

  // ─────────────────────────────────────────────────────────────────────────────
  // Keyboard Handler
  // ─────────────────────────────────────────────────────────────────────────────
  const handleKeyDown = useCallback(
    (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      const tagName = (e.target as HTMLElement).tagName?.toLowerCase() || '';
      if (
        tagName === 'input' ||
        tagName === 'textarea' ||
        tagName === 'select' ||
        (e.target as HTMLElement).isContentEditable
      ) {
        if (e.key === 'Enter' && isEditingTitle) {
          e.preventDefault();
          handleTitleCommit();
        }
        return;
      }

      if (isEditingTitle) return;

      // CHECK FOCUS / HOVER (using ref for hover state)
      // If we have a ref to the score container, ensure we are focused on it OR hovering it
      if (scoreContainerRef && scoreContainerRef.current) {
        const isFocused =
          document.activeElement === scoreContainerRef.current ||
          scoreContainerRef.current.contains(document.activeElement);
        if (!isFocused && !isHoveringScoreRef.current) {
          return; // Ignore input if not focused and not hovering
        }
        // A hovered editor must not consume keys belonging to whatever else has the focus.
        const editor = scoreContainerRef.current.closest('.riff-ScoreEditor');
        if (!isFocused && focusKeepsKey(e.key, document.activeElement, editor)) return;
      }

      if (e.key === 'Escape') {
        e.preventDefault(); // Prevent default browser behavior for Escape key

        // First priority: Pause playback if playing
        if (playback.isPlaying) {
          playback.handlePlayToggle();
          return; // Don't clear selection when pausing
        }

        // Check menu state via ref
        if (isAnyMenuOpenRef.current && isAnyMenuOpenRef.current()) {
          // Menu is open, let the menu handle close (or it closed via blur/click outside)
          // Do NOT clear selection
          return;
        }

        // ESC from selected chord - return focus to topmost note at chord's quant
        if (
          selection.chordTrackFocused &&
          selection.chordId &&
          chordTrackRef.current?.escapeToNotes
        ) {
          chordTrackRef.current.escapeToNotes();
          return;
        }

        if (selection.noteId) {
          // If a single note is selected...
          // The staff the selection is on: staves can differ in length, and the bar may not
          // exist in the first one.
          const activeStaff = getActiveStaff(scoreRef.current, selection.staffIndex);
          const measure = activeStaff.measures[selection.measureIndex!];
          const event = measure?.events.find((ev: ScoreEvent) => ev.id === selection.eventId);

          if (event && event.notes.length > 1) {
            // Check if we already have ALL notes selected
            const allSelected = event.notes.every((n: Note) => {
              if (String(n.id) === String(selection.noteId)) return true;
              return selection.selectedNotes.some(
                (sn: SelectedNote) => String(sn.noteId) === String(n.id)
              );
            });

            if (!allSelected) {
              // Select ALL notes in the chord via dispatch
              selectionEngine.dispatch(
                new SelectAllInEventCommand({
                  staffIndex: selection.staffIndex || 0,
                  measureIndex: selection.measureIndex!,
                  eventId: selection.eventId!,
                })
              );
              return;
            }
          }

          // If all selected OR single note, clear selection via dispatch
          selectionEngine.dispatch(new ClearSelectionCommand());
        } else if (selection.eventId) {
          // If event is selected (fallback for rests), clear selection via dispatch
          selectionEngine.dispatch(new ClearSelectionCommand());
        }
        return;
      }

      // Cmd/Ctrl+A: Select all with progressive expansion
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        selectionEngine.dispatch(
          new SelectAllCommand({
            expandIfSelected: true,
            staffIndex: selection.staffIndex,
            measureIndex: selection.measureIndex ?? undefined,
          })
        );
        return;
      }

      // Cmd/Ctrl+\: Toggle view mode (scroll/page)
      if ((e.metaKey || e.ctrlKey) && e.key === '\\') {
        e.preventDefault();
        const currentMode = score.layout?.viewMode ?? DEFAULT_LAYOUT_CONFIG.viewMode;
        const newMode = currentMode === 'scroll' ? 'page' : 'scroll';
        dispatch(new SetViewModeCommand(newMode));
        return;
      }

      // Cmd/Ctrl+,: Open Score Setup dialog
      if ((e.metaKey || e.ctrlKey) && e.key === ',') {
        e.preventDefault();
        viewControlsRef.current?.toggleScoreSetup?.();
        return;
      }

      // Cmd/Ctrl+P: Print (prevent default browser print dialog, use our prepared version)
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        openPrintDialog();
        return;
      }

      // Cmd/Ctrl+Shift+F: Toggle fullscreen mode
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        viewControlsRef.current?.toggleFullscreen?.();
        return;
      }

      // Cmd/Ctrl+Shift+Up/Down: Extend selection vertically
      if (
        (e.metaKey || e.ctrlKey) &&
        e.shiftKey &&
        (e.key === 'ArrowUp' || e.key === 'ArrowDown')
      ) {
        e.preventDefault();
        const direction = e.key === 'ArrowUp' ? 'up' : 'down';
        selectionEngine.dispatch(new ExtendSelectionVerticallyCommand({ direction }));
        return;
      }

      // 1. Playback
      if (enablePlayback && handlePlayback(e, playback, selection, score)) return;

      // 1.5. Tab navigation for chord track (selected chord -> navigate and edit next/previous)
      if (showChordSymbols && e.key === 'Tab' && selection.chordTrackFocused && selection.chordId) {
        e.preventDefault();
        if (chordTrackRef.current?.navigateAndEdit) {
          // Navigate to next/previous valid position and start editing
          chordTrackRef.current.navigateAndEdit(e.shiftKey ? 'previous' : 'next');
        } else {
          // Fallback: just navigate between existing chords
          moveSelection(e.shiftKey ? 'left' : 'right', false);
        }
        return;
      }

      // 1.6. Enter on a selected chord is the chord track's (ScoreCanvas opens the input). Passed
      // on, it would enter the note at the entry cursor.
      if (showChordSymbols && e.key === 'Enter' && selection.chordTrackFocused && selection.chordId)
        return;

      // 2. Navigation (includes Alt+Up/Down for staff switching)
      if (handleNavigation(e, moveSelection, switchStaff)) return;

      // 3. Mutation
      if (handleMutation(e, logic)) return;
    },
    [
      logic,
      playback,
      selection,
      score,
      moveSelection,
      showChordSymbols,
      enablePlayback,
      switchStaff,
      selectionEngine,
      dispatch,
      isEditingTitle,
      handleTitleCommit,
      scoreContainerRef,
      scoreRef,
    ]
  );

  useEffect(() => {
    // When keyboard input is disabled (enableKeyboard:false, e.g. readonly gallery cards),
    // don't attach the global listener at all — avoids dozens of no-op handlers on a page of
    // readonly scores and makes the flag actually mean something.
    if (isDisabled) return;
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleKeyDown, isDisabled]);

  return handleKeyDown;
};
