/**
 * SetTimeSignatureCommand: the sign a meter can be written as (C, cut C).
 *
 * The sign belongs to the meter it was chosen with: setting a meter sets or drops it, and undo
 * brings it back. The reflow itself is covered by utils/reflowTuplet and commands/chordReanchor.
 */
import { SetTimeSignatureCommand } from '@/commands/SetTimeSignatureCommand';
import { ev, score, tuplet } from '../helpers/roundTripFixtures';
import type { Score } from '@/types';

const tune = (timeSymbol?: boolean): Score => ({
  ...score(
    {},
    { clef: 'treble', measures: [[ev('C4:q'), ev('D4:q'), ev('E4:q'), ev('F4:q')], [ev('G4:w')]] }
  ),
  ...(timeSymbol ? { timeSymbol } : {}),
});

describe('SetTimeSignatureCommand and the time symbol', () => {
  test('writes a meter as its sign', () => {
    const next = new SetTimeSignatureCommand('2/2', true).execute(tune());
    expect(next.timeSignature).toBe('2/2');
    expect(next.timeSymbol).toBe(true);
  });

  test('changes between numbers and sign without touching the bars, and undoes it', () => {
    const numbers = tune();
    const toSign = new SetTimeSignatureCommand('4/4', true);
    const sign = toSign.execute(numbers);
    expect(sign.timeSymbol).toBe(true);
    expect(sign.staves).toBe(numbers.staves);
    expect(toSign.undo(sign)).toEqual(numbers);

    const toNumbers = new SetTimeSignatureCommand('4/4');
    const back = toNumbers.execute(sign);
    expect(back.timeSymbol).toBeUndefined();
    expect(back.staves).toBe(numbers.staves);
    expect(toNumbers.undo(back)).toEqual(sign);
  });

  test('a new meter drops the sign, and undo brings it back', () => {
    const before = tune(true);
    const command = new SetTimeSignatureCommand('3/4');
    const after = command.execute(before);
    expect(after.timeSignature).toBe('3/4');
    expect(after.timeSymbol).toBeUndefined();
    expect(command.undo(after)).toEqual(before);
  });

  test('a meter that has no sign is written in numbers whatever was asked', () => {
    const next = new SetTimeSignatureCommand('3/4', true).execute(tune());
    expect(next.timeSignature).toBe('3/4');
    expect(next.timeSymbol).toBeUndefined();
  });

  test('returns the same score when neither the meter nor the sign changes', () => {
    const numbers = tune();
    const sign = tune(true);
    expect(new SetTimeSignatureCommand('4/4').execute(numbers)).toBe(numbers);
    expect(new SetTimeSignatureCommand('4/4', true).execute(sign)).toBe(sign);
  });

  test('a refused meter leaves the sign alone', () => {
    const long = {
      ...score({}, { clef: 'treble', measures: [tuplet([3, 2], ['C4:h', 'D4:h', 'E4:h'])] }),
      timeSymbol: true,
    };
    expect(new SetTimeSignatureCommand('2/4').execute(long)).toBe(long);
  });
});
