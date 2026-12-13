import React, { useState, useRef, useEffect, useCallback } from 'react';
import { movePitchVisual } from '@/services/MusicService';
import { CONFIG } from '@/config';
import { PIANO_RANGE } from '@/constants';
import { isNoteSelected } from '@/utils/selection';
import { Selection, Score, ScoreEvent, Note } from '@/types';

interface DragState {
  active: boolean;
  measureIndex: number | null;
  eventId: string | null;
  noteId: string | null;
  startY: number;
  screenToLocal?: import('@/utils/svgCoordinates').ScreenToSvg;
  startPitch: string;
  currentPitch: string;
  staffIndex: number;
  initialPitches: Map<string, string>; // Map noteId -> pitch
}

interface UseScoreInteractionProps {
  scale?: number;
  scoreRef: React.MutableRefObject<Score>;
  selection: Selection;
  onUpdatePitch: (measureIndex: number, eventId: string, noteId: string, newPitch: string) => void;
  onPitchDragStart?: () => void; // Before the first pitch change of a drag
  onPitchDragEnd?: () => void; // Once after it, however the drag ends
  onSelectNote: (
    measureIndex: number | null,
    eventId: string | null,
    noteId: string | null,
    staffIndex?: number,
    isMulti?: boolean,
    selectAllInEvent?: boolean,
    isShift?: boolean
  ) => void;
}

/**
 * Hook to select notes by pressing them and to change their pitch by dragging.
 *
 * Moves are reported through `onUpdatePitch` only where they change a pitch, between one
 * `onPitchDragStart` and one `onPitchDragEnd`, so the caller can make the drag one undo step.
 *
 * @tested src/__tests__/RiffScore.pitchDrag.test.tsx
 */
export const useScoreInteraction = ({
  scoreRef,
  scale = 1,
  selection,
  onUpdatePitch,
  onPitchDragStart,
  onPitchDragEnd,
  onSelectNote,
}: UseScoreInteractionProps) => {
  const [dragState, setDragState] = useState<DragState>({
    active: false,
    measureIndex: null,
    eventId: null,
    noteId: null,
    startY: 0,
    startPitch: '',
    currentPitch: '',
    staffIndex: 0,
    initialPitches: new Map(),
  });

  // Staff steps the dragged notes have moved so far. A ref, as several mouse moves can arrive
  // before the next render.
  const appliedSteps = useRef(0);
  const isChangingPitch = useRef(false);

  const endPitchDrag = useCallback(() => {
    if (!isChangingPitch.current) return;
    isChangingPitch.current = false;
    onPitchDragEnd?.();
  }, [onPitchDragEnd]);

  // A view can unmount in the middle of a drag while the session it edits lives on.
  const endPitchDragRef = useRef(endPitchDrag);
  useEffect(() => {
    endPitchDragRef.current = endPitchDrag;
  }, [endPitchDrag]);
  useEffect(() => () => endPitchDragRef.current(), []);

  const mouseDownTime = useRef<number>(0);
  const CLICK_THRESHOLD = 200; // ms to distinguish click from drag

  const handleDragStart = useCallback(
    (params: {
      measureIndex: number;
      eventId: string;
      noteId: string;
      startPitch: string;
      startY: number;
      screenToLocal?: import('@/utils/svgCoordinates').ScreenToSvg;
      isMulti?: boolean;
      isShift?: boolean;
      selectAllInEvent?: boolean;
      staffIndex?: number;
    }) => {
      const {
        measureIndex,
        eventId,
        noteId,
        startPitch,
        startY,
        screenToLocal,
        isMulti = false,
        isShift = false,
        selectAllInEvent = false,
        staffIndex = 0,
      } = params;

      mouseDownTime.current = Date.now();
      appliedSteps.current = 0;

      // Capture initial pitches
      const initialPitches = new Map<string, string>();

      // Helper to find pitch
      const getPitch = (sIndex: number, mIndex: number, eId: string, nId: string | null) => {
        const m = scoreRef.current.staves[sIndex]?.measures[mIndex];
        const e = m?.events.find((ev: ScoreEvent) => String(ev.id) === String(eId));
        if (nId) {
          return e?.notes?.find((n: Note) => String(n.id) === String(nId))?.pitch;
        }
        return e?.notes?.[0]?.pitch;
      };

      const isNoteInSelection = isNoteSelected(selection, {
        staffIndex,
        measureIndex,
        eventId,
        noteId,
      });

      if (isNoteInSelection && selection.selectedNotes && selection.selectedNotes.length > 0) {
        // Multi-move: capture all currently selected notes
        selection.selectedNotes.forEach((n) => {
          const p = getPitch(n.staffIndex, n.measureIndex, String(n.eventId), n.noteId);
          if (p) initialPitches.set(String(n.noteId), p);
        });
      } else if (selectAllInEvent) {
        // Selecting all notes in event - capture all of them for drag
        const measure = scoreRef.current.staves[staffIndex]?.measures[measureIndex];
        const event = measure?.events.find((ev: ScoreEvent) => String(ev.id) === String(eventId));
        if (event && event.notes) {
          event.notes.forEach((n: Note) => {
            if (n.pitch) initialPitches.set(String(n.id), n.pitch);
          });
        }
      } else {
        // Single move
        initialPitches.set(String(noteId), startPitch);
      }

      setDragState({
        active: true,
        measureIndex,
        eventId: typeof eventId === 'number' ? String(eventId) : eventId,
        noteId,
        startY,
        screenToLocal,
        startPitch,
        currentPitch: startPitch,
        staffIndex,
        initialPitches,
      });

      // Only update selection if note is NOT already selected
      // (dragging an already-selected note should preserve the current selection)
      if (!isNoteInSelection) {
        onSelectNote(measureIndex, eventId, noteId, staffIndex, isMulti, selectAllInEvent, isShift);
      }
    },
    [onSelectNote, selection, scoreRef]
  );

  useEffect(() => {
    if (!dragState.active) return;

    const handleMouseMove = (e: MouseEvent) => {
      if (!dragState.active) return;

      const currentY = dragState.screenToLocal?.(e.clientX, e.clientY).y ?? e.clientY;
      const deltaY = (dragState.startY - currentY) / (dragState.screenToLocal ? 1 : scale);
      const stepHeight = CONFIG.lineHeight / 2; // e.g. 5px
      const steps = Math.round(deltaY / stepHeight);

      if (steps === appliedSteps.current) return;
      const previousSteps = appliedSteps.current;
      appliedSteps.current = steps;

      // Get proper context from score
      const currentScore = scoreRef.current;
      const currentStaff = currentScore?.staves?.[dragState.staffIndex];
      const keySignature = currentStaff?.keySignature || 'C';
      // Back at the start a note gets its own pitch again, even one outside the key.
      const pitchAfter = (start: string, moved: number): string =>
        moved === 0 ? start : movePitchVisual(start, moved, keySignature, PIANO_RANGE);

      // Perform bulk update - use dragState context for same-event drags
      dragState.initialPitches.forEach((pStart: string, noteIdStr: string) => {
        const newP = pitchAfter(pStart, steps);
        if (newP === pitchAfter(pStart, previousSteps)) return; // at the end of the range

        if (!isChangingPitch.current) {
          isChangingPitch.current = true;
          onPitchDragStart?.();
        }

        // Check if this is a multi-event selection by looking at selection state
        // If selection contains notes from different events, use selection to find context
        // Otherwise, all notes share the same event as dragState
        if (selection.selectedNotes && selection.selectedNotes.length > 1) {
          // Multi-select: find note in selection for its context
          const noteInfo = selection.selectedNotes.find((n) => String(n.noteId) === noteIdStr);
          if (noteInfo && noteInfo.noteId !== null) {
            onUpdatePitch(noteInfo.measureIndex, String(noteInfo.eventId), noteInfo.noteId, newP);
          } else if (dragState.measureIndex !== null && dragState.eventId) {
            // Fallback: note is in same event as drag target
            onUpdatePitch(dragState.measureIndex, dragState.eventId, noteIdStr, newP);
          }
        } else if (dragState.measureIndex !== null && dragState.eventId) {
          // Single event: all notes share dragState context
          onUpdatePitch(dragState.measureIndex, dragState.eventId, noteIdStr, newP);
        }
      });

      if (dragState.initialPitches.size > 0) {
        // Update local state just for the primary dragged note for smoothness (if tracked)
        const primaryStart =
          dragState.initialPitches.get(String(dragState.noteId)) || dragState.startPitch;
        const newPrimary = pitchAfter(primaryStart, steps);
        if (newPrimary !== dragState.currentPitch) {
          setDragState((prev) => ({ ...prev, currentPitch: newPrimary }));
        }
      }
    };

    const handleMouseUp = () => {
      const dragDuration = Date.now() - mouseDownTime.current;

      if (dragDuration < CLICK_THRESHOLD) {
        // Click handled elsewhere
      }

      endPitchDrag();
      setDragState((prev) => ({ ...prev, active: false }));
      document.body.style.cursor = 'default';
    };

    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);
    // Another window can take the release, which then never arrives here.
    window.addEventListener('blur', handleMouseUp);
    document.body.style.cursor = 'ns-resize';

    return () => {
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
      window.removeEventListener('blur', handleMouseUp);
      document.body.style.cursor = 'default';
    };
  }, [dragState, scoreRef, onUpdatePitch, onPitchDragStart, endPitchDrag, selection, scale]);

  return {
    dragState,
    handleDragStart,
  };
};
