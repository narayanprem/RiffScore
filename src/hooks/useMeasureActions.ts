import { useCallback } from 'react';
import { Score } from '@/types';
import { getTimeSymbol } from '@/constants';
import { tupletsFitTimeSignature } from '@/utils/core';
import { refuse, type RefusalSeverity } from '@/refusals';
import { Command } from '@/commands/types';
import { AddMeasureCommand, DeleteMeasureCommand } from '@/commands/MeasureCommands';
import { TogglePickupCommand } from '@/commands/TogglePickupCommand';
import { SetGrandStaffCommand } from '@/commands/SetGrandStaffCommand';
import { SetTimeSignatureCommand } from '@/commands/SetTimeSignatureCommand';
import { SetKeySignatureCommand } from '@/commands/SetKeySignatureCommand';

interface UseMeasureActionsProps {
  score: Score;
  clearSelection: () => void;
  setPreviewNote: (note: null) => void;
  dispatch: (command: Command) => void;
  /** Surface a transient message (e.g. refusing a time-signature change a tuplet can't fit). */
  setFeedback?: (message: string | null, severity?: RefusalSeverity) => void;
}

interface UseMeasureActionsReturn {
  /** `asSymbol` writes the meter as its sign (C, cut C) instead of in numbers. */
  handleTimeSignatureChange: (newSig: string, asSymbol?: boolean) => void;
  handleKeySignatureChange: (newKey: string) => void;
  addMeasure: () => void;
  removeMeasure: () => void;
  togglePickup: () => void;
  setGrandStaff: () => void;
}

/**
 * Hook for measure-level actions: time/key signature changes, add/remove measures.
 */
export const useMeasureActions = ({
  score,
  clearSelection,
  setPreviewNote,
  dispatch,
  setFeedback,
}: UseMeasureActionsProps): UseMeasureActionsReturn => {
  const handleTimeSignatureChange = useCallback(
    (newSig: string, asSymbol = false) => {
      if (
        newSig === score.timeSignature &&
        getTimeSymbol({ timeSignature: newSig, timeSymbol: asSymbol }) === getTimeSymbol(score)
      )
        return;
      // A tuplet group is atomic; if one is longer than a whole bar of the new meter, reflow can't
      // place it without an overfull, invalid bar — refuse and explain rather than corrupt. (#256)
      // Wording is single-sourced from the refusal registry; shown as a gentle (non-error) banner.
      if (!tupletsFitTimeSignature(score.staves, newSig)) {
        setFeedback?.(refuse('TUPLET_EXCEEDS_BAR', { messageCtx: { signature: newSig } }).message, 'warning');
        return;
      }
      dispatch(new SetTimeSignatureCommand(newSig, asSymbol));
      clearSelection();
      setPreviewNote(null);
    },
    [score, dispatch, clearSelection, setPreviewNote, setFeedback]
  );

  const handleKeySignatureChange = useCallback(
    (newKey: string) => {
      if (newKey === score.keySignature) return;
      dispatch(new SetKeySignatureCommand(newKey));
    },
    [score.keySignature, dispatch]
  );

  const addMeasure = useCallback(() => {
    dispatch(new AddMeasureCommand());
  }, [dispatch]);

  const removeMeasure = useCallback(() => {
    dispatch(new DeleteMeasureCommand());
  }, [dispatch]);

  return {
    handleTimeSignatureChange,
    handleKeySignatureChange,
    addMeasure,
    removeMeasure,
    togglePickup: useCallback(() => {
      dispatch(new TogglePickupCommand());
    }, [dispatch]),
    setGrandStaff: useCallback(() => {
      dispatch(new SetGrandStaffCommand());
    }, [dispatch]),
  };
};
