/**
 * Structural check for a score that arrives from outside the editor: `api.loadScore`, JSON
 * import, `config.score.staves`.
 *
 * This is about SHAPE, not music. A score whose arrays are missing, whose events carry a note
 * value the editor has never heard of, or whose tuplets are half-described cannot be held at
 * all: reading it throws, deep inside layout or an exporter, after it has already replaced the
 * live score. Such a score is refused whole, before migration and before any command runs.
 *
 * The rule for every field is the same: refuse what the editor cannot draw or export, accept
 * what it can. Musical problems in a well-formed score (an over-full bar, an incomplete tuplet,
 * staves of different lengths, a pitch that names no note) are a different matter: the score
 * loads so that it can be fixed, and `validateScore` reports them as warnings.
 *
 * Deliberately NOT checked here: ids (a score without them draws, and has done so for hosts that
 * only display), and whether a key, clef or chord symbol is one the editor knows (unknown ones
 * fall back to defaults or are drawn as written). A meter is checked only as far as it must be
 * to be drawn and counted.
 *
 * @tested src/__tests__/scoreStructure.test.ts
 */
import { LayoutConfig, Score, migrateScore } from '@/types';
import { getMeasureCapacity } from '@/constants';
import { DEFAULT_LAYOUT_CONFIG, MARGIN_PRESETS, PAGE_DIMENSIONS } from '@/config';
import { findEventProblem, isBag, isCount } from './validation';

const own = (table: object, key: unknown): boolean =>
  typeof key === 'string' && Object.prototype.hasOwnProperty.call(table, key);

/** An optional field that, when present, must be of `type`. */
const optional = (
  bag: Record<string, unknown>,
  key: string,
  type: 'string' | 'number' | 'object'
): string | null => {
  const value = bag[key];
  if (value === undefined || value === null) return null;
  if (type === 'object') return isBag(value) ? null : `${key} must be an object`;
  if (type === 'number') {
    return typeof value === 'number' && Number.isFinite(value) ? null : `${key} must be a number`;
  }
  return typeof value === type ? null : `${key} must be a ${type}`;
};

/**
 * A name every object answers to (`constructor`, `toString`, `__proto__`). The editor looks keys,
 * clefs and chord symbols up in tables, and such a name finds something that is not an entry.
 */
const isInheritedName = (value: unknown): boolean =>
  typeof value === 'string' && value in Object.prototype;

/** A named field (key, clef) that, when present, must be a string and not an inherited name. */
const name = (bag: Record<string, unknown>, key: string, kind: string): string | null =>
  optional(bag, key, 'string') ??
  (isInheritedName(bag[key]) ? `${key} "${String(bag[key])}" is not a ${kind}` : null);

/** The longest bar the editor will hold: sixty-four whole notes. */
const LONGEST_BAR = 64 * 64;

/**
 * Why a meter cannot be drawn or counted, or null. Drawing needs the two halves of `n/d`; an
 * empty string and anything else with a slash in it falls back to 4/4 where it cannot be read.
 */
const findMeterProblem = (value: string): string | null => {
  if (value === '' || value === 'none') return null;
  if (!value.includes('/')) return 'timeSignature must be a meter such as "4/4", or "none"';
  return getMeasureCapacity(value) > LONGEST_BAR
    ? 'timeSignature is longer than sixty-four whole notes to the bar'
    : null;
};

/** A page layout may leave fields out (they are filled in), but not name what does not exist. */
const findLayoutProblem = (layout: Record<string, unknown>): string | null => {
  const { pageSize, margins, staffSize } = layout;
  if (pageSize !== undefined && !own(PAGE_DIMENSIONS, pageSize)) {
    return `layout.pageSize must be one of ${Object.keys(PAGE_DIMENSIONS).join(', ')}`;
  }
  if (margins !== undefined && !own(MARGIN_PRESETS, margins)) {
    return `layout.margins must be one of ${Object.keys(MARGIN_PRESETS).join(', ')}`;
  }
  if (
    staffSize !== undefined &&
    !(typeof staffSize === 'number' && Number.isFinite(staffSize) && staffSize > 0)
  ) {
    return 'layout.staffSize must be a number above zero';
  }
  const text =
    optional(layout, 'systemSpacing', 'string') ?? optional(layout, 'viewMode', 'string');
  return text ? `layout.${text}` : null;
};

const findChordTrackProblem = (chordTrack: unknown, placed: boolean): string | null => {
  if (chordTrack === undefined || chordTrack === null) return null;
  if (!Array.isArray(chordTrack)) return 'chordTrack must be an array';
  for (let c = 0; c < chordTrack.length; c++) {
    const chord: unknown = chordTrack[c];
    const at = `chordTrack[${c}]`;
    if (!isBag(chord)) return `${at} must be an object`;
    if (typeof chord.symbol !== 'string') return `${at}.symbol must be a string`;
    if (isInheritedName(chord.symbol)) return `${at}.symbol is not a chord symbol`;
    const kindText = optional(chord, 'kindText', 'string');
    if (kindText) return `${at}.${kindText}`;
    if (typeof chord.quant !== 'number' || !Number.isFinite(chord.quant) || chord.quant < 0) {
      return `${at}.quant must be a number, zero or more`;
    }
    // A chord with no `measure` is the old score-wide format; migration places it. A score
    // already in the current format is not migrated, so there it must say where it is.
    if ((placed || chord.measure !== undefined) && !isCount(chord.measure)) {
      return `${at}.measure must be a whole number, zero or more`;
    }
  }
  return null;
};

/**
 * The first reason `score` is not a structurally sound score, with the path to it, or null.
 * Accepts anything: this is the function that decides whether the rest of the editor may
 * assume the shape in `Score`.
 */
export const findScoreStructureProblem = (score: unknown): string | null => {
  if (!isBag(score)) return 'the score must be an object';
  if (!Array.isArray(score.staves) || score.staves.length === 0) return 'missing or empty staves';

  const header =
    optional(score, 'title', 'string') ??
    optional(score, 'timeSignature', 'string') ??
    name(score, 'keySignature', 'key') ??
    optional(score, 'bpm', 'number') ??
    optional(score, 'metadata', 'object') ??
    optional(score, 'layout', 'object');
  if (header) return header;
  if (typeof score.timeSignature === 'string') {
    const meter = findMeterProblem(score.timeSignature);
    if (meter) return meter;
  }
  if (isBag(score.layout)) {
    const layout = findLayoutProblem(score.layout);
    if (layout) return layout;
  }
  if (isBag(score.metadata)) {
    const metadata = score.metadata;
    const field = ['title', 'composer', 'lyricist', 'copyright']
      .map((key) => optional(metadata, key, 'string'))
      .find(Boolean);
    if (field) return `metadata.${field}`;
  }

  for (let s = 0; s < score.staves.length; s++) {
    const staff: unknown = score.staves[s];
    const staffAt = `staves[${s}]`;
    if (!isBag(staff)) return `${staffAt} must be an object`;
    const staffHeader = name(staff, 'clef', 'clef') ?? name(staff, 'keySignature', 'key');
    if (staffHeader) return `${staffAt}.${staffHeader}`;
    if (!Array.isArray(staff.measures)) return `${staffAt}.measures must be an array`;

    for (let m = 0; m < staff.measures.length; m++) {
      const measure: unknown = staff.measures[m];
      const measureAt = `${staffAt}.measures[${m}]`;
      if (!isBag(measure)) return `${measureAt} must be an object`;
      if (!Array.isArray(measure.events)) return `${measureAt}.events must be an array`;

      for (let e = 0; e < measure.events.length; e++) {
        const problem = findEventProblem(measure.events[e]);
        if (problem) return `${measureAt}.events[${e}] ${problem}`;
      }
    }
  }

  // Only an unstamped score goes through migration, which is what places an unplaced chord.
  return findChordTrackProblem(score.chordTrack, typeof score.schemaVersion === 'number');
};

/**
 * `layout` with every field present: what it leaves out (or names as `null` / `undefined`, which
 * a spread would let punch a hole) comes from `current`, the layout the editor is in, and then
 * from the defaults. Page view reads every field.
 */
export const completeLayout = (
  layout: Partial<LayoutConfig> | null | undefined,
  current?: Partial<LayoutConfig> | null
): LayoutConfig => {
  const named = (given: Partial<LayoutConfig> | null | undefined) =>
    Object.fromEntries(Object.entries(given ?? {}).filter(([, value]) => value != null));
  return { ...DEFAULT_LAYOUT_CONFIG, ...named(current), ...named(layout) };
};

export type ExternalScore = { ok: true; score: Score } | { ok: false; error: string };

const unreadable = (e: unknown): ExternalScore => ({
  ok: false,
  // Reading the input itself can throw: a getter, a proxy, a revoked object.
  error: `could not be read (${e instanceof Error ? e.message : String(e)})`,
});

/** Migrate, and check what migration made of it. */
const settle = (input: unknown): ExternalScore => {
  const score = migrateScore(input as Partial<Score>);
  // Migration can bring other parts of the input into the staves (a legacy top-level
  // `measures`, a meter kept on the staff), so the result is checked, not only the input.
  const problem = findScoreStructureProblem(score);
  return problem ? { ok: false, error: problem } : { ok: true, score };
};

/**
 * Read a score handed in from outside. Returns it migrated to the current schema, or the reason
 * it cannot be held. Never throws, whatever it is given.
 *
 * A layout that leaves fields out (`{ viewMode: 'page' }`) is returned as it came: the load
 * itself completes it from the layout the editor is in (`LoadScoreCommand`).
 */
export const readExternalScore = (input: unknown): ExternalScore => {
  try {
    const problem = findScoreStructureProblem(input);
    return problem ? { ok: false, error: problem } : settle(input);
  } catch (e) {
    return unreadable(e);
  }
};

/**
 * Read the score an editor starts from (`config.score`, `ScoreProvider initialScore`). It may be
 * partial: migration supplies what is left out, so only what migration makes of it is checked.
 * There is no editor layout yet for a partial `layout` to rest on, so it is completed from the
 * defaults: page view reads every field. Never throws.
 */
export const readSeedScore = (input: unknown): ExternalScore => {
  try {
    if (!isBag(input)) return { ok: false, error: 'the score must be an object' };
    const read = settle(input);
    if (!read.ok || !read.score.layout) return read;
    return { ok: true, score: { ...read.score, layout: completeLayout(read.score.layout) } };
  } catch (e) {
    return unreadable(e);
  }
};
