/**
 * A sound score and the means to break it: every value in it swapped for junk, one at a time.
 * Shared by the tests that check a broken score is refused rather than held.
 */
import type { Score } from '../../types';

const note = (id: string, pitch: string | null) => ({
  id,
  pitch,
  ...(pitch ? {} : { isRest: true }),
});

export const event = (
  id: string,
  duration: string,
  pitches: (string | null)[],
  extra: object = {}
) => ({
  id,
  duration,
  dotted: false,
  ...(pitches.every((p) => p === null) ? { isRest: true } : {}),
  notes: pitches.map((p, i) => note(`${id}-n${i}`, p)),
  ...extra,
});

const triplet = (id: string, position: number, pitch: string) =>
  event(id, 'eighth', [pitch], {
    tuplet: { ratio: [3, 2], groupSize: 3, position, baseDuration: 'eighth', id: 't1' },
  });

/** Two staves, a chord, a rest, a triplet, a dotted note and a chord track. */
export const sound = (): Score =>
  ({
    title: 'Sound',
    timeSignature: '4/4',
    timeSymbol: true,
    keySignature: 'G',
    bpm: 96,
    metadata: { title: 'Sound', composer: 'Anon' },
    staves: [
      {
        id: 'upper',
        clef: 'treble',
        keySignature: 'G',
        measures: [
          {
            id: 'u1',
            events: [
              event('u1a', 'quarter', ['G4', 'B4']),
              triplet('u1b', 0, 'A4'),
              triplet('u1c', 1, 'B4'),
              triplet('u1d', 2, 'C5'),
              event('u1e', 'half', [null]),
            ],
          },
          { id: 'u2', events: [{ ...event('u2a', 'half', ['D5']), dotted: true }] },
        ],
      },
      {
        id: 'lower',
        clef: 'bass',
        keySignature: 'G',
        measures: [
          { id: 'l1', events: [event('l1a', 'whole', ['G2'])] },
          { id: 'l2', events: [] },
        ],
      },
    ],
    chordTrack: [
      { id: 'c1', measure: 0, quant: 0, symbol: 'G' },
      { id: 'c2', measure: 1, quant: 0, symbol: 'D7' },
    ],
  }) as Score;

export type Path = (string | number)[];

export const JUNK: unknown[] = [
  null,
  undefined,
  42,
  -1,
  0,
  1.5,
  1e9,
  'x',
  '',
  // Names every object answers to: a table lookup finds something that is not an entry.
  'constructor',
  '__proto__',
  true,
  [],
  {},
  [null],
  [{}],
];

/**
 * The same score as the editor itself saves it: stamped with the current schema version (so it
 * is not migrated on the way in) and carrying a page layout, drawn in page view.
 */
export const paged = (): Score =>
  ({
    ...sound(),
    schemaVersion: 2,
    layout: {
      pageSize: 'letter',
      margins: 'normal',
      staffSize: 60,
      systemSpacing: 'normal',
      viewMode: 'page',
    },
  }) as Score;

export const pathsOf = (value: unknown, at: Path = []): Path[] => {
  if (typeof value !== 'object' || value === null) return [at];
  const keys = Array.isArray(value) ? value.map((_, i) => i) : Object.keys(value);
  return [at, ...keys.flatMap((k) => pathsOf((value as never)[k], [...at, k]))].filter(
    (p) => p.length > 0
  );
};

export const mutate = (score: Score, path: Path, junk: unknown): unknown => {
  const copy = JSON.parse(JSON.stringify(score));
  let node = copy;
  for (const key of path.slice(0, -1)) node = node[key];
  const last = path[path.length - 1];
  if (junk === undefined) delete node[last];
  else node[last] = junk;
  return copy;
};
