/**
 * MusicXML Exporter Tests
 *
 * Tests clef export correctness, metadata export, and chord symbol export.
 */

import { generateMusicXML } from '@/exporters/musicXmlExporter';
import { Score, ScoreMetadata } from '@/types';
import {
  parseMusicXml,
  checkDurationSums,
  allDurationsIntegral,
  validateMusicXmlStructure,
} from '../fixtures/musicXmlStructure';
import { end, ending, scoreWithRepeats, start } from '../fixtures/repeats';
import { ev, repeatScores, score as scoreOf } from '../helpers/roundTripFixtures';

/**
 * Create a minimal score with the specified clef
 */
const createScoreWithClef = (clef: string): Score => ({
  title: 'Test Score',
  timeSignature: '4/4',
  keySignature: 'C',
  bpm: 120,
  staves: [
    {
      id: 'staff-1',
      clef: clef as 'treble' | 'bass' | 'alto' | 'tenor' | 'grand',
      keySignature: 'C',
      measures: [
        {
          id: 'measure-1',
          events: [
            {
              id: 'event-1',
              duration: 'quarter',
              dotted: false,
              notes: [{ id: 'note-1', pitch: 'C4' }],
            },
          ],
        },
      ],
    },
  ],
});

describe('MusicXML Clef Export', () => {
  it.each([
    ['treble', 'G', '2'],
    ['bass', 'F', '4'],
    ['alto', 'C', '3'],
    ['tenor', 'C', '4'],
  ])('exports %s clef with sign=%s, line=%s', (clef, expectedSign, expectedLine) => {
    const score = createScoreWithClef(clef);
    const xml = generateMusicXML(score);

    expect(xml).toContain(`<sign>${expectedSign}</sign>`);
    expect(xml).toContain(`<line>${expectedLine}</line>`);
  });

  it('exports valid XML structure', () => {
    const score = createScoreWithClef('treble');
    const xml = generateMusicXML(score);

    expect(xml).toContain('<?xml version="1.0"');
    expect(xml).toContain('<score-partwise');
    expect(xml).toContain('</score-partwise>');
  });

  describe('exception paths', () => {
    it('defaults unknown clef to treble (G on line 2)', () => {
      const score = createScoreWithClef('unknown' as string);
      const xml = generateMusicXML(score);

      expect(xml).toContain('<sign>G</sign>');
      expect(xml).toContain('<line>2</line>');
    });

    it('handles empty measures array', () => {
      const score: Score = {
        ...createScoreWithClef('treble'),
        staves: [
          {
            id: 'staff-1',
            clef: 'treble',
            keySignature: 'C',
            measures: [],
          },
        ],
      };
      const xml = generateMusicXML(score);

      expect(xml).toContain('<score-partwise');
      expect(xml).toContain('</score-partwise>');
    });

    it('handles missing clef property (defaults to treble)', () => {
      const score = createScoreWithClef('treble');
      // Test fallback when clef is undefined
      (score.staves[0] as { clef?: string }).clef = undefined;
      const xml = generateMusicXML(score);

      expect(xml).toContain('<sign>G</sign>');
      expect(xml).toContain('<line>2</line>');
    });

    it('skips notes with null pitch without errors', () => {
      const score: Score = {
        ...createScoreWithClef('treble'),
        staves: [
          {
            id: 'staff-1',
            clef: 'treble',
            keySignature: 'C',
            measures: [
              {
                id: 'measure-1',
                events: [
                  {
                    id: 'event-1',
                    duration: 'quarter',
                    dotted: false,
                    notes: [
                      { id: 'note-1', pitch: null },
                      { id: 'note-2', pitch: 'D4' },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      };

      // Should not throw and should export the valid note
      const xml = generateMusicXML(score);

      expect(xml).toContain('<score-partwise');
      expect(xml).toContain('<step>D</step>');
      expect(xml).toContain('<octave>4</octave>');
    });
  });
});

describe('MusicXML Key Export', () => {
  it.each([
    ['C', 'major'],
    ['Am', 'minor'],
    ['Em', 'minor'],
  ])('exports %s with an explicit <mode>%s</mode>', (keySignature, mode) => {
    const score = { ...createScoreWithClef('treble'), keySignature };
    const xml = generateMusicXML(score);

    expect(xml).toContain('<key>');
    expect(xml).toContain(`<mode>${mode}</mode>`);
  });
});

describe('MusicXML Chord Symbol Export', () => {
  /**
   * Create a score with chord symbols in the chord track
   */
  const createScoreWithChords = (
    chordTrack: Score['chordTrack'],
    events: Score['staves'][0]['measures'][0]['events'] = [
      { id: 'e1', duration: 'quarter', dotted: false, notes: [{ id: 'n1', pitch: 'C4' }] },
      { id: 'e2', duration: 'quarter', dotted: false, notes: [{ id: 'n2', pitch: 'E4' }] },
      { id: 'e3', duration: 'quarter', dotted: false, notes: [{ id: 'n3', pitch: 'G4' }] },
      { id: 'e4', duration: 'quarter', dotted: false, notes: [{ id: 'n4', pitch: 'C5' }] },
    ]
  ): Score => ({
    title: 'Test Score',
    timeSignature: '4/4',
    keySignature: 'C',
    bpm: 120,
    chordTrack,
    staves: [
      {
        id: 'staff-1',
        clef: 'treble',
        keySignature: 'C',
        measures: [{ id: 'measure-1', events }],
      },
    ],
  });

  it('exports basic major chord as harmony element', () => {
    const score = createScoreWithChords([{ id: 'chord-1', measure: 0, quant: 0, symbol: 'C' }]);
    const xml = generateMusicXML(score);

    expect(xml).toContain('<harmony>');
    expect(xml).toContain('<root-step>C</root-step>');
    expect(xml).toContain('<kind text="">major</kind>');
    expect(xml).toContain('</harmony>');
  });

  it('exports minor chord correctly', () => {
    const score = createScoreWithChords([{ id: 'chord-1', measure: 0, quant: 0, symbol: 'Am' }]);
    const xml = generateMusicXML(score);

    expect(xml).toContain('<root-step>A</root-step>');
    expect(xml).toContain('<kind text="m">minor</kind>');
  });

  it('exports dominant seventh chord correctly', () => {
    const score = createScoreWithChords([{ id: 'chord-1', measure: 0, quant: 0, symbol: 'G7' }]);
    const xml = generateMusicXML(score);

    expect(xml).toContain('<root-step>G</root-step>');
    expect(xml).toContain('<kind text="7">dominant</kind>');
  });

  it('exports major seventh chord correctly', () => {
    const score = createScoreWithChords([{ id: 'chord-1', measure: 0, quant: 0, symbol: 'Cmaj7' }]);
    const xml = generateMusicXML(score);

    expect(xml).toContain('<root-step>C</root-step>');
    expect(xml).toContain('<kind text="maj7">major-seventh</kind>');
  });

  it.each([
    ['Cmaj', 'major'],
    ['Cmaj9', 'major-ninth'],
    ['Cmaj11', 'major-11th'],
    ['Cmaj13', 'major-13th'],
    ['C9', 'dominant-ninth'],
    ['C11', 'dominant-11th'],
    ['C13', 'dominant-13th'],
    ['C6', 'major-sixth'],
    ['Cm6', 'minor-sixth'],
  ])('exports %s with kind %s', (symbol, kind) => {
    const score = createScoreWithChords([{ id: 'chord-1', measure: 0, quant: 0, symbol }]);
    const xml = generateMusicXML(score);

    expect(xml).toContain(`>${kind}</kind>`);
  });

  it('exports add/altered chord degrees instead of dropping them', () => {
    const add = generateMusicXML(
      createScoreWithChords([{ id: 'chord-1', measure: 0, quant: 0, symbol: 'Cadd9' }])
    );
    expect(add).toContain('<kind text="add9">major</kind>');
    expect(add).toContain('<degree-value>9</degree-value>');
    expect(add).toContain('<degree-alter>0</degree-alter>');
    expect(add).toContain('<degree-type>add</degree-type>');

    const altered = generateMusicXML(
      createScoreWithChords([{ id: 'chord-1', measure: 0, quant: 0, symbol: 'C7b9' }])
    );
    expect(altered).toContain('<kind text="7b9">dominant</kind>');
    expect(altered).toContain('<degree-value>9</degree-value>');
    expect(altered).toContain('<degree-alter>-1</degree-alter>');
    expect(altered).toContain('<degree-type>alter</degree-type>');
  });

  it('does not duplicate degrees already represented by the matched chord kind', () => {
    const xml = generateMusicXML(
      createScoreWithChords([{ id: 'chord-1', measure: 0, quant: 0, symbol: 'Bm7b5' }])
    );

    expect(xml).toContain('<kind text="m7b5">half-diminished</kind>');
    expect(xml).not.toContain('<degree-value>5</degree-value>');
  });

  it('preserves the dominant seventh meaning in 7sus4 chords', () => {
    const xml = generateMusicXML(
      createScoreWithChords([{ id: 'chord-1', measure: 0, quant: 0, symbol: 'C7sus4' }])
    );

    expect(xml).toContain('<kind text="7sus4">dominant</kind>');
    expect(xml).toContain('<degree-value>4</degree-value>');
    expect(xml).toContain('<degree-alter>0</degree-alter>');
    expect(xml).toContain('<degree-type>add</degree-type>');
    // The fourth stands in place of the third, not beside it
    expect(xml).toMatch(
      /<degree-value>3<\/degree-value>\s*<degree-alter>0<\/degree-alter>\s*<degree-type>subtract</
    );
  });

  it.each([
    // A score from elsewhere may spell its symbols as it likes
    ['C4', '4', 'suspended-fourth', 0],
    ['C7M', '7M', 'major-seventh', 0],
    ['Cº', 'º', 'diminished', 0],
    ['Cm/maj7', 'mmaj7', 'major-minor', 0],
    ['C7(b9)', '7(b9)', 'dominant', 1],
    ['C7(9)', '7(9)', 'dominant-ninth', 0],
    ['C69', '69', 'major-sixth', 1],
    ['Cm69', 'm69', 'minor-sixth', 1],
    ['C7(13/9)', '13', 'dominant-13th', 0],
    ['C 7(9)', '7(9)', 'dominant-ninth', 0],
  ])('reads the spelling %s, and writes it as the text', (symbol, text, kind, degrees) => {
    const xml = generateMusicXML(
      createScoreWithChords([{ id: 'chord-1', measure: 0, quant: 0, symbol }])
    );

    expect(xml).toContain(`<kind text="${text}">${kind}</kind>`);
    expect(xml.split('<degree ')).toHaveLength(degrees + 1);
    expect(xml).not.toContain('<bass>');
  });

  it('names a chord it cannot describe instead of calling it major', () => {
    const xml = generateMusicXML(
      createScoreWithChords([{ id: 'chord-1', measure: 0, quant: 0, symbol: 'Ab"<7alt>"/Eb' }])
    );

    expect(xml).toContain('<root-alter>-1</root-alter>');
    expect(xml).toContain('<kind text="&quot;&lt;7alt&gt;&quot;">other</kind>');
    expect(xml).toContain('<bass-step>E</bass-step>');
  });

  it('writes the name a file gave the chord, and hides only the degrees that name holds', () => {
    const degreeUnder = (kindText?: string, symbol = 'G7b9') => {
      const xml = generateMusicXML(
        createScoreWithChords([{ id: 'chord-1', measure: 0, quant: 0, symbol, kindText }])
      );
      return [/<kind[^>]*>/.exec(xml)?.[0], /<degree(?!-)[^>]*>/.exec(xml)?.[0]];
    };

    expect(degreeUnder()).toEqual(['<kind text="7b9">', '<degree print-object="no">']);
    expect(degreeUnder('7(b9)')).toEqual(['<kind text="7(b9)">', '<degree print-object="no">']);
    expect(degreeUnder('7b9', 'G7(b9)')[1]).toBe('<degree print-object="no">');
    expect(degreeUnder('7')).toEqual(['<kind text="7">', '<degree>']);
    expect(degreeUnder('"7" & more')).toEqual([
      '<kind text="&quot;7&quot; &amp; more">',
      '<degree>',
    ]);
  });

  it('exports a double accidental of the root', () => {
    const xml = generateMusicXML(
      createScoreWithChords([{ id: 'chord-1', measure: 0, quant: 0, symbol: 'F##m' }])
    );

    expect(xml).toContain('<root-alter>2</root-alter>');
    expect(xml).toContain('<kind text="m">minor</kind>');
  });

  it('exports minor seventh chord correctly', () => {
    const score = createScoreWithChords([{ id: 'chord-1', measure: 0, quant: 0, symbol: 'Dm7' }]);
    const xml = generateMusicXML(score);

    expect(xml).toContain('<root-step>D</root-step>');
    expect(xml).toContain('<kind text="m7">minor-seventh</kind>');
  });

  it('exports diminished chord correctly', () => {
    const score = createScoreWithChords([{ id: 'chord-1', measure: 0, quant: 0, symbol: 'Bdim' }]);
    const xml = generateMusicXML(score);

    expect(xml).toContain('<root-step>B</root-step>');
    expect(xml).toContain('<kind text="dim">diminished</kind>');
  });

  it('exports augmented chord correctly', () => {
    const score = createScoreWithChords([{ id: 'chord-1', measure: 0, quant: 0, symbol: 'Caug' }]);
    const xml = generateMusicXML(score);

    expect(xml).toContain('<root-step>C</root-step>');
    expect(xml).toContain('<kind text="aug">augmented</kind>');
  });

  it('exports half-diminished chord correctly', () => {
    const score = createScoreWithChords([{ id: 'chord-1', measure: 0, quant: 0, symbol: 'Bm7b5' }]);
    const xml = generateMusicXML(score);

    expect(xml).toContain('<root-step>B</root-step>');
    expect(xml).toContain('<kind text="m7b5">half-diminished</kind>');
  });

  it('exports suspended fourth chord correctly', () => {
    const score = createScoreWithChords([{ id: 'chord-1', measure: 0, quant: 0, symbol: 'Dsus4' }]);
    const xml = generateMusicXML(score);

    expect(xml).toContain('<root-step>D</root-step>');
    expect(xml).toContain('<kind text="sus4">suspended-fourth</kind>');
  });

  it('exports suspended second chord correctly', () => {
    const score = createScoreWithChords([{ id: 'chord-1', measure: 0, quant: 0, symbol: 'Gsus2' }]);
    const xml = generateMusicXML(score);

    expect(xml).toContain('<root-step>G</root-step>');
    expect(xml).toContain('<kind text="sus2">suspended-second</kind>');
  });

  it('exports sharp root note with root-alter', () => {
    const score = createScoreWithChords([{ id: 'chord-1', measure: 0, quant: 0, symbol: 'F#m' }]);
    const xml = generateMusicXML(score);

    expect(xml).toContain('<root-step>F</root-step>');
    expect(xml).toContain('<root-alter>1</root-alter>');
    expect(xml).toContain('<kind text="m">minor</kind>');
  });

  it('exports flat root note with root-alter', () => {
    const score = createScoreWithChords([{ id: 'chord-1', measure: 0, quant: 0, symbol: 'Bb7' }]);
    const xml = generateMusicXML(score);

    expect(xml).toContain('<root-step>B</root-step>');
    expect(xml).toContain('<root-alter>-1</root-alter>');
    expect(xml).toContain('<kind text="7">dominant</kind>');
  });

  it('exports slash chord with bass element', () => {
    const score = createScoreWithChords([{ id: 'chord-1', measure: 0, quant: 0, symbol: 'C/E' }]);
    const xml = generateMusicXML(score);

    expect(xml).toContain('<root-step>C</root-step>');
    expect(xml).toContain('<kind text="">major</kind>');
    expect(xml).toContain('<bass>');
    expect(xml).toContain('<bass-step>E</bass-step>');
    expect(xml).toContain('</bass>');
  });

  it('exports slash chord with accidental bass note', () => {
    const score = createScoreWithChords([{ id: 'chord-1', measure: 0, quant: 0, symbol: 'Am/G#' }]);
    const xml = generateMusicXML(score);

    expect(xml).toContain('<root-step>A</root-step>');
    expect(xml).toContain('<bass-step>G</bass-step>');
    expect(xml).toContain('<bass-alter>1</bass-alter>');
  });

  it('places harmony element before note at correct quant position', () => {
    // Chord at quant 16 (second quarter note)
    const score = createScoreWithChords([{ id: 'chord-1', measure: 0, quant: 16, symbol: 'G' }]);
    const xml = generateMusicXML(score);

    // Harmony should appear in the XML
    expect(xml).toContain('<harmony>');

    // Check that harmony appears before the second note
    const harmonyIndex = xml.indexOf('<harmony>');
    const secondNoteIndex = xml.indexOf('<step>E</step>'); // E4 is the second note
    expect(harmonyIndex).toBeLessThan(secondNoteIndex);
  });

  it('places harmony at a fractional tuplet anchor', () => {
    const tripletEvents: Score['staves'][0]['measures'][0]['events'] = [0, 1, 2].map((i) => ({
      id: `t${i}`,
      duration: 'eighth',
      dotted: false,
      notes: [{ id: `tn${i}`, pitch: ['C4', 'D4', 'E4'][i] }],
      tuplet: { ratio: [3, 2], groupSize: 3, position: i, baseDuration: 'eighth' },
    }));
    const score = createScoreWithChords(
      [{ id: 'chord-1', measure: 0, quant: 5.333, symbol: 'G7' }],
      [
        ...tripletEvents,
        { id: 'pad', duration: 'half', dotted: true, notes: [{ id: 'padn', pitch: 'G4' }] },
      ]
    );
    const xml = generateMusicXML(score);

    const harmonyIndex = xml.indexOf('<harmony>');
    const secondTupletNoteIndex = xml.indexOf('<step>D</step>');
    expect(harmonyIndex).toBeGreaterThan(-1);
    expect(harmonyIndex).toBeLessThan(secondTupletNoteIndex);
  });

  it('emits tuplet notation only on the primary note of a chord tuplet member', () => {
    const events: Score['staves'][0]['measures'][0]['events'] = [
      {
        id: 't0',
        duration: 'eighth',
        dotted: false,
        notes: [
          { id: 'n0a', pitch: 'C4' },
          { id: 'n0b', pitch: 'E4' },
        ],
        tuplet: { ratio: [3, 2], groupSize: 3, position: 0, baseDuration: 'eighth' },
      },
      {
        id: 't1',
        duration: 'eighth',
        dotted: false,
        notes: [{ id: 'n1', pitch: 'D4' }],
        tuplet: { ratio: [3, 2], groupSize: 3, position: 1, baseDuration: 'eighth' },
      },
      {
        id: 't2',
        duration: 'eighth',
        dotted: false,
        notes: [
          { id: 'n2a', pitch: 'E4' },
          { id: 'n2b', pitch: 'G4' },
        ],
        tuplet: { ratio: [3, 2], groupSize: 3, position: 2, baseDuration: 'eighth' },
      },
      { id: 'pad', duration: 'half', dotted: true, notes: [{ id: 'padn', pitch: 'C5' }] },
    ];
    const xml = generateMusicXML(createScoreWithChords([], events));

    expect(xml.match(/<tuplet type="start"/g)).toHaveLength(1);
    expect(xml.match(/<tuplet type="stop"/g)).toHaveLength(1);
    const chordNoteBlocks = [...xml.matchAll(/<note>([\s\S]*?)<\/note>/g)]
      .map((m) => m[1])
      .filter((block) => block.includes('<chord/>'));
    expect(chordNoteBlocks).toHaveLength(2);
    chordNoteBlocks.forEach((block) => expect(block).not.toContain('<tuplet '));
  });

  it('exports multiple chords at different positions', () => {
    const score = createScoreWithChords([
      { id: 'chord-1', measure: 0, quant: 0, symbol: 'C' },
      { id: 'chord-2', measure: 0, quant: 32, symbol: 'G' }, // Third beat
    ]);
    const xml = generateMusicXML(score);

    // Count harmony elements
    const harmonyMatches = xml.match(/<harmony>/g);
    expect(harmonyMatches).toHaveLength(2);
  });

  it('only adds harmony to the top staff in a grand-staff score', () => {
    const score: Score = {
      title: 'Test Score',
      timeSignature: '4/4',
      keySignature: 'C',
      bpm: 120,
      chordTrack: [{ id: 'chord-1', measure: 0, quant: 0, symbol: 'C' }],
      staves: [
        {
          id: 'staff-1',
          clef: 'treble',
          keySignature: 'C',
          measures: [
            {
              id: 'measure-1',
              events: [
                { id: 'e1', duration: 'whole', dotted: false, notes: [{ id: 'n1', pitch: 'C4' }] },
              ],
            },
          ],
        },
        {
          id: 'staff-2',
          clef: 'bass',
          keySignature: 'C',
          measures: [
            {
              id: 'measure-2',
              events: [
                { id: 'e2', duration: 'whole', dotted: false, notes: [{ id: 'n2', pitch: 'C3' }] },
              ],
            },
          ],
        },
      ],
    };
    const xml = generateMusicXML(score);

    // A grand staff exports as exactly ONE <part>, so there is no P2.
    expect(xml.match(/<part id="P\d+">/g)).toHaveLength(1);
    expect(xml).toContain('<part id="P1">');
    expect(xml).not.toContain('<part id="P2">');

    // Should only have one harmony element (annotating the top staff).
    const harmonyMatches = xml.match(/<harmony>/g);
    expect(harmonyMatches).toHaveLength(1);

    // Harmony must precede the <backup> that separates staff 1 from staff 2,
    // i.e. it belongs to the top staff's timeline.
    const harmonyIndex = xml.indexOf('<harmony>');
    const backupIndex = xml.indexOf('<backup>');
    expect(harmonyIndex).toBeGreaterThan(xml.indexOf('<part id="P1">'));
    expect(backupIndex).toBeGreaterThan(-1);
    expect(harmonyIndex).toBeLessThan(backupIndex);
  });

  it('handles score without chord track', () => {
    const score = createScoreWithChords(undefined);
    const xml = generateMusicXML(score);

    expect(xml).not.toContain('<harmony>');
    expect(xml).toContain('<score-partwise');
  });

  it('handles empty chord track', () => {
    const score = createScoreWithChords([]);
    const xml = generateMusicXML(score);

    expect(xml).not.toContain('<harmony>');
    expect(xml).toContain('<score-partwise');
  });

  it('omits root-alter when root has no accidental', () => {
    const score = createScoreWithChords([{ id: 'chord-1', measure: 0, quant: 0, symbol: 'C' }]);
    const xml = generateMusicXML(score);

    expect(xml).toContain('<root-step>C</root-step>');
    expect(xml).not.toContain('<root-alter>0</root-alter>');
  });

  it('exports chord at correct position across measures', () => {
    // 4/4 time = 64 quants per measure
    // Chord at quant 64 = first beat of measure 2
    const score: Score = {
      title: 'Test Score',
      timeSignature: '4/4',
      keySignature: 'C',
      bpm: 120,
      chordTrack: [
        { id: 'chord-1', measure: 0, quant: 0, symbol: 'C' },
        { id: 'chord-2', measure: 1, quant: 0, symbol: 'G' }, // First beat of measure 2
      ],
      staves: [
        {
          id: 'staff-1',
          clef: 'treble',
          keySignature: 'C',
          measures: [
            {
              id: 'measure-1',
              events: [
                { id: 'e1', duration: 'whole', dotted: false, notes: [{ id: 'n1', pitch: 'C4' }] },
              ],
            },
            {
              id: 'measure-2',
              events: [
                { id: 'e2', duration: 'whole', dotted: false, notes: [{ id: 'n2', pitch: 'G4' }] },
              ],
            },
          ],
        },
      ],
    };
    const xml = generateMusicXML(score);

    // Should have two harmony elements
    const harmonyMatches = xml.match(/<harmony>/g);
    expect(harmonyMatches).toHaveLength(2);

    // Second harmony (G) should appear in measure 2
    const measure2Index = xml.indexOf('<measure number="2">');
    const secondHarmonyIndex = xml.lastIndexOf('<harmony>');
    expect(secondHarmonyIndex).toBeGreaterThan(measure2Index);
  });
});

/**
 * Create a minimal score with metadata
 */
const createScoreWithMetadata = (metadata: ScoreMetadata): Score => ({
  title: metadata.title,
  metadata,
  timeSignature: '4/4',
  keySignature: 'C',
  bpm: 120,
  staves: [
    {
      id: 'staff-1',
      clef: 'treble',
      keySignature: 'C',
      measures: [
        {
          id: 'measure-1',
          events: [
            {
              id: 'event-1',
              duration: 'quarter',
              dotted: false,
              notes: [{ id: 'note-1', pitch: 'C4' }],
            },
          ],
        },
      ],
    },
  ],
});

describe('MusicXML Export - Metadata', () => {
  it('exports title in work-title', () => {
    const score = createScoreWithMetadata({ title: 'My Song' });
    const xml = generateMusicXML(score);
    expect(xml).toContain('<work-title>My Song</work-title>');
  });

  it('exports composer as creator', () => {
    const score = createScoreWithMetadata({
      title: 'My Song',
      composer: 'John Doe',
    });
    const xml = generateMusicXML(score);
    expect(xml).toContain('<creator type="composer">John Doe</creator>');
  });

  it('exports lyricist as creator', () => {
    const score = createScoreWithMetadata({
      title: 'My Song',
      lyricist: 'Jane Smith',
    });
    const xml = generateMusicXML(score);
    expect(xml).toContain('<creator type="lyricist">Jane Smith</creator>');
  });

  it('exports copyright in rights', () => {
    const score = createScoreWithMetadata({
      title: 'My Song',
      copyright: '© 2026 John Doe',
    });
    const xml = generateMusicXML(score);
    expect(xml).toContain('<rights>© 2026 John Doe</rights>');
  });

  it('escapes XML special characters in title', () => {
    const score = createScoreWithMetadata({
      title: 'Rock & Roll',
    });
    const xml = generateMusicXML(score);
    expect(xml).toContain('<work-title>Rock &amp; Roll</work-title>');
  });

  it('escapes XML special characters in composer', () => {
    const score = createScoreWithMetadata({
      title: 'Test',
      composer: '<Unknown>',
    });
    const xml = generateMusicXML(score);
    expect(xml).toContain('<creator type="composer">&lt;Unknown&gt;</creator>');
  });

  it('escapes all XML special characters', () => {
    const score = createScoreWithMetadata({
      title: 'Test & "Quotes" <Angles> \'Apostrophe\'',
    });
    const xml = generateMusicXML(score);
    expect(xml).toContain('&amp;');
    expect(xml).toContain('&quot;');
    expect(xml).toContain('&lt;');
    expect(xml).toContain('&gt;');
    expect(xml).toContain('&apos;');
  });

  it('includes encoding information', () => {
    const score = createScoreWithMetadata({ title: 'Test' });
    const xml = generateMusicXML(score);
    expect(xml).toContain('<software>RiffScore</software>');
    expect(xml).toContain('<encoding-date>');
  });

  it('includes encoding date in YYYY-MM-DD format', () => {
    const score = createScoreWithMetadata({ title: 'Test' });
    const xml = generateMusicXML(score);
    // Match YYYY-MM-DD pattern
    expect(xml).toMatch(/<encoding-date>\d{4}-\d{2}-\d{2}<\/encoding-date>/);
  });

  it('omits optional fields when not present', () => {
    const score = createScoreWithMetadata({ title: 'My Song' });
    const xml = generateMusicXML(score);
    expect(xml).not.toContain('type="composer"');
    expect(xml).not.toContain('type="lyricist"');
    expect(xml).not.toContain('<rights>');
  });

  it('uses legacy title when metadata is not specified', () => {
    const score = createScoreWithClef('treble');
    // Remove metadata to test fallback to legacy title
    delete (score as Partial<Score>).metadata;
    const xml = generateMusicXML(score);
    expect(xml).toContain('<work-title>Test Score</work-title>');
  });

  it('exports all metadata fields together', () => {
    const score = createScoreWithMetadata({
      title: 'Complete Song',
      composer: 'Composer Name',
      lyricist: 'Lyricist Name',
      copyright: '© 2026 Publisher',
    });
    const xml = generateMusicXML(score);

    expect(xml).toContain('<work-title>Complete Song</work-title>');
    expect(xml).toContain('<creator type="composer">Composer Name</creator>');
    expect(xml).toContain('<creator type="lyricist">Lyricist Name</creator>');
    expect(xml).toContain('<rights>© 2026 Publisher</rights>');
  });

  it('includes work element with title', () => {
    const score = createScoreWithMetadata({ title: 'Work Test' });
    const xml = generateMusicXML(score);
    expect(xml).toContain('<work>');
    expect(xml).toContain('</work>');
  });

  it('includes identification element', () => {
    const score = createScoreWithMetadata({ title: 'ID Test' });
    const xml = generateMusicXML(score);
    expect(xml).toContain('<identification>');
    expect(xml).toContain('</identification>');
  });

  it('uses MusicXML 4.0 version', () => {
    const score = createScoreWithMetadata({ title: 'Version Test' });
    const xml = generateMusicXML(score);
    expect(xml).toContain('version="4.0"');
    expect(xml).toContain('MusicXML 4.0');
  });

  it('places metadata before part-list', () => {
    const score = createScoreWithMetadata({ title: 'Order Test' });
    const xml = generateMusicXML(score);

    const workIndex = xml.indexOf('<work>');
    const identificationIndex = xml.indexOf('<identification>');
    const partListIndex = xml.indexOf('<part-list>');

    expect(workIndex).toBeLessThan(identificationIndex);
    expect(identificationIndex).toBeLessThan(partListIndex);
  });
});

/**
 * Build a grand-staff (treble + bass) score. In riffscore's model a score with
 * >= 2 staves is ALWAYS a piano grand staff (see SetGrandStaffCommand); there is
 * no concept of independent instruments. Each staff carries one quarter note per
 * measure here, padded to a full measure for the duration-sum invariant where it
 * is asserted explicitly.
 */
const createGrandStaffScore = (overrides?: Partial<Score>): Score => ({
  title: 'Grand Staff',
  timeSignature: '4/4',
  keySignature: 'C',
  bpm: 120,
  staves: [
    {
      id: 'staff-treble',
      clef: 'treble',
      keySignature: 'C',
      measures: [
        {
          id: 'm1-t',
          events: [
            { id: 'e-t1', duration: 'whole', dotted: false, notes: [{ id: 'n-t1', pitch: 'E4' }] },
          ],
        },
      ],
    },
    {
      id: 'staff-bass',
      clef: 'bass',
      keySignature: 'C',
      measures: [
        {
          id: 'm1-b',
          events: [
            { id: 'e-b1', duration: 'whole', dotted: false, notes: [{ id: 'n-b1', pitch: 'C3' }] },
          ],
        },
      ],
    },
  ],
  ...overrides,
});

describe('MusicXML Grand-Staff Export (one part, <staves>/<backup>)', () => {
  it('exports a grand staff as exactly ONE <part>', () => {
    const xml = generateMusicXML(createGrandStaffScore());
    const parsed = parseMusicXml(xml);

    expect(parsed.parts).toHaveLength(1);
    expect(parsed.parts[0].id).toBe('P1');
    // The legacy two-part output had P2; it must be gone.
    expect(xml).not.toContain('<part id="P2">');
    expect(xml.match(/<part id="P\d+">/g)).toHaveLength(1);
  });

  it('declares <staves>2</staves> in the attributes', () => {
    const xml = generateMusicXML(createGrandStaffScore());
    expect(xml).toContain('<staves>2</staves>');
  });

  it('emits both clefs with clef numbers (treble=1, bass=2)', () => {
    const xml = generateMusicXML(createGrandStaffScore());
    expect(xml).toMatch(/<clef number="1">\s*<sign>G<\/sign>\s*<line>2<\/line>\s*<\/clef>/);
    expect(xml).toMatch(/<clef number="2">\s*<sign>F<\/sign>\s*<line>4<\/line>\s*<\/clef>/);
  });

  it('tags notes with <staff>1</staff> and <staff>2</staff>', () => {
    const xml = generateMusicXML(createGrandStaffScore());
    expect(xml).toContain('<staff>1</staff>');
    expect(xml).toContain('<staff>2</staff>');

    // The treble note (E) is on staff 1; the bass note (C) is on staff 2.
    const trebleNote = xml.indexOf('<step>E</step>');
    const bassNote = xml.indexOf('<step>C</step>');
    const staff1 = xml.indexOf('<staff>1</staff>');
    const staff2 = xml.indexOf('<staff>2</staff>');
    // Staff-1 tag follows the treble note and precedes the bass note's staff-2 tag.
    expect(trebleNote).toBeLessThan(staff1);
    expect(staff1).toBeLessThan(bassNote);
    expect(bassNote).toBeLessThan(staff2);
  });

  it('emits exactly one <backup> per measure to rewind between staves', () => {
    const xml = generateMusicXML(createGrandStaffScore());
    const backups = xml.match(/<backup>/g);
    expect(backups).toHaveLength(1); // one measure -> one backup
  });

  it('backup duration equals the top staff measure duration (rewinds to bar start)', () => {
    const xml = generateMusicXML(createGrandStaffScore());
    const parsed = parseMusicXml(xml);
    const divisions = parsed.parts[0].measures[0].divisions;
    // A whole note in 4/4 at the per-score divisions = divisions * 4.
    const expectedBackup = divisions * 4;
    expect(xml).toMatch(
      new RegExp(`<backup>\\s*<duration>${expectedBackup}</duration>\\s*</backup>`)
    );
  });

  it('emits a full-measure rest for an empty grand-staff staff', () => {
    const score = createGrandStaffScore({
      staves: [
        createGrandStaffScore().staves[0],
        {
          id: 'staff-bass',
          clef: 'bass',
          keySignature: 'C',
          measures: [{ id: 'm1-b', events: [] }],
        },
      ],
    });
    const xml = generateMusicXML(score);
    const parsed = parseMusicXml(xml);
    const divisions = parsed.parts[0].measures[0].divisions;

    expect(xml).toContain('<rest measure="yes"/>');
    expect(xml).toContain('<staff>2</staff>');
    expect(xml).toMatch(
      new RegExp(`<rest measure="yes"/>\\s*<duration>${divisions * 4}</duration>`)
    );
  });

  it('marks authored whole-bar rests as measure rests so structural validation accepts them', () => {
    const score: Score = {
      title: 'Authored Rest',
      timeSignature: '4/4',
      keySignature: 'C',
      bpm: 120,
      staves: [
        {
          id: 'staff-1',
          clef: 'treble',
          keySignature: 'C',
          measures: [
            {
              id: 'm1',
              events: [
                {
                  id: 'rest-1',
                  duration: 'whole',
                  dotted: false,
                  isRest: true,
                  notes: [{ id: 'rest-note-1', pitch: null, isRest: true }],
                },
              ],
            },
          ],
        },
      ],
    };
    const xml = generateMusicXML(score);
    const issues = validateMusicXmlStructure(xml);

    expect(xml).toContain('<rest measure="yes"/>');
    expect(issues).toEqual([]);
  });

  it('the <backup> appears between the staff-1 note and the staff-2 note', () => {
    const xml = generateMusicXML(createGrandStaffScore());
    const trebleNote = xml.indexOf('<step>E</step>');
    const backup = xml.indexOf('<backup>');
    const bassNote = xml.indexOf('<step>C</step>');
    expect(trebleNote).toBeLessThan(backup);
    expect(backup).toBeLessThan(bassNote);
  });

  it('marks a braced part-group in the part-list', () => {
    const xml = generateMusicXML(createGrandStaffScore());
    expect(xml).toContain('<part-group type="start" number="1">');
    expect(xml).toContain('<group-symbol>brace</group-symbol>');
    expect(xml).toContain('<part-group type="stop" number="1"/>');

    // The group must wrap the single <score-part>.
    const groupStart = xml.indexOf('<part-group type="start"');
    const scorePart = xml.indexOf('<score-part id="P1">');
    const groupStop = xml.indexOf('<part-group type="stop"');
    expect(groupStart).toBeLessThan(scorePart);
    expect(scorePart).toBeLessThan(groupStop);
  });

  it('a single-staff score does NOT emit <staves>, <staff>, <backup>, or a part-group', () => {
    const xml = generateMusicXML(createScoreWithClef('treble'));
    expect(xml).not.toContain('<staves>');
    expect(xml).not.toContain('<staff>');
    expect(xml).not.toContain('<backup>');
    expect(xml).not.toContain('<part-group');
  });

  it('keeps per-measure duration sums correct on a full grand-staff measure', () => {
    // Each staff fills a 4/4 measure with four quarter notes.
    const quarters = (prefix: string, pitch: string) =>
      Array.from({ length: 4 }, (_, i) => ({
        id: `${prefix}-${i}`,
        duration: 'quarter',
        dotted: false,
        notes: [{ id: `${prefix}-n-${i}`, pitch }],
      }));

    const score: Score = {
      title: 'Full',
      timeSignature: '4/4',
      keySignature: 'C',
      bpm: 120,
      staves: [
        {
          id: 'staff-treble',
          clef: 'treble',
          keySignature: 'C',
          measures: [{ id: 'm1-t', events: quarters('t', 'E4') }],
        },
        {
          id: 'staff-bass',
          clef: 'bass',
          keySignature: 'C',
          measures: [{ id: 'm1-b', events: quarters('b', 'C3') }],
        },
      ],
    };

    const parsed = parseMusicXml(generateMusicXML(score));
    // checkDurationSums sums time-advancing notes; the <backup> resets the cursor
    // but the helper still expects the COMBINED note durations to be 2x a bar here
    // (both staves' notes live in one measure). We therefore assert each staff's
    // half separately via the raw count instead of the combined invariant.
    // Combined: 8 quarter notes => sum is 2 * (divisions*4).
    const divisions = parsed.parts[0].measures[0].divisions;
    const measure = parsed.parts[0].measures[0];
    const total = measure.notes.filter((n) => !n.isChord).reduce((s, n) => s + n.duration, 0);
    expect(total).toBe(2 * divisions * 4);
    expect(allDurationsIntegral(parsed)).toBe(true);
  });
});

describe('MusicXML Pickup / Anacrusis Export (implicit measure 0)', () => {
  /**
   * Build a single-staff score whose first measure is a pickup (anacrusis) of a
   * single quarter note, followed by two full 4/4 measures.
   */
  const createPickupScore = (): Score => ({
    title: 'Pickup',
    timeSignature: '4/4',
    keySignature: 'C',
    bpm: 120,
    staves: [
      {
        id: 'staff-1',
        clef: 'treble',
        keySignature: 'C',
        measures: [
          {
            id: 'm0',
            isPickup: true,
            events: [
              { id: 'p1', duration: 'quarter', dotted: false, notes: [{ id: 'pn1', pitch: 'G4' }] },
            ],
          },
          {
            id: 'm1',
            events: [
              { id: 'a1', duration: 'whole', dotted: false, notes: [{ id: 'an1', pitch: 'C4' }] },
            ],
          },
          {
            id: 'm2',
            events: [
              { id: 'b1', duration: 'whole', dotted: false, notes: [{ id: 'bn1', pitch: 'D4' }] },
            ],
          },
        ],
      },
    ],
  });

  it('numbers the pickup measure 0 with implicit="yes"', () => {
    const xml = generateMusicXML(createPickupScore());
    expect(xml).toContain('<measure number="0" implicit="yes">');
  });

  it('numbers the first full measure 1 (not 2)', () => {
    const xml = generateMusicXML(createPickupScore());
    expect(xml).toContain('<measure number="1">');
    // No implicit flag on measure 1.
    expect(xml).not.toContain('<measure number="1" implicit');
  });

  it('produces the correct measure sequence 0, 1, 2', () => {
    const parsed = parseMusicXml(generateMusicXML(createPickupScore()));
    expect(parsed.parts[0].measures.map((m) => m.number)).toEqual([0, 1, 2]);
  });

  it('emits the right total measure count', () => {
    const parsed = parseMusicXml(generateMusicXML(createPickupScore()));
    expect(parsed.parts[0].measures).toHaveLength(3);
  });

  it('places attributes (divisions/clef) on the pickup measure', () => {
    const xml = generateMusicXML(createPickupScore());
    const pickupIndex = xml.indexOf('<measure number="0" implicit="yes">');
    const attrIndex = xml.indexOf('<attributes>');
    const firstFull = xml.indexOf('<measure number="1">');
    expect(attrIndex).toBeGreaterThan(pickupIndex);
    expect(attrIndex).toBeLessThan(firstFull);
  });

  it('a score WITHOUT a pickup numbers measures from 1 and has no implicit flag', () => {
    const noPickup: Score = {
      title: 'NoPickup',
      timeSignature: '4/4',
      keySignature: 'C',
      bpm: 120,
      staves: [
        {
          id: 'staff-1',
          clef: 'treble',
          keySignature: 'C',
          measures: [
            {
              id: 'm1',
              events: [
                { id: 'e1', duration: 'whole', dotted: false, notes: [{ id: 'n1', pitch: 'C4' }] },
              ],
            },
            {
              id: 'm2',
              events: [
                { id: 'e2', duration: 'whole', dotted: false, notes: [{ id: 'n2', pitch: 'D4' }] },
              ],
            },
          ],
        },
      ],
    };
    const xml = generateMusicXML(noPickup);
    const parsed = parseMusicXml(xml);
    expect(parsed.parts[0].measures.map((m) => m.number)).toEqual([1, 2]);
    expect(xml).not.toContain('implicit="yes"');
    expect(xml).not.toContain('<measure number="0"');
  });

  it('the full measures after the pickup keep correct duration sums', () => {
    const xml = generateMusicXML(createPickupScore());
    const parsed = parseMusicXml(xml);
    const issues = checkDurationSums(parsed);
    // Only the full measures (1, 2) are checked against the time signature; the
    // implicit pickup is intentionally short and is excluded here.
    const fullMeasureIssues = issues.filter((i) => i.measureNumber !== 0);
    expect(fullMeasureIssues).toEqual([]);
  });

  it('combines a pickup with a grand staff: implicit 0 + <staves>2 + <backup>', () => {
    const score: Score = {
      title: 'Pickup Grand',
      timeSignature: '4/4',
      keySignature: 'C',
      bpm: 120,
      staves: [
        {
          id: 'staff-treble',
          clef: 'treble',
          keySignature: 'C',
          measures: [
            {
              id: 'm0-t',
              isPickup: true,
              events: [
                {
                  id: 'pt',
                  duration: 'quarter',
                  dotted: false,
                  notes: [{ id: 'ptn', pitch: 'G4' }],
                },
              ],
            },
            {
              id: 'm1-t',
              events: [
                { id: 'ft', duration: 'whole', dotted: false, notes: [{ id: 'ftn', pitch: 'C4' }] },
              ],
            },
          ],
        },
        {
          id: 'staff-bass',
          clef: 'bass',
          keySignature: 'C',
          measures: [
            {
              id: 'm0-b',
              isPickup: true,
              events: [
                {
                  id: 'pb',
                  duration: 'quarter',
                  dotted: false,
                  notes: [{ id: 'pbn', pitch: 'G2' }],
                },
              ],
            },
            {
              id: 'm1-b',
              events: [
                { id: 'fb', duration: 'whole', dotted: false, notes: [{ id: 'fbn', pitch: 'C3' }] },
              ],
            },
          ],
        },
      ],
    };
    const xml = generateMusicXML(score);
    const parsed = parseMusicXml(xml);

    expect(parsed.parts).toHaveLength(1);
    expect(xml).toContain('<measure number="0" implicit="yes">');
    expect(parsed.parts[0].measures.map((m) => m.number)).toEqual([0, 1]);
    expect(xml).toContain('<staves>2</staves>');
    // One backup per measure (pickup + full) => two backups.
    expect(xml.match(/<backup>/g)).toHaveLength(2);
  });

  it.each(['missing', 'empty'] as const)(
    'emits pickup-length measure rests for %s lower-staff pickup measures',
    (lowerPickupShape) => {
      const lowerFullMeasure = {
        id: 'm1-b',
        events: [
          {
            id: 'fb',
            duration: 'whole',
            dotted: false,
            notes: [{ id: 'fbn', pitch: 'C3' }],
          },
        ],
      };
      const lowerMeasures = [] as Score['staves'][0]['measures'];
      if (lowerPickupShape === 'empty') {
        lowerMeasures[0] = { id: 'm0-b', isPickup: true, events: [] };
      }
      lowerMeasures[1] = lowerFullMeasure;
      const score: Score = {
        title: 'Pickup Grand Empty Lower',
        timeSignature: '4/4',
        keySignature: 'C',
        bpm: 120,
        staves: [
          {
            id: 'staff-treble',
            clef: 'treble',
            keySignature: 'C',
            measures: [
              {
                id: 'm0-t',
                isPickup: true,
                events: [
                  {
                    id: 'pt',
                    duration: 'quarter',
                    dotted: false,
                    notes: [{ id: 'ptn', pitch: 'G4' }],
                  },
                ],
              },
              {
                id: 'm1-t',
                events: [
                  {
                    id: 'ft',
                    duration: 'whole',
                    dotted: false,
                    notes: [{ id: 'ftn', pitch: 'C4' }],
                  },
                ],
              },
            ],
          },
          {
            id: 'staff-bass',
            clef: 'bass',
            keySignature: 'C',
            measures: lowerMeasures,
          },
        ],
      };
      const xml = generateMusicXML(score);
      const parsed = parseMusicXml(xml);
      const pickup = parsed.parts[0].measures[0];
      const lowerRest = pickup.notes.find((note) => note.isRest && note.staff === 2);

      expect(pickup.isImplicit).toBe(true);
      expect(lowerRest).toBeDefined();
      expect(lowerRest?.restMeasure).toBe(true);
      expect(lowerRest?.duration).toBe(pickup.divisions);
      expect(pickup.backups[0]?.duration).toBe(pickup.divisions);
      expect(validateMusicXmlStructure(xml)).toEqual([]);
    }
  );
});

describe('MusicXML export of bars shorter than the meter', () => {
  const numbers = (xml: string): string[] =>
    [...xml.matchAll(/<measure ([^>]*)>/g)].map((match) => match[1]);

  /** A 3/4 score of measures given by their length in quarters; a short one is marked so. */
  const barsOf = (...lengths: number[]): Score =>
    scoreOf(
      { timeSignature: '3/4' },
      {
        clef: 'treble',
        measures: lengths.map((length) => {
          const events = Array.from({ length }, () => ev('C4:q'));
          return length < 3 ? { pickup: events } : events;
        }),
      }
    );

  it('counts a cut bar once and the last bar that gives back the pickup', () => {
    // Pickup, a bar, a bar cut after its second beat, a bar, a last bar of two beats.
    const xml = generateMusicXML({ ...barsOf(1, 3, 2, 1, 3, 2), repeatSigns: [end(2)] });
    expect(numbers(xml)).toEqual([
      'number="0" implicit="yes"',
      'number="1"',
      'number="2"',
      'number="X1" implicit="yes"',
      'number="3"',
      'number="4"',
    ]);
    expect(xml).not.toContain('<rest');
    expect(validateMusicXmlStructure(xml, [0, 2, 3, 5])).toEqual([]);
  });

  it('gives each uncounted part a number of its own, also when a bar is cut twice', () => {
    const score = {
      ...barsOf(1, 2, 3, 1, 1, 1, 2, 1),
      repeatSigns: [start(4), end(4)],
      endings: [ending([1], 6)],
    };
    expect(numbers(generateMusicXML(score))).toEqual([
      'number="0" implicit="yes"',
      'number="1"',
      'number="2"',
      'number="3"',
      'number="X1" implicit="yes"',
      'number="X2" implicit="yes"',
      'number="4"',
      'number="X3" implicit="yes"',
    ]);
  });

  it('counts short bars that together are more than one bar', () => {
    const score = { ...barsOf(3, 2, 2, 3), repeatSigns: [end(1)] };
    expect(numbers(generateMusicXML(score))).toEqual([
      'number="1"',
      'number="2"',
      'number="3"',
      'number="4"',
    ]);
  });

  it('counts short bars that nothing cuts, as where a file changes its meter', () => {
    expect(numbers(generateMusicXML(barsOf(3, 2, 1, 3)))).toEqual([
      'number="1"',
      'number="2"',
      'number="3"',
      'number="4"',
    ]);
  });

  it('writes a bar that is marked as short but full like any other', () => {
    const score = barsOf(3, 3, 3);
    const plain = generateMusicXML(score);
    score.staves[0].measures.forEach((measure) => (measure.isPickup = true));
    expect(generateMusicXML(score)).toBe(plain);
  });

  it('gives every staff the length of the longest one', () => {
    const score = scoreOf(
      { timeSignature: '3/4' },
      { clef: 'treble', measures: [[ev('C4:h.')], { pickup: [ev('D4:h')] }, { pickup: [] }] },
      { clef: 'bass', measures: [[], { pickup: [ev('D3:q')] }, { pickup: [ev('E3:q')] }] }
    );
    const xml = generateMusicXML({ ...score, repeatSigns: [end(1)] });
    expect(numbers(xml)).toEqual(['number="1"', 'number="2"', 'number="X1" implicit="yes"']);
    expect(validateMusicXmlStructure(xml, [1, 2])).toEqual([]);
  });
});

describe('MusicXML export of repeats and endings', () => {
  /** The bar lines of each measure, without the white space between the tags. */
  const barlines = (score: Score): string[] =>
    generateMusicXML(score)
      .split('</measure>')
      .slice(0, -1)
      .map((measure) =>
        (measure.match(/<barline[\s\S]*?<\/barline>/g) ?? []).join('').replace(/>\s+</g, '><')
      );

  it('opens and closes a repeated section, with a count above two', () => {
    expect(barlines(scoreWithRepeats(4, [start(0), end(1), start(2), end(3, 3)]))).toEqual([
      '<barline location="left"><bar-style>heavy-light</bar-style><repeat direction="forward"/></barline>',
      '<barline location="right"><bar-style>light-heavy</bar-style><repeat direction="backward"/></barline>',
      '<barline location="left"><bar-style>heavy-light</bar-style><repeat direction="forward"/></barline>',
      '<barline location="right"><bar-style>light-heavy</bar-style><repeat direction="backward" times="3"/></barline>',
    ]);
    expect(barlines(scoreWithRepeats(1, [end(0, 2)]))[0]).not.toContain('times');
  });

  it('opens an ending with its numbers, and turns it down only where the music goes back', () => {
    expect(
      barlines(scoreWithRepeats(5, [end(2, 4)], [ending([1, 2, 3], 1, 2), ending([4], 3)]))
    ).toEqual([
      '',
      '<barline location="left"><ending number="1, 2, 3" type="start">1.-3.</ending></barline>',
      '<barline location="right"><bar-style>light-heavy</bar-style><ending number="1, 2, 3" type="stop"/><repeat direction="backward" times="4"/></barline>',
      '<barline location="left"><ending number="4" type="start">4.</ending></barline>' +
        '<barline location="right"><ending number="4" type="discontinue"/></barline>',
      '',
    ]);
  });

  it('turns an ending down at the end of the score', () => {
    expect(barlines(scoreWithRepeats(2, [start(1)], [ending([2], 1)]))[1]).toBe(
      '<barline location="left"><bar-style>heavy-light</bar-style><ending number="2" type="start">2.</ending><repeat direction="forward"/></barline>' +
        '<barline location="right"><ending number="2" type="stop"/></barline>'
    );
  });

  it('writes no sign past the last measure, and ends every ending there', () => {
    const score = scoreWithRepeats(2, [start(2), end(7)], [ending([1], 1, 5), ending([2], 6)]);
    expect(barlines(score)).toEqual([
      '',
      '<barline location="left"><ending number="1" type="start">1.</ending></barline>' +
        '<barline location="right"><ending number="1" type="stop"/></barline>',
    ]);
  });

  it('puts bar lines first and last in their measure, once for a grand staff', () => {
    const xml = generateMusicXML(
      repeatScores['a grand staff whose endings run on into other music']
    );
    expect(xml.match(/<repeat /g)).toHaveLength(3);
    for (const measure of xml.split('</measure>').slice(0, -1)) {
      expect(measure.replace(/[\s\S]*<measure [^>]*>/, '')).not.toMatch(
        /<(?:note|attributes|direction)[\s\S]*location="left"|location="right"[\s\S]*<note/
      );
    }
    expect(validateMusicXmlStructure(xml)).toEqual([]);
  });
});
