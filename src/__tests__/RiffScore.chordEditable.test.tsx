/**
 * Display-only chord symbols (`chord.editable: false`, or chord recognition), through the whole
 * editor in both views.
 *
 * The chord track stays in the hit order, so a click on a symbol ends at the canvas background
 * instead of reaching the bar below, where it would enter a note. `userEvent` refuses to click
 * what `pointer-events: none` takes out of the hit order, so every click here checks that too.
 */
import React from 'react';
import { act, render, screen } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import { RiffScore } from '@/RiffScore';
import { DEFAULT_LAYOUT_CONFIG } from '@/config';
import type { DeepPartial, RiffScoreConfig, Score } from '@/types';

jest.mock('@/hooks/audio/useMIDI', () => ({ useMIDI: () => ({ midiStatus: {} }) }));
jest.mock('@/engines/toneEngine', () => ({
  ...jest.requireActual('@/engines/toneEngine'),
  playNote: jest.fn(),
}));

type ViewMode = 'scroll' | 'page';
type ChordConfig = DeepPartial<RiffScoreConfig['chord']>;

const quarter = (id: string, ...pitches: string[]) => ({
  id,
  duration: 'quarter',
  dotted: false,
  notes: pitches.map((pitch, index) => ({ id: `${id}-n${index}`, pitch })),
});

/** Two bars that start on a triad, so recognition names the same symbols as the chord track. */
const leadSheet = (viewMode: ViewMode, first = 'C', second = 'F'): Score => ({
  title: 'Lead Sheet',
  timeSignature: '4/4',
  keySignature: 'C',
  bpm: 96,
  layout: { ...DEFAULT_LAYOUT_CONFIG, viewMode },
  staves: [
    {
      id: 'melody',
      clef: 'treble',
      keySignature: 'C',
      measures: [
        {
          id: 'm1',
          events: [
            quarter('e1', 'C4', 'E4', 'G4'),
            quarter('e2', 'E4'),
            quarter('e3', 'G4'),
            quarter('e4', 'E4'),
          ],
        },
        {
          id: 'm2',
          events: [
            quarter('e5', 'F4', 'A4', 'C5'),
            quarter('e6', 'A4'),
            quarter('e7', 'C5'),
            quarter('e8', 'A4'),
          ],
        },
      ],
    },
  ],
  chordTrack: [
    { id: 'chord-1', measure: 0, quant: 0, symbol: first },
    { id: 'chord-2', measure: 1, quant: 0, symbol: second },
  ],
});

const api = () => window.riffScore.get('chords')!;
const chordInput = () => screen.queryByLabelText('Enter chord symbol');
const selectedSymbol = () => api().getSelectedChord()?.symbol;

const editor = (chord: ChordConfig) => (
  <RiffScore
    id="chords"
    config={{ ui: { showToolbar: false, showFooter: false, scale: 1 }, chord }}
  />
);

/** Mounts the lead sheet; returns its saved text and a way to change the chord configuration. */
const mount = (viewMode: ViewMode, chord: ChordConfig, score = leadSheet(viewMode)) => {
  const { rerender } = render(editor(chord));
  act(() => {
    api().loadScore(score);
  });
  return {
    saved: api().export('json'),
    configure: (next: ChordConfig) => rerender(editor(next)),
  };
};

/** The pointer on the chord track: over the first symbol, or over the beat after it. */
const onTrack = (place: 'symbol' | 'next beat') => ({
  target: screen.getByTestId('chord-track-hit-area'),
  coords: {
    clientX: Number(screen.getByText('C').getAttribute('x')) + (place === 'symbol' ? 0 : 60),
    clientY: 0,
  },
});

/** Selects the first symbol from the keyboard: up from the top note below it. */
const selectFirstSymbol = async (user: UserEvent) => {
  act(() => {
    screen.getByRole('application').focus();
    api().select(0, 0, 0, 2);
  });
  await user.keyboard('{Control>}{ArrowUp}{/Control}');
  expect(selectedSymbol()).toBe('C');
};

/** Puts the entry cursor after the last note, its ghost showing, and selects the first symbol. */
const selectSymbolBesideEntryCursor = async (user: UserEvent) => {
  act(() => {
    screen.getByRole('application').focus();
    api().select(1, 0, 3, 0);
  });
  await user.keyboard('{ArrowRight}');
  expect(screen.getByTestId('ghost-preview')).toBeInTheDocument();
  act(() => {
    api().selectFirstChord();
  });
};

const WAYS_IN: [string, (user: UserEvent) => Promise<void>][] = [
  ['a click on a symbol', (user) => user.pointer({ keys: '[MouseLeft]', ...onTrack('symbol') })],
  ['a click beside it', (user) => user.pointer({ keys: '[MouseLeft]', ...onTrack('next beat') })],
  [
    'Enter on a selected symbol',
    async (user) => {
      await selectFirstSymbol(user);
      await user.keyboard('{Enter}');
    },
  ],
  [
    'Tab from a selected symbol',
    async (user) => {
      await selectFirstSymbol(user);
      await user.keyboard('{Tab}');
    },
  ],
  [
    'Shift+Tab from a selected symbol',
    async (user) => {
      await selectFirstSymbol(user);
      act(() => {
        api().selectLastChord();
      });
      await user.keyboard('{Shift>}{Tab}{/Shift}');
    },
  ],
];

// jsdom has neither scrolling nor SVG matrices: client coordinates are the track's own here.
const matrix = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0, inverse: () => matrix };
beforeAll(() => {
  Element.prototype.scrollTo = jest.fn();
  Object.assign(SVGElement.prototype, {
    getScreenCTM: () => matrix,
    createSVGPoint: () => ({
      x: 0,
      y: 0,
      matrixTransform() {
        return { x: this.x, y: this.y };
      },
    }),
  });
});

describe.each<[ViewMode]>([['scroll'], ['page']])('chord symbols in %s view', (viewMode) => {
  it.each(WAYS_IN)('%s opens the input by default', async (_way, enter) => {
    mount(viewMode, {});
    await enter(userEvent.setup());
    expect(chordInput()).toBeInTheDocument();
  });

  describe.each<[string, ChordConfig]>([
    ['chord.editable is false', { editable: false }],
    ['recognition owns them', { recognition: { enabled: true } }],
  ])('when %s', (_label, chord) => {
    it.each(WAYS_IN)('%s changes nothing', async (_way, enter) => {
      const { saved } = mount(viewMode, chord);
      await enter(userEvent.setup());
      expect(chordInput()).toBeNull();
      expect(screen.queryByTestId('ghost-preview')).toBeNull();
      expect(api().export('json')).toBe(saved);
    });

    it.each([
      ['a click', ''],
      ['Cmd+click', 'Meta'],
      ['Ctrl+click', 'Control'],
    ])(
      '%s on a symbol clears the selection, like one on the empty canvas',
      async (_click, modifier) => {
        const user = userEvent.setup();
        mount(viewMode, chord);
        await selectFirstSymbol(user);
        if (modifier) await user.keyboard(`{${modifier}>}`);
        await user.pointer({ keys: '[MouseLeft]', ...onTrack('symbol') });
        expect(api().getSelection()).toMatchObject({ eventId: null, chordId: null });
        expect(screen.getByRole('application')).toHaveFocus();
      }
    );

    it('a drag-select can start on the track', async () => {
      mount(viewMode, chord);
      await userEvent.setup().pointer([
        {
          keys: '[MouseLeft>]',
          target: screen.getByTestId('chord-track-hit-area'),
          coords: { clientX: 0, clientY: 0 },
        },
        { coords: { clientX: 5000, clientY: 5000 } },
        { keys: '[/MouseLeft]' },
      ]);
      expect(api().getSelection().selectedNotes).toHaveLength(12);
    });

    it('the pointer over the track shows no text cursor, hover colour or preview', async () => {
      const user = userEvent.setup();
      const { configure } = mount(viewMode, {});
      await user.pointer(onTrack('next beat'));
      expect(screen.getByTestId('chord-preview-ghost')).toBeInTheDocument();
      await user.pointer(onTrack('symbol'));
      expect(screen.getByText('C')).toHaveClass('riff-ChordSymbol--hovered');

      configure(chord);
      for (const place of [undefined, 'symbol', 'next beat'] as const) {
        if (place) await user.pointer(onTrack(place));
        expect(screen.getByText('C')).not.toHaveClass('riff-ChordSymbol--hovered');
        expect(screen.getByTestId('chord-track')).toHaveStyle({ cursor: 'default' });
        expect(screen.getByTestId('chord-track-hit-area')).toHaveStyle({ cursor: 'default' });
        expect(screen.queryByTestId('chord-preview-ghost')).toBeNull();
      }
    });

    it('Tab moves between the symbols', async () => {
      const user = userEvent.setup();
      mount(viewMode, chord);
      await selectFirstSymbol(user);
      await user.keyboard('{Tab}');
      expect(selectedSymbol()).toBe('F');
      await user.keyboard('{Shift>}{Tab}{/Shift}');
      expect(selectedSymbol()).toBe('C');
    });

    it('typing and the delete keys leave a selected symbol alone', async () => {
      const user = userEvent.setup();
      const { saved } = mount(viewMode, chord);
      await selectFirstSymbol(user);
      await user.keyboard('G7{Delete}{Backspace}');
      expect(chordInput()).toBeNull();
      expect(api().export('json')).toBe(saved);
      expect(selectedSymbol()).toBe('C');
    });

    it('Enter on a selected symbol does not enter the note at the entry cursor', async () => {
      const user = userEvent.setup();
      const { saved } = mount(viewMode, chord);
      await selectSymbolBesideEntryCursor(user);
      await user.keyboard('{Enter}');
      expect(api().export('json')).toBe(saved);

      // The pointer coming onto the score renders the editor anew, with or without the focus.
      const canvas = screen.getByRole('application');
      await user.hover(canvas);
      await user.keyboard('{Enter}');
      act(() => canvas.blur());
      await user.keyboard('{Enter}');
      expect(api().export('json')).toBe(saved);
      expect(selectedSymbol()).toBe('C');
    });
  });

  it('Enter on a selected symbol opens the input, not the note at the entry cursor', async () => {
    const user = userEvent.setup();
    const { saved } = mount(viewMode, {});
    await selectSymbolBesideEntryCursor(user);
    await user.hover(screen.getByRole('application'));
    await user.keyboard('{Enter}');
    expect(chordInput()).toHaveValue('C');
    expect(api().export('json')).toBe(saved);
  });

  it('unlocked symbols show the hover colour only where the pointer is by then', async () => {
    const user = userEvent.setup();
    const { configure } = mount(viewMode, {});
    await user.pointer(onTrack('symbol'));
    configure({ editable: false });
    await user.pointer(onTrack('next beat'));
    configure({ editable: true });
    expect(screen.getByText('C')).not.toHaveClass('riff-ChordSymbol--hovered');
  });

  it('a symbol in a large font is inside the hit area', () => {
    const size = 60;
    mount(viewMode, { editable: false, display: { font: { size } } });
    const hitArea = screen.getByTestId('chord-track-hit-area');
    const top = Number(hitArea.getAttribute('y'));
    // A line of text is about 1.2 em high, centred on the track's baseline.
    expect(top).toBeLessThanOrEqual(-0.6 * size);
    expect(top + Number(hitArea.getAttribute('height'))).toBeGreaterThanOrEqual(0.6 * size);
  });

  it.each(WAYS_IN.slice(0, 2))(
    'an input opened by %s closes for good, unsaved, when the host locks the symbols',
    async (_way, enter) => {
      const user = userEvent.setup();
      const { saved, configure } = mount(viewMode, {});
      await enter(user);
      await user.keyboard('Dm');
      expect(chordInput()).toHaveValue('Dm');

      configure({ editable: false });
      expect(chordInput()).toBeNull();
      configure({ editable: true });
      expect(chordInput()).toBeNull();
      expect(api().export('json')).toBe(saved);
    }
  );

  it('draws the names a host loads exactly as they are stored', () => {
    mount(viewMode, { editable: false }, leadSheet(viewMode, 'C7(9)', 'Cº'));
    expect(screen.getByText('C7(9)')).toBeInTheDocument();
    expect(screen.getByText('Cº')).toBeInTheDocument();
    act(() => {
      api().loadScore(leadSheet(viewMode, 'C7M', 'G4/7'));
    });
    expect(screen.getByText('C7M')).toBeInTheDocument();
    expect(screen.getByText('G4/7')).toBeInTheDocument();
    expect(
      api()
        .getChords()
        .map((chord) => chord.symbol)
    ).toEqual(['C7M', 'G4/7']);
  });

  it('leaves the API free to change the symbols', () => {
    mount(viewMode, { editable: false });
    act(() => {
      api()
        .addChord({ measure: 0, quant: 16 }, 'G7')
        .updateChord('chord-1', 'Am')
        .removeChord('chord-2');
    });
    expect(screen.getByText('Am')).toBeInTheDocument();
    expect(screen.getByText('G7')).toBeInTheDocument();
    expect(screen.queryByText('F')).toBeNull();
  });
});

it('tells a screen reader how to edit a symbol only where that is possible', () => {
  const { configure } = mount('scroll', {});
  const canvas = screen.getByRole('application');
  expect(canvas).toHaveAccessibleDescription(/sections\. Press Enter to edit a chord, .* Toolbar/);
  configure({ editable: false });
  expect(canvas).toHaveAccessibleDescription(/sections\. Press Escape to leave a chord\. Toolbar/);
});
