import { useEffect, useCallback, useRef } from 'react';
import type { ScoreLayout } from '@/engines/layout/types';
import type { Selection, PreviewNote, ChordSymbol } from '@/types';

interface UseAutoScrollProps {
  containerRef: React.RefObject<HTMLDivElement | null>;
  layout: ScoreLayout;
  chordTrack?: readonly ChordSymbol[];
  selection: Selection;
  playbackPosition: { measureIndex: number | null; quant: number | null; duration: number };
  previewNote: PreviewNote | null;
  scale: number;
  originX?: number;
  enabled?: boolean;
}

/** Follow canonical engraving coordinates; never reconstruct a second measure layout. */
export const useAutoScroll = ({
  containerRef,
  layout,
  chordTrack,
  selection,
  playbackPosition,
  previewNote,
  scale,
  originX = 0,
  enabled = true,
}: UseAutoScrollProps): void => {
  /**
   * Scrolls as little as keeps x in view. `ahead` turns the page at the right edge instead, and goes
   * at once to an x that is out of view: the music does not wait for a smooth scroll.
   */
  const scrollToX = useCallback(
    (x: number | null, ahead = false) => {
      const container = containerRef.current;
      if (!enabled || !container || !container.clientWidth || x === null || !Number.isFinite(x))
        return;
      const target = (x - originX) * scale;
      const padding = Math.min(100, container.clientWidth / 4);
      const { scrollLeft, clientWidth, scrollWidth } = container;
      const left =
        target < scrollLeft + padding
          ? target - padding
          : target > scrollLeft + clientWidth - padding
            ? target - (ahead ? padding : clientWidth - padding)
            : scrollLeft;
      const next = Math.max(0, Math.min(left, scrollWidth - clientWidth));
      if (Math.abs(next - scrollLeft) > 1) {
        const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
        const isLate = ahead && (target < scrollLeft || target > scrollLeft + clientWidth);
        container.scrollTo({ left: next, behavior: reducedMotion || isLate ? 'auto' : 'smooth' });
      }
    },
    [containerRef, enabled, originX, scale]
  );

  const quantX = useCallback(
    (measure: number, quant: number): number | null => {
      const origin = layout.getX.measureOrigin({ measure });
      const local = layout.getX({ measure, quant });
      return origin === null || local === null ? null : origin + local;
    },
    [layout]
  );

  useEffect(() => {
    if (selection.chordId) {
      const chord = chordTrack?.find((item) => item.id === selection.chordId);
      if (chord) scrollToX(quantX(chord.measure, chord.quant));
      return;
    }
    if (selection.measureIndex === null || !selection.eventId) return;
    const measure = layout.staves[selection.staffIndex ?? 0]?.measures[selection.measureIndex];
    const event = measure?.events[selection.eventId];
    if (measure && event) scrollToX(measure.x + event.localX);
  }, [
    layout,
    chordTrack,
    selection.chordId,
    selection.staffIndex,
    selection.measureIndex,
    selection.eventId,
    quantX,
    scrollToX,
  ]);

  useEffect(() => {
    if (previewNote?.source !== 'keyboard') return;
    scrollToX(quantX(previewNote.measureIndex, previewNote.visualQuant));
  }, [previewNote, quantX, scrollToX]);

  const { measureIndex, quant } = playbackPosition;
  const followedRef = useRef<Pick<typeof playbackPosition, 'measureIndex' | 'quant'>>(null);
  useEffect(() => {
    const followed = followedRef.current;
    const hasMoved = followed?.measureIndex !== measureIndex || followed?.quant !== quant;
    followedRef.current = { measureIndex, quant };
    if (measureIndex === null || quant === null) return;
    // The eye reads ahead of the music: the notes to come must be in view, not only this one.
    // A position that stays, as in a pause, turns no page when an edit changes the layout.
    scrollToX(quantX(measureIndex, quant), hasMoved);
  }, [measureIndex, quant, quantX, scrollToX]);
};
