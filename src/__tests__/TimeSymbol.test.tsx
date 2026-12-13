/* eslint-disable testing-library/no-container, testing-library/no-node-access -- The time signature is drawn as SVG text with no accessible role; the contract is the glyph itself. */
/**
 * A meter written as its sign: C for 4/4, cut C for 2/2 (`score.timeSymbol`).
 *
 * The meter itself stays '4/4' or '2/2'; only what is drawn and written to a file differs.
 */
import React from 'react';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { RiffScore } from '../RiffScore';
import type { MusicEditorAPI } from '../api.types';
import { TIME_SIG_DIGITS } from '../constants/SMuFL';
import { DEFAULT_LAYOUT_CONFIG } from '../config';
import type { DeepPartial, RiffScoreConfig } from '../types';

jest.mock('../hooks/audio/useMIDI', () => ({ useMIDI: () => ({ midiStatus: {} }) }));
jest.mock('../engines/toneEngine', () => ({
  ...jest.requireActual('../engines/toneEngine'),
  playNote: jest.fn(),
}));

const { common: C, cutCommon: CUT_C } = TIME_SIG_DIGITS;
const FOUR = TIME_SIG_DIGITS[4];

const mount = (id: string, score: DeepPartial<RiffScoreConfig>['score'] = {}) => {
  const { container } = render(
    <RiffScore id={id} config={{ score: { staff: 'treble', ...score } }} />
  );
  return {
    api: window.riffScore.get(id) as MusicEditorAPI,
    /** The time signature as drawn, top to bottom. */
    drawn: () =>
      Array.from(container.querySelectorAll('.ScoreHeader text'))
        .map((text) => text.textContent ?? '')
        .filter((glyph) => (Object.values(TIME_SIG_DIGITS) as string[]).includes(glyph)),
  };
};

describe('drawing', () => {
  test('one sign takes the place of the two numbers', () => {
    expect(mount('sign-none').drawn()).toEqual([FOUR, FOUR]);
    expect(mount('sign-common', { timeSymbol: true }).drawn()).toEqual([C]);
    expect(mount('sign-cut', { timeSignature: '2/2', timeSymbol: true }).drawn()).toEqual([CUT_C]);
  });

  test('page view draws it on the first system', () => {
    const { api, drawn } = mount('sign-page', { timeSymbol: true });
    act(() => {
      api.loadScore({
        ...api.getScore(),
        layout: { ...DEFAULT_LAYOUT_CONFIG, viewMode: 'page' },
      });
    });
    expect(drawn()).toEqual([C]);
  });

  test('a meter that has no sign is drawn in numbers', () => {
    expect(mount('sign-34', { timeSignature: '3/4', timeSymbol: true }).drawn()).toEqual([
      TIME_SIG_DIGITS[3],
      FOUR,
    ]);
  });
});

describe('api.setTimeSignature', () => {
  test('sets the sign, and undo and redo carry it', () => {
    const { api, drawn } = mount('sign-api');
    act(() => void api.setTimeSignature('2/2', { symbol: true }));
    expect(api.getScore()).toMatchObject({ timeSignature: '2/2', timeSymbol: true });
    expect(drawn()).toEqual([CUT_C]);

    act(() => void api.undo());
    expect(api.getScore().timeSignature).toBe('4/4');
    expect(drawn()).toEqual([FOUR, FOUR]);

    act(() => void api.redo());
    expect(drawn()).toEqual([CUT_C]);
  });

  test('a meter set without it drops the sign, the same meter included', () => {
    const { api } = mount('sign-drop', { timeSymbol: true });
    act(() => void api.setTimeSignature('4/4'));
    expect(api.ok).toBe(true);
    expect(api.getScore().timeSignature).toBe('4/4');
    expect(api.getScore().timeSymbol).toBeUndefined();

    act(() => void api.undo());
    expect(api.getScore().timeSymbol).toBe(true);
  });

  test('setting what is already there adds nothing to the history', () => {
    const { api } = mount('sign-noop');
    act(() => void api.setTimeSignature('4/4', { symbol: true }));
    act(() => void api.setTimeSignature('4/4', { symbol: true }));
    expect(api.result.message).toBe('Time signature already 4/4');
    act(() => void api.undo());
    expect(api.getScore().timeSymbol).toBeUndefined();
  });
});

describe('a saved score', () => {
  test('keeps the sign through JSON', () => {
    const { api } = mount('sign-json', { timeSymbol: true });
    const json = api.export('json');
    act(() => void api.setTimeSignature('3/4'));
    act(() => void api.import('json', json));
    expect(api.getScore()).toMatchObject({ timeSignature: '4/4', timeSymbol: true });
  });

  test('as config.score: the sign is read on its own, next to a field that is refused', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const kept = mount('sign-config', { title: 7 as never, timeSymbol: true });
    expect(kept.drawn()).toEqual([C]);

    const refused = mount('sign-config-bad', { title: 'Kept', timeSymbol: 'cut' as never });
    expect(refused.api.getScore().title).toBe('Kept');
    expect(refused.drawn()).toEqual([FOUR, FOUR]);
    warn.mockRestore();
  });
});

describe('time signature menu', () => {
  const choose = async (option: string | RegExp) => {
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /^\d+\/\d+$/ }));
    await user.click(screen.getByRole('button', { name: option }));
  };

  test('offers C and cut C next to the numbers', async () => {
    const { api, drawn } = mount('sign-menu');
    await choose('C (4/4)');
    expect(api.getScore()).toMatchObject({ timeSignature: '4/4', timeSymbol: true });
    expect(drawn()).toEqual([C]);

    await choose('Cut C (2/2)');
    expect(api.getScore()).toMatchObject({ timeSignature: '2/2', timeSymbol: true });
    expect(drawn()).toEqual([CUT_C]);

    await choose(/^4\s*4\s*4\/4$/);
    expect(api.getScore().timeSignature).toBe('4/4');
    expect(drawn()).toEqual([FOUR, FOUR]);
  });

  test('choosing what is already set changes nothing', async () => {
    const { api } = mount('sign-menu-same', { timeSymbol: true });
    const before = api.getScore();
    await choose('C (4/4)');
    expect(api.getScore()).toBe(before);
  });
});
