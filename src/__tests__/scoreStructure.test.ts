/**
 * A score from outside the editor is refused when its SHAPE cannot be held, before it replaces
 * anything. The sweep at the end swaps every value in a sound score for junk, one at a time:
 * each mutant is either refused or can be validated and exported without anything throwing.
 */
import {
  findScoreStructureProblem,
  readExternalScore,
  readSeedScore,
} from '../utils/scoreStructure';
import { validateScore } from '../utils/validation';
import { generateABC } from '../exporters/abcExporter';
import { generateMusicXML } from '../exporters/musicXmlExporter';
import { getValidChordQuants } from '../services/chord/ChordQuants';
import { importScoreText, importScoreData } from '../importers';
import { JUNK, event, mutate, paged, pathsOf, sound } from './helpers/scoreSweep';

const withStaff = (staff: unknown) => ({ ...sound(), staves: [staff] });
const withMeasure = (measure: unknown) =>
  withStaff({ id: 's', clef: 'treble', keySignature: 'C', measures: [measure] });
const withEvent = (ev: unknown) => withMeasure({ id: 'm', events: [ev] });

describe('findScoreStructureProblem', () => {
  it('accepts a sound score', () => {
    expect(findScoreStructureProblem(sound())).toBeNull();
  });

  it('accepts what the editor has always loaded: no ids, no optional fields', () => {
    expect(
      findScoreStructureProblem({
        staves: [{ measures: [{ events: [{ duration: 'quarter', notes: [{ pitch: 'C4' }] }] }] }],
      })
    ).toBeNull();
  });

  it.each([
    [null, 'the score must be an object'],
    ['a score', 'the score must be an object'],
    [[], 'the score must be an object'],
    [{}, 'missing or empty staves'],
    [{ staves: [] }, 'missing or empty staves'],
    [{ staves: 'none' }, 'missing or empty staves'],
    [{ staves: [null] }, 'staves[0] must be an object'],
    [{ staves: [{}] }, 'staves[0].measures must be an array'],
    [{ staves: [{ measures: null }] }, 'staves[0].measures must be an array'],
    [{ staves: [{ measures: [null] }] }, 'staves[0].measures[0] must be an object'],
    [{ staves: [{ measures: [{ id: 'm' }] }] }, 'staves[0].measures[0].events must be an array'],
    [
      { staves: [{ measures: [{ id: 'm', events: null }] }] },
      'staves[0].measures[0].events must be an array',
    ],
    [{ ...sound(), bpm: 'fast' }, 'bpm must be a number'],
    [{ ...sound(), timeSignature: 4 }, 'timeSignature must be a string'],
    [
      { ...sound(), timeSignature: 'common' },
      'timeSignature must be a meter such as "4/4", or "none"',
    ],
    [{ ...sound(), timeSignature: '4' }, 'timeSignature must be a meter such as "4/4", or "none"'],
    [
      { ...sound(), timeSignature: '99999999/4' },
      'timeSignature is longer than sixty-four whole notes to the bar',
    ],
    [{ ...sound(), timeSymbol: 'cut' }, 'timeSymbol must be a boolean'],
    [{ ...sound(), keySignature: 'constructor' }, 'keySignature "constructor" is not a key'],
    [{ ...sound(), keySignature: 42 }, 'keySignature must be a string'],
    [
      { ...sound(), staves: [{ ...sound().staves[0], keySignature: 'toString' }] },
      'staves[0].keySignature "toString" is not a key',
    ],
    [
      { ...sound(), staves: [{ ...sound().staves[0], clef: 'valueOf' }] },
      'staves[0].clef "valueOf" is not a clef',
    ],
    [
      { ...sound(), chordTrack: [{ measure: 0, quant: 0, symbol: '__proto__' }] },
      'chordTrack[0].symbol is not a chord symbol',
    ],
    [{ ...sound(), layout: 'page' }, 'layout must be an object'],
    [{ ...sound(), layout: { pageSize: 'legal' } }, 'layout.pageSize must be one of letter, a4'],
    [
      { ...sound(), layout: { margins: 'none' } },
      'layout.margins must be one of narrow, normal, wide',
    ],
    [{ ...sound(), layout: { staffSize: 0 } }, 'layout.staffSize must be a number above zero'],
    [{ ...sound(), layout: { viewMode: 3 } }, 'layout.viewMode must be a string'],
    [
      // Stamped as current, so migration will not place this chord: it must say where it is.
      { ...sound(), schemaVersion: 2, chordTrack: [{ quant: 64, symbol: 'C' }] },
      'chordTrack[0].measure must be a whole number, zero or more',
    ],
    [{ ...sound(), metadata: { title: 7 } }, 'metadata.title must be a string'],
    [{ ...sound(), chordTrack: {} }, 'chordTrack must be an array'],
    [{ ...sound(), chordTrack: [null] }, 'chordTrack[0] must be an object'],
    [
      { ...sound(), chordTrack: [{ measure: 0, quant: 0, symbol: 'C', kindText: 7 }] },
      'chordTrack[0].kindText must be a string',
    ],
    [
      { ...sound(), chordTrack: [{ measure: 0, quant: 'x', symbol: 'C' }] },
      'chordTrack[0].quant must be a number, zero or more',
    ],
    [
      { ...sound(), chordTrack: [{ measure: -1, quant: 0, symbol: 'C' }] },
      'chordTrack[0].measure must be a whole number, zero or more',
    ],
    [{ ...sound(), repeatSigns: {} }, 'repeatSigns must be an array'],
    [{ ...sound(), repeatSigns: [null] }, 'repeatSigns[0] must be an object'],
    [
      { ...sound(), repeatSigns: [{ type: 'segno', measureIndex: 0 }] },
      'repeatSigns[0].type must be "start" or "end"',
    ],
    [
      { ...sound(), repeatSigns: [{ type: 'end', measureIndex: -1 }] },
      'repeatSigns[0].measureIndex must be a whole number, zero or more',
    ],
    [
      { ...sound(), repeatSigns: [{ type: 'start', measureIndex: 0, times: 3 }] },
      'repeatSigns[0].times belongs on the "end" sign',
    ],
    [
      { ...sound(), repeatSigns: [{ type: 'end', measureIndex: 0, times: 1e9 }] },
      'repeatSigns[0].times must be a whole number from 2 to 99',
    ],
    [{ ...sound(), endings: 'first' }, 'endings must be an array'],
    [{ ...sound(), endings: [1] }, 'endings[0] must be an object'],
    [
      { ...sound(), endings: [{ numbers: [], startMeasureIndex: 0, endMeasureIndex: 0 }] },
      'endings[0].numbers must be whole numbers from 1 to 99',
    ],
    [
      { ...sound(), endings: [{ numbers: Array(1), startMeasureIndex: 0, endMeasureIndex: 0 }] },
      'endings[0].numbers must be whole numbers from 1 to 99',
    ],
    [
      { ...sound(), endings: [{ numbers: [1], startMeasureIndex: 0 }] },
      'endings[0] must start and end at a measure index, zero or more',
    ],
    [
      { ...sound(), endings: [{ numbers: [1], startMeasureIndex: 2, endMeasureIndex: 1 }] },
      'endings[0] ends before it starts',
    ],
  ])('refuses %j', (score, reason) => {
    expect(findScoreStructureProblem(score)).toBe(reason);
  });

  it.each([
    [null, 'must be an object'],
    [{ id: 'e', notes: [] }, 'duration undefined is not a note value'],
    [event('e', 'banana', ['C4']), 'duration "banana" is not a note value'],
    [event('e', 'constructor', ['C4']), 'duration "constructor" is not a note value'],
    [{ id: 'e', duration: 'quarter', notes: null }, 'notes must be an array'],
    [{ id: 'e', duration: 'quarter', notes: [] }, 'has no notes and is not a rest'],
    [{ id: 'e', duration: 'quarter', notes: [null] }, 'notes[0] must be an object'],
    [
      { id: 'e', duration: 'quarter', notes: [{ id: 'n' }] },
      'notes[0].pitch must be a string such as "C4"',
    ],
    [
      { id: 'e', duration: 'quarter', notes: [{ id: 'n', pitch: 60 }] },
      'notes[0].pitch must be a string such as "C4"',
    ],
    [event('e', 'eighth', ['C4'], { tuplet: 'triplet' }), 'tuplet must be an object'],
    [
      event('e', 'eighth', ['C4'], { tuplet: { ratio: null, groupSize: 3, position: 0 } }),
      'tuplet.ratio must be two positive whole numbers',
    ],
    [
      event('e', 'eighth', ['C4'], { tuplet: { ratio: [3, 0], groupSize: 3, position: 0 } }),
      'tuplet.ratio must be two positive whole numbers',
    ],
    [
      event('e', 'eighth', ['C4'], { tuplet: { ratio: [3, 2], groupSize: 0, position: 0 } }),
      'tuplet.groupSize must be a positive whole number',
    ],
    [
      event('e', 'eighth', ['C4'], { tuplet: { ratio: [3, 2], groupSize: 3, position: 3 } }),
      'tuplet.position must be a whole number below tuplet.groupSize',
    ],
  ])('refuses the event %j', (ev, reason) => {
    expect(findScoreStructureProblem(withEvent(ev))).toBe(
      `staves[0].measures[0].events[0] ${reason}`
    );
  });

  // Everything the editor has drawn and counted so far, odd spellings included: where a meter
  // cannot be read it falls back to 4/4. `setTimeSignature` stores these as given, so a score
  // the editor saved must open again.
  it.each(['4/4', '6/8', '12/8', '5/4', 'none', '', '4/4 ', ' 4/4', '04/4', '3+2/8', '0/4', '4/3'])(
    'accepts the meter %j',
    (timeSignature) => {
      expect(findScoreStructureProblem({ ...sound(), timeSignature })).toBeNull();
    }
  );

  // A pitch that names no note is a musical problem, not a broken shape: the editor draws and
  // exports a stand-in, as it always has, and `validateScore` says so. The setters can store
  // one (`setPitch('H4')`), and a score the editor saved must open again.
  it.each(['H4', 'undefined4', 'C', 'banana', ''])('holds the pitch %j and reports it', (pitch) => {
    const score = withEvent(event('e', 'whole', [pitch]));
    expect(findScoreStructureProblem(score)).toBeNull();
    const read = readExternalScore(score);
    expect(read.ok && validateScore(read.score).errors.map((error) => error.reason)).toEqual([
      `pitch "${pitch}" is not a note such as "C4"`,
    ]);
  });

  it('accepts a layout that leaves fields out, and one that is complete', () => {
    expect(findScoreStructureProblem({ ...sound(), layout: {} })).toBeNull();
    expect(findScoreStructureProblem({ ...sound(), layout: { viewMode: 'page' } })).toBeNull();
    expect(findScoreStructureProblem(paged())).toBeNull();
  });

  it('lets a rest go without a pitch field, on the note or on the event', () => {
    expect(
      findScoreStructureProblem(
        withMeasure({
          id: 'm',
          events: [
            { id: 'a', duration: 'quarter', isRest: true, notes: [] },
            { id: 'b', duration: 'quarter', isRest: true, notes: [{ id: 'n' }] },
            { id: 'c', duration: 'quarter', notes: [{ id: 'n2', isRest: true }] },
          ],
        })
      )
    ).toBeNull();
  });
});

describe('readExternalScore', () => {
  it('returns the migrated score', () => {
    const read = readExternalScore(sound());
    expect(read.ok && read.score.schemaVersion).toBeGreaterThan(0);
  });

  it('checks what migration brings into the staves', () => {
    // A legacy top-level `measures` replaces the first staff's measures during migration.
    const read = readExternalScore({ ...sound(), measures: [{ id: 'm', events: null }] });
    expect(read).toEqual({ ok: false, error: 'staves[0].measures[0].events must be an array' });
  });

  it('leaves a layout as it came: the load completes it from the editor it is loaded into', () => {
    const read = readExternalScore({ ...sound(), layout: { viewMode: 'page' } });
    expect(read.ok && read.score.layout).toEqual({ viewMode: 'page' });
    const none = readExternalScore(sound());
    expect(none.ok && 'layout' in none.score).toBe(false);
  });

  it('completes the layout of a score an editor starts from, which has no editor to rest on', () => {
    const read = readSeedScore({ ...sound(), layout: { viewMode: 'page' } });
    expect(read.ok && read.score.layout).toEqual({
      pageSize: 'letter',
      margins: 'normal',
      staffSize: 60,
      systemSpacing: 'normal',
      viewMode: 'page',
    });
    const none = readSeedScore(sound());
    expect(none.ok && 'layout' in none.score).toBe(false);
  });

  it('checks a meter that migration lifts from the staff to the score', () => {
    const [upper, lower] = sound().staves;
    const read = readExternalScore({
      ...sound(),
      timeSignature: null,
      staves: [{ ...upper, timeSignature: 'banana' }, lower],
    });
    expect(read).toEqual({
      ok: false,
      error: 'timeSignature must be a meter such as "4/4", or "none"',
    });
  });

  it('does not throw when reading the input itself throws', () => {
    const hostile = {
      get staves(): never {
        throw new Error('no entry');
      },
    };
    expect(readExternalScore(hostile)).toEqual({
      ok: false,
      error: 'could not be read (no entry)',
    });
  });

  it('keeps musical problems out of it: an over-full bar is still a score', () => {
    const overfull = withMeasure({
      id: 'm',
      events: [event('a', 'whole', ['C4']), event('b', 'whole', ['D4'])],
    });
    const read = readExternalScore(overfull);
    expect(read.ok).toBe(true);
    expect(read.ok && validateScore(read.score).valid).toBe(false);
  });
});

describe('readSeedScore', () => {
  it('lets a seed leave out what migration supplies', () => {
    const read = readSeedScore({ title: 'Only a title' });
    expect(read.ok && read.score.staves.length).toBeGreaterThan(0);
  });

  it('refuses a seed the editor cannot hold, and never throws', () => {
    expect(readSeedScore({ staves: [{}] }).ok).toBe(false);
    expect(readSeedScore({ ...sound(), chordTrack: [null] }).ok).toBe(false);
    expect(readSeedScore(null).ok).toBe(false);
    expect(readSeedScore('a score').ok).toBe(false);
  });
});

describe('JSON import', () => {
  it.each([null, undefined, 42, {}, []])('does not throw when handed %j for text', (text) => {
    expect(importScoreText(text as never)).toMatchObject({ ok: false });
    expect(importScoreText(text as never, 'abc')).toMatchObject({ ok: false });
  });

  it.each([
    [{ staves: [{}] }, 'staves[0].measures must be an array'],
    [
      { staves: [{ id: 's', clef: 'treble', measures: [{ id: 'm', events: null }] }] },
      'staves[0].measures[0].events must be an array',
    ],
    [{ staves: [null] }, 'staves[0] must be an object'],
  ])('reports %j as a failed import', (bad, error) => {
    const text = JSON.stringify(bad);
    expect(importScoreText(text)).toEqual({ ok: false, format: 'json', error, warnings: [] });
    expect(importScoreData(Uint8Array.from(Buffer.from(text)))).toMatchObject({ ok: false, error });
  });

  it('still imports a sound score, with musical problems as warnings', () => {
    expect(importScoreText(JSON.stringify(sound()))).toMatchObject({ ok: true, warnings: [] });
    const overfull = withMeasure({
      id: 'm',
      events: [event('a', 'whole', ['C4']), event('b', 'whole', ['D4'])],
    });
    const result = importScoreText(JSON.stringify(overfull));
    expect(result.ok).toBe(true);
    expect(result.warnings).toHaveLength(1);
  });
});

describe.each([
  ['a score as a host writes it', sound],
  ['a score as the editor saves it, stamped and in page view', paged],
])('every value swapped for junk in %s', (_name, fixture) => {
  const paths = pathsOf(fixture());

  it('covers the whole score', () => {
    expect(paths.length).toBeGreaterThan(100);
  });

  it('is refused, or loads into a score that validates and exports without throwing', () => {
    let refused = 0;
    let accepted = 0;
    for (const path of paths) {
      for (const junk of JUNK) {
        const mutant = mutate(fixture(), path, junk);
        const where = `${path.join('.')} = ${JSON.stringify(junk)}`;
        let read: ReturnType<typeof readExternalScore>;
        try {
          read = readExternalScore(mutant);
        } catch (e) {
          throw new Error(`readExternalScore threw for ${where}: ${(e as Error).message}`);
        }
        if (!read.ok) {
          refused++;
          continue;
        }
        accepted++;
        try {
          validateScore(read.score);
          getValidChordQuants(read.score);
          generateABC(read.score, read.score.bpm);
          generateMusicXML(read.score);
          JSON.stringify(read.score);
        } catch (e) {
          throw new Error(`accepted but unusable: ${where}: ${(e as Error).message}`);
        }
        // The text route reaches the same verdict and never throws either.
        const viaText = importScoreText(JSON.stringify(mutant), 'json');
        if (!viaText.ok) throw new Error(`text route disagreed: ${where}: ${viaText.error}`);
      }
    }
    expect(refused).toBeGreaterThan(100);
    expect(accepted).toBeGreaterThan(100);
  });
});
