/**
 * setEntry: the length, the dot and the accidental of the next entered note, set from outside the
 * editor.
 *
 * Entry runs through real pointer input on the staff, so these tests cover what a host with its own
 * toolbar sees: the ghost under the mouse, and what a click then enters.
 *
 * @see src/hooks/api/entry.ts
 */
import React from 'react';
import { act, render, screen } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import { RiffScore } from '@/RiffScore';
import type { MusicEditorAPI } from '@/api.types';
import { useScoreContext, type ScoreContextType } from '@/context/ScoreContext';
import { calculateScoreLayout } from '@/engines/layout/scoreLayout';
import type { HitZone } from '@/engines/layout/types';
import type { DeepPartial, PreviewNote, RiffScoreConfig } from '@/types';

jest.mock('@/engines/toneEngine', () => ({
  ...jest.requireActual('@/engines/toneEngine'),
  playNote: jest.fn(),
}));
jest.mock('@/hooks/audio/useMIDI', () => ({
  useMIDI: () => ({ midiStatus: { connected: false, error: null } }),
}));

const ID = 'set-entry';
/** Two bars: two quarters, then one quarter. */
const TWO_BARS = 'X:1\nM:4/4\nL:1/4\nK:C\nE G | A |]';
/** Pointer height of a pitch inside the staff. */
const POINTER_Y = 100;

let context: ScoreContextType;
const Probe = (): null => {
  context = useScoreContext();
  return null;
};

const api = (): MusicEditorAPI => window.riffScore.get(ID)!;
const ghost = (): PreviewNote | null => context.state.previewNote;
const bars = () =>
  api()
    .getScore()
    .staves[0].measures.map((measure) =>
      measure.events.map((event) => `${event.duration}${event.dotted ? '.' : ''}`)
    );

const pitches = () =>
  api()
    .getScore()
    .staves[0].measures[1].events.map((event) => event.notes[0].pitch);

const mount = (abc = TWO_BARS, config: DeepPartial<RiffScoreConfig> = {}): UserEvent => {
  render(
    <RiffScore
      id={ID}
      config={{ ...config, ui: { scale: 1, showToolbar: false, ...config.ui }, score: { abc } }}
      renderControls={() => <Probe />}
    />
  );
  return userEvent.setup();
};

/** Rests the mouse over the middle of one hit zone of a bar. */
const hover = async (
  user: UserEvent,
  bar: number,
  type: HitZone['type'],
  index: number,
  staff = 0
): Promise<void> => {
  const layout = calculateScoreLayout(api().getScore());
  const { hitZones } = layout.staves[staff].measures[bar].legacyLayout!;
  const zone = hitZones.find((candidate) => candidate.type === type && candidate.index === index)!;
  await user.pointer({
    target: screen.getByTestId(`measure-hit-area-${staff}-${bar}`),
    coords: {
      clientX: (zone.startX + Math.min(zone.endX, zone.startX + 20)) / 2,
      clientY: POINTER_Y,
    },
  });
};

/** Clicks where the mouse rests, without moving it. */
const clickHere = (user: UserEvent): Promise<unknown> => user.pointer('[MouseLeft]');

const setEntry = (entry: Parameters<MusicEditorAPI['setEntry']>[0]): void => {
  act(() => {
    api().setEntry(entry);
  });
};

beforeEach(() => {
  Element.prototype.scrollTo = jest.fn();
});
afterEach(() => jest.restoreAllMocks());

describe('setEntry and the next clicked note', () => {
  test.each([
    ['a half note', { duration: 'half' }, 'half'],
    ['a dotted half note', { duration: 'half', dotted: true }, 'half.'],
    ['shorthand, stored under the canonical name', { duration: '8n' }, 'eighth'],
    ['only the dot, at the length it had', { dotted: true }, 'quarter.'],
    ['nothing named, nothing changed', {}, 'quarter'],
  ])('enters %s', async (_name, entry, expected) => {
    const user = mount();
    setEntry(entry);
    await hover(user, 1, 'APPEND', 1);
    await clickHere(user);
    expect(bars()).toEqual([
      ['quarter', 'quarter'],
      ['quarter', expected],
    ]);
  });

  test('a ghost under a resting mouse takes the length and the dot, and a click enters it', async () => {
    const user = mount();
    await hover(user, 1, 'APPEND', 1);
    expect(ghost()).toMatchObject({ duration: 'quarter', dotted: false });
    setEntry({ duration: 'half', dotted: true });
    expect(screen.getByTestId('ghost-preview')).toBeInTheDocument();
    expect(ghost()).toMatchObject({ measureIndex: 1, duration: 'half', dotted: true });
    await clickHere(user);
    expect(bars()[1]).toEqual(['quarter', 'half.']);
  });

  test('keeps the field that is left out', async () => {
    const user = mount();
    setEntry({ duration: 'eighth', dotted: true });
    setEntry({ duration: 'sixteenth' });
    await hover(user, 1, 'APPEND', 1);
    await clickHere(user);
    setEntry({ dotted: false });
    await hover(user, 1, 'APPEND', 2);
    await clickHere(user);
    expect(bars()[1]).toEqual(['quarter', 'sixteenth.', 'sixteenth']);
  });

  test('reports what is set now and returns the api', () => {
    mount();
    act(() => {
      expect(api().setEntry({ duration: 'h' })).toBe(api());
      expect(api().result).toMatchObject({
        ok: true,
        method: 'setEntry',
        details: { duration: 'half', dotted: false },
      });
    });
  });

  test('calls of one turn build on each other', async () => {
    const user = mount();
    act(() => {
      api().setEntry({ duration: 'half' }).setEntry({ dotted: true });
      expect(api().result.details).toEqual({ duration: 'half', dotted: true, accidental: null });
    });
    await hover(user, 1, 'APPEND', 1);
    await clickHere(user);
    expect(bars()[1]).toEqual(['quarter', 'half.']);
  });

  test('move() in the same turn already steps with the new length', () => {
    // One sixty-fourth is free at the end of the bar: only that length has a cursor there.
    mount('X:1\nM:4/4\nL:1/64\nK:C\nE32 E16 E8 E4 E2 E | G64 |]');
    act(() => {
      api().select(0, 0, 5).move('right');
      expect(api().getSelection().measureIndex).toBe(1);
      api().select(0, 0, 5).setEntry({ duration: 'sixtyfourth' }).move('right');
      expect(api().getSelection()).toMatchObject({ measureIndex: 0, eventId: null });
    });
  });

  test('works without the toolbar and with duration changes turned off', async () => {
    const user = mount(TWO_BARS, { interaction: { allowDurationChanges: false } });
    setEntry({ duration: 'half' });
    await hover(user, 0, 'APPEND', 2);
    await clickHere(user);
    expect(bars()[0]).toEqual(['quarter', 'quarter', 'half']);
  });

  test('the toolbar shows the new length', () => {
    mount(TWO_BARS, { ui: { showToolbar: true } });
    setEntry({ duration: 'half' });
    const active = 'riff-ToolbarButton--active';
    expect(screen.getByRole('button', { name: 'Half' })).toHaveClass(active);
    expect(screen.getByRole('button', { name: 'Quarter' })).not.toHaveClass(active);
  });
});

describe('setEntry and the accidental of the next clicked note', () => {
  /** The same two bars in G major; the pointer is at the height of an F. */
  const IN_G = TWO_BARS.replace('K:C', 'K:G');

  /** Enters a note at the end of the second bar, which holds `count` events. */
  const enter = async (user: UserEvent, count: number): Promise<void> => {
    await hover(user, 1, 'APPEND', count);
    await clickHere(user);
  };

  test.each([
    ['a sharp', TWO_BARS, 'sharp', 'F#4'],
    ['a flat', TWO_BARS, 'flat', 'Fb4'],
    ['a natural against the key', IN_G, 'natural', 'F4'],
    ['none, so the key decides', IN_G, null, 'F#4'],
  ] as const)('enters %s', async (_name, abc, accidental, expected) => {
    const user = mount(abc);
    setEntry({ accidental });
    await enter(user, 1);
    expect(pitches()).toEqual([expect.any(String), expected]);
  });

  test('a ghost under a resting mouse takes it, and gives it back to the key', async () => {
    const user = mount(IN_G);
    await hover(user, 1, 'APPEND', 1);
    const seen = (['flat', 'natural', 'sharp', null] as const).map((accidental) => {
      setEntry({ accidental });
      return ghost()?.pitch;
    });
    expect(seen).toEqual(['Fb4', 'F4', 'F#4', 'F#4']);
    setEntry({ accidental: 'natural' });
    setEntry({ duration: 'half' });
    expect(ghost()).toMatchObject({ pitch: 'F4', duration: 'half' });
    await clickHere(user);
    expect(pitches()[1]).toBe('F4');
  });

  test('stays for the notes after it', async () => {
    const user = mount();
    setEntry({ accidental: 'sharp' });
    await enter(user, 1);
    await enter(user, 2);
    expect(pitches()).toEqual(['A4', 'F#4', 'F#4']);
  });

  test('null gives a ghost back to the key of its own staff, also one set in the same turn', async () => {
    const user = mount('X:1\nM:4/4\nL:1/4\nV:1\nV:2\nK:C\nV:1\nE G |]\nV:2\nE G |]');
    act(() => {
      const score = api().getScore();
      const [top, lower] = score.staves;
      api().loadScore({ ...score, staves: [top, { ...lower, keySignature: 'D' }] });
    });
    await hover(user, 0, 'APPEND', 2, 1);
    setEntry({ accidental: 'natural' });
    expect(ghost()).toMatchObject({ staffIndex: 1, pitch: 'F4' });
    setEntry({ accidental: null });
    expect(ghost()?.pitch).toBe('F#4');

    await hover(user, 0, 'APPEND', 2);
    expect(ghost()).toMatchObject({ staffIndex: 0, pitch: 'F4' });
    act(() => {
      api().setKeySignature('G').setEntry({ accidental: null });
    });
    expect(ghost()?.pitch).toBe('F#4');
  });

  test('drops the accidental that the last selected note left behind', async () => {
    const user = mount('X:1\nM:4/4\nL:1/4\nK:C\n^E G | A |]');
    act(() => {
      api().select(0, 0, 0);
    });
    act(() => {
      api().deselectAll();
    });
    await hover(user, 1, 'APPEND', 1);
    expect(ghost()?.pitch).toBe('F#4');
    setEntry({ accidental: null });
    await clickHere(user);
    expect(pitches()[1]).toBe('F4');
  });

  test('reports it, and calls of one turn build on each other', () => {
    mount();
    act(() => {
      api().setEntry({ accidental: 'flat' }).setEntry({ dotted: true });
      expect(api().result).toMatchObject({
        ok: true,
        details: { duration: 'quarter', dotted: true, accidental: 'flat' },
      });
    });
  });

  test.each([['doubleSharp'], ['#'], [true]])('refuses %p and changes nothing', (accidental) => {
    mount();
    jest.spyOn(console, 'error').mockImplementation(() => {});
    setEntry({ duration: 'half', accidental } as never);
    expect(api().result).toMatchObject({ ok: false, method: 'setEntry', code: 'INVALID_PITCH' });
    expect(context.tools).toMatchObject({ activeDuration: 'quarter', activeAccidental: null });
  });
});

describe('setEntry leaves everything else alone', () => {
  test('with notes selected: score, history and selection stay', async () => {
    const user = mount();
    act(() => {
      api().select(0, 0, 0);
    });
    const score = api().getScore();
    const selection = api().getSelection();
    const revision = api().getRevision();
    setEntry({ duration: 'half', dotted: true, accidental: 'sharp' });
    expect(api().getScore()).toBe(score);
    expect(api().getRevision()).toBe(revision);
    expect(context.state.history).toHaveLength(0);
    expect(api().getSelection()).toEqual(selection);

    // The first click on the staff only drops the selection; the next one enters.
    await hover(user, 1, 'APPEND', 1);
    await clickHere(user);
    expect(bars()[1]).toEqual(['quarter']);
    await hover(user, 1, 'APPEND', 1);
    await clickHere(user);
    expect(bars()[1]).toEqual(['quarter', 'half.']);
  });

  test('the length holds through a click on a note, deselecting and loadScore', async () => {
    const user = mount();
    setEntry({ duration: 'half', dotted: true });
    await user.click(screen.getAllByTestId(/^note-/)[0]);
    expect(api().getSelection().eventId).not.toBeNull();
    act(() => {
      api().deselectAll();
      api().loadScore(JSON.parse(api().export('json')));
    });
    await hover(user, 1, 'APPEND', 1);
    await clickHere(user);
    expect(bars()[1]).toEqual(['quarter', 'half.']);
  });

  test.each([
    ['an unknown duration', { duration: 'breve', dotted: true }],
    ['a duration that is not text', { duration: null, dotted: true }],
    ['a dot that is not a boolean', { duration: 'half', dotted: 'yes' }],
    ['text instead of an object', 'half'],
    ['an array', ['half', true]],
    ['nothing at all', undefined],
  ])('refuses %s and changes nothing', async (_name, entry) => {
    const user = mount();
    const logging = jest.spyOn(console, 'error').mockImplementation(() => {});
    act(() => {
      expect(api().setEntry(entry as never)).toBe(api());
    });
    expect(api().result).toMatchObject({
      ok: false,
      status: 'error',
      method: 'setEntry',
      code: 'INVALID_DURATION',
    });
    expect(logging).toHaveBeenCalled();
    await hover(user, 1, 'APPEND', 1);
    await clickHere(user);
    expect(bars()[1]).toEqual(['quarter', 'quarter']);
  });
});
