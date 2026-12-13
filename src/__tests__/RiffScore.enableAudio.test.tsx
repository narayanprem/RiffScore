/**
 * `interaction.enableAudio` on the whole page.
 *
 * Every gesture that plays a note is walked through twice: in a silent editor, where Tone.js
 * must never be loaded, and in a default one, where the same gesture must be heard. The silent
 * walk comes first, because the engine keeps Tone.js for the rest of the page once it is loaded.
 */

import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import type { MusicEditorAPI } from '@/api.types';
import { RiffScoreSession } from '@/context/RiffScoreSession';
import { getInstrumentState } from '@/engines/toneEngine';
import { RiffScore } from '@/RiffScore';
import type { DeepPartial, RiffScoreConfig } from '@/types';
import { createTestEvent, createTestScore } from './helpers/testMocks';

const mockAttack = jest.fn();
const mockTransportStart = jest.fn();
const mockTransportStop = jest.fn();
jest.mock('tone', () => ({
  start: async () => {},
  PolySynth: function () {
    return {
      toDestination() {
        return this;
      },
      volume: { value: 0 },
      triggerAttackRelease: mockAttack,
      releaseAll: () => {},
    };
  },
  Part: function () {
    return { start: () => {}, dispose: () => {} };
  },
  Transport: {
    start: mockTransportStart,
    stop: mockTransportStop,
    cancel: () => {},
    bpm: { value: 120 },
    scheduleOnce: () => {},
  },
}));

const SCORE: DeepPartial<RiffScoreConfig['score']> = {
  staves: createTestScore({
    measures: [
      {
        id: 'm1',
        events: [
          createTestEvent('e1', [{ id: 'n1', pitch: 'C4' }]),
          createTestEvent('e2', [{ id: 'n2', pitch: 'D4' }]),
        ],
      },
      { id: 'm2', events: [] },
    ],
  }).staves,
  chordTrack: [
    { id: 'c1', measure: 0, quant: 0, symbol: 'C' },
    { id: 'c2', measure: 0, quant: 16, symbol: 'G' },
  ],
};
/** Pointer position of middle C in a measure's hit area, at scale 1. */
const MIDDLE_C = { clientX: 50, clientY: 116 };
const C4_KEY = 60;

const midiInput: { name: string; onmidimessage: ((event: { data: number[] }) => void) | null } = {
  name: 'Test keyboard',
  onmidimessage: null,
};
let user: UserEvent;
const api = (id = 'editor'): MusicEditorAPI => window.riffScore.get(id)!;
const view = (id = 'editor') => {
  // eslint-disable-next-line testing-library/no-node-access -- Views of one page differ only by id.
  return within(document.querySelector<HTMLElement>(`[data-riffscore-id="${id}"]`)!);
};
const note = (id: string, viewId?: string) => view(viewId).getByTestId(`note-${id}`);
const pitchOf = (event: number) =>
  api().getScore().staves[0].measures[0].events[event].notes[0].pitch;
const viewConfig = (
  interaction?: DeepPartial<RiffScoreConfig['interaction']>
): DeepPartial<RiffScoreConfig> => ({ ui: { scale: 1 }, interaction });

const mount = async (interaction?: DeepPartial<RiffScoreConfig['interaction']>): Promise<void> => {
  render(
    <RiffScore
      id="editor"
      config={{ ...viewConfig(interaction), score: SCORE }}
      renderControls={({ play, playbackEnabled }) => (
        <button onClick={() => void play()}>{playbackEnabled ? 'Host play' : 'No playback'}</button>
      )}
    />
  );
  // The MIDI connection is made after mounting.
  await waitFor(() => expect(midiInput.onmidimessage).not.toBeNull());
};

const clickChord = async () => {
  const symbol = screen.getByLabelText(/^G major at/);
  await user.keyboard('{Control>}');
  await user.pointer({
    target: screen.getByTestId('chord-track-hit-area'),
    coords: { clientX: Number(symbol.getAttribute('x')), clientY: 0 },
    keys: '[MouseLeft]',
  });
  await user.keyboard('{/Control}');
  expect(api().getSelection().chordId).toBe('c2');
};

const pressMidiKey = async () => {
  act(() => screen.getByTestId('score-canvas-container').focus());
  act(() => midiInput.onmidimessage?.({ data: [0x90, C4_KEY, 100] }));
  // The keys of one chord are collected for a moment before they are entered.
  await waitFor(() =>
    expect(api().getScore().staves[0].measures[1].events[0]?.notes[0].pitch).toBe('C4')
  );
};

/** Each gesture checks that it did its work, so silence is never the silence of a missed click. */
const gestures: [string, () => Promise<void>][] = [
  [
    'a click on a note',
    async () => {
      await user.click(note('n1'));
      expect(api().getSelection().eventId).toBe('e1');
    },
  ],
  [
    'a click on an empty place',
    async () => {
      const bar = screen.getByTestId('measure-hit-area-0-1');
      await user.pointer([
        { target: bar, coords: MIDDLE_C },
        { target: bar, coords: MIDDLE_C, keys: '[MouseLeft]' },
      ]);
      expect(api().getScore().staves[0].measures[1].events).toHaveLength(1);
    },
  ],
  [
    'a drag',
    async () => {
      await user.pointer([
        { target: note('n2'), coords: { clientX: 0, clientY: 100 }, keys: '[MouseLeft>]' },
        { target: document.body, coords: { clientX: 0, clientY: 88 } },
        { target: document.body, keys: '[/MouseLeft]' },
      ]);
      expect(pitchOf(1)).not.toBe('D4');
    },
  ],
  [
    'an arrow key',
    async () => {
      act(() => {
        api().select(0, 0, 0, 0);
        screen.getByTestId('score-canvas-container').focus();
      });
      await user.keyboard('{ArrowRight}');
      expect(api().getSelection().eventId).toBe('e2');
    },
  ],
  [
    'an arrow key on the chord track',
    async () => {
      act(() => {
        api().selectChord('c1');
        screen.getByTestId('score-canvas-container').focus();
      });
      await user.keyboard('{ArrowRight}');
      expect(api().getSelection().chordId).toBe('c2');
    },
  ],
  [
    'an accidental button',
    async () => {
      act(() => {
        api().select(0, 0, 0, 0);
      });
      await user.click(screen.getByRole('button', { name: 'Sharp' }));
      expect(pitchOf(0)).toBe('C#4');
    },
  ],
  ['a click on a chord symbol', clickChord],
  [
    'a click on a chord symbol in page view',
    async () => {
      act(() => {
        api().setViewMode('page');
      });
      await clickChord();
    },
  ],
  ['a MIDI key', pressMidiKey],
];

const playback: [string, () => Promise<void>][] = [
  ['the play button', () => user.click(screen.getByRole('button', { name: 'Play' }))],
  [
    'a playback key',
    async () => {
      act(() => screen.getByTestId('score-canvas-container').focus());
      await user.keyboard('p');
    },
  ],
  [
    'a custom control',
    () => user.click(screen.getByRole('button', { name: /Host play|No playback/ })),
  ],
  [
    'api.play()',
    async () => {
      await act(async () => {
        await api().play();
      });
    },
  ],
];

beforeEach(() => {
  jest.clearAllMocks();
  user = userEvent.setup();
  midiInput.onmidimessage = null;
  // jsdom has no SVG transforms; without one, pointer positions are read as score positions.
  Object.defineProperty(SVGElement.prototype, 'getScreenCTM', {
    configurable: true,
    value: () => null,
  });
  Object.defineProperty(navigator, 'requestMIDIAccess', {
    configurable: true,
    value: async () => ({ inputs: new Map([['1', midiInput]]), onstatechange: null }),
  });
});
afterEach(() => {
  Reflect.deleteProperty(navigator, 'requestMIDIAccess');
  Reflect.deleteProperty(SVGElement.prototype, 'getScreenCTM');
});

describe('with enableAudio: false', () => {
  let logging: jest.SpyInstance;
  beforeEach(() => {
    logging = jest.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => {
    logging.mockRestore();
    expect(getInstrumentState()).toBe('not-loaded');
  });

  test.each([...gestures, ...playback])('%s never loads Tone.js', async (_, gesture) => {
    await mount({ enableAudio: false });
    await gesture();
  });

  test('api.play() is refused and custom controls report no playback', async () => {
    await mount({ enableAudio: false });
    const returned = await act(() => api().play());
    expect(returned).toBe(api());
    expect(api().result).toMatchObject({
      ok: false,
      status: 'error',
      method: 'play',
      code: 'AUDIO_DISABLED',
    });
    expect(api().getPlaybackState().isPlaying).toBe(false);
    expect(screen.getByRole('button', { name: 'No playback' })).toBeInTheDocument();
  });

  test('editing permissions still hold', async () => {
    await mount({ enableAudio: false, allowEventInsertion: false });
    const bar = screen.getByTestId('measure-hit-area-0-1');
    await user.pointer([
      { target: bar, coords: MIDDLE_C },
      { target: bar, coords: MIDDLE_C, keys: '[MouseLeft]' },
    ]);
    expect(api().getScore().staves[0].measures[1].events).toHaveLength(0);
    await user.click(note('n1'));
    await user.click(screen.getByRole('button', { name: 'Sharp' }));
    expect(pitchOf(0)).toBe('C#4');
  });

  test('the host still shows its own playback position', async () => {
    const config = { ...viewConfig({ enableAudio: false }), score: SCORE };
    const { rerender } = render(<RiffScore id="editor" config={config} playbackCursor={null} />);
    expect(screen.getByTestId('playback-cursor')).toHaveStyle({ opacity: 0 });
    rerender(
      <RiffScore
        id="editor"
        config={config}
        playbackCursor={{ measureIndex: 0, quant: 16, duration: 0.5, isPlaying: true }}
      />
    );
    expect(screen.getByTestId('playback-cursor')).toHaveStyle({ opacity: 1 });
  });
});

describe('by default', () => {
  test.each(gestures)('%s is heard', async (_, gesture) => {
    await mount();
    await gesture();
    await waitFor(() => expect(mockAttack).toHaveBeenCalled());
  });

  test.each(playback)('%s starts the music', async (_, gesture) => {
    await mount();
    await gesture();
    await waitFor(() => expect(mockTransportStart).toHaveBeenCalledTimes(1));
  });
});

test('a silent and a sounding view of one session each keep their own setting', async () => {
  render(
    <RiffScoreSession config={{ score: SCORE }}>
      <RiffScore id="silent" config={viewConfig({ enableAudio: false })} />
      <RiffScore id="sounding" config={viewConfig()} />
    </RiffScoreSession>
  );
  await user.click(note('n1', 'silent'));
  await user.click(view('silent').getByRole('button', { name: 'Sharp' }));
  expect(api('sounding').getScore().staves[0].measures[0].events[0].notes[0].pitch).toBe('C#4');
  await user.click(note('n2', 'sounding'));
  await waitFor(() => expect(mockAttack).toHaveBeenCalled());
  expect(mockAttack.mock.calls.map(([pitch]) => pitch)).toEqual(['D4']);
});

test('the setting can change at run time, and switching it off stops the music', async () => {
  await mount();
  await user.click(screen.getByRole('button', { name: 'Play' }));
  await waitFor(() => expect(mockTransportStart).toHaveBeenCalledTimes(1));
  expect(api().getPlaybackState().isPlaying).toBe(true);
  mockTransportStop.mockClear();

  act(() => {
    api().setInteractionConfig({ enableAudio: false });
  });
  expect(mockTransportStop).toHaveBeenCalled();
  expect(api().getPlaybackState()).toMatchObject({ isPlaying: false, measureIndex: null });
  expect(screen.getByTestId('playback-cursor')).toHaveStyle({ opacity: 0 });
  await user.click(note('n1'));
  await pressMidiKey();
  expect(mockAttack).not.toHaveBeenCalled();

  act(() => {
    api().setInteractionConfig({ enableAudio: true });
  });
  await user.click(note('n2'));
  await waitFor(() => expect(mockAttack).toHaveBeenCalledWith('D4', '8n'));
});

test('a start that is still under way does not outlive the switch', async () => {
  await mount();
  await act(async () => {
    const started = api().play();
    api().setInteractionConfig({ enableAudio: false });
    await started;
  });
  expect(mockTransportStart).not.toHaveBeenCalled();
  expect(api().getPlaybackState().isPlaying).toBe(false);
});
