/**
 * ChordTrack.test.tsx
 *
 * Unit tests for the ChordTrack container component.
 * Verifies chord rendering, positioning, click interactions, and editing state.
 *
 * @see ChordTrack
 */

import { render, screen, fireEvent } from '@testing-library/react';
import { ChordTrack, clipHitBand } from '@/components/Canvas/ChordTrack/ChordTrack';
import type { ChordSymbol, ChordDisplayConfig } from '@/types';
import type { ScoreLayout } from '@/engines/layout/types';
import { CONFIG } from '@/config';

// Store the current mock position for coordinate transformation
// Reset in beforeEach to prevent test pollution
let mockClientX = 0;
let mockClientY = 0;

// Helper to set mock coordinates before events
const setMockCoordinates = (x: number, y: number) => {
  mockClientX = x;
  mockClientY = y;
};

// Reset mock state before each test to ensure isolation
beforeEach(() => {
  mockClientX = 0;
  mockClientY = 0;
});

// Mock SVG methods not available in JSDOM
// Using beforeAll for prototype modifications (only need to do once)
// but the mockClientX/mockClientY values reset in beforeEach
beforeAll(() => {
  // Mock getScreenCTM for all SVG elements
  const mockGetScreenCTM = jest.fn(() => ({
    inverse: () => ({}),
  }));

  Object.defineProperty(SVGElement.prototype, 'getScreenCTM', {
    value: mockGetScreenCTM,
    writable: true,
    configurable: true,
  });

  // Mock createSVGPoint for SVGSVGElement
  // Note: Uses the mutable mockClientX/mockClientY which are reset in beforeEach
  Object.defineProperty(SVGSVGElement.prototype, 'createSVGPoint', {
    value: function () {
      return {
        x: mockClientX,
        y: mockClientY,
        matrixTransform: () => ({ x: mockClientX, y: mockClientY }),
      };
    },
    writable: true,
    configurable: true,
  });
});

// Mock child components
jest.mock('@/components/Canvas/ChordTrack/ChordSymbol', () => ({
  ChordSymbol: ({ chord, isSelected, isHovered, x }: any) => (
    <text
      data-testid={`chord-symbol-${chord.id}`}
      data-selected={isSelected}
      data-hovered={isHovered}
      data-x={x}
    >
      {chord.symbol}
    </text>
  ),
}));

jest.mock('@/components/Canvas/ChordTrack/ChordInput', () => ({
  ChordInput: ({
    x,
    initialValue,
    onComplete,
    onCancel,
    onDelete,
    onNavigateNext,
    onNavigatePrevious,
  }: any) => (
    <foreignObject data-testid="chord-input" data-x={x}>
      <input
        data-testid="chord-input-field"
        defaultValue={initialValue}
        aria-label="chord input"
        onKeyDown={(e) => {
          if (e.key === 'Enter') onComplete(e.currentTarget.value);
          if (e.key === 'Escape') onCancel();
          if (e.key === 'Delete' && onDelete) onDelete();
          if (e.key === 'Tab' && !e.shiftKey && onNavigateNext)
            onNavigateNext(e.currentTarget.value);
          if (e.key === 'Tab' && e.shiftKey && onNavigatePrevious)
            onNavigatePrevious(e.currentTarget.value);
        }}
      />
    </foreignObject>
  ),
}));

// Mock the useModifierKeys hook
jest.mock('@hooks/editor', () => ({
  useModifierKeys: () => ({
    metaKey: false,
    ctrlKey: false,
    shiftKey: false,
    altKey: false,
  }),
}));

// Mock CSS import
jest.mock('@/components/Canvas/ChordTrack/ChordTrack.css', () => ({}));

describe('ChordTrack', () => {
  const mockChords: ChordSymbol[] = [
    { id: 'chord-1', measure: 0, quant: 0, symbol: 'Cmaj7' },
    { id: 'chord-2', measure: 0, quant: 24, symbol: 'Am7' },
    { id: 'chord-3', measure: 0, quant: 48, symbol: 'Dm7' },
  ];

  const mockDisplayConfig: ChordDisplayConfig = {
    notation: 'letter',
    useSymbols: false,
  };

  const mockMeasurePositions = [
    { x: 0, width: 200, quant: 0 },
    { x: 200, width: 200, quant: 96 },
  ];

  // Mock getX with measure-relative API
  // Produces same absolute X as old mockQuantToX: x = 50 + globalQuant * 2
  // where globalQuant = measure * 64 + localQuant
  const createMockGetX = () => {
    const quantsPerMeasure = 64;
    const numMeasures = 2;

    const getX = (params: { measure: number; quant: number }): number | null => {
      if (params.measure < 0 || params.measure >= numMeasures) return null;
      // Local X is just quant * 2 (measure-relative)
      return params.quant * 2;
    };

    getX.measureOrigin = (params: { measure: number }): number | null => {
      if (params.measure < 0 || params.measure >= numMeasures) return null;
      // Origin starts at 50, then advances by quantsPerMeasure * 2 per measure
      return 50 + params.measure * quantsPerMeasure * 2;
    };

    return getX;
  };

  // Mock layout with getX and getY APIs
  const createMockLayout = (noteYByQuant?: Map<number, number>): ScoreLayout => {
    const staffHeight = CONFIG.lineHeight * 4;
    const staffTop = CONFIG.baseY;
    const staffBottom = staffTop + staffHeight;

    // Compute system-wide note bounds from all notes in the map
    let systemNoteBounds = { top: staffTop, bottom: staffBottom };
    if (noteYByQuant && noteYByQuant.size > 0) {
      const noteYValues = Array.from(noteYByQuant.values());
      systemNoteBounds = {
        top: Math.min(...noteYValues),
        bottom: Math.max(...noteYValues),
      };
    }

    // One notehead per mapped quant, so the flat lookup agrees with getY.notes()
    const notes: ScoreLayout['notes'] = {};
    noteYByQuant?.forEach((y, quant) => {
      notes[`0-0-e${quant}-n${quant}`] = {
        localX: 0,
        y,
        noteId: `n${quant}`,
        eventId: `e${quant}`,
        measureIndex: 0,
        staffIndex: 0,
        pitch: 'C4',
        hitZone: { startX: 0, endX: 0, index: 0, type: 'EVENT', eventId: `e${quant}` },
      };
    });

    return {
      staves: [{ y: staffTop, index: 0, measures: [] }],
      notes,
      events: {},
      vertical: {
        offsets: [],
        top: Math.min(0, systemNoteBounds.top - staffTop),
        bottom: 0,
        lyricBands: [],
      },
      getX: createMockGetX(),
      getY: {
        content: { top: staffTop, bottom: staffBottom },
        system: (index: number) => (index === 0 ? { top: staffTop, bottom: staffBottom } : null),
        staff: (index: number) => (index === 0 ? { top: staffTop, bottom: staffBottom } : null),
        notes: (quant?: number) => {
          if (quant === undefined) return systemNoteBounds;
          const noteY = noteYByQuant?.get(quant);
          if (noteY !== undefined) {
            return { top: noteY, bottom: noteY };
          }
          return systemNoteBounds;
        },
        pitch: () => null,
      },
    };
  };

  // validPositions: Map<measure, Set<quant>>
  const mockValidPositions = new Map([
    [0, new Set([0, 24, 48])],
    [1, new Set([0, 24])],
  ]);

  const defaultProps = {
    chords: mockChords,
    displayConfig: mockDisplayConfig,
    keySignature: 'C',
    timeSignature: '4/4',
    validPositions: mockValidPositions,
    measurePositions: mockMeasurePositions,
    layout: createMockLayout(),
    quantsPerMeasure: 64,
    editingChordId: null,
    selectedChordId: null,
    creatingAt: null as { measure: number; quant: number } | null,
    initialValue: null,
    onChordClick: jest.fn(),
    onChordSelect: jest.fn(),
    onEmptyClick: jest.fn(),
    onEditComplete: jest.fn(),
    onEditCancel: jest.fn(),
    onDelete: jest.fn(),
    onNavigateNext: jest.fn(),
    onNavigatePrevious: jest.fn(),
  };

  beforeEach(() => {
    jest.clearAllMocks();
    setMockCoordinates(0, 0);
  });

  describe('rendering chords', () => {
    it('renders all chord symbols', () => {
      render(
        <svg>
          <ChordTrack {...defaultProps} />
        </svg>
      );

      expect(screen.getByTestId('chord-symbol-chord-1')).toBeInTheDocument();
      expect(screen.getByTestId('chord-symbol-chord-2')).toBeInTheDocument();
      expect(screen.getByTestId('chord-symbol-chord-3')).toBeInTheDocument();
    });

    it('renders chord symbols at correct x positions via quantToX', () => {
      render(
        <svg>
          <ChordTrack {...defaultProps} />
        </svg>
      );

      // quant 0 -> x = 50 + 0*2 = 50
      expect(screen.getByTestId('chord-symbol-chord-1')).toHaveAttribute('data-x', '50');
      // quant 24 -> x = 50 + 24*2 = 98
      expect(screen.getByTestId('chord-symbol-chord-2')).toHaveAttribute('data-x', '98');
      // quant 48 -> x = 50 + 48*2 = 146
      expect(screen.getByTestId('chord-symbol-chord-3')).toHaveAttribute('data-x', '146');
    });

    it('uses a page coordinate resolver when provided', () => {
      const resolveX = jest.fn((position: { measure: number; quant: number }) => {
        return 400 + position.measure * 100 + position.quant;
      });

      render(
        <svg>
          <ChordTrack {...defaultProps} resolveX={resolveX} />
        </svg>
      );

      expect(screen.getByTestId('chord-symbol-chord-1')).toHaveAttribute('data-x', '400');
      expect(screen.getByTestId('chord-symbol-chord-2')).toHaveAttribute('data-x', '424');
      expect(screen.getByTestId('chord-symbol-chord-3')).toHaveAttribute('data-x', '448');
    });

    describe('engraved bounds clearance', () => {
      const base = createMockLayout(new Map([[0, 60]]));
      // Stem/beam ink reaches y=0 even though the notehead is at y=60.
      const layoutWithHighNote: ScoreLayout = {
        ...base,
        vertical: { ...base.vertical, top: -CONFIG.baseY },
      };
      it('keeps all labels aligned above stems rather than just above noteheads', () => {
        render(
          <svg>
            <ChordTrack {...defaultProps} layout={layoutWithHighNote} />
          </svg>
        );
        expect(screen.getByTestId('chord-track')).toHaveAttribute('transform', 'translate(0, -30)');
        // eslint-disable-next-line testing-library/no-node-access
        expect(screen.getByTestId('chord-symbol-chord-1').parentElement).toHaveAttribute(
          'transform',
          'translate(0, 0)'
        );
      });

      it('does not apply scroll-layout chord Y offsets in page view', () => {
        render(
          <svg>
            <ChordTrack {...defaultProps} layout={layoutWithHighNote} pageTrackY={500} />
          </svg>
        );

        expect(screen.getByTestId('chord-track')).toHaveAttribute('transform', 'translate(0, 500)');
        // eslint-disable-next-line testing-library/no-node-access
        expect(screen.getByTestId('chord-symbol-chord-1').parentElement).toHaveAttribute(
          'transform',
          'translate(0, 0)'
        );
      });
    });

    it('marks selected chord correctly', () => {
      render(
        <svg>
          <ChordTrack {...defaultProps} selectedChordId="chord-2" />
        </svg>
      );

      expect(screen.getByTestId('chord-symbol-chord-1')).toHaveAttribute('data-selected', 'false');
      expect(screen.getByTestId('chord-symbol-chord-2')).toHaveAttribute('data-selected', 'true');
      expect(screen.getByTestId('chord-symbol-chord-3')).toHaveAttribute('data-selected', 'false');
    });

    it('renders with correct aria-label for region', () => {
      render(
        <svg>
          <ChordTrack {...defaultProps} />
        </svg>
      );

      const region = screen.getByRole('region', { name: /chord symbols/i });
      expect(region).toBeInTheDocument();
    });

    it('renders empty track when no chords provided', () => {
      render(
        <svg>
          <ChordTrack {...defaultProps} chords={[]} />
        </svg>
      );

      const region = screen.getByRole('region', { name: /chord symbols/i });
      expect(region).toBeInTheDocument();
      expect(screen.queryByTestId(/chord-symbol-/)).not.toBeInTheDocument();
    });
  });

  describe('chord click interactions', () => {
    it('calls onChordClick when clicking on existing chord', () => {
      const onChordClick = jest.fn();

      render(
        <svg data-testid="test-svg">
          <ChordTrack {...defaultProps} onChordClick={onChordClick} />
        </svg>
      );

      const hitArea = screen.getByTestId('chord-track-hit-area');

      // Set mock coordinates to return position at chord-1 (quant 0 -> x=50)
      setMockCoordinates(50, 0);

      fireEvent.click(hitArea, { clientX: 50, clientY: 0 });

      expect(onChordClick).toHaveBeenCalledWith('chord-1');
    });

    it('calls onChordSelect when CMD/CTRL+clicking on chord', () => {
      const onChordSelect = jest.fn();
      const onChordClick = jest.fn();

      render(
        <svg data-testid="test-svg">
          <ChordTrack {...defaultProps} onChordClick={onChordClick} onChordSelect={onChordSelect} />
        </svg>
      );

      const hitArea = screen.getByTestId('chord-track-hit-area');

      setMockCoordinates(50, 0);

      fireEvent.click(hitArea, { clientX: 50, clientY: 0, metaKey: true });

      expect(onChordSelect).toHaveBeenCalledWith('chord-1');
      expect(onChordClick).not.toHaveBeenCalled();
    });

    it('calls onChordSelect when CTRL+clicking on chord (Windows)', () => {
      const onChordSelect = jest.fn();
      const onChordClick = jest.fn();

      render(
        <svg data-testid="test-svg">
          <ChordTrack {...defaultProps} onChordClick={onChordClick} onChordSelect={onChordSelect} />
        </svg>
      );

      const hitArea = screen.getByTestId('chord-track-hit-area');

      setMockCoordinates(50, 0);

      fireEvent.click(hitArea, { clientX: 50, clientY: 0, ctrlKey: true });

      expect(onChordSelect).toHaveBeenCalledWith('chord-1');
      expect(onChordClick).not.toHaveBeenCalled();
    });
  });

  describe('empty space click', () => {
    it('calls onEmptyClick when clicking empty space at valid position', () => {
      const onEmptyClick = jest.fn();

      // Add valid positions including measure 1, quant 8 (no chord there)
      const validPositions = new Map([
        [0, new Set([0, 24, 48])],
        [1, new Set([8])],
      ]);

      render(
        <svg data-testid="test-svg">
          <ChordTrack
            {...defaultProps}
            validPositions={validPositions}
            onEmptyClick={onEmptyClick}
          />
        </svg>
      );

      const hitArea = screen.getByTestId('chord-track-hit-area');

      // Click at global quant 72 which is measure 1, quant 8 (x = 50 + 72*2 = 194)
      setMockCoordinates(194, 0);

      fireEvent.click(hitArea, { clientX: 194, clientY: 0 });

      expect(onEmptyClick).toHaveBeenCalledWith({ measure: 1, quant: 8 });
    });

    it('uses the page coordinate resolver for empty-position hit testing', () => {
      const onEmptyClick = jest.fn();
      const validPositions = new Map([[1, new Set([8])]]);
      const resolveX = jest.fn((position: { measure: number; quant: number }) => {
        return position.measure === 1 && position.quant === 8 ? 320 : null;
      });

      render(
        <svg data-testid="test-svg">
          <ChordTrack
            {...defaultProps}
            chords={[]}
            validPositions={validPositions}
            resolveX={resolveX}
            onEmptyClick={onEmptyClick}
          />
        </svg>
      );

      const hitArea = screen.getByTestId('chord-track-hit-area');
      setMockCoordinates(320, 0);

      fireEvent.click(hitArea, { clientX: 320, clientY: 0 });

      expect(onEmptyClick).toHaveBeenCalledWith({ measure: 1, quant: 8 });
    });

    it('does not call onEmptyClick when clicking far from valid quants', () => {
      const onEmptyClick = jest.fn();

      render(
        <svg data-testid="test-svg">
          <ChordTrack {...defaultProps} onEmptyClick={onEmptyClick} />
        </svg>
      );

      const hitArea = screen.getByTestId('chord-track-hit-area');

      // Click far from any valid quant (x = 500)
      setMockCoordinates(500, 0);

      fireEvent.click(hitArea, { clientX: 500, clientY: 0 });

      expect(onEmptyClick).not.toHaveBeenCalled();
    });
  });

  describe('editing state', () => {
    it('shows ChordInput when editingChordId matches a chord', () => {
      render(
        <svg>
          <ChordTrack {...defaultProps} editingChordId="chord-2" />
        </svg>
      );

      expect(screen.getByTestId('chord-input')).toBeInTheDocument();
      // The chord symbol should not be rendered when editing
      expect(screen.queryByTestId('chord-symbol-chord-2')).not.toBeInTheDocument();
      // Other chords should still be visible
      expect(screen.getByTestId('chord-symbol-chord-1')).toBeInTheDocument();
      expect(screen.getByTestId('chord-symbol-chord-3')).toBeInTheDocument();
    });

    it('shows ChordInput at correct position when editing', () => {
      render(
        <svg>
          <ChordTrack {...defaultProps} editingChordId="chord-2" />
        </svg>
      );

      // chord-2 is at quant 24 -> x = 98
      const input = screen.getByTestId('chord-input');
      expect(input).toHaveAttribute('data-x', '98');
    });

    it('passes chord symbol as initialValue when editing existing chord', () => {
      render(
        <svg>
          <ChordTrack {...defaultProps} editingChordId="chord-2" />
        </svg>
      );

      const inputField = screen.getByTestId('chord-input-field');
      expect(inputField).toHaveValue('Am7');
    });

    it('uses initialValue prop when provided for editing', () => {
      render(
        <svg>
          <ChordTrack {...defaultProps} editingChordId="chord-2" initialValue="G" />
        </svg>
      );

      const inputField = screen.getByTestId('chord-input-field');
      expect(inputField).toHaveValue('G');
    });

    it('shows ChordInput for new chord creation', () => {
      render(
        <svg>
          <ChordTrack
            {...defaultProps}
            editingChordId="new"
            creatingAt={{ measure: 1, quant: 8 }}
          />
        </svg>
      );

      expect(screen.getByTestId('chord-input')).toBeInTheDocument();
      // Input for new chord should be at global quant 72 (measure 1 * 64 + quant 8) -> x = 194
      expect(screen.getByTestId('chord-input')).toHaveAttribute('data-x', '194');
    });

    it('passes empty string as initialValue for new chord', () => {
      render(
        <svg>
          <ChordTrack
            {...defaultProps}
            editingChordId="new"
            creatingAt={{ measure: 1, quant: 8 }}
          />
        </svg>
      );

      const inputField = screen.getByTestId('chord-input-field');
      expect(inputField).toHaveValue('');
    });
  });

  describe('edit callbacks', () => {
    it('calls onEditComplete with chord id and value when editing completes', () => {
      const onEditComplete = jest.fn();

      render(
        <svg>
          <ChordTrack {...defaultProps} editingChordId="chord-1" onEditComplete={onEditComplete} />
        </svg>
      );

      const inputField = screen.getByTestId('chord-input-field');
      fireEvent.change(inputField, { target: { value: 'Fmaj7' } });
      fireEvent.keyDown(inputField, { key: 'Enter' });

      expect(onEditComplete).toHaveBeenCalledWith('chord-1', 'Fmaj7');
    });

    it('calls onEditComplete with null id for new chord creation', () => {
      const onEditComplete = jest.fn();

      render(
        <svg>
          <ChordTrack
            {...defaultProps}
            editingChordId="new"
            creatingAt={{ measure: 1, quant: 8 }}
            onEditComplete={onEditComplete}
          />
        </svg>
      );

      const inputField = screen.getByTestId('chord-input-field');
      fireEvent.change(inputField, { target: { value: 'G7' } });
      fireEvent.keyDown(inputField, { key: 'Enter' });

      expect(onEditComplete).toHaveBeenCalledWith(null, 'G7');
    });

    it('calls onEditCancel when Escape pressed', () => {
      const onEditCancel = jest.fn();

      render(
        <svg>
          <ChordTrack {...defaultProps} editingChordId="chord-1" onEditCancel={onEditCancel} />
        </svg>
      );

      const inputField = screen.getByTestId('chord-input-field');
      fireEvent.keyDown(inputField, { key: 'Escape' });

      expect(onEditCancel).toHaveBeenCalled();
    });

    it('calls onDelete when Delete pressed during edit', () => {
      const onDelete = jest.fn();

      render(
        <svg>
          <ChordTrack {...defaultProps} editingChordId="chord-1" onDelete={onDelete} />
        </svg>
      );

      const inputField = screen.getByTestId('chord-input-field');
      fireEvent.keyDown(inputField, { key: 'Delete' });

      expect(onDelete).toHaveBeenCalledWith('chord-1');
    });

    it('calls onNavigateNext on Tab during edit', () => {
      const onNavigateNext = jest.fn();

      render(
        <svg>
          <ChordTrack {...defaultProps} editingChordId="chord-1" onNavigateNext={onNavigateNext} />
        </svg>
      );

      const inputField = screen.getByTestId('chord-input-field');
      fireEvent.change(inputField, { target: { value: 'Cmaj7' } });
      fireEvent.keyDown(inputField, { key: 'Tab' });

      expect(onNavigateNext).toHaveBeenCalledWith('chord-1', 'Cmaj7');
    });

    it('calls onNavigatePrevious on Shift+Tab during edit', () => {
      const onNavigatePrevious = jest.fn();

      render(
        <svg>
          <ChordTrack
            {...defaultProps}
            editingChordId="chord-1"
            onNavigatePrevious={onNavigatePrevious}
          />
        </svg>
      );

      const inputField = screen.getByTestId('chord-input-field');
      fireEvent.change(inputField, { target: { value: 'Cmaj7' } });
      fireEvent.keyDown(inputField, { key: 'Tab', shiftKey: true });

      expect(onNavigatePrevious).toHaveBeenCalledWith('chord-1', 'Cmaj7');
    });
  });

  describe('preview ghost chord', () => {
    it('does not show preview when editing', () => {
      render(
        <svg data-testid="test-svg">
          <ChordTrack
            {...defaultProps}
            editingChordId="new"
            creatingAt={{ measure: 1, quant: 8 }}
          />
        </svg>
      );

      const previewGhost = screen.queryByTestId('chord-preview-ghost');
      expect(previewGhost).not.toBeInTheDocument();
    });

    it('does not show preview over existing chord positions', () => {
      // When not editing and not hovering, there should be no preview
      render(
        <svg data-testid="test-svg">
          <ChordTrack {...defaultProps} />
        </svg>
      );

      // Initially no preview ghost
      const previewGhost = screen.queryByTestId('chord-preview-ghost');
      expect(previewGhost).not.toBeInTheDocument();
    });
  });

  describe('mouse leave behavior', () => {
    it('clears hover state on mouse leave', () => {
      render(
        <svg data-testid="test-svg">
          <ChordTrack {...defaultProps} />
        </svg>
      );

      const hitArea = screen.getByTestId('chord-track-hit-area');

      // First hover to set state
      setMockCoordinates(50, 0);
      fireEvent.mouseMove(hitArea, { clientX: 50, clientY: 0 });

      // Then leave
      fireEvent.mouseLeave(hitArea);

      // Check that no chord is hovered (data-hovered should be false for all)
      const chord1 = screen.getByTestId('chord-symbol-chord-1');
      expect(chord1).toHaveAttribute('data-hovered', 'false');
    });
  });

  describe('track positioning', () => {
    it('computes trackY from layout and applies transform', () => {
      // With default layout (staff at CONFIG.baseY=80, no notes),
      // trackY = staffTop - MIN_DISTANCE_FROM_STAFF = 80 - 40 = 40
      render(
        <svg data-testid="test-svg">
          <ChordTrack {...defaultProps} />
        </svg>
      );

      const trackGroup = screen.getByTestId('chord-track');

      // Default trackY = CONFIG.baseY (80) - MIN_DISTANCE_FROM_STAFF (40) = 40
      expect(trackGroup).toHaveAttribute('transform', 'translate(0, 40)');
    });

    it('positions track higher when notes are high', () => {
      // Create layout with a high note (lower Y value)
      const highNoteY = 30; // Very high on screen
      const noteMap = new Map([[0, highNoteY]]);
      const layoutWithHighNote = createMockLayout(noteMap);

      render(
        <svg data-testid="test-svg">
          <ChordTrack {...defaultProps} layout={layoutWithHighNote} />
        </svg>
      );

      const trackGroup = screen.getByTestId('chord-track');

      // Clearance includes half the centered label height: 30 - 20 - 10 = 0.
      expect(trackGroup).toHaveAttribute('transform', 'translate(0, 0)');
    });
  });

  describe('hit band', () => {
    // hitBandHalfHeight 20; a note's hit area reaches HIT_AREA.HEIGHT / 2 + noteHitGap = 8
    // above and below its centre.
    describe('clipHitBand', () => {
      it('keeps the full band when no note is near it', () => {
        expect(clipHitBand([], 40)).toEqual({ y: -20, height: 40 });
        expect(clipHitBand([100, 5], 40)).toEqual({ y: -20, height: 40 });
      });

      it('clips the bottom edge above a note intruding from below', () => {
        // Band 10..50, note 50 reaches up to 42
        expect(clipHitBand([50], 30)).toEqual({ y: -20, height: 32 });
      });

      it('clips the top edge below a note intruding from above', () => {
        // Band 20..60, note 15 reaches down to 23
        expect(clipHitBand([15], 40)).toEqual({ y: -17, height: 37 });
      });

      it('widens to symbols in a large font, and still yields to the notes', () => {
        // Half-height 0.6 * 60 = 36: band 4..76, note 70 reaches up to 62
        expect(clipHitBand([], 40, 60)).toEqual({ y: -36, height: 72 });
        expect(clipHitBand([70], 40, 60)).toEqual({ y: -36, height: 58 });
      });

      it('collapses instead of covering notes that leave no room', () => {
        // Band 20..60, note 30 reaches down to 38, note 45 reaches up to 37
        expect(clipHitBand([30, 45], 40)).toEqual({ y: -2, height: 0 });
      });
    });

    it('ends the hit rect above the highest note in scroll view', () => {
      // Track baseline is 0; its full hit band -20..20 clears the note hit area at 22.
      render(
        <svg data-testid="test-svg">
          <ChordTrack {...defaultProps} layout={createMockLayout(new Map([[0, 30]]))} />
        </svg>
      );

      const hitArea = screen.getByTestId('chord-track-hit-area');
      expect(hitArea).toHaveAttribute('y', '-20');
      expect(hitArea).toHaveAttribute('height', '40');
    });

    it('ends the hit rect above the highest note of the system in page view', () => {
      // Band 20..60 around the given baseline, note hit area top at 42
      render(
        <svg data-testid="test-svg">
          <ChordTrack {...defaultProps} pageTrackY={40} pageNoteYs={[50, 70]} />
        </svg>
      );

      const hitArea = screen.getByTestId('chord-track-hit-area');
      expect(hitArea).toHaveAttribute('y', '-20');
      expect(hitArea).toHaveAttribute('height', '22');
    });
  });
});
