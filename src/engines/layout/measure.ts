/**
 * Measure Layout Engine
 *
 * Calculates the horizontal layout of events within a single measure.
 * Handles event positioning, hit zone generation for interaction,
 * and special cases like tuplets and empty measures.
 */

import { CONFIG } from '@/config';
import { getNoteDuration } from '@/utils/core';
import { NOTE_SPACING_BASE_UNIT, WHOLE_REST_WIDTH, LAYOUT } from '@/constants';
import { ScoreEvent, MeasureLayout, MeasureInsets, HitZone, Note, ChordLayout } from './types';
import { getNoteWidth, calculateChordLayout } from './positioning';
import { beamedEventIds } from './beaming';
import { inkAdvance, collisionAdvance } from './ink';
import { getTupletGroup, getTupletUnifiedDirection } from './tuplets';
import { pitchHasAlteration } from '@/services/MusicService';
import { resolveMeasureAccidentals, type AccidentalGlyphDecision } from '@/utils/accidentalContext';

/**
 * Whether a note carries a chromatic alteration in its pitch (the single source
 * of truth). Used to reserve accidental width regardless of the legacy
 * `note.accidental` mirror, which a normally-entered sharp/flat may leave null.
 * Delegates to the shared `pitchHasAlteration` so `measure.ts` and `system.ts`
 * reserve accidental width by the SAME rule and cannot drift apart.
 * Note: this intentionally over-reserves for key-signature-implied accidentals
 * (the key is not threaded into the layout engine), which is safe — better a
 * little extra space than a glyph colliding with a notehead.
 */
const noteHasAlteration = (n: Note): boolean => pitchHasAlteration(n.pitch);

// --- CONSTANTS (from centralized LAYOUT) ---

/** Hit zone radius around each note for click detection (pixels) */
const HIT_RADIUS = LAYOUT.HIT_ZONE_RADIUS;

/** Padding added before noteheads when accidentals are present */
const ACCIDENTAL_PADDING = LAYOUT.ACCIDENTAL_PADDING;

/** A measure with nothing on its bar lines but the plain line. */
const NO_INSETS: MeasureInsets = { start: 0, end: 0 };

// --- STRETCH FACTOR CALCULATION ---

/**
 * Calculates the stretch factor for justified systems.
 *
 * When a system is justified (justification === 1.0), measures are stretched
 * to fill the available width. This function computes the multiplier to apply
 * to all X coordinates and widths within the measure.
 *
 * @param naturalWidth - Sum of natural (unstretched) measure widths
 * @param availableWidth - System content width to fill
 * @param justification - 1.0 for fully justified, <1.0 for ragged (last system)
 * @returns Stretch factor (1.0 = no stretch, >1.0 = expand to fill)
 */
export const calculateStretchFactor = (
  naturalWidth: number,
  availableWidth: number,
  justification: number
): number => {
  // Ragged systems (last system <60% full) don't stretch
  if (justification !== 1.0) {
    return 1.0;
  }

  // Invalid input protection
  if (naturalWidth <= 0 || availableWidth <= 0) {
    return 1.0;
  }

  // May be < 1.0 when a single measure is wider than the system: compress it to fit rather than
  // let it run past the page edge (system breaks never pack more than fits otherwise).
  return availableWidth / naturalWidth;
};

// --- TYPES ---

/** Result from processing an event (regular or tuplet) */
interface EventProcessResult {
  processedEvents: ScoreEvent[];
  hitZones: HitZone[];
  eventPositions: Record<string, number>;
  widthConsumed: number;
  quantsConsumed: number;
}

/** Context passed to event processors */
interface ProcessingContext {
  stemDirection?: 'up' | 'down';
  currentX: number;
  currentQuant: number;
  clef: string;
  forcedEventPositions?: Record<number, number>;
  /**
   * Per-note SMuFL accidental glyph (or null) as resolved with full measure
   * memory — the SAME decision the renderer draws (#234). Present when the key
   * signature was threaded in; lets spacing reserve width for the RENDERED glyph,
   * including a cancelling natural whose pitch carries no alteration.
   */
  accidentalGlyphs?: Record<string, AccidentalGlyphDecision | null>;
  /** Ids of events drawn beamed (no flag) — see beamedEventIds. Absent = nothing is beamed. */
  beamedIds?: ReadonlySet<string>;
  /** The event after the one being processed (undefined at the barline), for ink clearance. */
  nextEvent?: ScoreEvent;
  previousEvent?: ScoreEvent;
}

// --- HELPER: Hit Zone Management ---

/**
 * Adds a hit zone to the collection while maintaining continuity.
 * Automatically adjusts the previous zone's endX to prevent overlaps/gaps.
 *
 * @param zones - The array of existing hit zones (mutated)
 * @param newZone - The new hit zone to add
 */
const addHitZone = (zones: HitZone[], newZone: HitZone): void => {
  if (zones.length > 0) {
    const prevZone = zones[zones.length - 1];
    prevZone.endX = Math.min(prevZone.endX, newZone.startX);
  }
  zones.push(newZone);
};

/**
 * Creates hit zones for an event at a given position.
 * Generates both an EVENT zone (for clicking on the note) and optionally
 * an INSERT zone (for adding notes after this event). The last event always gets
 * one: where its width leaves no room, its EVENT zone ends with the notehead's hit area.
 *
 * @param noteheadX - X position of the notehead
 * @param eventIndex - Index of this event in the measure's event array
 * @param eventId - Unique identifier for the event
 * @param minOffset - Leftmost offset from notehead (negative for down-stem seconds)
 * @param maxOffset - Rightmost offset from notehead (positive for up-stem seconds)
 * @param width - Visual width this event consumes, from the notehead on
 * @param isLast - Whether only the barline follows
 * @returns Array of HitZone objects for this event
 */
const createEventHitZones = (
  noteheadX: number,
  eventIndex: number,
  eventId: string,
  minOffset: number,
  maxOffset: number,
  width: number,
  isLast: boolean
): HitZone[] => {
  const zones: HitZone[] = [];

  // Zone 1: Event hit area
  const adjustedStartX = Math.max(0, noteheadX - HIT_RADIUS + minOffset);
  const hasInsertRoom = width > HIT_RADIUS + maxOffset + HIT_RADIUS;
  const endRadius = isLast && !hasInsertRoom ? LAYOUT.HIT_AREA.WIDTH / 2 : HIT_RADIUS;
  const adjustedEndX = noteheadX + endRadius + maxOffset;

  zones.push({
    startX: adjustedStartX,
    endX: adjustedEndX,
    index: eventIndex,
    type: 'EVENT',
    eventId,
  });

  // Zone 2: Insert hit area (space after note)
  if (hasInsertRoom || isLast) {
    zones.push({
      startX: adjustedEndX,
      endX: noteheadX + width,
      index: eventIndex + 1,
      type: 'INSERT',
    });
  }

  return zones;
};

// --- HELPER: Event Metrics ---

/**
 * Calculates visual metrics for a single event.
 * Consolidates width calculation, accidental spacing, and chord note offsets
 * into a single analysis pass.
 *
 * @param event - The score event to analyze
 * @param clef - Current clef ('treble' or 'bass')
 * @returns Object containing chordLayout, totalWidth, accidentalSpace, offsets, and baseWidth
 */
export const getEventMetrics = (
  event: ScoreEvent,
  clef: string,
  accidentalGlyphs?: Record<string, AccidentalGlyphDecision | null>,
  beamed = false,
  nextEvent?: ScoreEvent,
  stemDirection?: 'up' | 'down'
) => {
  const chordLayout = calculateChordLayout(event.notes, clef, stemDirection);
  // Reserve accidental width for the glyph the renderer will actually DRAW.
  // When the resolved glyph map is available (key threaded in), reserve iff a
  // glyph shows — this catches a cancelling natural (pitch carries no alteration
  // yet a ♮ is drawn) that the pitch-only rule misses. Otherwise fall back to the
  // pitch-derived rule (single source of truth, contract C1), which a width-only
  // caller without key context uses and which safely over-reserves.
  const hasAccidental = accidentalGlyphs
    ? event.notes.some((n: Note) => accidentalGlyphs[n.id] != null)
    : event.notes.some((n: Note) => noteHasAlteration(n));
  const accidentalSpace = hasAccidental ? ACCIDENTAL_PADDING : 0;

  const baseWidth = getNoteWidth(event.duration, event.dotted);

  const offsets = Object.values(chordLayout.noteOffsets);
  const hasSecond = offsets.some((v) => v !== 0);
  const secondSpace = hasSecond ? LAYOUT.SECOND_INTERVAL_SPACE : 0;
  const secondAccidentalSpace = hasSecond && hasAccidental ? ACCIDENTAL_PADDING * 0.5 : 0;

  // The next event's ink must also clear this event's ink: an unbeamed note's flag or a short
  // rest's glyph, plus a gap, plus the next glyph's own left half — more than the rhythmic
  // width for 16th–64th values.
  const ink = inkAdvance(event, nextEvent, !beamed && !event.isRest, chordLayout.direction);
  const totalWidth = Math.max(
    accidentalSpace + baseWidth + secondSpace + secondAccidentalSpace,
    accidentalSpace + ink
  );

  const minOffset = offsets.length > 0 ? Math.min(0, ...offsets) : 0;
  const maxOffset = offsets.length > 0 ? Math.max(0, ...offsets) : 0;

  return { chordLayout, totalWidth, accidentalSpace, minOffset, maxOffset, baseWidth };
};

/**
 * Post-processes the events to apply special centering rules.
 *
 * @param insets - Room the signs on the bar lines take: the rest is centered between them
 */
export const applyMeasureCentering = (
  events: ScoreEvent[],
  measureWidth: number,
  insets: MeasureInsets = NO_INSETS
): ScoreEvent[] => {
  // A measure whose sole event is a whole rest is a whole-bar rest — center it (engraving
  // convention). Covers both the auto placeholder and an explicitly-authored whole rest.
  const sole = events.length === 1 ? events[0] : null;
  if (sole && sole.isRest && sole.duration === 'whole' && !sole.dotted) {
    const x = (measureWidth + insets.start - insets.end) / 2 - WHOLE_REST_WIDTH / 2;
    return [{ ...sole, x }];
  }

  return events;
};

// --- EXTRACTED: Empty Measure Handler ---

/**
 * Creates the layout for an empty measure.
 * Generates a centered whole rest placeholder with appropriate hit zones.
 *
 * @returns Complete MeasureLayout for an empty measure
 */
const createEmptyMeasureLayout = (insets: MeasureInsets): MeasureLayout => {
  const width = getNoteWidth('whole', false);
  const x = CONFIG.measurePaddingLeft + insets.start;

  const emptyChordLayout: ChordLayout = {
    sortedNotes: [],
    direction: 'up',
    noteOffsets: {},
    maxNoteShift: 0,
    minY: 0,
    maxY: 0,
  };

  const totalWidth = x + width + CONFIG.measurePaddingRight + insets.end;

  const processedEvents: ScoreEvent[] = [
    {
      id: 'rest-placeholder',
      duration: 'whole',
      dotted: false,
      notes: [],
      isRest: true,
      x,
      quant: 0,
      chordLayout: emptyChordLayout,
    },
  ];

  return {
    hitZones: [{ startX: x, endX: x + width, index: 0, type: 'APPEND' }],
    eventPositions: {},
    totalWidth,
    processedEvents: applyMeasureCentering(processedEvents, totalWidth, insets),
  };
};

/** Keep the actual rendered anchors clear, regardless of rhythmic compression. */
const clearPreviousInk = (x: number, event: ScoreEvent, ctx: ProcessingContext): number => {
  if (!ctx.previousEvent || !ctx.accidentalGlyphs || !ctx.beamedIds) return x;
  return Math.max(
    x,
    (ctx.previousEvent.x ?? 0) +
      collisionAdvance(
        ctx.previousEvent,
        event,
        ctx.clef,
        ctx.accidentalGlyphs,
        ctx.beamedIds,
        undefined,
        ctx.stemDirection
      )
  );
};

// --- EXTRACTED: Regular Event Processor ---

/**
 * Processes a single regular (non-tuplet) event.
 * Calculates position, generates hit zones, and returns processing result.
 *
 * @param event - The event to process
 * @param eventIndex - Index in the measure's event array
 * @param ctx - Processing context with current position and clef
 * @returns EventProcessResult with processed event, hit zones, and consumed dimensions
 */
const processRegularEvent = (
  event: ScoreEvent,
  eventIndex: number,
  ctx: ProcessingContext
): EventProcessResult => {
  const metrics = getEventMetrics(
    event,
    ctx.clef,
    ctx.accidentalGlyphs,
    ctx.beamedIds?.has(event.id) ?? false,
    ctx.nextEvent,
    ctx.stemDirection
  );

  // Apply sync override if provided
  let baseX = ctx.currentX;
  if (ctx.forcedEventPositions?.[ctx.currentQuant] !== undefined) {
    baseX = ctx.forcedEventPositions[ctx.currentQuant];
  }

  // Compensate for negative offsets (down-stem seconds)
  const negativeCompensation = Math.abs(metrics.minOffset);
  const requestedX = baseX + metrics.accidentalSpace + negativeCompensation;
  const noteheadX = clearPreviousInk(requestedX, event, ctx);

  const processedEvent: ScoreEvent = {
    ...event,
    x: noteheadX,
    quant: ctx.currentQuant,
    chordLayout: metrics.chordLayout,
  };

  const hitZones = createEventHitZones(
    noteheadX,
    eventIndex,
    event.id,
    metrics.minOffset,
    metrics.maxOffset,
    // Up to the barline, only what is right of the notehead is room for another note.
    ctx.nextEvent ? metrics.totalWidth : metrics.totalWidth - metrics.accidentalSpace,
    !ctx.nextEvent
  );

  return {
    processedEvents: [processedEvent],
    hitZones,
    eventPositions: { [event.id]: noteheadX },
    widthConsumed: metrics.totalWidth + negativeCompensation + noteheadX - requestedX,
    quantsConsumed: getNoteDuration(event.duration, event.dotted, event.tuplet),
  };
};

// --- EXTRACTED: Tuplet Group Processor ---

/**
 * Processes a tuplet group starting at the given index.
 * Handles compressed widths, unified stem direction, and generates
 * hit zones for all events in the group.
 *
 * @param events - All events in the measure
 * @param startIndex - Index of the first event in the tuplet group
 * @param ctx - Processing context with current position and clef
 * @returns EventProcessResult with all tuplet events processed
 */
const processTupletGroup = (
  events: ScoreEvent[],
  startIndex: number,
  ctx: ProcessingContext
): EventProcessResult => {
  const tupletGroup = getTupletGroup(events, startIndex);
  const startEvent = events[startIndex];
  const { ratio } = startEvent.tuplet!;

  const unifiedDirection = ctx.stemDirection ?? getTupletUnifiedDirection(tupletGroup, ctx.clef);

  const processedEvents: ScoreEvent[] = [];
  const hitZones: HitZone[] = [];
  const eventPositions: Record<string, number> = {};

  let x = ctx.currentX;
  let quant = ctx.currentQuant;

  // Apply sync override if provided
  if (ctx.forcedEventPositions?.[quant] !== undefined) {
    x = ctx.forcedEventPositions[quant];
  }

  tupletGroup.forEach((tupletEvent) => {
    const evtIndex = events.indexOf(tupletEvent);

    const metrics = getEventMetrics(
      tupletEvent,
      ctx.clef,
      ctx.accidentalGlyphs,
      ctx.beamedIds?.has(tupletEvent.id) ?? false,
      events[evtIndex + 1],
      unifiedDirection
    );
    const { chordLayout, minOffset, maxOffset } = metrics;
    const originalWidth = getNoteWidth(tupletEvent.duration, tupletEvent.dotted);
    const flagged = !tupletEvent.isRest && !(ctx.beamedIds?.has(tupletEvent.id) ?? false);
    const ink = inkAdvance(tupletEvent, events[evtIndex + 1], flagged, unifiedDirection);
    // Compress rhythm only. Accidentals, chord displacement, and ink stay full size.
    const tupletWidth = Math.max(
      originalWidth * Math.sqrt(ratio[1] / ratio[0]) +
        metrics.totalWidth -
        metrics.accidentalSpace -
        originalWidth,
      ink
    );
    x = ctx.forcedEventPositions?.[quant] ?? x;
    x += metrics.accidentalSpace + Math.abs(minOffset);
    x = clearPreviousInk(
      x,
      { ...tupletEvent, chordLayout },
      {
        ...ctx,
        previousEvent: processedEvents.at(-1) ?? ctx.previousEvent,
      }
    );

    eventPositions[tupletEvent.id] = x;

    processedEvents.push({
      ...tupletEvent,
      x,
      quant,
      chordLayout,
    });

    // Create hit zones. Tuplet members are compressed, so a full ±HIT_RADIUS EVENT zone would
    // swallow the whole gap and leave no room for an INSERT zone between members (for sixteenth/
    // quarter triplets none was generated at all — inserting between members was impossible). Use a
    // notehead-sized EVENT zone so a usable INSERT zone always fits in the remaining gap. (#242)
    const tupletHitRadius = Math.min(HIT_RADIUS, tupletWidth / 3);
    const adjustedStartX = Math.max(0, x - tupletHitRadius + minOffset);
    const adjustedEndX = x + tupletHitRadius + maxOffset;

    hitZones.push({
      startX: adjustedStartX,
      endX: adjustedEndX,
      index: evtIndex,
      type: 'EVENT',
      eventId: tupletEvent.id,
    });

    // Insert zone: the gap from this notehead to the next member. Always emitted when there's a
    // few pixels of room, so "insert between members" is reliably targetable for every tuplet size.
    const insertEndX = x + tupletWidth;
    if (insertEndX - adjustedEndX > 2) {
      hitZones.push({
        startX: adjustedEndX,
        endX: insertEndX,
        index: evtIndex + 1,
        type: 'INSERT',
      });
    }

    x += tupletWidth;
    quant += getNoteDuration(tupletEvent.duration, tupletEvent.dotted, tupletEvent.tuplet);
  });

  return {
    processedEvents,
    hitZones,
    eventPositions,
    widthConsumed: x - ctx.currentX,
    quantsConsumed: quant - ctx.currentQuant,
  };
};

// --- MAIN LAYOUT CALCULATOR (Orchestration) ---

/**
 * Calculates the layout for a single measure.
 *
 * This function orchestrates the layout process:
 * 1. Handles empty measures
 * 2. Processes events (delegating to specialized handlers)
 * 3. Generates hit zones for interaction
 * 4. Calculates final measure width
 * 5. Applies stretch factor for justified systems (page view)
 *
 * @param events - Events in this measure
 * @param _totalQuants - Quants per measure (default: 64)
 * @param clef - Clef for this staff
 * @param isPickup - Whether this is a pickup measure
 * @param forcedEventPositions - Pre-computed event positions (for sync)
 * @param stretchFactor - Multiplier for justified systems (1.0 = no stretch)
 * @param insets - Room taken inside the bar lines by repeat signs (unstretched)
 */
export const calculateMeasureLayout = (
  events: ScoreEvent[],
  _totalQuants: number = CONFIG.quantsPerMeasure,
  clef: string = 'treble',
  isPickup: boolean = false,
  forcedEventPositions?: Record<number, number>,
  stretchFactor: number = 1.0,
  keySignature: string = 'C',
  tieStops?: ReadonlySet<string>,
  timeSignature: string = '4/4',
  stemDirection?: 'up' | 'down',
  insets: MeasureInsets = NO_INSETS
): MeasureLayout => {
  // 1. Handle Empty Measure
  if (events.length === 0) {
    return createEmptyMeasureLayout(insets);
  }

  // Resolve, once per measure, which accidental glyph the renderer will draw for
  // each note (with full measure memory) — the SAME engine the exporters use — so
  // width reservation matches the rendered glyph, cancelling naturals included.
  const accidentalGlyphs = resolveMeasureAccidentals(events, keySignature, { tieStops });
  // Which events will be beamed (grouping depends on the meter, never on x): the others carry
  // flags and reserve room for them.
  const beamedIds = beamedEventIds(events, timeSignature);

  // 2. Initialize State
  const hitZones: HitZone[] = [];
  const eventPositions: Record<string, number> = {};
  const processedEvents: ScoreEvent[] = [];
  const processedIndices = new Set<number>();

  let currentX = CONFIG.measurePaddingLeft + insets.start;
  let currentQuant = 0;

  // Initial Insert Zone
  hitZones.push({ startX: 0, endX: currentX, index: 0, type: 'INSERT' });

  // 3. Process Events
  events.forEach((event, index) => {
    if (processedIndices.has(index)) return;

    const ctx: ProcessingContext = {
      currentX,
      currentQuant,
      stemDirection,
      clef,
      forcedEventPositions,
      accidentalGlyphs,
      beamedIds,
      nextEvent: events[index + 1],
      previousEvent: processedEvents.at(-1),
    };

    const isTupletStart = event.tuplet && event.tuplet.position === 0;
    let result: EventProcessResult;

    if (isTupletStart) {
      // Process entire tuplet group
      result = processTupletGroup(events, index, ctx);

      // Mark all tuplet events as processed
      const tupletGroup = getTupletGroup(events, index);
      tupletGroup.forEach((te) => {
        const idx = events.indexOf(te);
        if (idx !== -1) processedIndices.add(idx);
      });
    } else if (!event.tuplet || event.tuplet.position === 0) {
      // Process regular event
      result = processRegularEvent(event, index, ctx);
    } else {
      // Skip orphaned tuplet parts
      return;
    }

    // Merge results
    result.processedEvents.forEach((pe) => processedEvents.push(pe));
    result.hitZones.forEach((hz) => addHitZone(hitZones, hz));
    Object.assign(eventPositions, result.eventPositions);

    currentX += result.widthConsumed;
    currentQuant += result.quantsConsumed;

    // Lookahead Padding for the next event's RENDERED accidental glyph (the same
    // resolved decision used for width above), so a cancelling natural reserves
    // lookahead space too.
    const nextEvent = events[index + result.processedEvents.length];
    if (nextEvent && nextEvent.notes.some((n: Note) => accidentalGlyphs[n.id] != null)) {
      currentX += NOTE_SPACING_BASE_UNIT * LAYOUT.LOOKAHEAD_PADDING_FACTOR;
    }
  });

  // 4. Final Append Zone, from the last zone on: with forced positions currentX is elsewhere
  const appendX = hitZones[hitZones.length - 1].endX;
  hitZones.push({
    startX: appendX,
    endX: appendX + LAYOUT.APPEND_ZONE_WIDTH,
    index: events.length,
    type: 'APPEND',
  });

  // 5. Calculate Final Width
  const minDuration = isPickup ? 'quarter' : 'whole';
  const minWidth =
    getNoteWidth(minDuration, false) + CONFIG.measurePaddingLeft + CONFIG.measurePaddingRight;
  const naturalWidth =
    Math.max(currentX + CONFIG.measurePaddingRight, minWidth + insets.start) + insets.end;

  // 5b. Whole-bar rest centering. A measure whose ONLY event is a whole rest is a whole-bar
  // rest, which engraving convention centers horizontally (Behind Bars) — matching the
  // empty-measure placeholder. Move the rest's selection (EVENT) hit zone with it so clicking
  // the centered glyph still selects the rest.
  const lone = events.length === 1 ? processedEvents[0] : undefined;
  if (lone && lone.isRest && lone.duration === 'whole' && !lone.dotted) {
    const centeredX = (naturalWidth + insets.start - insets.end) / 2 - WHOLE_REST_WIDTH / 2;
    const delta = centeredX - (lone.x ?? CONFIG.measurePaddingLeft);
    lone.x = centeredX;
    if (lone.id in eventPositions) eventPositions[lone.id] += delta;
    for (const z of hitZones) {
      if (z.type === 'EVENT' && z.eventId === lone.id) {
        z.startX += delta;
        z.endX += delta;
      }
    }
  }

  // 6. Apply Stretch Factor for Justified Systems
  // When stretchFactor > 1.0, expand all X positions to fill system width
  if (stretchFactor === 1.0) {
    return { hitZones, eventPositions, totalWidth: naturalWidth, processedEvents };
  }

  // Stretch event X positions
  const stretchedEvents = processedEvents.map((event) => ({
    ...event,
    x: (event.x ?? 0) * stretchFactor,
  }));

  // Stretch event positions map
  const stretchedEventPositions: Record<string, number> = {};
  for (const [id, x] of Object.entries(eventPositions)) {
    stretchedEventPositions[id] = x * stretchFactor;
  }

  // Stretch hit zones
  const stretchedHitZones = hitZones.map((zone) => ({
    ...zone,
    startX: zone.startX * stretchFactor,
    endX: zone.endX * stretchFactor,
  }));

  return {
    hitZones: stretchedHitZones,
    eventPositions: stretchedEventPositions,
    totalWidth: naturalWidth * stretchFactor,
    processedEvents: stretchedEvents,
  };
};

/**
 * Calculates the total visual width of a measure based on its events.
 */
export const calculateMeasureWidth = (events: ScoreEvent[], isPickup: boolean = false): number => {
  return calculateMeasureLayout(events, undefined, 'treble', isPickup).totalWidth;
};

// --- PLACEMENT CALCULATOR ---

/**
 * Analyzes where a new note should be placed based on intended quant position.
 */
export const analyzePlacement = (events: ScoreEvent[], intendedQuant: number) => {
  const MAGNET_THRESHOLD = 3;
  let currentQuant = 0;

  for (const [i, event] of events.entries()) {
    const eventDur = getNoteDuration(event.duration, event.dotted, event.tuplet);

    if (Math.abs(intendedQuant - currentQuant) <= MAGNET_THRESHOLD) {
      return { mode: 'CHORD', index: i, visualQuant: currentQuant };
    }

    if (intendedQuant < currentQuant + eventDur) {
      return { mode: 'INSERT', index: i, quant: currentQuant, visualQuant: intendedQuant };
    }

    currentQuant += eventDur;
  }

  return { mode: 'APPEND', index: events.length, visualQuant: currentQuant };
};
