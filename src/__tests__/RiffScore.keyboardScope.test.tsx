/**
 * Which keys a score takes while the pointer rests over it.
 *
 * Hovering is enough for the shortcuts as long as nothing else has the focus. A control that has
 * it keeps its keys: all of them outside the editor, Space and Enter in the editor's own toolbar.
 */

import React from 'react';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { RiffScore } from '@/RiffScore';
import type { DeepPartial, RiffScoreConfig } from '@/types';

jest.mock('@/engines/toneEngine', () => ({
  ...jest.requireActual('@/engines/toneEngine'),
  playNote: jest.fn(),
}));
jest.mock('@/hooks/audio/useMIDI', () => ({
  useMIDI: () => ({ midiStatus: { connected: false, error: null } }),
}));

const config: DeepPartial<RiffScoreConfig> = {
  score: { abc: 'X:1\nM:4/4\nL:1/4\nK:C\nC D |]' },
  ui: { showFooter: false },
};
const api = () => window.riffScore.get('keys')!;
const firstPitch = () => api().getScore().staves[0].measures[0].events[0].notes[0].pitch;

/** Selects the first note and leaves the pointer over the score. */
const hoverScore = async () => {
  const user = userEvent.setup();
  act(() => {
    api().select(0, 0, 0);
  });
  await user.hover(screen.getByTestId('score-canvas-container'));
  return user;
};

beforeEach(() => {
  Element.prototype.scrollTo = jest.fn();
});

test('a hovered score takes the shortcuts when nothing has the focus', async () => {
  render(<RiffScore id="keys" config={config} />);
  const user = await hoverScore();
  expect(document.body).toHaveFocus();
  await user.keyboard('{ArrowUp}');
  expect(firstPitch()).toBe('D4');
});

test.each([
  ['button', <button key="host">Host</button>],
  [
    'link',
    <a key="host" href="#host" role="button">
      Host
    </a>,
  ],
  [
    'editable text',
    <div key="host" contentEditable tabIndex={0} role="button">
      Host
    </div>,
  ],
])('a focused %s outside the editor keeps its keys', async (_control, control) => {
  render(
    <>
      {control}
      <RiffScore id="keys" config={config} />
    </>
  );
  const user = await hoverScore();
  act(() => screen.getByRole('button', { name: 'Host' }).focus());
  const before = api().getRevision();
  await user.keyboard('{ArrowUp}{Delete}5-');
  expect(api().getRevision()).toBe(before);
  expect(firstPitch()).toBe('C4');
});

test.each(['{Enter}', ' '])('%j presses a focused button of the host', async (key) => {
  const onClick = jest.fn();
  render(
    <>
      <button onClick={onClick}>Host</button>
      <RiffScore id="keys" config={config} />
    </>
  );
  const user = await hoverScore();
  act(() => screen.getByRole('button', { name: 'Host' }).focus());
  await user.keyboard(key);
  expect(onClick).toHaveBeenCalledTimes(1);
});

test('a focused region around the editor leaves it the shortcuts', async () => {
  render(
    <main tabIndex={-1}>
      <RiffScore id="keys" config={config} />
    </main>
  );
  const user = await hoverScore();
  act(() => screen.getByRole('main').focus());
  await user.keyboard('{ArrowUp}');
  expect(firstPitch()).toBe('D4');
});

test.each(['{Enter}', ' '])('%j presses a focused toolbar button', async (key) => {
  render(<RiffScore id="keys" config={config} />);
  const user = await hoverScore();
  await user.keyboard('{ArrowUp}');
  act(() => screen.getByRole('button', { name: 'Undo' }).focus());
  await user.keyboard('{ArrowUp}');
  expect(firstPitch()).toBe('E4'); // other keys still go to the score
  await user.keyboard(key);
  expect(firstPitch()).toBe('D4');
});

test('undoing with the mouse leaves the focus, and so the keys, with the score', async () => {
  render(<RiffScore id="keys" config={config} />);
  const user = await hoverScore();
  const canvas = screen.getByTestId('score-canvas-container');
  act(() => canvas.focus());
  await user.keyboard('{ArrowUp}{ArrowUp}');
  await user.click(screen.getByRole('button', { name: 'Undo' }));
  expect(canvas).toHaveFocus();
  await user.click(screen.getByRole('button', { name: 'Redo' }));
  expect(canvas).toHaveFocus();
  expect(firstPitch()).toBe('E4');
});
