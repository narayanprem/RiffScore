import { createScreenToSvgTransform } from '@/utils/svgCoordinates';
import React, { useState, useMemo, useCallback } from 'react';
import { CONFIG } from '@/config';
import { NOTE_TYPES } from '@/constants';
import { useTheme } from '@/context/ThemeContext';
import { getScoreHighlightColor } from '@/themes';
import { getStemOffset } from '@/engines/layout';
import { calculateStemGeometry } from '@/engines/layout/stems';
import { getAccidentalGlyph } from '@/services/MusicService';
import { isNoteSelected, areAllNotesSelected } from '@/utils/selection';
import { ChordGroupProps } from '@/componentTypes';

// Visual Components
import Note from './Note';
import Stem from './Stem';
import Flags from './Flags';

// =============================================================================
// CHORD GROUP COMPONENT
// =============================================================================

/**
 * Renders a chord (group of notes) with shared stem and flags.
 *
 * Hierarchy:
 * ChordGroup
 * ├── Stem (shared vertical line)
 * ├── Flags (if unbeamed 8th/16th/etc)
 * └── Note[] (one per pitch)
 *     ├── NoteHead, Accidental, Dot, LedgerLines, HitArea
 */
const ChordGroup: React.FC<ChordGroupProps> = ({
  // Data
  notes,
  duration,
  dotted,
  measureIndex,
  eventId,
  chordLayout,
  eventLayout: _eventLayout,
  beamSpec = null,

  // Appearance & Options
  isGhost = false,
  renderStem = true,
  x = 0,
  filterNote = null,
  accidentalOverrides = null,

  // Contexts
  layout,
  interaction,
  onNoteHover = null,
}) => {
  const { theme } = useTheme();
  const { baseY, clef, keySignature, staffIndex } = layout;
  const { selection, onDragStart, onSelectNote, isDragging } = interaction;

  // Local State
  const [hoveredNoteId, setHoveredNoteId] = useState<string | null>(null);

  // --- 1. Layout Calculations ---
  const { sortedNotes, direction, noteOffsets, maxNoteShift, minY, maxY } = chordLayout;
  const effectiveDirection = beamSpec?.direction || direction;

  // Stem Geometry
  const stemX = useMemo(
    () => x + getStemOffset(chordLayout, effectiveDirection),
    [x, chordLayout, effectiveDirection]
  );

  const { startY: stemStartY, endY: stemEndY } = useMemo(
    () =>
      calculateStemGeometry({
        beamSpec: beamSpec
          ? {
              startX: beamSpec.startX,
              endX: beamSpec.endX,
              startY: beamSpec.startY,
              endY: beamSpec.endY,
            }
          : undefined,
        stemX,
        direction: effectiveDirection,
        minY,
        maxY,
        duration,
      }),
    [beamSpec, stemX, effectiveDirection, minY, maxY, duration]
  );

  // --- 2. Selection & Lasso Preview State ---
  const isWholeChordSelected =
    !isGhost && areAllNotesSelected(selection, staffIndex, measureIndex, eventId, notes);
  const isAnyNoteHovered = !isGhost && !isDragging && hoveredNoteId !== null;

  // Check if entire chord is in lasso preview (all notes must be in preview)
  const isWholeChordInLassoPreview =
    !isGhost &&
    (interaction.lassoPreviewIds?.size ?? 0) > 0 &&
    notes.every((note) => {
      const noteKey = `${staffIndex}-${measureIndex}-${eventId}-${note.id}`;
      return interaction.lassoPreviewIds?.has(noteKey);
    });

  // Color: Ghost/Selected/Hovered/LassoPreview -> Highlight; Default -> Note Color
  const groupColor =
    isGhost || isWholeChordSelected || isAnyNoteHovered || isWholeChordInLassoPreview
      ? getScoreHighlightColor(theme)
      : theme.score.note;

  // Filter Notes (if needed)
  const notesToRender = useMemo(() => {
    if (!filterNote) return sortedNotes;
    return typeof filterNote === 'function'
      ? sortedNotes.filter(filterNote)
      : sortedNotes.filter((n) => n.pitch === filterNote);
  }, [sortedNotes, filterNote]);

  // --- 3. Interaction Handlers ---
  const handlers = useMemo(
    () => ({
      onMouseEnter: (id: string) => {
        if (isGhost) return;
        setHoveredNoteId(id);
        onNoteHover?.(id);
      },
      onMouseLeave: () => {
        setHoveredNoteId(null);
        onNoteHover?.(null);
      },
      onMouseDown: (e: React.MouseEvent, note: { id: string; pitch: string | null }) => {
        if (isGhost || !onDragStart) return;
        e.stopPropagation();
        const isModifier = e.metaKey || e.ctrlKey;
        const isShift = e.shiftKey;

        const screenToLocal = createScreenToSvgTransform(e.currentTarget) ?? undefined;
        onDragStart({
          measureIndex,
          eventId,
          noteId: note.id,
          startPitch: note.pitch ?? '',
          startY: screenToLocal?.(e.clientX, e.clientY).y ?? e.clientY,
          screenToLocal,
          isMulti: isModifier,
          isShift: isShift,
          selectAllInEvent: !isModifier && !isShift,
          staffIndex,
        });
      },
      onDoubleClick: (e: React.MouseEvent, note: { id: string; pitch: string | null }) => {
        if (isGhost || !onSelectNote) return;
        e.stopPropagation();
        onSelectNote(measureIndex, eventId, note.id, staffIndex, false, false);
      },
    }),
    [isGhost, onDragStart, onSelectNote, onNoteHover, measureIndex, eventId, staffIndex]
  );

  // Click on the Chord (stem area). It selects and starts no drag: the button is up by now, so no
  // release would come to end one.
  const handleGroupClick = useCallback(
    (e: React.MouseEvent) => {
      if (isGhost || !onSelectNote) return;
      e.stopPropagation();
      const isModifier = e.metaKey || e.ctrlKey;
      const noteId = isModifier ? (notes[0]?.id ?? null) : null; // null: the whole chord
      onSelectNote(measureIndex, eventId, noteId, staffIndex, isModifier);
    },
    [isGhost, onSelectNote, measureIndex, eventId, staffIndex, notes]
  );

  // --- 4. Render Decisions ---
  const showStem = renderStem && NOTE_TYPES[duration]?.stem;
  const showFlags =
    renderStem &&
    !beamSpec &&
    ['eighth', 'sixteenth', 'thirtysecond', 'sixtyfourth'].includes(duration);

  return (
    <g
      className={`chord-group${isGhost ? ' chord-group--ghost' : ''}`}
      data-testid={isGhost ? 'ghost-note' : `chord-${eventId}`}
      data-selected={isWholeChordSelected}
      onMouseEnter={() => onNoteHover?.(null)}
      onMouseLeave={() => onNoteHover?.(null)}
      onClick={handleGroupClick}
    >
      {/* LAYER 1: Stem */}
      {showStem && <Stem x={stemX} startY={stemStartY} endY={stemEndY} color={groupColor} />}

      {/* LAYER 2: Flags (unbeamed notes only) */}
      {showFlags && (
        <Flags
          stemX={stemX}
          stemTipY={stemEndY}
          duration={duration}
          direction={effectiveDirection}
          color={groupColor}
        />
      )}

      {/* LAYER 3: Notes */}
      {notesToRender.map((note) => {
        // Accidental glyph priority:
        // 1. The measure-aware resolver (`useAccidentalContext`) is the source of
        //    truth when present — it has intra-measure memory and the display
        //    policy, emitting a { glyph, parenthesized } decision (contract C1).
        // 2. Fall back to the stateless key-only derivation only when no measure
        //    context was provided (e.g. isolated/preview rendering).
        let accidentalGlyph: string | null = null;
        let accidentalParenthesized = false;
        if (note.pitch) {
          if (accidentalOverrides) {
            const decision = accidentalOverrides[note.id] ?? null;
            accidentalGlyph = decision?.glyph ?? null;
            accidentalParenthesized = decision?.parenthesized ?? false;
          } else {
            accidentalGlyph = getAccidentalGlyph(note.pitch, keySignature);
          }
        }

        const isSelected = isNoteSelected(selection, {
          staffIndex,
          measureIndex,
          eventId,
          noteId: note.id,
        });

        // DEBUG: Check if this is the primary cursor note
        const isCursor =
          selection.eventId === eventId &&
          selection.measureIndex === measureIndex &&
          selection.noteId === note.id &&
          selection.staffIndex === staffIndex;

        // Check if note is in lasso preview (O(1) Set lookup)
        const noteKey = `${staffIndex}-${measureIndex}-${eventId}-${note.id}`;
        const isInLassoPreview = interaction.lassoPreviewIds?.has(noteKey) ?? false;

        // Note: We don't pass layoutY from the layout engine because:
        // 1. ChordGroup is already positioned at the correct staff Y
        // 2. Note component calculates its offset relative to baseY based on its clef
        // 3. The layout engine's Y coordinates are for hit detection, not rendering

        return (
          <Note
            key={note.id}
            note={note}
            duration={duration}
            dotted={dotted}
            x={x}
            baseY={baseY}
            clef={clef}
            xShift={noteOffsets[note.id] || 0}
            dotShift={maxNoteShift}
            isSelected={isSelected || isAnyNoteHovered}
            isPreview={isInLassoPreview}
            isGhost={isGhost}
            accidentalGlyph={accidentalGlyph}
            accidentalParenthesized={accidentalParenthesized}
            handlers={handlers}
            color={isCursor && CONFIG.debug?.showHitZones ? '#FF0000' : null}
          />
        );
      })}
    </g>
  );
};

export default ChordGroup;
