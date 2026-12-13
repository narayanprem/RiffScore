/**
 * `interaction.enableMidi` on the whole page: the browser may ask the person for permission, so
 * a view without MIDI input must never reach `navigator.requestMIDIAccess`.
 */

import { act, render, waitFor } from '@testing-library/react';
import { RiffScore } from '@/RiffScore';

const requestMIDIAccess = jest.fn();
const keyboard = { name: 'Test keyboard', onmidimessage: null };
const expectConnected = () => waitFor(() => expect(keyboard.onmidimessage).not.toBeNull());
const setMidi = (enableMidi: boolean) =>
  act(() => {
    window.riffScore.get('editor')!.setInteractionConfig({ enableMidi });
  });

beforeEach(() => {
  keyboard.onmidimessage = null;
  requestMIDIAccess.mockReset();
  requestMIDIAccess.mockImplementation(async () => ({
    inputs: new Map([['1', keyboard]]),
    onstatechange: null,
  }));
  Object.defineProperty(navigator, 'requestMIDIAccess', {
    configurable: true,
    value: requestMIDIAccess,
  });
});
afterEach(() => {
  Reflect.deleteProperty(navigator, 'requestMIDIAccess');
});

test('asks for MIDI access once by default', async () => {
  const { rerender } = render(<RiffScore id="editor" />);
  await expectConnected();
  rerender(<RiffScore id="editor" config={{ interaction: { enableKeyboard: false } }} />);
  expect(requestMIDIAccess).toHaveBeenCalledTimes(1);
});

test('never asks with enableMidi: false, whatever else changes', () => {
  const interaction = { enableMidi: false };
  const { rerender } = render(<RiffScore id="editor" config={{ interaction }} />);
  rerender(
    <RiffScore id="editor" config={{ interaction: { ...interaction, isEnabled: false } }} />
  );
  rerender(<RiffScore id="editor" config={{ interaction }} />);
  expect(requestMIDIAccess).not.toHaveBeenCalled();
});

test('switching it on asks then; switching it off removes the listeners', async () => {
  render(<RiffScore id="editor" config={{ interaction: { enableMidi: false } }} />);
  setMidi(true);
  expect(requestMIDIAccess).toHaveBeenCalledTimes(1);
  await expectConnected();

  setMidi(false);
  expect(keyboard.onmidimessage).toBeNull();

  setMidi(true);
  expect(requestMIDIAccess).toHaveBeenCalledTimes(2);
  await expectConnected();
});
