import { useState, useEffect, useRef } from 'react';
import { requestMIDIAccess, setupMIDIListeners, midiNoteToPitch } from '@/engines/midiEngine';
import { playNote } from '@/engines/toneEngine';
import { Score, getActiveStaff } from '@/types';
import { deriveAccidental } from '@/services/MusicService';

export type Accidental = 'sharp' | 'flat' | 'natural' | null;

const NO_DEVICE = { connected: false, deviceName: null, error: null };

export const useMIDI = (
  addChordCallback: (
    measureIndex: number,
    notes: { pitch: string; accidental: Accidental }[],
    duration: string,
    isDotted: boolean
  ) => void,
  activeDuration: string,
  isDotted: boolean,
  activeAccidental: Accidental,
  scoreRef: React.MutableRefObject<Score>,
  enabled = true,
  ownsInput?: () => boolean,
  enableAudio = true
) => {
  const [midiStatus, setMidiStatus] = useState<{
    connected: boolean;
    deviceName: string | null;
    error: string | null;
  }>(NO_DEVICE);

  const ownsInputRef = useRef(ownsInput);
  useEffect(() => {
    ownsInputRef.current = ownsInput;
  }, [ownsInput]);

  const midiCleanupRef = useRef<(() => void) | null>(null);
  const midiChordBuffer = useRef<{ pitch: string; accidental: Accidental }[]>([]);
  const midiChordTimer = useRef<NodeJS.Timeout | null>(null);

  // Refs to access latest state in callbacks
  const activeDurationRef = useRef(activeDuration);
  const isDottedRef = useRef(isDotted);
  const activeAccidentalRef = useRef(activeAccidental);
  const addChordRef = useRef(addChordCallback);
  const enableAudioRef = useRef(enableAudio);

  useEffect(() => {
    activeDurationRef.current = activeDuration;
  }, [activeDuration]);
  useEffect(() => {
    isDottedRef.current = isDotted;
  }, [isDotted]);
  useEffect(() => {
    activeAccidentalRef.current = activeAccidental;
  }, [activeAccidental]);
  useEffect(() => {
    addChordRef.current = addChordCallback;
  }, [addChordCallback]);
  useEffect(() => {
    enableAudioRef.current = enableAudio;
  }, [enableAudio]);

  useEffect(() => {
    if (!enabled) return;
    let disposed = false;
    const initMIDI = async () => {
      const { inputs, access, error } = await requestMIDIAccess();
      if (disposed) return;
      if (error) {
        setMidiStatus({ connected: false, deviceName: null, error });
        return;
      }
      if (inputs.length === 0) {
        setMidiStatus(NO_DEVICE);
        return;
      }
      const device = inputs[0];
      setMidiStatus({ connected: true, deviceName: device.name || 'MIDI Device', error: null });

      const CHORD_WINDOW_MS = 50;

      const commitChord = () => {
        if (midiChordBuffer.current.length === 0) return;
        const notes = [...midiChordBuffer.current];
        midiChordBuffer.current = [];

        if (ownsInputRef.current && !ownsInputRef.current()) return;

        // Play tones
        // const keySignature = ... (unused)
        if (enableAudioRef.current) notes.forEach((n) => playNote(n.pitch));

        // Add chord
        if (addChordRef.current && scoreRef.current) {
          const currentScore = scoreRef.current;
          const targetMeasureIndex = getActiveStaff(currentScore).measures.length - 1;
          // MIDI pitches from Tonal already carry their enharmonic spelling, so
          // the `accidental` mirror is DERIVED from the pitch (contract C1) and
          // never overridden by the toolbar's active accidental. The toolbar
          // accidental is only a defensive fallback if a pitch is unspellable.
          addChordRef.current(
            targetMeasureIndex,
            notes.map((n) => ({
              pitch: n.pitch,
              accidental: deriveAccidental(n.pitch) ?? activeAccidentalRef.current,
            })),
            activeDurationRef.current,
            isDottedRef.current
          );
        }
      };

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const cleanup = setupMIDIListeners(access as any, (midiNote: number, _velocity: number) => {
        if (ownsInputRef.current && !ownsInputRef.current()) return;
        const pitch = midiNoteToPitch(midiNote);
        // Valid range check could be here if needed

        midiChordBuffer.current.push({ pitch, accidental: null });

        if (midiChordTimer.current) clearTimeout(midiChordTimer.current);
        midiChordTimer.current = setTimeout(commitChord, CHORD_WINDOW_MS);
      });
      midiCleanupRef.current = cleanup;
    };

    initMIDI();

    return () => {
      disposed = true;
      if (midiChordTimer.current) clearTimeout(midiChordTimer.current);
      midiChordBuffer.current = [];
      if (midiCleanupRef.current) midiCleanupRef.current();
      setMidiStatus(NO_DEVICE);
    };
    // scoreRef is intentionally omitted - it's stable and only used in callbacks
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled]);

  return { midiStatus };
};
