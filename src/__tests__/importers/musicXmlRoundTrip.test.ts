/**
 * MusicXML round trip — the exporter's dialect must import back to an equivalent score.
 *
 * The strongest oracle is the exporter itself: exporting the imported score must reproduce the
 * original MusicXML byte for byte (`export ∘ import ∘ export = export`). That covers pitch
 * spelling, accidental glyphs and display policies, written values, dots, ties, tuplets, rests,
 * bar padding, pickups, grand staves and chord anchors at once. A structural projection then pins
 * the fields the XML does not spell out the same way (clefs, pickup flags, chord anchors,
 * metadata, repeats) and guards against a vacuous string match.
 *
 * One deliberate normalization: a bar holding nothing but a whole-bar rest imports as the model's
 * empty bar (the exporter writes both as `<rest measure="yes"/>`), so the original is normalized
 * the same way before it is exported for comparison. A short bar of rest keeps one on the top
 * staff, since an empty bar has the length of the meter.
 */

import { Note } from 'tonal';
import { MELODIES } from '@/data/melodies';
import { generateMusicXML } from '@/exporters/musicXmlExporter';
import { exportBarEvents } from '@/exporters/exportNormalize';
import { getBarLengths } from '@/services/MeasureTiming';
import { parseMusicXML } from '@/importers/musicXmlImporter';
import type { Measure, Score } from '@/types';
import { ev, repeatScores, score, shortBarScores, tuplet } from '../helpers/roundTripFixtures';
import { migrateScore } from '@/types';
import { sumQuants } from '@/utils/tuplet';
import { getMeasureTiming } from '@/services/MeasureTiming';
import { quantizeChordAnchor } from '@/services/chord/ChordQuants';
import { resolveScoreMetadata } from '@/services/MetadataService';

// ---------------------------------------------------------------------------
// Normalization and projection
// ---------------------------------------------------------------------------

/**
 * What the exporter materializes: under-full bars are padded with trailing rests, and a bar
 * holding only a whole-bar rest (with no chord symbol) is the model's empty bar.
 */
const normalize = (s: Score): Score => {
  const chordBars = new Set((s.chordTrack ?? []).map((c) => c.measure));
  const bars = getBarLengths(s);
  const barEvents = exportBarEvents(s);
  const isShortRest = (i: number): boolean =>
    i > 0 &&
    bars[i].isShort &&
    s.staves.every((st) => st.measures[i].events.every((e) => e.isRest));
  return {
    ...s,
    staves: s.staves.map((st, staffIndex) => ({
      ...st,
      measures: st.measures.map((m, i): Measure => {
        const events = barEvents(m, i);
        const [only] = events;
        const wholeBarRest =
          events.length === 1 &&
          !!only.isRest &&
          !only.tuplet &&
          !chordBars.has(i) &&
          !(staffIndex === 0 && isShortRest(i)) &&
          sumQuants(events).quants === bars[i].span;
        return { ...m, events: wholeBarRest ? [] : events };
      }),
    })),
  };
};

const project = (s: Score) => ({
  title: s.title,
  metadata: resolveScoreMetadata(s),
  timeSignature: s.timeSignature,
  timeSymbol: s.timeSymbol,
  keySignature: s.keySignature,
  bpm: s.bpm,
  barLengths: getMeasureTiming(s, true).spans,
  staves: s.staves.map((st) => ({
    clef: st.clef,
    bars: st.measures.length,
    pickups: st.measures.map((m) => !!m.isPickup),
    events: st.measures.map((m) =>
      m.events.map((e) => ({
        duration: e.duration,
        dotted: e.dotted,
        rest: !!e.isRest,
        // Sounding pitches, spelled canonically ('Fx4' and 'F##4' agree), with ties and policies.
        notes: e.isRest
          ? []
          : e.notes
              .map((n) => ({
                pitch: Note.get(n.pitch!).name,
                tied: !!n.tied,
                display: n.accidentalDisplay ?? 'auto',
              }))
              .sort((a, b) => a.pitch.localeCompare(b.pitch)),
        tuplet: e.tuplet
          ? [e.tuplet.ratio[0], e.tuplet.ratio[1], e.tuplet.groupSize, e.tuplet.position]
          : null,
      }))
    ),
  })),
  chords: (s.chordTrack ?? [])
    .map((c) => ({ measure: c.measure, quant: quantizeChordAnchor(c.quant), symbol: c.symbol }))
    .sort((a, b) => a.measure - b.measure || a.quant - b.quant),
  repeatSigns: s.repeatSigns,
  endings: s.endings,
});

const roundTrip = (original: Score) => {
  const normalized = normalize(migrateScore(original));
  const xml = generateMusicXML(normalized);
  const imported = parseMusicXML(xml);
  if (!imported.ok) throw new Error(`import failed: ${imported.error}\n${xml}`);
  return {
    xml,
    normalized,
    imported: imported.score,
    warnings: imported.warnings,
    again: generateMusicXML(imported.score),
  };
};

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const fixtures: Record<string, Score> = {
  ...shortBarScores,
  ...repeatScores,
  'no tempo': {
    ...score({}, { clef: 'treble', measures: [[ev('C4:w')]] }),
    bpm: undefined,
  },
  'accidentals in G major with cancellation and octave-specific memory': score(
    { keySignature: 'G' },
    {
      clef: 'treble',
      measures: [
        [ev('F#4:q'), ev('F4:q'), ev('F5:q'), ev('F#4:q')],
        [ev('F#4:q'), ev('C#5:q'), ev('C5:q'), ev('C5:q')],
      ],
    }
  ),
  'double accidentals and enharmonic spellings': score(
    {},
    {
      clef: 'treble',
      measures: [
        [ev('Fx4:q'), ev('F##4:q'), ev('Bbb3:q'), ev('Cb4:q')],
        [ev('E#4:h'), ev('B#3:h')],
      ],
    }
  ),
  'minor keys, forced accidentals and a courtesy': score(
    { keySignature: 'Dm' },
    {
      clef: 'treble',
      measures: [
        [ev('Bb4:q'), ev('Bb4!:q'), ev('B4:q'), ev('B4:q')],
        [ev('C#5:h'), ev('Bb4?:h')],
      ],
    }
  ),
  'dotted values, sixteenths and a whole rest bar': score(
    {},
    {
      clef: 'treble',
      measures: [
        [ev('C4:q.'), ev('D4:8'), ev('E4:8.'), ev('F4:16'), ev('G4:q')],
        [
          ev('A4:16'),
          ev('B4:16'),
          ev('C5:16'),
          ev('D5:16'),
          ev('E5:32'),
          ev('F5:32'),
          ev('G5:32'),
          ev('A5:32'),
          ev('B5:64'),
          ev('C6:64'),
          ev('D6:32'),
          ev('E6:8'),
          ev('F6:8.'),
          ev('G6:q'),
        ],
        [ev({ rest: 'w' })],
        [],
        [ev('C4:h'), ev({ rest: 'q' }), ev({ rest: '8' }), ev({ rest: '16' }), ev({ rest: '16' })],
      ],
    }
  ),
  'ties within and across bars, chord ties': score(
    {},
    {
      clef: 'treble',
      measures: [
        [ev('C4-:h'), ev('C4:q'), ev(['E4-:q', 'G4-'])],
        [ev(['E4:q', 'G4']), ev('D4-:q'), ev('D4-:q'), ev('D4:q')],
      ],
    }
  ),
  'tuplets: eighth triplet, quintuplet sixteenths, triplet with a rest': score(
    {},
    {
      clef: 'treble',
      measures: [
        [
          ...tuplet([3, 2], ['C4:8', 'D4:8', 'E4:8']),
          ev('F4:q'),
          ...tuplet([5, 4], ['G4:16', 'A4:16', 'B4:16', 'C5:16', 'D5:16']),
          ev('E5:q'),
        ],
        [...tuplet([3, 2], ['C4:8', { rest: '8' }, 'E4:8']), ev('F4:q'), ev('G4:h')],
        [
          ...tuplet([3, 2], ['C4:q', 'D4:8'], 'eighth'),
          ev('E4:h'),
          ...tuplet([3, 2], ['F4:8', 'G4:8', 'A4:8']),
        ],
      ],
    }
  ),
  'chord symbols on beats and inside a tuplet': score(
    {
      chords: [
        [0, 0, 'G'],
        [0, 16, 'D7'],
        [0, 32 + 16 / 3, 'Em'],
        [1, 0, 'Cmaj7'],
        [1, 24, 'Am7'],
        [1, 32, 'F#dim'],
        [2, 0, 'Bb'],
        [2, 16, 'Gm7b5'],
        [2, 32, 'C/E'],
        [2, 48, 'Dsus4'],
        [3, 0, 'Caug7'],
        [3, 16, 'Cmmaj7'],
        [3, 32, 'C5'],
        [3, 48, 'Cadd9'],
      ],
    },
    {
      clef: 'treble',
      measures: [
        [ev('G4:q'), ev('A4:q'), ...tuplet([3, 2], ['B4:8', 'C5:8', 'D5:8']), ev('E5:q')],
        [ev('C5:q.'), ev('B4:8'), ev('A4:q'), ev({ rest: 'q' })],
        [ev('Bb4:q'), ev('G4:q'), ev('E4:q'), ev('D4:q')],
        [ev('C4:q'), ev('E4:q'), ev('G4:q'), ev('B4:q')],
      ],
    }
  ),
  'a pickup bar that is nothing but rests on every staff': score(
    { timeSignature: '4/4' },
    { clef: 'treble', measures: [{ pickup: [ev({ rest: 'q' })] }, [ev('C4:w')], [ev('D4:w')]] },
    { clef: 'bass', measures: [{ pickup: [] }, [ev('C3:w')], [ev('D3:w')]] }
  ),
  'pickup bar, 3/4, grand staff with an empty bass bar': score(
    { timeSignature: '3/4', keySignature: 'F', bpm: 96, title: 'Waltz' },
    {
      clef: 'treble',
      measures: [{ pickup: [ev('C4:q')] }, [ev('F4:h'), ev('A4:q')], [ev('Bb4:h.')], [ev('A4:h')]],
    },
    {
      clef: 'bass',
      measures: [
        { pickup: [ev({ rest: 'q' })] },
        [ev(['F3:h.', 'A3'])],
        [],
        [ev('F3:q'), ev('C3:q'), ev('F2:q')],
      ],
    }
  ),
  '6/8 with dotted rhythms and a duplet': score(
    { timeSignature: '6/8', keySignature: 'D', bpm: 100 },
    {
      clef: 'treble',
      measures: [
        [ev('D4:q'), ev('E4:8'), ev('F#4:q.')],
        [...tuplet([2, 3], ['G4:8', 'A4:8']), ev('B4:q.')],
      ],
    }
  ),
  '2/4, alto and tenor clefs': score(
    { timeSignature: '2/4' },
    { clef: 'alto', measures: [[ev('C4:q'), ev('D4:q')], [ev('E4:h')]] },
    { clef: 'tenor', measures: [[ev('A3:h')], [ev('G3:q'), ev('F3:q')]] }
  ),
  'C with a pickup bar': {
    ...score({}, { clef: 'treble', measures: [{ pickup: [ev('G4:q')] }, [ev('C5:w')]] }),
    timeSymbol: true,
  },
  'cut C': {
    ...score({ timeSignature: '2/2' }, { clef: 'treble', measures: [[ev('C4:h'), ev('D4:h')]] }),
    timeSymbol: true,
  },
  'metadata round trip': (() => {
    const s = score({ title: 'Meta' }, { clef: 'treble', measures: [[ev('C4:w')]] });
    s.metadata = {
      title: 'Meta',
      composer: 'A. Composer',
      lyricist: 'A. Lyricist',
      copyright: '© 2026 Someone',
    };
    return s;
  })(),
};

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('MusicXML round trip — synthetic fixtures', () => {
  it.each(Object.entries(fixtures))('%s', (_name, original) => {
    const { xml, normalized, imported, warnings, again } = roundTrip(original);
    expect(warnings).toEqual([]);
    expect(again).toBe(xml);
    expect(project(imported)).toEqual(project(normalized));
  });

  it.each([
    ...['C7b9', 'C7#9', 'C7b5', 'C7#11', 'C7b13', 'C7b9b13', 'C7#5#9', 'C9b5', 'C13b9', 'C6b5'],
    ...['C7sus4', 'C9sus4', 'C13sus4', 'C7b9sus4', 'Cmaj7sus4', 'Csus4add9'],
    ...['Cmaj9', 'Cmaj13', 'Cmaj7#5', 'Cmaj7#11', 'Cmaj9b5', 'Cmmaj7', 'Cmmaj9', 'Caug7'],
    ...['Cadd9', 'Cmadd9', 'C69', 'Cm69', 'C7add13', 'Cm7add11', 'Caugadd9', 'Cm11', 'Cm9b5'],
    ...['Cm#5', 'Cdim7', 'F##m7b5', 'Bb7b9/Ab', 'Ebbmaj7/Bbb'],
  ])('brings %s back as it was', (symbol) => {
    const { xml, imported, warnings, again } = roundTrip(
      score({ chords: [[0, 0, symbol]] }, { clef: 'treble', measures: [[ev('C4:w')]] })
    );
    expect(warnings).toEqual([]);
    expect(imported.chordTrack?.map((c) => c.symbol)).toEqual([symbol]);
    expect(again).toBe(xml);
  });

  const hidden = (value: number, alter: number, type: string) =>
    `<degree print-object="no"><degree-value>${value}</degree-value><degree-alter>${alter}</degree-alter><degree-type>${type}</degree-type></degree>`;

  it.each([
    // symbol, the name the file gives it, and what stands after the root
    ['Cmaj7', '7M', '<kind text="7M">major-seventh</kind>'],
    ['Cdim', 'º', '<kind text="º">diminished</kind>'],
    ['Cm7b5', 'm7(b5)', '<kind text="m7(b5)">half-diminished</kind>'],
    ['Csus4', '4', '<kind text="4">suspended-fourth</kind>'],
    ['C', 'maj', '<kind text="maj">major</kind>'],
    ['C7b9', '7(b9)', `<kind text="7(b9)">dominant</kind>${hidden(9, -1, 'alter')}`],
    [
      'C7b9',
      '7',
      `<kind text="7">dominant</kind>${hidden(9, -1, 'alter')}`.replace(/ print.*?"no"/, ''),
    ],
    [
      'C7sus4/G',
      '7(4)',
      `<kind text="7(4)">dominant</kind><bass><bass-step>G</bass-step></bass>${hidden(4, 0, 'add')}${hidden(3, 0, 'subtract')}`,
    ],
    // What the exporter writes of its own accord need not be kept
    ['C7b9', undefined, `<kind text="7b9">dominant</kind>${hidden(9, -1, 'alter')}`],
    ['C', undefined, '<kind text="">major</kind>'],
  ])('keeps the name a file gives %s: %s', (symbol, kindText, rest) => {
    const harmony = `<harmony><root><root-step>C</root-step></root>${rest}</harmony>`;
    const file = generateMusicXML(
      score({ chords: [[0, 0, 'C']] }, { clef: 'treble', measures: [[ev('C4:w')]] })
    ).replace(/<harmony>[^]*<\/harmony>/, harmony);

    const imported = parseMusicXML(file);
    if (!imported.ok) throw new Error(imported.error);
    expect(imported.warnings).toEqual([]);
    expect(imported.score.chordTrack).toEqual([
      { id: expect.any(String), measure: 0, quant: 0, symbol, ...(kindText && { kindText }) },
    ]);
    const exported = generateMusicXML(imported.score).replace(/>\s+</g, '><');
    expect(exported).toContain(harmony);
  });

  it('keeps the name of a chord it has to simplify', () => {
    const file = generateMusicXML(
      score({ chords: [[0, 0, 'C7']] }, { clef: 'treble', measures: [[ev('C4:w')]] })
    ).replace('text="7"', 'text="7alt"');

    const imported = parseMusicXML(file);
    expect(imported.warnings).toEqual(['Chord symbol "C7alt" was simplified to "C7" (bar 1)']);
    expect(imported.ok && generateMusicXML(imported.score)).toBe(file);
  });

  it('round-trips metadata fields', () => {
    const { imported } = roundTrip(fixtures['metadata round trip']);
    expect(imported.metadata).toEqual({
      title: 'Meta',
      composer: 'A. Composer',
      lyricist: 'A. Lyricist',
      copyright: '© 2026 Someone',
    });
  });

  it('brings an empty bar and a lone whole-bar rest back as empty bars', () => {
    const { imported } = roundTrip(fixtures['dotted values, sixteenths and a whole rest bar']);
    expect(imported.staves[0].measures.slice(2, 4).map((m) => m.events.length)).toEqual([0, 0]);
  });

  it('keeps a forced (redundant) accidental visible and a courtesy parenthesized', () => {
    const { imported } = roundTrip(fixtures['minor keys, forced accidentals and a courtesy']);
    const [bar1, bar2] = imported.staves[0].measures;
    expect(bar1.events[1].notes[0]).toMatchObject({ pitch: 'Bb4', accidentalDisplay: 'show' });
    expect(bar1.events[0].notes[0].accidentalDisplay).toBeUndefined();
    expect(bar2.events[1].notes[0]).toMatchObject({ pitch: 'Bb4', accidentalDisplay: 'courtesy' });
  });

  it('keeps the base value of a non-uniform tuplet from <normal-type>', () => {
    const { imported } = roundTrip(
      fixtures['tuplets: eighth triplet, quintuplet sixteenths, triplet with a rest']
    );
    const [first, second] = imported.staves[0].measures[2].events;
    expect(first.tuplet).toMatchObject({ ratio: [3, 2], baseDuration: 'eighth' });
    expect(second.tuplet).toMatchObject({ ratio: [3, 2], baseDuration: 'eighth' });
  });

  it('restores a rest-only pickup from the implicit measure marker', () => {
    const { imported } = roundTrip(
      fixtures['a pickup bar that is nothing but rests on every staff']
    );
    expect(imported.staves.map((s) => s.measures[0].isPickup)).toEqual([true, true]);
    expect(imported.staves.map((s) => s.measures[0].events.length)).toEqual([0, 0]);
  });

  it('flags the pickup on every staff of a grand staff', () => {
    const { imported } = roundTrip(fixtures['pickup bar, 3/4, grand staff with an empty bass bar']);
    expect(imported.staves.map((s) => s.measures[0].isPickup)).toEqual([true, true]);
    expect(imported.staves.map((s) => s.measures[1].isPickup)).toEqual([undefined, undefined]);
  });
});

describe('MusicXML round trip — bundled melodies', () => {
  it.each(MELODIES.map((m) => [m.title, m.score] as const))('%s', (_title, melody) => {
    const { xml, normalized, imported, warnings, again } = roundTrip(migrateScore(melody));
    expect(warnings).toEqual([]);
    expect(again).toBe(xml);
    expect(project(imported)).toEqual(project(normalized));
  });
});
