/**
 * Through the API: a chord symbol on a beat only the lower staff starts survives export and
 * import in ABC and MusicXML, and a chord that cannot be written is reported, not dropped in
 * silence.
 */
import { renderHook, act } from '@testing-library/react';
import { useScoreAPI } from '../hooks/api';
import { ScoreProvider } from '../context/ScoreContext';
import { ThemeProvider } from '../context/ThemeContext';
import { DEFAULT_RIFF_CONFIG } from '../types';

const setup = () => {
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <ThemeProvider>
      <ScoreProvider>{children}</ScoreProvider>
    </ThemeProvider>
  );
  const { result } = renderHook(
    () => useScoreAPI({ instanceId: 'chord-export', config: DEFAULT_RIFF_CONFIG }),
    { wrapper }
  );
  return () => result.current;
};

const chords = (api: ReturnType<ReturnType<typeof setup>>) =>
  (api.getScore().chordTrack ?? []).map((c) => [c.measure, c.quant, c.symbol]);

/** A held whole note over two quarter notes, with G7 on the second quarter. */
const heldOverMoving = (api: ReturnType<ReturnType<typeof setup>>) =>
  api
    .reset('grand', 1)
    .select(0, 0)
    .addNote('C5', 'whole')
    .select(0, 1)
    .addNote('C3', 'quarter')
    .addNote('D3', 'quarter')
    .addChord({ measure: 0, quant: 16 }, 'G7');

describe('ScoreAPI chord symbols in export', () => {
  let warn: jest.SpyInstance;
  beforeEach(() => {
    warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => warn.mockRestore());

  it.each(['abc', 'musicxml'] as const)(
    'keeps a lower-staff chord through %s export and import',
    (format) => {
      const api = setup();
      let text = '';
      act(() => {
        heldOverMoving(api());
        text = api().export(format);
      });
      expect(api().result).toMatchObject({ ok: true, status: 'info', method: 'export' });
      expect(chords(api())).toEqual([[0, 16, 'G7']]);

      act(() => {
        api().reset('treble', 1).import(format, text);
      });
      expect(api().result).toMatchObject({ ok: true, status: 'info', method: 'import' });
      expect(chords(api())).toEqual([[0, 16, 'G7']]);
    }
  );

  it.each([
    ['abc', 8, 'is not on the start of a note or rest'],
    ['musicxml', 64, 'is not over a note or rest'],
  ] as const)('says so when a chord has no place in %s', (format, quant, reason) => {
    const api = setup();
    let text = '';
    act(() => {
      heldOverMoving(api());
      // Half-way through a quarter note, where nothing starts on either staff, or after the bar.
      const score = api().getScore();
      api().loadScore({
        ...score,
        chordTrack: [...(score.chordTrack ?? []), { id: 'x', measure: 0, quant, symbol: 'Am' }],
      });
      text = api().export(format);
    });

    expect(text).toContain(format === 'abc' ? '"G7"' : '<harmony>');
    expect(text).not.toContain(format === 'abc' ? '"Am"' : 'minor</kind>');
    expect(api().result).toMatchObject({
      ok: true,
      status: 'warning',
      method: 'export',
      code: 'EXPORT_WARNINGS',
      details: { format, warnings: [`Chord symbol "Am" in bar 1 ${reason} and was left out`] },
    });
  });

  it('takes a second chord inside a held note, and MusicXML brings it back', () => {
    const api = setup();
    let text = '';
    act(() => {
      heldOverMoving(api()).addChord({ measure: 0, quant: 40 }, 'C');
    });
    expect(api().result).toMatchObject({ ok: true, method: 'addChord' });

    act(() => {
      text = api().export('musicxml');
      api().reset('treble', 1).import('musicxml', text);
    });
    expect(api().result).toMatchObject({ ok: true, status: 'info', method: 'import' });
    expect(chords(api())).toEqual([
      [0, 16, 'G7'],
      [0, 40, 'C'],
    ]);
  });

  it('refuses a chord symbol it cannot hold, and leaves the chord that was there', () => {
    const api = setup();
    act(() => {
      heldOverMoving(api());
    });
    const [chord] = api().getChords();
    act(() => {
      api().updateChord(chord.id, 'G7alt');
    });
    expect(api().result).toMatchObject({
      ok: false,
      code: 'CHORD_INVALID_QUALITY',
      message: 'Unrecognized chord quality "7alt"',
    });
    expect(chords(api())).toEqual([[0, 16, 'G7']]);
  });

  it('refuses a chord where nothing sounds', () => {
    const api = setup();
    act(() => {
      heldOverMoving(api()).addChord({ measure: 0, quant: 64 }, 'C');
    });
    expect(api().result).toMatchObject({ ok: false, code: 'INVALID_POSITION' });
    expect(chords(api())).toEqual([[0, 16, 'G7']]);
  });

  it.each(['abc', 'musicxml'] as const)(
    'says so when two chords share a beat in %s: only one can be written',
    (format) => {
      const api = setup();
      act(() => {
        heldOverMoving(api());
        const score = api().getScore();
        api().loadScore({
          ...score,
          chordTrack: [
            ...(score.chordTrack ?? []),
            { id: 'x', measure: 0, quant: 16, symbol: 'Dm' },
          ],
        });
        api().export(format);
      });
      expect(api().result).toMatchObject({
        ok: true,
        code: 'EXPORT_WARNINGS',
        details: {
          warnings: [
            'Chord symbol "G7" in bar 1 shares its beat with a later chord symbol and was left out',
          ],
        },
      });
    }
  );

  it('says so when MusicXML has no way to write a symbol that ABC can carry', () => {
    const api = setup();
    let xml = '';
    let abc = '';
    act(() => {
      heldOverMoving(api());
      const score = api().getScore();
      api().loadScore({
        ...score,
        chordTrack: [{ id: 'x', measure: 0, quant: 16, symbol: 'N.C.' }],
      });
      xml = api().export('musicxml');
    });
    expect(xml).not.toContain('<harmony>');
    expect(api().result).toMatchObject({
      ok: true,
      code: 'EXPORT_WARNINGS',
      details: {
        warnings: ['Chord symbol "N.C." in bar 1 cannot be written in MusicXML and was left out'],
      },
    });

    act(() => {
      abc = api().export('abc');
    });
    expect(abc).toContain('"N.C."');
    expect(api().result).toMatchObject({ ok: true, status: 'info' });
  });

  it('exports the bars only the lower staff has, with their chords', () => {
    const api = setup();
    let xml = '';
    act(() => {
      heldOverMoving(api());
      const score = api().getScore();
      const lower = score.staves[1];
      api().loadScore({
        ...score,
        staves: [
          score.staves[0],
          {
            ...lower,
            measures: [
              ...lower.measures,
              {
                id: 'extra',
                events: [
                  {
                    id: 'e1',
                    duration: 'whole',
                    dotted: false,
                    notes: [{ id: 'n1', pitch: 'F3' }],
                  },
                ],
              },
            ],
          },
        ],
        chordTrack: [...(score.chordTrack ?? []), { id: 'x', measure: 1, quant: 0, symbol: 'F' }],
      });
      xml = api().export('musicxml');
    });
    expect(xml.split('<harmony>').length - 1).toBe(2);
    expect(xml.split('<measure ').length - 1).toBe(2);
    expect(api().result).toMatchObject({ ok: true, status: 'info' });
  });

  it('json export carries every chord and needs no warning', () => {
    const api = setup();
    let text = '';
    act(() => {
      heldOverMoving(api());
      text = api().export('json');
    });
    expect(api().result).toMatchObject({ ok: true, status: 'info' });
    expect(JSON.parse(text).chordTrack).toHaveLength(1);
  });
});
