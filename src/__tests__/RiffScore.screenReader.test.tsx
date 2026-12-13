/**
 * RiffScore ui.screenReader Tests
 *
 * A host with its own language, keys or controls replaces the name and the instructions of the
 * canvas, or leaves the instructions and the announcements out.
 *
 * @see ScoreCanvas
 */
import { act, render, screen } from '@testing-library/react';
import { RiffScore } from '../RiffScore';
import type { ScreenReaderConfig } from '../types';

jest.mock('../engines/toneEngine', () => ({
  ...jest.requireActual('../engines/toneEngine'),
  playNote: jest.fn(),
}));

jest.mock('../hooks/audio/useMIDI', () => ({
  useMIDI: () => ({ midiStatus: { connected: false, error: null } }),
}));

beforeEach(() => {
  Element.prototype.scrollTo = jest.fn();
});

const editor = (screenReader?: ScreenReaderConfig, isEnabled = true) => (
  <RiffScore
    id="spoken"
    config={{
      ui: { showToolbar: false, showFooter: false, screenReader },
      interaction: { isEnabled },
      score: { title: 'Two Hills', abc: 'X:1\nT:Two Hills\nM:4/4\nL:1/4\nK:C\nC D E F |]' },
    }}
  />
);

const selectFirstNote = (): void => {
  const api = window.riffScore.get('spoken')!;
  act(() => {
    api.select(0);
  });
};

describe('ui.screenReader', () => {
  it('speaks the built-in texts by default', () => {
    render(editor());
    const canvas = screen.getByRole('application', { name: 'Two Hills score editor' });
    expect(canvas).toHaveAccessibleDescription(
      'Use arrow keys to navigate notes and change pitch. Tab moves between score sections. ' +
        'Press Enter to edit a chord, or Escape to leave it. ' +
        'Toolbar controls provide durations, undo and playback.'
    );
    expect(screen.getByRole('status')).toHaveTextContent('No note selected');

    selectFirstNote();
    expect(screen.getByRole('status')).toHaveTextContent('Measure 1, staff 1, C4, quarter');
  });

  it('speaks the texts of the host, each one on its own', () => {
    const { rerender } = render(editor({ label: 'Éditeur de partition' }));
    const canvas = screen.getByRole('application', { name: 'Éditeur de partition' });
    expect(canvas).toHaveAccessibleDescription(/^Use arrow keys/);

    rerender(editor({ instructions: 'Cliquez pour écrire une note.' }));
    expect(canvas).toHaveAccessibleName('Two Hills score editor');
    expect(canvas).toHaveAccessibleDescription('Cliquez pour écrire une note.');
    expect(screen.getByRole('status')).toBeInTheDocument();
  });

  it('leaves out the instructions and the announcements', () => {
    render(editor({ instructions: '', announceSelection: false }));
    const canvas = screen.getByRole('application', { name: 'Two Hills score editor' });
    expect(canvas).not.toHaveAttribute('aria-describedby');
    expect(screen.queryByText(/Use arrow keys/)).not.toBeInTheDocument();

    selectFirstNote();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('names a read-only score, which has no instructions or announcements', () => {
    render(editor({ label: 'Partition', instructions: 'Cliquez.' }, false));
    expect(screen.getByRole('region', { name: 'Partition' })).not.toHaveAttribute(
      'aria-describedby'
    );
    expect(screen.queryByText('Cliquez.')).not.toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });
});
