import { ThemeName, Theme } from './themes';
import { TIME_SIGNATURES } from './constants';
import { canonicalizeKeySignature } from './utils/keyResolution';
import { Note as TonalNote } from 'tonal';

/**
 * Type definitions for the Sheet Music Editor
 *
 * This file defines the data model for scores, staves, measures, events, and notes.
 * The model supports multiple staves for Grand Staff rendering.
 */

// ========== SCHEMA VERSION ==========

/**
 * Current persisted-score schema version.
 *
 * Bump this whenever a migration step is added to {@link migrateScore} so that
 * loaded scores can be deterministically upgraded and `migrateScore` can short
 * out (idempotency) on an already-current score.
 *
 * History:
 * - 1: staves model + measure-local chordTrack (accumulated, not modulo).
 * - 2: enharmonic key-signature canonicalization (#238) + `note.accidental`
 *      derived-mirror reconciliation (#234), both applied in `migrateScore`.
 *      Bumped so scores stamped at v1 re-run those steps instead of taking the
 *      idempotency fast-path (which returns a current-version score verbatim).
 */
export const SCHEMA_VERSION = 2 as const;

// ========== NOTE ==========

/**
 * Accidental DISPLAY policy — orthogonal to sounding pitch (#236, contract C1).
 * Policy only, never a glyph name (the glyph is always derived from `pitch`):
 *   - 'auto'     standard engraving rules decide (the default when omitted).
 *   - 'show'     force the accidental glyph even when the rules would omit it.
 *   - 'hide'     suppress the glyph even when the rules would show it.
 *   - 'courtesy' force the glyph as a parenthesized cautionary accidental.
 * Never affects the sounding pitch; only whether/how the glyph is drawn.
 */
export type AccidentalDisplay = 'auto' | 'show' | 'hide' | 'courtesy';

export interface Note {
  id: string;
  pitch: string | null; // e.g., 'C4', 'D#5', 'Bb3', or null for rests
  accidental?: 'sharp' | 'flat' | 'natural' | null;
  /**
   * Display policy for this note's accidental (#236). Omitted === 'auto'.
   * Orthogonal to `pitch`/`accidental`: it changes only whether/how the glyph is
   * drawn, never the sounding pitch.
   */
  accidentalDisplay?: AccidentalDisplay;
  tied?: boolean; // Tied to next note
  isRest?: boolean; // True for rest notes (pitchless)
  reserved?: boolean; // Reserved tuplet placeholder slot (see ScoreEvent.reserved)
}

// ========== EVENT ==========

export interface ScoreEvent {
  id: string;
  duration: string; // 'whole', 'half', 'quarter', etc.
  dotted: boolean;
  notes: Note[]; // Multiple notes = chord
  isRest?: boolean;
  /**
   * Reserved trailing tuplet slot (#242): unused space inside a tuplet whose span is conserved
   * after a delete. Always also `isRest: true` and pitch-less, so it counts toward the group's
   * footprint (Lane 0/A see a complete group) and exports/plays as a rest — but it renders
   * BLANK (no glyph) and is overwritten by input. A real rest (from explicit entry / note→rest)
   * is NOT reserved.
   */
  reserved?: boolean;
  chord?: string | null; // Chord symbol (e.g., "G", "C", "D7")
  tuplet?: {
    ratio: [number, number]; // e.g., [3, 2] for triplet (3 notes in space of 2)
    groupSize: number; // Total notes in tuplet group (e.g., 3 for triplet)
    position: number; // Position within tuplet (0, 1, 2 for triplet)
    baseDuration?: string; // Base duration of the tuplet (e.g., 'eighth' for eighth note triplet)
    id?: string; // Unique ID for the tuplet group
  };
}

// ========== MEASURE ==========

export interface Measure {
  id: string;
  events: ScoreEvent[];
  /**
   * The measure is meant to be shorter than the meter: the pickup, or a part of a bar that a
   * repeat sign or an ending cuts in two. It is played and exported at the length of its music.
   * An under-full measure without this flag is unfinished, and its remainder counts as rests.
   */
  isPickup?: boolean;
}

// ========== STAFF ==========

export type ClefType = 'treble' | 'bass' | 'alto' | 'tenor' | 'grand';

export interface Staff {
  id: string;
  clef: ClefType;
  keySignature: string; // e.g., 'C', 'G', 'F', 'Bb'
  measures: Measure[];
  /**
   * Number of lyric lines (verses) to reserve vertical space for below this staff. Lyrics are
   * not rendered yet (roadmap #30); the layout reserves the band (`LYRICS` in constants) so
   * staves and systems already make room. Default 0.
   */
  lyricLines?: number;
}

// ========== CHORD SYMBOLS ==========

/**
 * Represents a chord symbol in the chord track.
 * Anchored to a measure-local position for robust measure operations.
 */
export interface ChordSymbol {
  /** Unique identifier (generated via chordId() from utils/id.ts) */
  id: string;

  /** Measure index (0-based) */
  measure: number;

  /** Local quant position within the measure (0 = start of measure) */
  quant: number;

  /** Canonical chord symbol (letter-name notation, e.g., 'Cmaj7', 'Am', 'G7') */
  symbol: string;

  /**
   * What a MusicXML file writes after the root (`<kind text>`, e.g., '7M' for 'Cmaj7'), kept only
   * when the symbol itself does not say it so. Export writes it back; a new symbol drops it.
   */
  kindText?: string;
}

// ========== REPEATS ==========

/**
 * A repeat sign on a bar line. `start` (`|:`) stands on the left bar line of its measure, `end`
 * (`:|`) on the right one. An `end` with no `start` before it goes back to the measure after the
 * previous `end`, or to the first measure.
 */
export interface RepeatSign {
  type: 'start' | 'end';

  /** Measure index (0-based) */
  measureIndex: number;

  /** How many times the section is played in all (`end` only). Defaults to 2. */
  times?: number;
}

/**
 * An ending (volta) bracket over a run of measures. Endings do not overlap. Those that follow
 * each other without a gap belong to the same repeat.
 */
export interface Ending {
  /** The passes that play this ending, ascending: `[1]`, or `[1, 2]` for one bracket over two. */
  numbers: number[];

  /** First measure under the bracket (0-based) */
  startMeasureIndex: number;

  /** Last measure under the bracket (0-based, inclusive) */
  endMeasureIndex: number;
}

/**
 * Configuration for chord display notation.
 */
export interface ChordDisplayConfig {
  /** Typography in unscaled score units; defaults to the UI font, 20, and 600. */
  font?: { family?: string; size?: number; weight?: number };
  /** Show chord symbols and their input region. False also skips keyboard navigation to symbols. Defaults to true. */
  visible?: boolean;
  /** Notation system for rendering */
  notation: 'letter' | 'roman' | 'nashville' | 'fixedDo' | 'movableDo';

  /** Use typographic symbols (△, °, +) vs text (maj, dim, aug) */
  useSymbols: boolean;
}

/**
 * Configuration for chord playback.
 */
export interface ChordPlaybackConfig {
  /** Enable/disable chord playback */
  enabled: boolean;

  /** Velocity (0-127), default 50 */
  velocity: number;
}

/** Opt-in automatic chord track derived from simultaneous notes on one staff. */
export interface ChordRecognitionConfig {
  enabled: boolean;
  /** Source staff, zero-based. Defaults to the top staff. */
  staffIndex?: number;
  /** Include slash bass for inversions. Defaults to false. */
  includeBass?: boolean;
}

/**
 * Default chord display configuration.
 */
export const DEFAULT_CHORD_DISPLAY: ChordDisplayConfig = {
  notation: 'letter',
  useSymbols: false,
};

/**
 * Default chord playback configuration.
 */
export const DEFAULT_CHORD_PLAYBACK: ChordPlaybackConfig = {
  enabled: true,
  velocity: 50,
};

// ========== SCORE METADATA ==========

/**
 * Score metadata for display and export.
 */
export interface ScoreMetadata {
  /** Score title (required, pre-filled to "Untitled") */
  title: string;
  /** Composer name */
  composer?: string;
  /** Lyricist name */
  lyricist?: string;
  /** Copyright notice */
  copyright?: string;
}

// ========== EDITOR CONFIG ==========

/**
 * Low-level editor configuration constants.
 * Controls rendering dimensions, spacing, and debug settings.
 */
export interface EditorConfig {
  lineHeight: number;
  topMargin: number;
  baseY: number;
  quantsPerMeasure: number;
  measurePaddingLeft: number;
  measurePaddingRight: number;
  scoreMarginLeft: number;
  staffSpacing: number;

  /** Chord track positioning */
  chordTrack: {
    /** Minimum distance above staff top line */
    minDistanceFromStaff: number;
    /** Gap between highest note and chord symbol */
    paddingAboveNotes: number;
    /** Absolute minimum Y position (top of canvas) */
    minY: number;
    /** Half-height of the chord track's hit band, centred on the track baseline */
    hitBandHalfHeight: number;
    /** Half-height the hit band has at least, as a share of the symbols' font size */
    hitBandTextShare: number;
    /** Vertical gap kept between the hit band's edge and a notehead's hit area */
    noteHitGap: number;
  };

  /** Toolbar sizing */
  toolbar: {
    /** Icon size for toolbar buttons */
    iconSize: number;
  };

  /** System preamble layout (clef, key sig, time sig at start of each system) */
  preamble: {
    /** Clef symbol width */
    clefWidth: number;
    /** X position where key signature starts */
    keySigStartX: number;
    /** Width per accidental in key signature */
    keySigAccidentalWidth: number;
    /** Padding after key signature */
    keySigPadding: number;
    /** Time signature width */
    timeSigWidth: number;
    /** Padding after time signature */
    timeSigPadding: number;
  };

  /** Debug settings */
  debug?: {
    enabled: boolean;
    logCommands: boolean;
    logStateChanges: boolean;
    logValidation: boolean;
    showHitZones?: boolean;
  };

  /** Editor footer settings */
  footer: {
    /** Footer height in pixels */
    height: number;
    /** Padding inside footer */
    paddingHorizontal: number;
    /** Zoom control settings */
    zoom: {
      /** Minimum zoom level (percentage) */
      min: number;
      /** Maximum zoom level (percentage) */
      max: number;
      /** Step size for drag (percentage per pixel) */
      dragStep: number;
      /** Width of the drag handle hit area */
      handleWidth: number;
    };
  };
}

// ========== LAYOUT CONFIG ==========

/**
 * Layout configuration for page view.
 */
export interface LayoutConfig {
  /** Page size identifier */
  pageSize: 'letter' | 'a4';
  /** Page margins preset */
  margins: 'narrow' | 'normal' | 'wide';
  /** Staff size as percentage (100 = default), stepped by 10 */
  staffSize: number;
  /** Spacing between systems */
  systemSpacing: 'compact' | 'normal' | 'relaxed';
  /** Current view mode */
  viewMode: 'scroll' | 'page';
}

/**
 * Position of a single measure within a system.
 */
export interface MeasurePosition {
  /** 0-based measure index */
  measureIndex: number;
  /** Absolute X position of measure start */
  x: number;
  /** Computed width (may be stretched for justification) */
  width: number;
}

/**
 * Computed layout for a single system (line of music).
 *
 * Coordinate reference:
 * - All X values are in PAGE coordinates (pixels at final render size)
 * - preambleWidth is in STAFF coordinates (unscaled, multiply by staffScale for page coords)
 */
export interface SystemLayout {
  /** Top of engraved ink relative to the first staff, in page coordinates. */
  inkTop?: number;
  /** Line of the ending brackets relative to the system top (page pixels); absent without one. */
  endingY?: number;
  /** 0-based system index */
  index: number;
  /** Measure indices contained in this system (0-based) */
  measures: number[];
  /** Y position of system top (page coords) */
  y: number;
  /** Total height of system (page coords) */
  height: number;
  /**
   * Headroom reserved above the staff block (page coords): ledger/clef zone, the chord band,
   * play counts and ending brackets
   */
  paddingTop: number;
  /** Headroom reserved below the staff block (page coords): ledger/stem zone, lyric band */
  paddingBottom: number;
  /**
   * Y of each staff's top line relative to `y` (page coords). Content-aware: the default
   * `CONFIG.staffSpacing` apart, more where a staff's ink or lyric band needs it.
   */
  staffOffsets: number[];
  /** First text-lane baseline per staff, relative to the system top (page pixels). */
  textBaselines?: number[];
  /** X position where measures start (page coords, includes preamble + indent) */
  xOffset: number;
  /** Available width for measures (page coords, preamble already excluded) */
  contentWidth: number;
  /** Preamble width in staff coords (narrower on subsequent systems - no time sig) */
  preambleWidth: number;
  /** First system flag (has time signature in preamble) */
  isFirst: boolean;
  /** Last system flag */
  isLast: boolean;
  /** Justification factor (1.0 = full, <1.0 = natural) */
  justification: number;
  /** Pre-computed measure positions within this system */
  measurePositions: MeasurePosition[];
}

/**
 * Content area within page margins (the drawable region).
 */
export interface ContentArea {
  /** Absolute X of content start (after left margin) */
  x: number;
  /** Absolute Y of content start (after top margin) */
  y: number;
  /** Width of content area (page width - left - right margins) */
  width: number;
  /** Height of content area (page height - top - bottom margins) */
  height: number;
}

/**
 * Computed margins in pixels.
 */
export interface MarginsPx {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

/**
 * Layout for metadata (title, composer, lyricist) at top of page.
 */
export interface MetadataLayout {
  /** Title text and position (null if no title) */
  title: { text: string; x: number; y: number } | null;
  /** Composer text and position - right-aligned below title (null if no composer) */
  composer: { text: string; x: number; y: number } | null;
  /** Lyricist text and position - left-aligned below title (null if no lyricist) */
  lyricist: { text: string; x: number; y: number } | null;
  /** Y position where metadata ends (systems start below this) */
  bottom: number;
}

/**
 * Layout for page footer (page numbers, copyright).
 */
export interface FooterLayout {
  /** Y position of footer top */
  y: number;
  /** Page number position and text */
  pageNumber: { text: string; x: number; y: number };
  /** Copyright position and text (page 1 only) */
  copyright?: { text: string; x: number; y: number };
}

/**
 * Layout for a single page in multi-page pagination.
 */
export interface Page {
  /** 0-based page index */
  index: number;
  /** Systems on this page (Y coordinates are page-relative) */
  systems: SystemLayout[];
  /** Footer layout for this page */
  footer: FooterLayout;
  /** Y offset of this page within the canvas */
  canvasY: number;
  /** Whether this is the first page (shows metadata) */
  isFirst: boolean;
  /** Whether this is the last page */
  isLast: boolean;
}

/**
 * Complete page layout with all pages and systems.
 */
export interface PageLayout {
  /** All pages in the score (for multi-page pagination) */
  pages: Page[];
  /** Total number of pages */
  pageCount: number;
  /** Visual gap between pages in pixels */
  pageGap: number;
  /** Total canvas height (all pages + gaps) */
  totalHeight: number;
  /** Systems on first page (backwards compatibility) */
  systems: SystemLayout[];
  /** Page dimensions */
  pageSize: 'letter' | 'a4';
  dimensions: { width: number; height: number };
  /** Margins preset */
  margins: LayoutConfig['margins'];
  /** Computed content width */
  contentWidth: number;
  /** First system indent (0-1) */
  firstSystemIndent: number;
  /** Staff scale factor */
  staffScale: number;
  /** Content area (drawable region within margins) */
  contentArea: ContentArea;
  /** Computed pixel margins */
  marginsPx: MarginsPx;
  /** Metadata layout (title, composer positioning) */
  metadata: MetadataLayout;
  /** Footer layout for first page (backwards compatibility) */
  footer: FooterLayout;
}

// ========== SCORE ==========

export interface Score {
  /**
   * Persisted schema version. Stamped by {@link migrateScore} to the current
   * {@link SCHEMA_VERSION}. Absent on legacy (pre-versioning) scores, which are
   * migrated and stamped on load.
   */
  schemaVersion?: number;

  title: string;
  /** Meter such as '4/4', or 'none' for measures with no duration limit. */
  timeSignature: string; // Shared across staves (e.g., '4/4', '3/4')
  /**
   * Write the meter as its sign instead of in numbers: C for '4/4', cut C for '2/2'. The meter
   * itself stays in `timeSignature`; one that has no sign is written in numbers all the same.
   */
  timeSymbol?: boolean;
  keySignature: string; // Shared across staves (e.g., 'C', 'G')
  /** Quarter notes per minute. Absent when the music names no tempo: it is then played at 120. */
  bpm?: number;
  staves: Staff[];

  /** Chord symbols for harmonic annotation (sorted by quant ascending) */
  chordTrack?: ChordSymbol[];

  /** Repeat signs, by measure; at most one `start` and one `end` on a measure */
  repeatSigns?: RepeatSign[];

  /** Ending (volta) brackets, by measure */
  endings?: Ending[];

  /** Score metadata for display and export */
  metadata?: ScoreMetadata;

  /** Layout configuration */
  layout?: LayoutConfig;
}

// ========== HELPER FUNCTIONS ==========

/**
 * Creates a default empty score with a single treble staff
 */
export const createDefaultScore = (): Score => ({
  title: 'Composition',
  timeSignature: '4/4',
  keySignature: 'C',
  bpm: 120,
  staves: [
    {
      id: 'staff-1',
      clef: 'treble',
      keySignature: 'C',
      measures: [
        { id: 'm1', events: [] },
        { id: 'm2', events: [] },
      ],
    },
    {
      id: 'staff-2',
      clef: 'bass',
      keySignature: 'C',
      measures: [
        { id: 'm1-bass', events: [] },
        { id: 'm2-bass', events: [] },
      ],
    },
  ],
});

/**
 * Gets the active staff from a score (currently always the first staff)
 * In future, this could support staff switching for Grand Staff editing
 */
export const getActiveStaff = (score: Score, staffIndex: number = 0): Staff => {
  return score.staves[staffIndex] || score.staves[0];
};

/**
 * Strict staff lookup for MUTATION / validation paths (#242 Lane G): returns undefined for an
 * out-of-range staff instead of silently retargeting staff 0. Use this anywhere a wrong staff
 * index must NOT be masked (selection resolution, transpose). getActiveStaff stays the forgiving
 * reader for the many render/export call sites that legitimately want a fallback.
 */
export const getValidStaff = (score: Score, staffIndex: number): Staff | undefined =>
  score.staves[staffIndex];

/**
 * Maps a legacy absolute (global) quant position to a measure-local
 * { measure, quant } pair using the engine's nominal convention:
 * `measure = floor(global / nominal)`, `quant = global % nominal`.
 *
 * This is the exact inverse of how chord time is encoded everywhere else (e.g.
 * playback in toneEngine: `global = measure * quantsPerMeasure + quant`), so a
 * migrated chord round-trips to the same global position it had. We deliberately
 * do NOT reconstruct ragged/pickup legacy layouts from actual measure spans:
 * there is no legacy data in the wild to preserve, and accumulating real spans
 * would desync from the nominal convention the rest of the engine relies on.
 *
 * @param globalQuant - Absolute quant position from the legacy format
 * @param nominal - Quants per (nominal) measure
 */
const globalQuantToLocal = (
  globalQuant: number,
  nominal: number
): { measure: number; quant: number } => {
  if (nominal <= 0) return { measure: 0, quant: globalQuant };
  return {
    measure: Math.floor(globalQuant / nominal),
    quant: globalQuant % nominal,
  };
};

/**
 * Migrates chordTrack from the legacy global-quant format to the measure-local
 * { measure, quant } format.
 * Old format: { id, quant, symbol } where quant is global
 * New format: { id, measure, quant, symbol } where quant is local to measure
 *
 * Decoding uses the nominal convention (see globalQuantToLocal) so positions
 * match the rest of the engine and round-trip through playback. Already-migrated
 * chord tracks (every chord carries a `measure`) are returned unchanged
 * (idempotent).
 *
 * @param chordTrack - Chord symbols in either old or new format
 * @param timeSignature - Time signature for nominal measure width
 */
const migrateChordTrack = (
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- Accepts unknown chord formats during migration
  chordTrack: any[] | undefined,
  timeSignature: string
): ChordSymbol[] | undefined => {
  if (!chordTrack || chordTrack.length === 0) return chordTrack;

  // Already in new format if every chord carries a measure field. Checking every
  // chord (not just the first) makes a mixed/partial track migrate fully and
  // keeps repeated migration idempotent.
  const needsMigration = chordTrack.some((chord) => chord.measure === undefined);
  if (!needsMigration) return chordTrack;

  const nominal = TIME_SIGNATURES[timeSignature] || 64;

  return chordTrack.map((chord) => {
    // A chord that already has a measure is left as-is (mixed-format safety).
    if (chord.measure !== undefined) {
      return { id: chord.id, measure: chord.measure, quant: chord.quant, symbol: chord.symbol };
    }

    const { measure, quant } = globalQuantToLocal(chord.quant, nominal);

    return {
      id: chord.id,
      measure,
      quant,
      symbol: chord.symbol,
    };
  });
};

/**
 * The legacy `note.accidental` field is a DERIVED mirror of the pitch (contract
 * C1): never authoritative for rendering/export, which all derive from `pitch`.
 * Reconcile it from the pitch at the load boundary so a hand-authored or legacy
 * score can never carry — and `jsonExporter` re-emit — a mirror that disagrees
 * with its pitch. Mirrors the tri-state collapse of `deriveAccidental` (inlined
 * to keep `types.ts` free of a service dependency). Returns the same note object
 * when the mirror already matches, so an already-consistent score is unchanged.
 */
const reconcileNoteAccidentalMirror = (note: Note): Note => {
  if (note.pitch == null) return note;
  const n = TonalNote.get(note.pitch);
  const mirror: Note['accidental'] =
    n.empty || n.pc === '' ? null : n.alt > 0 ? 'sharp' : n.alt < 0 ? 'flat' : 'natural';
  return note.accidental === mirror ? note : { ...note, accidental: mirror };
};

/** Reconcile every note's accidental mirror within a staff (see above). */
const reconcileStaffAccidentalMirrors = (staff: Staff): Staff => {
  if (!staff?.measures) return staff;
  return {
    ...staff,
    measures: staff.measures.map((m) =>
      m?.events
        ? {
            ...m,
            events: m.events.map((e) =>
              e?.notes ? { ...e, notes: e.notes.map(reconcileNoteAccidentalMirror) } : e
            ),
          }
        : m
    ),
  };
};

/**
 * Migrates an old-format score to the new staves model
 * Also syncs top-level legacy fields (measures, keySignature, clef) back to staves[0]
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- Accepts unknown legacy score formats
export const migrateScore = (oldScore: any): Score => {
  // Idempotency fast-path: a score already stamped at the current schema version
  // (and already in the staves model) is fully migrated. Returning it verbatim
  // guarantees migrate(migrate(x)) deep-equals migrate(x).
  if (
    oldScore.schemaVersion === SCHEMA_VERSION &&
    oldScore.staves &&
    Array.isArray(oldScore.staves)
  ) {
    return oldScore as Score;
  }

  // If already in new format with staves
  if (oldScore.staves && Array.isArray(oldScore.staves)) {
    // Sync any top-level legacy fields back to staves[0]
    // This handles the case where code does: setScore({ ...score, measures: newMeasures })
    const result = { ...oldScore };

    // Stamp the current schema version (idempotent on re-migration).
    result.schemaVersion = SCHEMA_VERSION;

    // Ensure Score has keySignature
    if (!result.keySignature) {
      result.keySignature = result.staves[0]?.keySignature || 'C';
    }

    if (result.staves[0]) {
      const updatedStaff = { ...result.staves[0] };
      // If top-level measures exists and differs from staves[0].measures, use top-level
      if (oldScore.measures && oldScore.measures !== result.staves[0].measures) {
        updatedStaff.measures = oldScore.measures;
      }
      // If top-level keySignature exists and differs, use top-level
      if (oldScore.keySignature && oldScore.keySignature !== result.staves[0].keySignature) {
        updatedStaff.keySignature = oldScore.keySignature;
        result.keySignature = oldScore.keySignature; // Sync to Score
      }
      // If top-level clef exists and differs, use top-level
      if (oldScore.clef && oldScore.clef !== result.staves[0].clef) {
        updatedStaff.clef = oldScore.clef;
      }

      // Sync timeSignature from staff to score if score is missing it (common in imported melodies)
      if (!result.timeSignature && updatedStaff.timeSignature) {
        result.timeSignature = updatedStaff.timeSignature;
      }

      result.staves = [updatedStaff, ...result.staves.slice(1)];
    }

    // Migrate chord track from global quant to measure-local format. Accumulate
    // against the migrated staves so positions tile real measure boundaries.
    if (result.chordTrack) {
      result.chordTrack = migrateChordTrack(result.chordTrack, result.timeSignature || '4/4');
    }

    // Normalize the key signature to a representable enharmonic spelling so the
    // header glyphs, the inline accidental resolver, and both exporters all see a
    // first-class key. Theoretical flat-minor spellings (Db/Gb/Cb minor = 8-10
    // flats) become their canonical twins (C#m/F#m/Bm); the sounding pitches are
    // unchanged. Idempotent: a key already canonical passes through verbatim.
    result.keySignature = canonicalizeKeySignature(result.keySignature || 'C');
    result.staves = result.staves.map((s: Staff) => {
      const keyed = s?.keySignature
        ? { ...s, keySignature: canonicalizeKeySignature(s.keySignature) }
        : s;
      return reconcileStaffAccidentalMirrors(keyed);
    });

    return result as Score;
  }

  // Migrate legacy single-staff format (no staves array)
  const timeSig = oldScore.timeSignature || '4/4';
  // Normalize once: theoretical flat-minor spellings -> canonical twins (see the
  // staves branch above).
  const keySignature = canonicalizeKeySignature(oldScore.keySignature || 'C');
  const legacyStaves = [
    reconcileStaffAccidentalMirrors({
      id: 'staff-1',
      clef: oldScore.clef || 'treble',
      keySignature,
      measures: oldScore.measures || [
        { id: 'm1', events: [] },
        { id: 'm2', events: [] },
      ],
    }),
  ];
  return {
    schemaVersion: SCHEMA_VERSION,
    title: oldScore.title || 'Composition',
    timeSignature: timeSig,
    keySignature,
    bpm: oldScore.bpm || 120,
    staves: legacyStaves,
    // Migrate chord track from legacy global quant to measure-local format.
    chordTrack: migrateChordTrack(oldScore.chordTrack, timeSig),
  };
};

// ========== MELODY ==========

export interface Melody {
  id: string;
  title: string;
  score: Score;
}

// ========== SELECTION ==========

/**
 * Represents a note in the selection array.
 */
export interface SelectedNote {
  /** 0-based staff index */
  staffIndex: number;
  /** 0-based measure index (array index into staff.measures) */
  measureIndex: number;
  /** Event ID within the measure */
  eventId: string;
  /** Note ID within the event, or null for single-note events */
  noteId: string | null;
}

/**
 * Per-slice vertical anchors for vertical selection extension.
 * Set on first vertical extension, cleared when selection is modified.
 */
export interface VerticalAnchors {
  /** Direction of this vertical extension series */
  direction: 'up' | 'down';
  /** Map of global time (0-based measureIndex * 100000 + quant) to anchor note for that slice */
  sliceAnchors: Record<number, SelectedNote>;
  /** Snapshot of selection when vertical extension started */
  originSelection: SelectedNote[];
}

/**
 * Selection State for the editor.
 * All indices are 0-based (array indices).
 */
export interface Selection {
  /** 0-based staff index (0 for single staff, 0 or 1 for Grand Staff) */
  staffIndex: number;
  /** 0-based measure index (array index into staff.measures), or null if no selection */
  measureIndex: number | null;
  /** Event ID within the measure, or null if no selection */
  eventId: string | null;
  /** Note ID within the event (for chords), or null for single-note events */
  noteId: string | null;
  /** List of all selected notes (including the primary one above) */
  selectedNotes: SelectedNote[];
  /** The static "anchor" point for range selection */
  anchor?: SelectedNote | null;
  /** Per-slice anchors for vertical extension */
  verticalAnchors?: VerticalAnchors | null;

  /** Selected chord symbol ID (when chord track is focused). Default: null */
  chordId?: string | null;

  /** Whether chord track has focus. Default: false */
  chordTrackFocused?: boolean;
}

/**
 * Creates a default empty selection
 */
export const createDefaultSelection = (): Selection => ({
  staffIndex: 0,
  measureIndex: null,
  eventId: null,
  noteId: null,
  selectedNotes: [],
  anchor: null,
  verticalAnchors: null,
  chordId: null,
  chordTrackFocused: false,
});

// ========== PREVIEW NOTE (GHOST CURSOR) ==========

/**
 * Represents the ghost cursor state for note preview.
 * Used when navigating to empty space where a note could be placed.
 * All indices are 0-based (array indices).
 */
export interface PreviewNote {
  /** 0-based measure index (array index into staff.measures) */
  measureIndex: number;
  /** 0-based staff index */
  staffIndex: number;
  /** Position in quants within measure (0 = start of measure) */
  quant: number;
  /** Visual position (may differ from quant for display purposes) */
  visualQuant: number;
  /** Preview pitch (e.g., "C4") */
  pitch: string;
  /** Duration name ('quarter', 'half', etc.) */
  duration: string;
  /** Whether the preview note is dotted */
  dotted: boolean;
  /** Insertion mode: append at end, insert at position, or add to chord */
  mode: 'APPEND' | 'INSERT' | 'CHORD';
  /** 0-based event index where this would be inserted */
  index: number;
  /** Whether the preview is for a rest */
  isRest: boolean;
  /** How the ghost cursor was triggered */
  source?: 'keyboard' | 'mouse' | 'hover';
  /**
   * Target event id when the ghost cursor sits over an existing event's slot — a CHORD preview over
   * a note, or a tuplet-fill ghost over a reserved free slot. Commit reads this to fill that slot
   * (vs creating a new event). Undefined for plain APPEND/INSERT ghosts.
   */
  eventId?: string;
  /**
   * When set, the hover position can't accept the input. The ghost still renders — but greyed with
   * an X (a clear "can't place here" signal) — and the footer shows a matching status.
   *   - 'tuplet-full'  → the insert gap of a complete tuplet (its span is fixed).
   *   - 'measure-full' → no room left in the bar for the active duration.
   */
  blocked?: 'tuplet-full' | 'measure-full';
}

// ========== NAVIGATION RESULT TYPES ==========

/**
 * Audio feedback data for playing notes after navigation.
 */
export interface AudioFeedback {
  notes: Array<{ pitch: string; id?: string }>;
  duration: string;
  dotted: boolean;
}

/**
 * Partial selection used in navigation results.
 * Contains the core fields needed to update selection state.
 * All indices are 0-based (array indices).
 */
export interface NavigationSelection {
  /** 0-based staff index */
  staffIndex: number;
  /** 0-based measure index (array index), or null if not selecting a note */
  measureIndex: number | null;
  /** Event ID within the measure, or null */
  eventId: string | null;
  /** Note ID within the event, or null */
  noteId: string | null;
  /** Additional selected notes */
  selectedNotes?: Array<{
    /** 0-based staff index */
    staffIndex: number;
    /** 0-based measure index */
    measureIndex: number;
    /** Event ID within the measure */
    eventId: string;
    /** Note ID within the event, or null */
    noteId: string | null;
  }>;
  /** Anchor point for range selection */
  anchor?: {
    /** 0-based staff index */
    staffIndex: number;
    /** 0-based measure index */
    measureIndex: number;
    /** Event ID within the measure */
    eventId: string;
    /** Note ID within the event, or null */
    noteId: string | null;
  } | null;
}

/**
 * Result of horizontal navigation (left/right arrows).
 */
export interface HorizontalNavigationResult {
  selection: NavigationSelection;
  previewNote: PreviewNote | null;
  audio: AudioFeedback | null;
  shouldCreateMeasure: boolean;
}

/**
 * Result of vertical navigation (CMD+Up/Down).
 */
export interface VerticalNavigationResult {
  selection: NavigationSelection;
  previewNote: PreviewNote | null;
  /** If set, navigation should select this chord (move to chord track) */
  chordId?: string | null;
  /** If true, navigation is leaving the chord track (return to notes) */
  leavingChordTrack?: boolean;
}

/**
 * Result of transposition operations.
 */
export interface TranspositionResult {
  measures?: Measure[]; // Updated measures (for real note transposition)
  previewNote?: PreviewNote; // Updated preview (for ghost cursor transposition)
  audio: AudioFeedback | null;
}

// ========== RIFFSCORE CONFIG ==========

/**
 * Utility type for allowing partial nested objects
 */
// Optional object unions stay partial; arrays are replaced whole by the config merger.
export type DeepPartial<T> = T extends readonly unknown[]
  ? T
  : T extends object
    ? { [P in keyof T]?: DeepPartial<T[P]> }
    : T;

/**
 * Staff template options for score generation.
 *
 * 'grand' produces a two-staff treble+bass system; the rest produce a single
 * staff in the named clef. Alto/tenor are included so programmatic config
 * (`RiffScoreConfig.score.staff`) and `reset()` can target the same single-clef
 * staves that `setClef` and the clef menu already support.
 */
export type StaffTemplate = 'grand' | 'treble' | 'bass' | 'alto' | 'tenor';

/** Ordinary scroll-view engraving options; values do not change the musical document. */
export interface EngravingConfig {
  spacing?: 'natural' | 'justify';
  /** Tuplet number/bracket rendering in both scroll and page view. */
  tuplets?: TupletConfig;
  /** Total width available to measures in unscaled staff units; never shrinks natural spacing. */
  contentWidth?: number;
  showPlaceholderRests?: boolean;
  stemDirection?: 'up' | 'down';
  showPreamble?: boolean;
  showBarlines?: boolean;
}

/** What a screen reader says of the canvas, for a host with its own language, keys or controls. */
export interface ScreenReaderConfig {
  /** Name of the canvas. Defaults to the title with "score editor", or "score" when read-only. */
  label?: string;
  /** Instructions read after the name, only while the score is interactive. '' leaves them out. */
  instructions?: string;
  /** Read the selected note or rest and each change to it, only while interactive. Defaults to true. */
  announceSelection?: boolean;
}

/** Rendering window and clef overrides; source music and identities stay unchanged. */
export interface ScoreViewConfig {
  /** Contiguous, zero-based window; end is exclusive. Rendering retains original identities. */
  measures?: { start?: number; end?: number };
  /** Rendering-only clefs, indexed by staff. Never transposes notes or changes exports. */
  clefs?: Partial<Record<number, Exclude<ClefType, 'grand'>>>;
}

export interface ScoreBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Host viewport sizing in CSS pixels. Fullscreen uses the available screen instead. */
export interface ViewportConfig {
  width?: number;
  minWidth?: number;
  maxWidth?: number;
  /** Explicit scroll-view crop in unscaled score units. Ignored in page view. */
  bounds?: ScoreBounds;
  height?: number;
  minHeight?: number;
  maxHeight?: number;
  verticalAlign?: 'start' | 'center' | 'end';
  overflow?: 'auto' | 'hidden' | 'visible';
}

/** Tuplet engraving preferences; these do not change rhythm or exported score data. */
export interface TupletConfig {
  /** Hide the bracket and center the number on the beam when one beam covers exactly the complete tuplet. Defaults to false. */
  hideBracketWhenBeamed?: boolean;
}

/** Per-view user editing permissions. Host API calls remain unrestricted. */
export interface InteractionPolicy {
  /** Allow new rhythmic events, measures, and reserved-slot entry. Default true. */
  allowEventInsertion?: boolean;
  /** Allow duration, dot, tuplet, and meter changes. Default true. */
  allowDurationChanges?: boolean;
  /** Allow removing events or their final pitched note, including rest conversion. Default true. */
  allowEventDeletion?: boolean;
}

export interface InteractionConfig extends InteractionPolicy {
  isEnabled: boolean;
  enableKeyboard: boolean;
  enablePlayback: boolean;
  /** All sound of this view, playback included. When false, Tone.js is never loaded. Default true. */
  enableAudio?: boolean;
  /** MIDI note input. When false, the browser is never asked for MIDI access. Default true. */
  enableMidi?: boolean;
}

export interface RiffScoreConfig {
  ui: {
    /** A measure window always uses scroll view. */
    view?: ScoreViewConfig;
    showToolbar: boolean;
    /** Hide the notation surface while retaining custom controls and the editor transport. */
    showScore?: boolean;
    showFooter?: boolean;
    /** Hide note/rest entry previews without disabling entry, selection, or editing. */
    showGhostNotes?: boolean;
    /** Show unavailable-entry previews (grey notes with a cross). */
    showBlockedGhostNotes?: boolean;
    viewport?: ViewportConfig;
    /** Offset from the default scroll-view title position, in unscaled score units. */
    scoreTitleOffset?: { x?: number; y?: number };
    /** Scroll-view outer padding in staff units; defaults to 0 above and 50 below. Ignored in page view. */
    scrollPadding?: { top?: number; bottom?: number };
    /** Per-instance overrides merged with the selected preset. */
    themeOverrides?: DeepPartial<Theme>;
    /** Ordinary engraving; only tuplets applies in page view. */
    engraving?: EngravingConfig;
    screenReader?: ScreenReaderConfig;
    scale: number;
    theme?: ThemeName;
    showBackground?: boolean; // Whether to show panel background (default: true)
    showScoreTitle?: boolean;
  };
  interaction: InteractionConfig;
  score: {
    title: string;
    bpm: number;
    /** Meter such as '4/4', or 'none' for measures with no duration limit. */
    timeSignature: string;
    /** Write the meter as its sign: C for '4/4', cut C for '2/2'. */
    timeSymbol?: boolean;
    keySignature: string;

    // Generator Mode Options
    staff?: StaffTemplate;
    measureCount?: number;

    // Explicit Content (Overrides Generator Options)
    staves?: Staff[];

    /**
     * Chord symbols for the initial score, at measure-local positions. Applies to `staves` and
     * to generated staves; an `abc` or `musicxml` import carries its own chords instead. When
     * `chord.recognition` is enabled, recognition owns the chord track and replaces these.
     */
    chordTrack?: ChordSymbol[];
    /** Repeat signs and ending brackets for the initial score, like `chordTrack` */
    repeatSigns?: RepeatSign[];
    endings?: Ending[];

    /**
     * ABC notation to import as the initial score (see docs/ABC_IMPORT.md). Takes precedence
     * over `musicxml`, `staves` and the generator options; the tune's own title, key, meter and
     * tempo are used. If the text cannot be parsed the generator options apply and a warning is
     * logged.
     */
    abc?: string;

    /**
     * MusicXML text to import as the initial score (see docs/MUSICXML_IMPORT.md). Takes
     * precedence over `staves` and the generator options; the score's own title, key, meter and
     * tempo are used. If the text cannot be parsed the generator options apply and a warning is
     * logged.
     */
    musicxml?: string;
  };

  /** Chord track configuration */
  chord?: {
    /**
     * Let clicks and keys add, change and delete chord symbols in this view. False draws them as
     * they are stored; the API and `loadScore` still change them. Defaults to true.
     */
    editable?: boolean;
    /** When enabled, note recognition owns the chord track, including API/export output. */
    recognition?: ChordRecognitionConfig;
    /** Display notation preferences */
    display?: ChordDisplayConfig;

    /** Playback settings */
    playback?: ChordPlaybackConfig;
  };
}

/**
 * Default RiffScore configuration
 */
export const DEFAULT_RIFF_CONFIG: RiffScoreConfig = {
  ui: {
    showToolbar: true,
    showFooter: true,
    showGhostNotes: true,
    showBlockedGhostNotes: true,
    scale: 0.75,
    showBackground: true,
    showScoreTitle: true,
  },
  interaction: {
    allowEventInsertion: true,
    allowDurationChanges: true,
    allowEventDeletion: true,
    isEnabled: true,
    enableKeyboard: true,
    enablePlayback: true,
    enableAudio: true,
    enableMidi: true,
  },
  score: {
    title: 'Untitled',
    bpm: 120,
    timeSignature: '4/4',
    keySignature: 'C',
    staff: 'grand',
    measureCount: 4,
  },
  chord: {
    editable: true,
    display: DEFAULT_CHORD_DISPLAY,
    playback: DEFAULT_CHORD_PLAYBACK,
  },
};
