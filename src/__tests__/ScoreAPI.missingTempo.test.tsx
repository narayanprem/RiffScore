/**
 * A file that names no tempo: the score has none either, so exporting it invents nothing, while
 * the toolbar and playback use the default of 120. A tempo that is set is written.
 */
import React from 'react';
import { act, render, renderHook, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { RiffScore } from '../RiffScore';
import type { MusicEditorAPI } from '../api.types';
import { scheduleScorePlayback } from '../engines/toneEngine';
import { useExport } from '../hooks/api';
import { createDefaultScore } from '../types';

jest.mock('../hooks/audio/useMIDI', () => ({ useMIDI: () => ({ midiStatus: {} }) }));
jest.mock('../engines/toneEngine', () => ({
  ...jest.requireActual('../engines/toneEngine'),
  initTone: jest.fn().mockResolvedValue(undefined),
  scheduleScorePlayback: jest.fn(),
  playNote: jest.fn(),
}));

const ABC = 'X:1\nT:Slow Air\nM:4/4\nL:1/4\nK:C\nC D E F | G4 |]\n';
const XML = `<?xml version="1.0"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Voice</part-name></score-part></part-list>
  <part id="P1"><measure number="1">
    <attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
    <note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note>
  </measure></part>
</score-partwise>`;

const ABC_TEMPO = /^Q:.*$/m;
const XML_TEMPO = /<metronome>|<sound/;

const mount = (id: string) => {
  render(<RiffScore id={id} />);
  return window.riffScore.get(id) as MusicEditorAPI;
};
const tempoInput = () => screen.getByRole('textbox', { name: /tempo/i });

describe('a file without a tempo', () => {
  test.each([
    ['abc', ABC],
    ['musicxml', XML],
  ] as const)('imported from %s, is exported without one', (format, text) => {
    const api = mount(`no-tempo-${format}`);
    act(() => void api.import(format, text));
    expect(api.getScore().bpm).toBeUndefined();
    expect(api.export('abc')).not.toMatch(ABC_TEMPO);
    expect(api.export('musicxml')).not.toMatch(XML_TEMPO);
  });

  test('shows and plays the default tempo', async () => {
    const user = userEvent.setup();
    const api = mount('no-tempo-play');
    act(() => void api.import('abc', ABC));
    expect(tempoInput()).toHaveValue('120');

    await user.click(screen.getByRole('button', { name: 'Play' }));
    await waitFor(() => expect(scheduleScorePlayback).toHaveBeenCalled());
    expect((scheduleScorePlayback as jest.Mock).mock.calls[0][2]).toBe(120);
  });

  test('writes a tempo once one is set, the default value included, and undo takes it back', () => {
    const api = mount('no-tempo-set');
    act(() => void api.import('abc', ABC));
    act(() => void api.setBpm(120));
    expect(api.export('abc').match(ABC_TEMPO)?.[0]).toBe('Q:1/4=120');
    expect(api.export('musicxml')).toContain('<sound tempo="120"/>');

    act(() => void api.undo());
    expect(api.export('abc')).not.toMatch(ABC_TEMPO);
    expect(api.export('musicxml')).not.toMatch(XML_TEMPO);
  });
});

describe('the ABC export of the file menu', () => {
  /** The Q: field written for a score, with the toolbar at `toolbarBpm`. */
  const tempoField = async (scoreBpm: number | undefined, toolbarBpm: number) => {
    userEvent.setup(); // provides the clipboard
    const { result } = renderHook(() =>
      useExport({ ...createDefaultScore(), bpm: scoreBpm }, toolbarBpm)
    );
    await act(() => result.current.copyToClipboard('abc'));
    return (await navigator.clipboard.readText()).match(ABC_TEMPO)?.[0];
  };

  test('writes the toolbar tempo, unless it is only the default of a score that has none', async () => {
    expect(await tempoField(undefined, 120)).toBeUndefined();
    expect(await tempoField(undefined, 90)).toBe('Q:1/4=90');
    expect(await tempoField(120, 120)).toBe('Q:1/4=120');
    expect(await tempoField(120, 90)).toBe('Q:1/4=90');
  });
});
