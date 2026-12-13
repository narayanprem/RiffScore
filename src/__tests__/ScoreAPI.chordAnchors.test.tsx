/**
 * Through the API: the chord symbols of a bar keep to their notes while the notes are edited, and
 * undo puts back the exact track.
 */
import { renderHook, act } from '@testing-library/react';
import { useScoreAPI } from '../hooks/api';
import { ScoreProvider } from '../context/ScoreContext';
import { ThemeProvider } from '../context/ThemeContext';
import { DEFAULT_RIFF_CONFIG } from '../types';
import type { MusicEditorAPI } from '../api.types';

const setup = () => {
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <ThemeProvider>
      <ScoreProvider>{children}</ScoreProvider>
    </ThemeProvider>
  );
  const { result } = renderHook(
    () => useScoreAPI({ instanceId: 'chord-anchors', config: DEFAULT_RIFF_CONFIG }),
    { wrapper }
  );
  return () => result.current;
};

const chords = (api: MusicEditorAPI) =>
  (api.getScore().chordTrack ?? []).map((c) => [c.measure, c.quant, c.symbol]);

const notes = (api: MusicEditorAPI) =>
  api
    .getScore()
    .staves[0].measures.map((m) => m.events.map((e) => `${e.notes[0].pitch}:${e.duration}`));

/** C5 D5 E5 F5 in quarters, with C, F, G7 and Am over them. */
const melody = (api: MusicEditorAPI) =>
  api
    .reset('grand', 2)
    .select(0, 0)
    .addNote('C5')
    .addNote('D5')
    .addNote('E5')
    .addNote('F5')
    .addChord({ measure: 0, quant: 0 }, 'C')
    .addChord({ measure: 0, quant: 16 }, 'F')
    .addChord({ measure: 0, quant: 32 }, 'G7')
    .addChord({ measure: 0, quant: 48 }, 'Am');

const ORIGINAL = [
  [0, 0, 'C'],
  [0, 16, 'F'],
  [0, 32, 'G7'],
  [0, 48, 'Am'],
];

describe('ScoreAPI chord symbols follow the notes', () => {
  it('when a note is deleted', () => {
    const api = setup();
    act(() => {
      melody(api()).select(0, 0, 0).deleteSelected();
    });
    expect(notes(api())[0]).toEqual(['D5:quarter', 'E5:quarter', 'F5:quarter']);
    expect(chords(api())).toEqual([
      [0, 0, 'F'],
      [0, 16, 'G7'],
      [0, 32, 'Am'],
    ]);

    act(() => {
      api().undo();
    });
    expect(chords(api())).toEqual(ORIGINAL);
  });

  it('when a note is made shorter', () => {
    const api = setup();
    act(() => {
      melody(api()).select(0, 0, 0).setDuration('eighth');
    });
    expect(chords(api())).toEqual([
      [0, 0, 'C'],
      [0, 8, 'F'],
      [0, 24, 'G7'],
      [0, 40, 'Am'],
    ]);
  });

  it('and stay on their beats under a longer note written over two others', () => {
    const api = setup();
    act(() => {
      melody(api()).select(0, 0, 0).addNote('G5', 'half');
    });
    expect(notes(api())[0]).toEqual(['G5:half', 'E5:quarter', 'F5:quarter']);
    expect(chords(api())).toEqual(ORIGINAL);

    act(() => {
      api().undo();
    });
    expect(notes(api())[0]).toEqual(['C5:quarter', 'D5:quarter', 'E5:quarter', 'F5:quarter']);
    expect(chords(api())).toEqual(ORIGINAL);

    act(() => {
      api().redo();
    });
    expect(notes(api())[0]).toEqual(['G5:half', 'E5:quarter', 'F5:quarter']);
    expect(chords(api())).toEqual(ORIGINAL);
  });

  it('when a shorter note takes the place of a longer one', () => {
    const api = setup();
    act(() => {
      melody(api()).select(0, 0, 0).addNote('G5', 'half').select(0, 0, 0).addNote('A5', 'eighth');
    });
    expect(notes(api())[0]).toEqual(['A5:eighth', 'E5:quarter', 'F5:quarter']);
    expect(chords(api())).toEqual([
      [0, 0, 'C'],
      [0, 8, 'G7'],
      [0, 24, 'Am'],
    ]);
  });

  it('when an inserted note pushes them along, into the next bar too', () => {
    const api = setup();
    act(() => {
      melody(api()).select(0, 0, 1).addNote('G5', 'quarter', false, { mode: 'insert' });
    });
    expect(notes(api())).toEqual([
      ['C5:quarter', 'G5:quarter', 'D5:quarter', 'E5:quarter'],
      ['F5:quarter'],
    ]);
    expect(chords(api())).toEqual([
      [0, 0, 'C'],
      [0, 32, 'F'],
      [0, 48, 'G7'],
      [1, 0, 'Am'],
    ]);

    act(() => {
      api().undo();
    });
    expect(chords(api())).toEqual(ORIGINAL);
  });
});
