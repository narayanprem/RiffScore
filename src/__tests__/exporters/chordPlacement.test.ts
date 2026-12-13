/**
 * A chord symbol may sit on any beat where some staff starts a note or rest. Export has to carry
 * every one of them, including those on a beat the top staff holds through, and import has to
 * bring them back to the same bar and beat.
 */
import { generateABC } from '../../exporters/abcExporter';
import { generateMusicXML } from '../../exporters/musicXmlExporter';
import { planChordExport } from '../../exporters/chordPlacement';
import { exportWarnings } from '../../exporters/exportWarnings';
import { padMeasureForExport } from '../../exporters/exportNormalize';
import { parseABC } from '../../importers/abcImporter';
import { parseMusicXML } from '../../importers/musicXmlImporter';
import { getValidChordQuants, quantizeChordAnchor } from '../../services/chord/ChordQuants';
import { validateScore } from '../../utils/validation';
import { validateMusicXmlStructure } from '../fixtures/musicXmlStructure';
import type { ChordSymbol, Measure, Score, ScoreEvent } from '../../types';

// --- Building scores from a compact spelling ---------------------------------------------------

const VALUES: Record<string, string> = {
  w: 'whole',
  h: 'half',
  q: 'quarter',
  e: 'eighth',
  s: 'sixteenth',
};

let nextId = 0;
const id = (prefix: string) => `${prefix}${nextId++}`;

/**
 * One bar from tokens: `w h q e s` are note values, a trailing `.` dots one, a trailing `r` makes
 * it a rest, and `T` is an eighth-note triplet (three notes in the time of a quarter).
 */
const bar = (spelling: string, pitch: string, isPickup = false): Measure => {
  const events: ScoreEvent[] = [];
  for (const token of spelling.split(' ').filter(Boolean)) {
    if (token === 'T') {
      const group = id('t');
      for (let position = 0; position < 3; position++) {
        const eventId = id('e');
        events.push({
          id: eventId,
          duration: 'eighth',
          dotted: false,
          notes: [{ id: `${eventId}n`, pitch }],
          tuplet: { ratio: [3, 2], groupSize: 3, position, baseDuration: 'eighth', id: group },
        });
      }
      continue;
    }
    const isRest = token.includes('r');
    const eventId = id('e');
    events.push({
      id: eventId,
      duration: VALUES[token[0]],
      dotted: token.includes('.'),
      ...(isRest ? { isRest: true } : {}),
      notes: [
        { id: `${eventId}n`, pitch: isRest ? null : pitch, ...(isRest ? { isRest: true } : {}) },
      ],
    });
  }
  return { id: id('m'), events, ...(isPickup ? { isPickup: true } : {}) };
};

const PITCHES = ['C5', 'E4', 'G3', 'C3'];
const CLEFS = ['treble', 'treble', 'bass', 'bass'] as const;
const SYMBOLS = ['C', 'Dm', 'E7', 'Fmaj7', 'G7', 'Am', 'Bb', 'Cm7', 'D', 'Em', 'F', 'G', 'A7'];

/** A score from one list of bar spellings per staff, with a chord on every beat that allows one. */
const scoreOf = (staves: string[][], options: { pickup?: boolean; meter?: string } = {}): Score => {
  const score: Score = {
    title: 'Chords',
    timeSignature: options.meter ?? '4/4',
    keySignature: 'C',
    bpm: 100,
    staves: staves.map((bars, s) => ({
      id: `staff${s}`,
      clef: CLEFS[s],
      keySignature: 'C',
      measures: bars.map((spelling, m) => bar(spelling, PITCHES[s], !!options.pickup && m === 0)),
    })),
    chordTrack: [],
  };
  let n = 0;
  const positions = getValidChordQuants(score);
  score.chordTrack = [...positions.keys()]
    .sort((a, b) => a - b)
    .flatMap((measure) =>
      [...positions.get(measure)!]
        .sort((a, b) => a - b)
        .map((quant) => ({
          id: `c${n}`,
          measure,
          quant,
          symbol: SYMBOLS[n++ % SYMBOLS.length],
        }))
    );
  return score;
};

const anchors = (chords: ChordSymbol[] | undefined) =>
  (chords ?? [])
    .map((c) => [c.measure, quantizeChordAnchor(c.quant), c.symbol] as const)
    .sort((a, b) => a[0] - b[0] || a[1] - b[1]);

const deepFreeze = <T>(value: T): T => {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    Object.values(value).forEach(deepFreeze);
  }
  return value;
};

const count = (text: string, piece: string) => text.split(piece).length - 1;

/** How many times each symbol appears, for comparing what was written with what was asked. */
const tally = (symbols: string[]) =>
  symbols.reduce<Record<string, number>>((seen, symbol) => {
    seen[symbol] = (seen[symbol] ?? 0) + 1;
    return seen;
  }, {});

/** The sounding notes of each bar of each staff: value, dot and pitch, rests left out. */
const notesByBar = (score: Score) =>
  score.staves.map((staff) =>
    staff.measures.map((measure) =>
      measure.events
        .filter((event) => !event.isRest)
        .map((event) => `${event.duration}${event.dotted ? '.' : ''} ${event.notes[0].pitch}`)
    )
  );

// --- The reported case -------------------------------------------------------------------------

describe('a chord on a beat only the lower staff starts', () => {
  // Right hand holds a whole note; left hand moves on beat 2, where G7 sits.
  const reported = (): Score => ({
    ...scoreOf([['w'], ['q q']]),
    chordTrack: [{ id: 'g7', measure: 0, quant: 16, symbol: 'G7' }],
  });

  it('is a position the editor allows', () => {
    expect(getValidChordQuants(reported()).get(0)!.has(16)).toBe(true);
  });

  it('is written in ABC, in the voice that has the beat', () => {
    const abc = generateABC(reported(), 100);
    expect(count(abc, '"G7"')).toBe(1);
    const [upper, lower] = abc.split('V:2');
    expect(upper).not.toContain('"G7"');
    // The lower voice's two quarter notes, with the symbol in front of the second.
    expect(lower).toContain('E "G7"E');
  });

  it('is written in MusicXML, on its own beat', () => {
    const xml = generateMusicXML(reported());
    expect(count(xml, '<harmony>')).toBe(1);
    // After the <backup> into the lower staff, between its first and second notes.
    const lower = xml.slice(xml.indexOf('<backup>'));
    const firstNote = lower.indexOf('<note>');
    const secondNote = lower.indexOf('<note>', firstNote + 1);
    const harmony = lower.indexOf('<harmony>');
    expect(harmony).toBeGreaterThan(firstNote);
    expect(harmony).toBeLessThan(secondNote);
  });

  it('comes back from ABC on the same bar and beat', () => {
    const result = parseABC(generateABC(reported(), 100));
    expect(result.ok && anchors(result.score.chordTrack)).toEqual([[0, 16, 'G7']]);
    expect(result.warnings).toEqual([]);
  });

  it('comes back from MusicXML on the same bar and beat', () => {
    const result = parseMusicXML(generateMusicXML(reported()));
    expect(result.ok && anchors(result.score.chordTrack)).toEqual([[0, 16, 'G7']]);
    expect(result.warnings).toEqual([]);
  });
});

// --- Placement ---------------------------------------------------------------------------------

describe('planChordExport', () => {
  const plan = (score: Score) =>
    planChordExport(score, (measure) => padMeasureForExport(measure, 64), 'nothing');

  it('keeps a chord on the top staff whenever the top staff starts on its beat', () => {
    const score = scoreOf([['h h'], ['q q q q']]);
    const p = plan(score);
    expect(p.chordAt(0, 0, 0)?.symbol).toBe('C');
    expect(p.chordAt(0, 0, 32)?.symbol).toBe('E7');
    expect(p.chordAt(1, 0, 0)).toBeUndefined();
    expect(p.chordAt(1, 0, 32)).toBeUndefined();
  });

  it('gives the others to the first staff down that has the beat', () => {
    const score = scoreOf([['w'], ['h h'], ['q q q q']]);
    const p = plan(score);
    expect(p.chordAt(1, 0, 32)?.symbol).toBe('E7');
    expect(p.chordAt(2, 0, 32)).toBeUndefined();
    expect(p.chordAt(2, 0, 16)?.symbol).toBe('Dm');
    expect(p.chordAt(2, 0, 48)?.symbol).toBe('Fmaj7');
    expect(p.unplaced).toEqual([]);
  });

  it('reports a chord no staff can carry', () => {
    const score: Score = {
      ...scoreOf([['w'], ['h h']]),
      chordTrack: [
        { id: 'a', measure: 0, quant: 8, symbol: 'Am' },
        { id: 'b', measure: 5, quant: 0, symbol: 'G' },
        { id: 'c', measure: 0, quant: 32, symbol: 'F' },
      ],
    };
    expect(plan(score).unplaced.map((c) => c.id)).toEqual(['a', 'b']);
  });
});

// --- Inside a held note ------------------------------------------------------------------------

describe('chords inside a held note', () => {
  // Both staves hold a half note from beat 3; the top one also holds beat 2.
  const score: Score = {
    ...scoreOf([
      ['h h', 'w'],
      ['q q h', 'w'],
    ]),
    chordTrack: [
      { id: 'a', measure: 0, quant: 0, symbol: 'C' },
      { id: 'b', measure: 0, quant: 16, symbol: 'Dm' },
      { id: 'c', measure: 0, quant: 32, symbol: 'G' },
      { id: 'd', measure: 0, quant: 40, symbol: 'G7' },
      { id: 'e', measure: 0, quant: 48, symbol: 'Am' },
      { id: 'f', measure: 1, quant: 24, symbol: 'F' },
    ],
  };

  it('are written in MusicXML in front of that note, at an <offset>', () => {
    const xml = generateMusicXML(score);
    expect(count(xml, '<harmony>')).toBe(6);
    const divisions = Number(/<divisions>(\d+)</.exec(xml)![1]);
    const quants = [...xml.matchAll(/<offset>(\d+)</g)].map((m) => (Number(m[1]) * 16) / divisions);
    expect(quants).toEqual([8, 16, 24]);
    expect(validateMusicXmlStructure(xml)).toEqual([]);
    expect(exportWarnings(score, 'musicxml')).toEqual([]);
  });

  it('come back from MusicXML where they were', () => {
    const result = parseMusicXML(generateMusicXML(score));
    expect(result.ok && anchors(result.score.chordTrack)).toEqual(anchors(score.chordTrack));
    expect(result.warnings).toEqual([]);
  });

  it('are left out of ABC, which has no such place, and the export says so', () => {
    const abc = generateABC(score, score.bpm);
    const written = [...abc.matchAll(/"([^"]*)"/g)].map((match) => match[1]);
    expect(written).toEqual(['C', 'G', 'Dm']);
    expect(exportWarnings(score, 'abc')).toEqual([
      'Chord symbol "G7" in bar 1 is not on the start of a note or rest and was left out',
      'Chord symbol "Am" in bar 1 is not on the start of a note or rest and was left out',
      'Chord symbol "F" in bar 2 is not on the start of a note or rest and was left out',
    ]);
  });

  it.each([
    ['on a triplet position', 21.333],
    ['off every grid', 20.123],
  ])('keep their exact place %s', (_place, quant) => {
    const triplet: Score = {
      ...scoreOf([['h h', 'T q h']]),
      chordTrack: [{ id: 'a', measure: 0, quant, symbol: 'C' }],
    };
    const result = parseMusicXML(generateMusicXML(triplet));
    expect(result.ok && anchors(result.score.chordTrack)).toEqual([[0, quant, 'C']]);
  });

  it('give way to a later one on the same beat', () => {
    const two: Score = {
      ...scoreOf([['w']]),
      chordTrack: [
        { id: 'a', measure: 0, quant: 16, symbol: 'C' },
        { id: 'b', measure: 0, quant: 16, symbol: 'F' },
      ],
    };
    expect(count(generateMusicXML(two), '<harmony>')).toBe(1);
    expect(exportWarnings(two, 'musicxml')).toEqual([
      'Chord symbol "C" in bar 1 shares its beat with a later chord symbol and was left out',
    ]);
  });

  it('are reported when they lie after the end of the bar', () => {
    const late: Score = {
      ...scoreOf([['w']]),
      chordTrack: [{ id: 'a', measure: 0, quant: 64, symbol: 'C' }],
    };
    expect(count(generateMusicXML(late), '<harmony>')).toBe(0);
    expect(exportWarnings(late, 'musicxml')).toEqual([
      'Chord symbol "C" in bar 1 is not over a note or rest and was left out',
    ]);
  });
});

// --- Round trips -------------------------------------------------------------------------------

const CASES: [string, Score][] = [
  ['one staff', scoreOf([['q q h', 'w']])],
  [
    'two staves on different grids',
    scoreOf([
      ['w', 'h h'],
      ['q q q q', 'e e q h'],
    ]),
  ],
  [
    'a held top staff over a moving bass',
    scoreOf([
      ['w', 'w', 'w'],
      ['q q q q', 'h q q', 'q. e h'],
    ]),
  ],
  [
    'three staves',
    scoreOf([
      ['w', 'h h'],
      ['h h', 'w'],
      ['q q q q', 'q q h'],
    ]),
  ],
  [
    'four staves',
    scoreOf([
      ['w', 'w'],
      ['h h', 'h. q'],
      ['q q q q', 'w'],
      ['e e e e h', 'q q q q'],
    ]),
  ],
  [
    'a triplet in the lower staff',
    scoreOf([
      ['w', 'h h'],
      ['T q h', 'q T T q'],
    ]),
  ],
  [
    'triplets against duplets',
    scoreOf([
      ['T T h', 'w'],
      ['e e e e h', 'T h.'],
    ]),
  ],
  [
    'explicit rests',
    scoreOf([
      ['w', 'hr h'],
      ['qr q qr q', 'q qr h'],
    ]),
  ],
  [
    'a bar the top staff leaves empty',
    scoreOf([
      ['', 'w'],
      ['q q h', 'h h'],
    ]),
  ],
  [
    'a pickup',
    scoreOf(
      [
        ['q', 'w', 'h h'],
        ['q', 'q q q q', 'w'],
      ],
      { pickup: true }
    ),
  ],
  [
    'a pickup on a different grid in each staff',
    scoreOf(
      [
        ['q', 'w', 'h h'],
        ['e e', 'q q q q', 'w'],
      ],
      { pickup: true }
    ),
  ],
  [
    'a pickup the lower staff leaves empty',
    scoreOf(
      [
        ['q', 'w', 'w'],
        ['', 'q q q q', 'h h'],
      ],
      { pickup: true }
    ),
  ],
  [
    'a pickup the top staff leaves empty',
    scoreOf(
      [
        ['', 'w', 'w'],
        ['q', 'q q q q', 'h h'],
      ],
      { pickup: true }
    ),
  ],
  [
    'no meter',
    scoreOf(
      [
        ['q q', 'w'],
        ['h', 'h h'],
      ],
      { meter: 'none' }
    ),
  ],
  [
    'no meter, with a bar the lower staff leaves empty',
    scoreOf(
      [
        ['q q', 'w'],
        ['', 'h h'],
      ],
      { meter: 'none' }
    ),
  ],
  [
    'three in a bar',
    scoreOf(
      [
        ['h.', 'h q'],
        ['q q q', 'q. e q'],
      ],
      { meter: '3/4' }
    ),
  ],
];

describe.each(CASES)('%s', (_name, score) => {
  const expected = anchors(score.chordTrack);

  it('is a sound score with a chord on every beat that allows one', () => {
    expect(validateScore(score).valid).toBe(true);
    expect(expected.length).toBeGreaterThan(0);
  });

  it('writes every chord exactly once in ABC', () => {
    const abc = generateABC(score, score.bpm);
    const written = [...abc.matchAll(/"([^"]*)"/g)].map((match) => match[1]);
    expect(tally(written)).toEqual(tally(expected.map(([, , symbol]) => symbol)));
  });

  it('writes every chord exactly once in MusicXML, in a document that is still well-formed', () => {
    const xml = generateMusicXML(score);
    expect(count(xml, '<harmony>')).toBe(expected.length);
    // Durations per staff, backups and full-bar rests: a harmony in a lower staff upsets none.
    expect(validateMusicXmlStructure(xml)).toEqual([]);
  });

  it('round-trips every chord through ABC', () => {
    const result = parseABC(generateABC(score, score.bpm));
    expect(result.ok && anchors(result.score.chordTrack)).toEqual(expected);
  });

  it('round-trips every chord through MusicXML', () => {
    const result = parseMusicXML(generateMusicXML(score));
    expect(result.ok && anchors(result.score.chordTrack)).toEqual(expected);
    expect(result.warnings.filter((w) => w.includes('Chord symbols'))).toEqual([]);
  });

  it.each([
    ['ABC', (s: Score) => parseABC(generateABC(s, s.bpm))],
    ['MusicXML', (s: Score) => parseMusicXML(generateMusicXML(s))],
  ] as const)('keeps every note in its own bar through %s', (_format, roundTrip) => {
    const result = roundTrip(score);
    expect(result.ok && notesByBar(result.score)).toEqual(notesByBar(score));
  });

  it('does not touch the score it exports', () => {
    const frozen = deepFreeze(JSON.parse(JSON.stringify(score)) as Score);
    const before = JSON.stringify(frozen);
    expect(() => {
      generateABC(frozen, frozen.bpm);
      generateMusicXML(frozen);
    }).not.toThrow();
    expect(JSON.stringify(frozen)).toBe(before);
  });
});

describe('an empty top staff bar', () => {
  it('carries a chord on beat 0 in front of its whole-bar rest in MusicXML', () => {
    const score: Score = {
      ...scoreOf([[''], ['']]),
      chordTrack: [{ id: 'c', measure: 0, quant: 0, symbol: 'C' }],
    };
    const xml = generateMusicXML(score);
    expect(count(xml, '<harmony>')).toBe(1);
    expect(xml.indexOf('<harmony>')).toBeLessThan(xml.indexOf('<rest'));
  });
});

describe('an empty pickup bar in one voice', () => {
  // Written as nothing, it would vanish from that voice and pull every later bar one bar early.
  const score = scoreOf(
    [
      ['q', 'w', 'w'],
      ['', 'q q q q', 'h h'],
    ],
    { pickup: true }
  );

  it('is written in ABC as rests of the pickup length, under the pickup meter', () => {
    const lower = generateABC(score, score.bpm).split('V:2')[1];
    expect(lower).toMatch(/\[M:1\/4\]z \| \[M:4\/4\]/);
  });

  it('leaves a chord of the next bar in the next bar', () => {
    const result = parseABC(generateABC(score, score.bpm));
    const second = anchors(score.chordTrack).filter(([measure]) => measure === 1);
    expect(second.length).toBe(4);
    expect(
      result.ok && anchors(result.score.chordTrack).filter(([measure]) => measure === 1)
    ).toEqual(second);
  });
});

describe('staves of different lengths', () => {
  // Not a sound score, but one that loads (with a warning), so one that can be exported.
  const score = scoreOf([['w'], ['q q q q', 'h h', 'q q h']]);
  const expected = anchors(score.chordTrack);

  it('has chords in bars only the lower staff has', () => {
    expect(expected.filter(([measure]) => measure > 0).length).toBe(5);
  });

  it('writes every bar and every chord in MusicXML', () => {
    const xml = generateMusicXML(score);
    expect(count(xml, '<measure ')).toBe(3);
    expect(count(xml, '<harmony>')).toBe(expected.length);
    expect(validateMusicXmlStructure(xml)).toEqual([]);
    const result = parseMusicXML(xml);
    expect(result.ok && anchors(result.score.chordTrack)).toEqual(expected);
    expect(result.ok && notesByBar(result.score)[1]).toEqual(notesByBar(score)[1]);
  });

  it('round-trips every chord through ABC', () => {
    const result = parseABC(generateABC(score, score.bpm));
    expect(result.ok && anchors(result.score.chordTrack)).toEqual(expected);
  });
});

describe('two chords on one beat', () => {
  const score: Score = {
    ...scoreOf([['w'], ['q q h']]),
    chordTrack: [
      { id: 'a', measure: 0, quant: 16, symbol: 'C' },
      { id: 'b', measure: 0, quant: 16, symbol: 'Am' },
    ],
  };

  it('writes the later one and names the earlier one as displaced', () => {
    const plan = planChordExport(score, (measure) => padMeasureForExport(measure, 64), 'nothing');
    expect(plan.chordAt(1, 0, 16)?.id).toBe('b');
    expect(plan.displaced.map((chord) => chord.id)).toEqual(['a']);
    expect(plan.unplaced).toEqual([]);
    expect(generateABC(score, score.bpm)).toContain('"Am"');
    expect(generateABC(score, score.bpm)).not.toContain('"C"');
  });
});

describe('one chord listed twice', () => {
  it('is written once and displaces nothing', () => {
    const chord = { id: 'a', measure: 0, quant: 16, symbol: 'Am' };
    const score: Score = { ...scoreOf([['w'], ['q q h']]), chordTrack: [chord, chord] };
    const plan = planChordExport(score, (measure) => padMeasureForExport(measure, 64), 'nothing');
    expect(plan.displaced).toEqual([]);
    expect(exportWarnings(score, 'abc')).toEqual([]);
    expect(count(generateABC(score, score.bpm), '"Am"')).toBe(1);
  });
});

describe('one chord listed before and after another on its beat', () => {
  it('is the one written, and only the other is reported', () => {
    const a = { id: 'a', measure: 0, quant: 16, symbol: 'Am' };
    const b = { id: 'b', measure: 0, quant: 16, symbol: 'C' };
    const score: Score = { ...scoreOf([['w'], ['q q h']]), chordTrack: [a, b, a] };
    const plan = planChordExport(score, (measure) => padMeasureForExport(measure, 64), 'nothing');
    expect(plan.chordAt(1, 0, 16)).toBe(a);
    expect(plan.displaced).toEqual([b]);
    expect(exportWarnings(score, 'abc')).toEqual([
      'Chord symbol "C" in bar 1 shares its beat with a later chord symbol and was left out',
    ]);
  });
});

describe('a chord symbol with a double quote in it', () => {
  const score: Score = {
    ...scoreOf([['w']]),
    chordTrack: [{ id: 'a', measure: 0, quant: 0, symbol: 'C"x' }],
  };

  it('is left out of ABC, which cannot write it, and the export says so', () => {
    const abc = generateABC(score, score.bpm);
    expect(abc).not.toContain('"');
    const result = parseABC(abc);
    expect(result.ok && notesByBar(result.score)).toEqual(notesByBar(score));
    expect(exportWarnings(score, 'abc')).toEqual([
      'Chord symbol "C"x" in bar 1 cannot be written in ABC and was left out',
    ]);
  });

  it('leaves the MusicXML document sound', () => {
    expect(validateMusicXmlStructure(generateMusicXML(score))).toEqual([]);
  });
});

describe('a meter with markup in it', () => {
  it('is escaped in MusicXML', () => {
    const xml = generateMusicXML({ ...scoreOf([['w']]), timeSignature: '4/4<x>&' });
    expect(xml).toContain('<beat-type>4&lt;x&gt;&amp;</beat-type>');
  });
});

describe('a pickup only the lower staff marks', () => {
  it('is still numbered and written as a pickup in MusicXML', () => {
    const score = scoreOf(
      [
        ['q', 'w'],
        ['q', 'w'],
      ],
      { pickup: true }
    );
    delete score.staves[0].measures[0].isPickup;
    const xml = generateMusicXML(score);
    expect(xml.match(/<measure [^>]*>/g)).toEqual([
      '<measure number="0" implicit="yes">',
      '<measure number="1">',
    ]);
  });
});

describe('an empty bar that has no fixed length', () => {
  it('lasts as long as the same bar of the longest staff, not as the first bar', () => {
    const score = scoreOf(
      [
        ['q', 'q'],
        ['q', 'h'],
        ['q', ''],
        ['q', 'e'],
      ],
      { meter: 'none' }
    );
    score.chordTrack = [];
    const voices = generateABC(score, score.bpm)
      .split(/V:\d[^\n]*\n/)
      .slice(1);
    expect(voices.map((voice) => voice.trim().split(' | ')[1])).toEqual([
      'c |]',
      'E2 |]',
      'z2 |]',
      'C,/2 |]',
    ]);
  });

  it('is written beside a tuplet the other staff leaves unfinished', () => {
    const score = scoreOf(
      [
        ['', 'w'],
        ['T', 'w'],
      ],
      { pickup: true }
    );
    score.staves[1].measures[0].events.pop();
    score.chordTrack = [{ id: 'c', measure: 1, quant: 0, symbol: 'G' }];
    const upper = generateABC(score, score.bpm).split('V:2')[0].split('V:1')[1];
    // A bar of rests, a shade off the unfinished tuplet's length, keeps bar 2 in its place.
    expect(upper).toMatch(/z[^|]* \| \[M:4\/4\]"G"c4/);
    const result = parseABC(generateABC(score, score.bpm));
    expect(result.ok && anchors(result.score.chordTrack)).toEqual([[1, 0, 'G']]);
  });
});

describe('what an export leaves out is worked out for the format it is written in', () => {
  // An empty bar of 5/4 is one whole-bar rest in MusicXML, and a whole rest then a quarter in ABC.
  const score: Score = {
    ...scoreOf([[''], ['']], { meter: '5/4' }),
    chordTrack: [{ id: 'c', measure: 0, quant: 64, symbol: 'G' }],
  };

  it('ABC has a rest on the fifth beat to carry the chord', () => {
    expect(exportWarnings(score, 'abc')).toEqual([]);
    expect(generateABC(score, score.bpm)).toContain('z4 "G"z |]');
  });

  it('MusicXML writes it inside the whole-bar rest', () => {
    expect(exportWarnings(score, 'musicxml')).toEqual([]);
    const result = parseMusicXML(generateMusicXML(score));
    expect(result.ok && anchors(result.score.chordTrack)).toEqual([[0, 64, 'G']]);
  });
});
