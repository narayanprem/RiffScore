import React, { useMemo } from 'react';
import { CONFIG } from '@/config';
import {
  MEASURE_HIT_AREA_HEIGHT,
  MEASURE_HIT_AREA_TOP_OFFSET,
  REPEAT_SIGN,
  STAFF_HEIGHT,
} from '@/constants';
import { useTheme } from '@/context/ThemeContext';
import { getScoreHighlightColor } from '@/themes';
import { getFirstNoteId } from '@/utils/core';
import { isRestSelected, isBeamGroupSelected } from '@/utils/selection';
import { useAccidentalContext } from '@/hooks/editor';
import { useMeasureLayout } from '@/hooks/layout';
import { useMeasureInteraction } from '@/hooks/interaction';
import { usePreviewRender } from '@/hooks/layout';
import { MeasureProps } from '../../componentTypes';
import { calculateRepeatCountY } from '@/engines/layout';
import { BeamGroup, TupletBracketGroup } from '@/engines/layout/types';
import { Theme } from '@/themes';

// Components
import ChordGroup from './ChordGroup';
import GhostPreview from './GhostPreview';
import { Rest } from './Rest';
import Beam from './Beam';
import TupletBracket from './TupletBracket';
import './styles/Measure.css';

// --- Sub-Components (Visual Helpers) ---

interface StaffLinesProps {
  startX?: number; // Left end, when a sign on the bar line must not be painted over
  width: number;
  theme: Theme;
  baseY: number;
}

const StaffLines: React.FC<StaffLinesProps> = ({ startX = 0, width, theme, baseY }) => (
  <g className="staff-lines" style={{ pointerEvents: 'none' }}>
    {[0, 1, 2, 3, 4].map((i) => (
      <line
        key={`staff-${i}`}
        x1={startX}
        y1={baseY + i * CONFIG.lineHeight}
        x2={width}
        y2={baseY + i * CONFIG.lineHeight}
        stroke={theme.score.line}
        strokeWidth={1}
      />
    ))}
  </g>
);

interface MeasureBarLineProps {
  x: number;
  baseY: number;
  isLast: boolean;
  theme: Theme;
}

const MeasureBarLine: React.FC<MeasureBarLineProps> = ({ x, baseY, isLast, theme }) => {
  const height = CONFIG.lineHeight * 4;

  if (isLast) {
    return (
      <g pointerEvents="none">
        {/* Thin line */}
        <line
          x1={x - 5}
          y1={baseY}
          x2={x - 5}
          y2={baseY + height}
          stroke={theme.text}
          strokeWidth={1}
        />
        {/* Thick line */}
        <line x1={x} y1={baseY} x2={x} y2={baseY + height} stroke={theme.text} strokeWidth={4} />
      </g>
    );
  }

  return (
    <line
      x1={x}
      y1={baseY}
      x2={x}
      y2={baseY + height}
      stroke={theme.score.line}
      strokeWidth={1}
      pointerEvents="none"
    />
  );
};

interface RepeatBarLineProps {
  type: 'start' | 'end'; // The dots stand to the right of a start, to the left of an end
  x: number;
  baseY: number;
  isJoined?: boolean; // The end repeat on the same bar line has drawn the thick line
  theme: Theme;
}

/** Thick line on the bar line, thin line and dots on the side of the repeated music. */
const RepeatBarLine: React.FC<RepeatBarLineProps> = ({ type, x, baseY, isJoined, theme }) => {
  const inward = type === 'start' ? 1 : -1;
  const thinX = x + inward * REPEAT_SIGN.THIN_OFFSET;

  return (
    <g className={`riff-RepeatBarLine riff-RepeatBarLine--${type}`} pointerEvents="none">
      {!isJoined && (
        <line
          x1={x}
          y1={baseY}
          x2={x}
          y2={baseY + STAFF_HEIGHT}
          stroke={theme.text}
          strokeWidth={REPEAT_SIGN.THICK_WIDTH}
        />
      )}
      <line
        x1={thinX}
        y1={baseY}
        x2={thinX}
        y2={baseY + STAFF_HEIGHT}
        stroke={theme.text}
        strokeWidth={REPEAT_SIGN.THIN_WIDTH}
      />
      {REPEAT_SIGN.DOT_HEIGHTS.map((dotY) => (
        <circle
          key={dotY}
          cx={x + inward * REPEAT_SIGN.DOT_OFFSET}
          cy={baseY + dotY}
          r={REPEAT_SIGN.DOT_RADIUS}
          fill={theme.text}
        />
      ))}
    </g>
  );
};

// --- Main Component ---

const Measure: React.FC<MeasureProps> = ({
  tuplet: tupletConfig,
  measureData,
  measureIndex,
  startX,
  isLast,
  forcedWidth,
  showBarlines = true,
  showPlaceholderRests = true,
  forcedEventPositions,
  layout,
  measureLayout, // V2 Layout (SSOT)
  isRepeatStart = false,
  isRepeatEnd = false,
  repeatCount,
  followsRepeatEnd = false,
  stretchFactor = 1.0, // Justification stretch factor
  tieStops,
  interaction,
}) => {
  const { theme } = useTheme();
  const { events } = measureData;
  const { scale, baseY, clef, keySignature, timeSignature } = layout;
  const {
    selection,
    previewNote,
    activeDuration: _activeDuration,
    onAddNote,
    onHover,
  } = interaction;

  // 1. Layout & Physics
  // Use centralized layout when available (SSOT), fallback to hook for compatibility
  const fallbackLayout = useMeasureLayout(
    events,
    clef,
    measureData.isPickup ?? false,
    forcedEventPositions,
    forcedWidth,
    stretchFactor,
    keySignature,
    timeSignature,
    tieStops,
    measureLayout?.insets
  );

  // Extract layout data
  // When stretching (page view justification), use fallback which has stretched positions
  // Otherwise prefer centralized source for SSOT
  const useStretched = stretchFactor !== 1.0;
  const hitZones = useStretched
    ? fallbackLayout.hitZones
    : (measureLayout?.legacyLayout?.hitZones ?? fallbackLayout.hitZones);
  const eventPositions = useStretched
    ? fallbackLayout.eventPositions
    : (measureLayout?.legacyLayout?.eventPositions ?? fallbackLayout.eventPositions);
  const totalWidth = useStretched
    ? fallbackLayout.totalWidth
    : (measureLayout?.legacyLayout?.totalWidth ?? fallbackLayout.totalWidth);
  const effectiveWidth = useStretched
    ? fallbackLayout.effectiveWidth
    : (measureLayout?.width ?? fallbackLayout.effectiveWidth);
  const centeredEvents = useStretched
    ? fallbackLayout.centeredEvents
    : (measureLayout?.legacyLayout?.processedEvents ?? fallbackLayout.centeredEvents);
  // Beams and tuplet brackets are geometry over the event positions, so a justified system
  // must take them from the same stretched layout the stems are drawn from.
  const beamGroups: BeamGroup[] = useStretched
    ? fallbackLayout.beamGroups
    : (measureLayout?.beamGroups ?? fallbackLayout.beamGroups);
  const tupletGroups: TupletBracketGroup[] = useStretched
    ? fallbackLayout.tupletGroups
    : (measureLayout?.tupletGroups ?? fallbackLayout.tupletGroups);

  // 2. Accidental Logic
  const accidentalOverrides = useAccidentalContext(events, keySignature, tieStops);

  // Signature of this measure's content (event + note ids). When it changes — e.g.
  // a notehead is deleted, which unmounts it WITHOUT firing onMouseLeave — the
  // interaction hook clears any stale note-hover, so the just-emptied measure stays
  // editable instead of freezing on a stuck `isNoteHovered`.
  const contentKey = useMemo(
    () => events.map((e) => `${e.id}:${e.notes.map((n) => n.id).join('|')}`).join(','),
    [events]
  );

  // 3. Interaction Handlers
  const {
    handleMeasureMouseMove,
    handleMeasureMouseLeave,
    handleMeasureClick,
    cursorStyle,
    isNoteHovered,
    setIsNoteHovered,
  } = useMeasureInteraction({
    hitZones,
    clef,
    scale,
    mouseLimits: layout.mouseLimits,
    measureIndex,
    isLast,
    previewNote,
    selection,
    onHover,
    onAddNote,
    contentSignature: contentKey,
  });

  // 4. Ghost Note Logic
  const previewRender = usePreviewRender({
    previewNote,
    events,
    measureIndex,
    isLast,
    clef,
    hitZones,
    eventPositions,
    totalWidth,
    selectedNotes: selection.selectedNotes,
  });

  // 5. Data Preparation
  const beamMap = useMemo(() => {
    const map: Record<string, BeamGroup> = {};
    beamGroups.forEach((group) => {
      group.ids.forEach((id) => {
        map[id] = group;
      });
    });
    return map;
  }, [beamGroups]);

  return (
    <g className="Measure" transform={`translate(${startX}, 0)`}>
      {/* LAYER 1: Background & Hit Area */}
      <rect
        data-testid={`measure-hit-area-${layout.staffIndex}-${measureIndex}`}
        x={0}
        y={baseY - MEASURE_HIT_AREA_TOP_OFFSET}
        width={effectiveWidth}
        height={MEASURE_HIT_AREA_HEIGHT}
        fill="transparent"
        style={{ cursor: cursorStyle }}
        onClick={handleMeasureClick}
        onMouseMove={handleMeasureMouseMove}
        onMouseLeave={handleMeasureMouseLeave}
      />
      {/* Half of the thick line of the repeat before this measure stands on its first pixels */}
      <StaffLines
        startX={showBarlines && followsRepeatEnd ? REPEAT_SIGN.THICK_WIDTH / 2 : 0}
        width={effectiveWidth}
        theme={theme}
        baseY={baseY}
      />

      {/* LAYER 2: Musical Content */}
      {centeredEvents.map((event) => {
        if (event.isRest) {
          // A reserved tuplet slot (#242) holds its space in the layout but draws nothing —
          // it's invisible, fillable space, not a notated rest. The layout already allotted its
          // width (by duration), so skipping the glyph keeps the tuplet's span + bracket intact.
          if ((event as import('@/types').ScoreEvent).reserved) return null;

          const isPlaceholder = event.id === 'rest-placeholder';
          if (isPlaceholder && !showPlaceholderRests) return null;
          const isSelected = isRestSelected(selection, event, measureIndex, layout.staffIndex);

          return (
            <Rest
              key={event.id}
              {...event}
              baseY={baseY}
              isSelected={isSelected}
              eventId={event.id}
              onClick={
                isPlaceholder
                  ? undefined
                  : (e) => {
                      e.stopPropagation();
                      interaction.onSelectNote(
                        measureIndex,
                        event.id,
                        getFirstNoteId(event as import('@/types').ScoreEvent),
                        layout.staffIndex,
                        e.metaKey || e.ctrlKey
                      );
                    }
              }
            />
          );
        }

        // Non-rest events must have a chordLayout for rendering
        if (!event.chordLayout) return null;

        return (
          <ChordGroup
            key={event.id}
            {...event}
            chordLayout={event.chordLayout}
            eventId={event.id}
            beamSpec={beamMap[event.id]}
            layout={layout}
            eventLayout={measureLayout?.events?.[event.id]}
            interaction={interaction}
            measureIndex={measureIndex}
            staffIndex={layout.staffIndex}
            onNoteHover={(noteId: string | null) => setIsNoteHovered(noteId !== null)}
            accidentalOverrides={accidentalOverrides}
            isGhost={false}
          />
        );
      })}

      {/* LAYER 3: Beams & Tuplets */}
      {beamGroups.map((beam, idx) => {
        // Check if entire beam group is in lasso preview (all notes must be in preview)
        const isBeamInLassoPreview =
          (interaction.lassoPreviewIds?.size ?? 0) > 0 &&
          beam.ids.every((eventId) => {
            const ev = events.find((e) => e.id === eventId);
            if (!ev?.notes) return false;
            return ev.notes.every((n) => {
              const noteKey = `${layout.staffIndex}-${measureIndex}-${eventId}-${n.id}`;
              return interaction.lassoPreviewIds?.has(noteKey);
            });
          });

        const beamColor =
          isBeamGroupSelected(selection, beam, events, measureIndex) || isBeamInLassoPreview
            ? getScoreHighlightColor(theme)
            : theme.score.note;

        return <Beam key={`beam-${idx}`} beam={beam} color={beamColor} />;
      })}

      {tupletGroups.map((tuplet, idx) => (
        <TupletBracket
          key={`tuplet-${idx}`}
          startX={tuplet.startX}
          endX={tuplet.endX}
          startY={tuplet.startY}
          endY={tuplet.endY}
          number={tuplet.number}
          direction={tuplet.direction}
          beamCenter={tuplet.beamCenter}
          hideBracketWhenBeamed={tupletConfig?.hideBracketWhenBeamed}
        />
      ))}

      {showBarlines && isRepeatStart && (
        <RepeatBarLine type="start" x={0} baseY={baseY} isJoined={followsRepeatEnd} theme={theme} />
      )}
      {showBarlines &&
        (isRepeatEnd ? (
          <RepeatBarLine type="end" x={effectiveWidth} baseY={baseY} theme={theme} />
        ) : (
          <MeasureBarLine x={effectiveWidth} baseY={baseY} isLast={isLast} theme={theme} />
        ))}
      {showBarlines && repeatCount !== undefined && (
        <text
          className="riff-RepeatCount"
          x={effectiveWidth + REPEAT_SIGN.THICK_WIDTH / 2}
          y={baseY + calculateRepeatCountY(centeredEvents, beamGroups, tupletGroups)}
          fontSize={REPEAT_SIGN.COUNT_FONT_SIZE}
          textAnchor="end"
          fill={theme.text}
          pointerEvents="none"
        >
          {`${repeatCount}×`}
        </text>
      )}

      {/* LAYER 4: Interface Overlay (Ghosts) */}
      {interaction.showGhostNotes !== false &&
        (interaction.showBlockedGhostNotes !== false || !previewNote?.blocked) &&
        previewRender &&
        !isNoteHovered &&
        previewNote && (
          <g style={{ pointerEvents: 'none' }}>
            <GhostPreview
              previewRender={previewRender}
              previewNote={previewNote}
              baseY={baseY}
              layout={layout}
              interaction={interaction}
              measureIndex={measureIndex}
            />
          </g>
        )}
    </g>
  );
};

export default Measure;
