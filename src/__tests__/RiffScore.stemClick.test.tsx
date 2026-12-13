/**
 * Clicking a note beside its head: on the stem, a flag, an accidental or a dot.
 *
 * Such a click selects the note. It must not leave a drag behind, as the button is up by then and
 * the next move of the mouse (which a touch screen sends with the next tap) would change the pitch.
 */

import React from 'react';
import { render, screen } from '@testing-library/react';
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
  score: { abc: 'X:1\nM:4/4\nL:1/4\nK:C\n[CE] G |]' },
  ui: { showToolbar: false, showFooter: false },
};
const api = () => window.riffScore.get('stem')!;
const events = () => api().getScore().staves[0].measures[0].events;
const pitches = () => events().map((event) => event.notes.map((note) => note.pitch).join('+'));

beforeEach(() => {
  Element.prototype.scrollTo = jest.fn();
});

test('a click on a stem selects the notes on it', async () => {
  render(<RiffScore id="stem" config={config} />);
  await userEvent.setup().click(screen.getAllByTestId('stem')[0]);

  expect(
    api()
      .getSelection()
      .selectedNotes.map(({ noteId }) => noteId)
  ).toEqual(events()[0].notes.map(({ id }) => id));
});

test('the mouse changes no pitch when it moves after a click on a stem', async () => {
  render(<RiffScore id="stem" config={config} />);
  const user = userEvent.setup();
  const before = pitches();
  const [target] = screen.getAllByTestId('stem');

  await user.pointer({ keys: '[MouseLeft]', target, coords: { clientX: 0, clientY: 500 } });
  await user.pointer({ target: document.body, coords: { clientX: 0, clientY: 300 } });

  expect(pitches()).toEqual(before);
});

test('a click with Cmd or Ctrl on a stem adds its note and takes it away again', async () => {
  render(<RiffScore id="stem" config={config} />);
  const user = userEvent.setup();
  const [first, second] = screen.getAllByTestId('stem');
  const selected = () =>
    api()
      .getSelection()
      .selectedNotes.map(({ eventId }) => eventId);

  await user.click(second);
  await user.keyboard('{Control>}');
  await user.click(first);
  expect(selected()).toEqual([events()[1].id, events()[0].id]);
  await user.click(first);
  expect(selected()).toEqual([events()[1].id]);
});
