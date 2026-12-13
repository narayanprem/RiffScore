/**
 * Dragging a note up or down the staff.
 *
 * A drag is one edit: one undo step, whatever number of mouse moves it took, and no command for
 * a move that leaves the pitch where it is. However the drag ends, its transaction is closed, so
 * that later edits keep undo steps of their own.
 */

import React from 'react';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { RiffScore } from '@/RiffScore';
import { RiffScoreSession } from '@/context/RiffScoreSession';
import { CONFIG } from '@/config';
import type { DeepPartial, RiffScoreConfig } from '@/types';

jest.mock('@/engines/toneEngine', () => ({
  ...jest.requireActual('@/engines/toneEngine'),
  playNote: jest.fn(),
}));
jest.mock('@/hooks/audio/useMIDI', () => ({
  useMIDI: () => ({ midiStatus: { connected: false, error: null } }),
}));

const STEP = CONFIG.lineHeight / 2; // a line to the next space
const START_Y = 500;

const ui = { scale: 1, showToolbar: false, showFooter: false };
const config = (abc: string): DeepPartial<RiffScoreConfig> => ({
  score: { abc: `X:1\nM:4/4\nL:1/4\nK:C\n${abc}` },
  ui,
});
const api = (id = 'drag') => window.riffScore.get(id)!;
const notes = (id?: string) =>
  api(id)
    .getScore()
    .staves[0].measures[0].events.map((event) => event.notes.map((note) => note.pitch).join('+'));

/** Presses the mouse on the first note of an event and returns the moves that can follow. */
const grab = async (event: number) => {
  const user = userEvent.setup();
  const { id } = api().getScore().staves[0].measures[0].events[event].notes[0];
  const [target] = screen.getAllByTestId(`note-${id}`); // the first of the views that show it
  await user.pointer({ keys: '[MouseLeft>]', target, coords: { clientX: 0, clientY: START_Y } });
  return {
    user,
    /** Moves the mouse to a height above the place where it was pressed. */
    moveTo: (up: number) => user.pointer({ target, coords: { clientX: 0, clientY: START_Y - up } }),
    release: () => user.pointer({ keys: '[/MouseLeft]' }),
  };
};
const undo = () =>
  act(() => {
    api().undo();
  });

beforeEach(() => {
  Element.prototype.scrollTo = jest.fn();
});

test('a drag is one undo step, with one command for each pitch it passes', async () => {
  render(<RiffScore id="drag" config={config('C D |]')} />);
  act(() => {
    api().select(0, 0, 1).transposeDiatonic(1);
  });
  const batches = jest.fn();
  api().on('batch', batches);

  const before = api().getRevision();
  const drag = await grab(0);
  for (let up = 1; up <= 3 * STEP; up++) await drag.moveTo(up);
  expect(notes()[0]).toBe('F4');
  expect(api().getRevision() - before).toBe(3);
  await drag.release();

  expect(batches).toHaveBeenCalledTimes(1);
  expect(batches.mock.calls[0][0].commands).toHaveLength(3);
  const dragged = notes();
  undo();
  expect(notes()).toEqual(['C4', ...dragged.slice(1)]);
  act(() => {
    api().redo();
  });
  expect(notes()).toEqual(dragged);
});

test('a press that changes no pitch leaves nothing to undo', async () => {
  render(<RiffScore id="drag" config={config('C D |]')} />);
  act(() => {
    api().select(0, 0, 1).transposeDiatonic(1);
  });
  const before = api().getRevision();
  const drag = await grab(0);
  await drag.moveTo(1);
  await drag.moveTo(-1);
  await drag.release();
  expect(api().getRevision()).toBe(before);
  undo();
  expect(notes()).toEqual(['C4', 'D4']);
});

test('a note dragged back to where it started has its first pitch again', async () => {
  render(<RiffScore id="drag" config={config('^C D |]')} />);
  const drag = await grab(0);
  await drag.moveTo(2 * STEP);
  expect(notes()[0]).toBe('E4');
  await drag.moveTo(0);
  await drag.release();
  expect(notes()[0]).toBe('C#4');
});

test('past the end of the range, further moves add no commands', async () => {
  render(<RiffScore id="drag" config={config("c''' D |]")} />);
  const drag = await grab(0);
  await drag.moveTo(STEP * 10);
  const before = api().getRevision();
  expect(notes()[0]).toBe('C8');
  await drag.moveTo(STEP * 11);
  expect(api().getRevision()).toBe(before);
  await drag.release();
  undo();
  expect(notes()[0]).toBe('C8');
});

test('the notes of a chord move together in one undo step', async () => {
  render(<RiffScore id="drag" config={config('[CEG] D |]')} />);
  const drag = await grab(0);
  await drag.moveTo(STEP);
  await drag.moveTo(2 * STEP);
  await drag.release();
  expect(notes()[0]).toBe('E4+G4+B4');
  undo();
  expect(notes()[0]).toBe('C4+E4+G4');
});

test.each([
  [
    'the window loses focus',
    async (drag: Awaited<ReturnType<typeof grab>>) => {
      act(() => {
        window.dispatchEvent(new Event('blur'));
      });
      await drag.moveTo(4 * STEP);
    },
  ],
  [
    'Escape is pressed before the release',
    async (drag: Awaited<ReturnType<typeof grab>>) => {
      await drag.user.keyboard('{Escape}');
      await drag.release();
    },
  ],
])('a drag is closed when %s', async (_how, end) => {
  render(<RiffScore id="drag" config={config('C D |]')} />);
  const drag = await grab(0);
  await drag.moveTo(STEP);
  await end(drag);
  expect(notes()).toEqual(['D4', 'D4']);

  act(() => {
    api().select(0, 0, 1).transposeDiatonic(1);
  });
  expect(notes()).toEqual(['D4', 'E4']);
  undo();
  expect(notes()).toEqual(['D4', 'D4']);
  undo();
  expect(notes()).toEqual(['C4', 'D4']);
});

test('a drag is closed when its view unmounts and the session lives on', async () => {
  const session = (dragging: boolean) => (
    <RiffScoreSession config={{ score: config('C D |]').score }}>
      {dragging && <RiffScore id="drag" config={{ ui }} />}
      <RiffScore id="other" config={{ ui }} />
    </RiffScoreSession>
  );
  const { rerender } = render(session(true));
  const drag = await grab(0);
  await drag.moveTo(STEP);
  rerender(session(false));
  expect(notes('other')).toEqual(['D4', 'D4']);
  act(() => {
    api('other').undo();
  });
  expect(notes('other')).toEqual(['C4', 'D4']);
});
