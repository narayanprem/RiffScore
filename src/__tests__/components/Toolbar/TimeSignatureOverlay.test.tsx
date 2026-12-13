/* eslint-disable testing-library/no-container, testing-library/no-node-access -- Noteheads and dots are SVG text with no accessible role; the contract is the glyphs themselves. */
/**
 * TimeSignatureOverlay: the meters the toolbar offers.
 */
import React from 'react';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { RiffScore } from '@/RiffScore';
import type { MusicEditorAPI } from '@/api.types';
import { DOTS, NOTEHEADS } from '@/constants/SMuFL';

jest.mock('@/hooks/audio/useMIDI', () => ({ useMIDI: () => ({ midiStatus: {} }) }));
jest.mock('@/engines/toneEngine', () => ({
  ...jest.requireActual('@/engines/toneEngine'),
  playNote: jest.fn(),
}));

describe('TimeSignatureOverlay', () => {
  test('offers 6/4, where one dotted whole note fills the bar', async () => {
    const user = userEvent.setup();
    const { container } = render(
      <RiffScore id="six-four" config={{ score: { staff: 'treble', measureCount: 1 } }} />
    );
    const api = window.riffScore.get('six-four') as MusicEditorAPI;

    await user.click(screen.getByRole('button', { name: '4/4' }));
    await user.click(within(screen.getByRole('menu')).getByText('6/4'));
    expect(api.getScore().timeSignature).toBe('6/4');
    expect(screen.getByRole('button', { name: '6/4' })).toBeInTheDocument();

    act(() => void api.select(0).addNote('C5', 'whole', true).addNote('D5', 'whole', true));
    expect(api.getScore().staves[0].measures.map((m) => m.events)).toMatchObject([
      [{ duration: 'whole', dotted: true }],
      [{ duration: 'whole', dotted: true }],
    ]);
    const glyphs = Array.from(container.querySelectorAll('.staff text')).map((t) => t.textContent);
    expect(glyphs.filter((g) => g === NOTEHEADS.whole)).toHaveLength(2);
    expect(glyphs.filter((g) => g === DOTS.augmentationDot)).toHaveLength(2);
  });
});
