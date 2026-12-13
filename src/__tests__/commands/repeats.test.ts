/**
 * Repeat signs and endings under editing: the commands that set them, and the structural edits
 * (measures added and removed, a new meter) that must leave them on the music they were on.
 */
import { AddMeasureCommand, DeleteMeasureCommand } from '@/commands/MeasureCommands';
import {
  RemoveEndingCommand,
  RemoveRepeatSignCommand,
  SetEndingCommand,
  SetRepeatSignCommand,
} from '@/commands/RepeatCommands';
import { SetGrandStaffCommand } from '@/commands/SetGrandStaffCommand';
import { SetTimeSignatureCommand } from '@/commands/SetTimeSignatureCommand';
import { Command } from '@/commands/types';
import { getBarLengths } from '@/services/MeasureTiming';
import { getPlaybackOrder } from '@/services/repeats/PlaybackOrder';
import { Measure, Score, ScoreEvent } from '@/types';
import { sumQuants } from '@/utils/tuplet';
import { end, ending, scoreWithRepeats, start } from '../fixtures/repeats';

/** Executes the command, and checks that undo gives back the very score it was given. */
const apply = (command: Command, score: Score): Score => {
  const next = command.execute(score);
  expect(command.undo(next)).toEqual(score);
  expect(command.execute(score).repeatSigns).toEqual(next.repeatSigns); // redo
  return next;
};

describe('repeat commands', () => {
  test('set and remove a sign', () => {
    const signed = apply(new SetRepeatSignCommand(end(1, 3)), scoreWithRepeats(3));
    expect(signed.repeatSigns).toEqual([end(1, 3)]);
    const recounted = apply(new SetRepeatSignCommand(end(1)), signed);
    expect(recounted.repeatSigns).toEqual([end(1)]);
    expect(apply(new RemoveRepeatSignCommand('end', 1), recounted)).toEqual(scoreWithRepeats(3));
  });

  test('set and remove an ending', () => {
    const first = apply(new SetEndingCommand(ending([1], 1)), scoreWithRepeats(3, [end(1)]));
    const second = apply(new SetEndingCommand(ending([2], 2)), first);
    expect(second.endings).toEqual([ending([1], 1), ending([2], 2)]);
    expect(apply(new RemoveEndingCommand(1), second).endings).toEqual([ending([2], 2)]);
  });
});

describe('measures added and removed', () => {
  const score = scoreWithRepeats(5, [start(1), end(2, 3)], [ending([1, 2], 2), ending([3], 3)]);

  test('a measure added inside the repeat is repeated with it', () => {
    const next = apply(new AddMeasureCommand(2), score);
    expect(next.repeatSigns).toEqual([start(1), end(3, 3)]);
    expect(next.endings).toEqual([ending([1, 2], 3), ending([3], 4)]);
  });

  test('a measure added at the end is outside it', () => {
    const next = apply(new AddMeasureCommand(), score);
    expect(next.repeatSigns).toEqual(score.repeatSigns);
    expect(next.endings).toEqual(score.endings);
  });

  test('the music left of a repeat stays repeated when a measure is removed', () => {
    const next = apply(new DeleteMeasureCommand(1), score);
    expect(next.repeatSigns).toEqual([start(1), end(1, 3)]);
    expect(next.endings).toEqual([ending([1, 2], 1), ending([3], 2)]);
  });

  test('a score without repeats gains no repeat fields', () => {
    expect(apply(new AddMeasureCommand(0), scoreWithRepeats(2))).not.toHaveProperty('repeatSigns');
    expect(apply(new DeleteMeasureCommand(0), scoreWithRepeats(2))).not.toHaveProperty('endings');
  });
});

describe('a second staff', () => {
  test('shares the repeats', () => {
    const score = scoreWithRepeats(2, [end(1)]);
    expect(apply(new SetGrandStaffCommand(), score).repeatSigns).toEqual([end(1)]);
  });
});

describe('a new meter', () => {
  const PITCHES = ['C4', 'D4', 'E4', 'F4', 'G4', 'A4', 'B4', 'C5', 'D5', 'E5', 'F5', 'G5'];

  const quarters = (id: string, pitches: string[]): Measure => ({
    id,
    events: pitches.map(
      (pitch, index): ScoreEvent => ({
        id: `${id}-${index}`,
        duration: 'quarter',
        dotted: false,
        notes: [{ id: `${id}-${index}-n`, pitch }],
      })
    ),
  });

  /** Three 4/4 measures of quarters, the middle one repeated. */
  const score = (): Score => {
    const base = scoreWithRepeats(0, [start(1), end(1)]);
    const measures = [0, 1, 2].map((m) => quarters(`m${m}`, PITCHES.slice(m * 4, m * 4 + 4)));
    return { ...base, staves: [{ ...base.staves[0], measures }] };
  };

  /** The pitches heard, every pass written out; a tied-on note is heard once. */
  const heard = (s: Score): (string | null)[] => {
    const played = getPlaybackOrder(s).flatMap(
      ({ measureIndex }) => s.staves[0].measures[measureIndex].events
    );
    return played
      .filter((_, index) => !played[index - 1]?.notes[0].tied)
      .map((event) => event.notes[0].pitch);
  };

  test.each(['3/4', '2/4', '6/8', '6/4'])('%s repeats the same notes', (meter) => {
    const before = score();
    const after = apply(new SetTimeSignatureCommand(meter), before);
    expect(heard(after)).toEqual(heard(before));
  });

  test('a measure the repeat sign cuts short is marked as short', () => {
    const { staves, repeatSigns } = apply(new SetTimeSignatureCommand('3/4'), score());
    // Four quarters to each section: a full measure, then one beat before the next sign.
    const lengths = staves[0].measures.map((measure) => sumQuants(measure.events).quants);
    expect(lengths).toEqual([48, 16, 48, 16, 48, 16]);
    expect(staves[0].measures.map((measure) => !!measure.isPickup)).toEqual([
      false,
      true,
      false,
      true,
      false,
      false,
    ]);
    expect(repeatSigns).toEqual([start(2), end(3)]);
  });

  test('a measure is short on every staff, also on one that rests', () => {
    const grand = score();
    const resting = [0, 1, 2].map((m) => ({ id: `b${m}`, events: [] }));
    grand.staves.unshift({ ...grand.staves[0], id: 'staff-2', measures: resting });
    const { staves } = apply(new SetTimeSignatureCommand('3/4'), grand);
    for (const staff of staves) {
      expect(staff.measures.map((measure) => !!measure.isPickup)).toEqual([
        false,
        true,
        false,
        true,
        false,
        false,
      ]);
    }
  });

  test('a measure one staff fills is not short', () => {
    const grand = score();
    const lower = [0, 1, 2].map((m) => quarters(`b${m}`, ['C3', 'D3']));
    grand.staves.push({ ...grand.staves[0], id: 'staff-2', measures: lower });
    const { staves } = apply(new SetTimeSignatureCommand('2/4'), grand);
    expect(staves.flatMap((staff) => staff.measures).some((m) => m.isPickup)).toBe(false);
  });

  test('a tie across a sign survives', () => {
    const tied = score();
    tied.staves[0].measures[0].events[3].notes[0].tied = true;
    tied.staves[0].measures[1].events[0].notes[0].pitch = 'F4';
    const { staves } = apply(new SetTimeSignatureCommand('2/4'), tied);
    expect(staves[0].measures[1].events[1].notes[0].tied).toBe(true);
  });

  test('staves stay level section by section', () => {
    const uneven = score();
    uneven.endings = [ending([1], 1), ending([2], 2)];
    uneven.staves.push({
      ...uneven.staves[0],
      id: 'staff-2',
      measures: [quarters('b0', ['C3']), quarters('b1', ['D3']), quarters('b2', ['E3'])],
    });
    const next = apply(new SetTimeSignatureCommand('2/4'), uneven);
    expect(next.staves.map((staff) => staff.measures.length)).toEqual([6, 6]);
    expect(next.staves[1].measures.map((measure) => measure.events[0]?.notes[0].pitch)).toEqual([
      'C3',
      undefined,
      'D3',
      undefined,
      'E3',
      undefined,
    ]);
    expect(next.endings).toEqual([ending([1], 2, 3), ending([2], 4, 5)]);
  });

  test('a last measure that gives back the pickup stays short', () => {
    const base = scoreWithRepeats(0);
    const withPickup: Score = {
      ...base,
      staves: [
        {
          ...base.staves[0],
          measures: [
            { ...quarters('m0', ['G4']), isPickup: true },
            quarters('m1', ['C5', 'B4', 'A4', 'G4']),
            { ...quarters('m2', ['C5', 'C5', 'C5']), isPickup: true },
          ],
        },
      ],
    };
    const { staves } = apply(new SetTimeSignatureCommand('6/4'), withPickup);
    expect(staves[0].measures.map((measure) => !!measure.isPickup)).toEqual([true, false, true]);
  });

  test('a last measure that goes back is short like the others', () => {
    const repeated = { ...score(), repeatSigns: [start(1), end(2)] };
    const { staves, repeatSigns } = apply(new SetTimeSignatureCommand('3/4'), repeated);
    expect(repeatSigns).toEqual([start(2), end(4)]);
    expect(staves[0].measures.map((measure) => !!measure.isPickup)).toEqual([
      false,
      true,
      false,
      false,
      true,
    ]);
  });

  test.each([
    ['one measure becomes two', '4/4', '3/4', [['C4', 'D4', 'E4', 'F4']], [48, 16]],
    ['two measures become one', '2/4', '4/4', [['C4', 'D4'], ['E4']], [64]],
  ])('the last measure with its sign when %s', (_, timeSignature, meter, bars, spans) => {
    const base = { ...score(), timeSignature, repeatSigns: [end(bars.length - 1)] };
    const measures = bars.map((pitches, m) => quarters(`m${m}`, pitches));
    measures[bars.length - 1].isPickup = bars.length > 1;
    const before = { ...base, staves: [{ ...base.staves[0], measures }] };
    const after = apply(new SetTimeSignatureCommand(meter), before);
    expect(getBarLengths(after).map(({ span }) => span)).toEqual(spans);
  });

  test('what is past the end of the score is let go', () => {
    const stray = {
      ...score(),
      repeatSigns: [end(1), end(9)],
      endings: [ending([1], 1), ending([2], 2, 5), ending([1], 8)],
    };
    const next = new SetTimeSignatureCommand('2/4').execute(stray);
    expect(next.repeatSigns).toEqual([end(3)]);
    expect(next.endings).toEqual([ending([1], 2, 3), ending([2], 4, 5)]);
  });

  test('music without bar lengths keeps every measure and sign', () => {
    const next = apply(new SetTimeSignatureCommand('none'), score());
    expect(next.staves[0].measures).toHaveLength(3);
    expect(next.staves[0].measures.some((measure) => measure.isPickup)).toBe(false);
    expect(next.repeatSigns).toEqual([start(1), end(1)]);
  });
});
