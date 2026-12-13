import React from 'react';
import { Score, Selection, RiffScoreConfig } from '@/types';
import type { PlaybackState } from '@/api.types';
import { Command } from '@/commands/types';
import { SelectionEngine } from '@/engines/SelectionEngine';
import { ScoreHistoryGroup, ScoreToolsGroup } from '@/hooks/score/types';

/**
 * Shared context available to all API method factories.
 * Allows modular API methods to interact with the core engine.
 */
export interface APIContext {
  /** Render-synchronized score snapshot; use getScore() for synchronous API reads. */
  scoreRef: React.MutableRefObject<Score>;

  /** Mutable ref to the latest selection state (authoritative) */
  selectionRef: React.MutableRefObject<Selection>;

  /** Synchronous getter for latest score state */
  getScore: () => Score;

  /** Document revision; advances with every committed score change */
  getRevision: () => number;

  /** Synchronous getter for latest selection state */
  getSelection: () => Selection;

  /** Current entry tools used when navigation creates a ghost cursor. */
  getEntryState: () => Pick<
    ScoreToolsGroup,
    'activeDuration' | 'isDotted' | 'activeAccidental' | 'inputMode'
  >;

  /** Helper to synchronize selection state between Ref and Engine */
  syncSelection: (sel: Selection) => void;

  /** Command dispatcher */
  dispatch: React.Dispatch<Command>;

  /** Selection engine instance */
  selectionEngine: SelectionEngine;

  /** History API (undo/redo/transactions) */
  history: ScoreHistoryGroup;

  /** Current configuration */
  config: RiffScoreConfig;
  interaction?: import('@/services/InteractionConfigStore').InteractionConfigStore;

  /** UI / Editor State Setters (always provided by useScoreAPI) */
  setTheme: (name: string) => void;
  setZoom: (zoom: number) => void;
  setInputMode: (mode: 'note' | 'rest') => void;
  /** Sets the length, dot and accidental of the next entered note; values are already checked. */
  setEntry: ScoreToolsGroup['setEntry'];

  /** Playback controls (from usePlayback hook) */
  playback?: {
    playScore: (measureIndex?: number, quant?: number, pass?: number) => Promise<void>;
    stopPlayback: () => void;
    pausePlayback: () => void;
    isPlaying: boolean;
    getIsPlaying?: () => boolean;
    getPosition?: () => Omit<PlaybackState, 'isPlaying'>;
    playbackPosition?: { measureIndex: number | null; quant: number | null; pass?: number };
    seekPlayback?: (measureIndex: number, quant?: number) => void;
    setInstrument?: (instrument: import('@/engines/toneEngine').InstrumentType) => void;
  };

  /** Internal: Report operation result (success/warning/error) */
  setResult: (result: Omit<import('@/api.types').Result, 'timestamp'>) => void;

  /** Internal: Check if debug mode is enabled */
  debugMode: boolean;
}
