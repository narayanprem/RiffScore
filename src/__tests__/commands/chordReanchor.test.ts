/**
 * chordTrack re-anchoring across structural edits (#242 Lane F).
 *
 * Chords are measure-local `{measure, quant}`. Before this lane, AddMeasure / DeleteMeasure /
 * SetTimeSignature ignored the chordTrack, so harmony silently drifted to the wrong bar or
 * pointed at deleted/invalid positions. These tests pin the re-anchoring and its lossless undo.
 *
 * The second half pins the same for edits INSIDE a bar: whatever moves the later events of a bar
 * moves their chord symbols with them.
 *
 * @see src/services/chord/ChordQuants.ts (shift helpers, moveChordsWithEvents)
 * @see src/commands/MeasureCommands.ts, src/commands/SetTimeSignatureCommand.ts
 */
import { AddEventCommand } from '@/commands/AddEventCommand';
import { DeleteEventCommand } from '@/commands/DeleteEventCommand';
import { DeleteNoteCommand } from '@/commands/DeleteNoteCommand';
import { EventBatchCommand } from '@/commands/EventBatchCommand';
import { InsertEventCommand } from '@/commands/InsertEventCommand';
import { InsertTupletMemberCommand } from '@/commands/InsertTupletMemberCommand';
import { AddMeasureCommand, DeleteMeasureCommand } from '@/commands/MeasureCommands';
import { RemoveTupletCommand } from '@/commands/RemoveTupletCommand';
import { SetTimeSignatureCommand } from '@/commands/SetTimeSignatureCommand';
import { ApplyTupletCommand } from '@/commands/TupletCommands';
import { UpdateEventCommand } from '@/commands/UpdateEventCommand';
import type { Command } from '@/commands/types';
import {
  shiftChordsForInsertedMeasure,
  shiftChordsForDeletedMeasure,
} from '@/services/chord/ChordQuants';
import { createDefaultScore, Score, ChordSymbol, ScoreEvent } from '@/types';
import { ev, score as buildScore, tuplet } from '../helpers/roundTripFixtures';

const chord = (id: string, measure: number, quant: number): ChordSymbol => ({
  id,
  measure,
  quant,
  symbol: 'C',
});

/** A score of `count` whole-note measures (so quant 0 is the only anchor per bar) + chords. */
const wholeNoteScore = (count: number, chordTrack: ChordSymbol[]): Score => {
  const s = createDefaultScore();
  const measures = Array.from({ length: count }, (_, i) => ({
    id: `m${i}`,
    events: [
      { id: `m${i}e0`, duration: 'whole', dotted: false, notes: [{ id: `m${i}n`, pitch: 'C4' }] },
    ] as ScoreEvent[],
  }));
  s.staves = [{ ...s.staves[0], measures }];
  s.chordTrack = chordTrack;
  return s;
};

describe('chord shift helpers', () => {
  it('shiftChordsForInsertedMeasure moves chords at/after the insert one bar later', () => {
    const result = shiftChordsForInsertedMeasure(
      [chord('a', 0, 0), chord('b', 1, 0), chord('c', 2, 0)],
      1
    );
    expect(result!.map((c) => c.measure)).toEqual([0, 2, 3]);
  });

  it('shiftChordsForDeletedMeasure drops chords in the bar and pulls later ones back', () => {
    const result = shiftChordsForDeletedMeasure(
      [chord('a', 0, 0), chord('b', 1, 0), chord('c', 2, 0)],
      1
    );
    expect(result!.map((c) => c.id)).toEqual(['a', 'c']);
    expect(result!.map((c) => c.measure)).toEqual([0, 1]);
  });

  it('is a no-op for an empty/absent chordTrack', () => {
    expect(shiftChordsForInsertedMeasure(undefined, 0)).toBeUndefined();
    expect(shiftChordsForDeletedMeasure([], 0)).toEqual([]);
  });
});

describe('AddMeasureCommand re-anchors chords', () => {
  it('inserting a bar shifts chords at/after it (and undo restores)', () => {
    const score = wholeNoteScore(3, [chord('a', 0, 0), chord('b', 1, 0), chord('c', 2, 0)]);
    const cmd = new AddMeasureCommand(1);
    const after = cmd.execute(score);
    expect(after.chordTrack!.map((c) => `${c.id}@${c.measure}`)).toEqual(['a@0', 'b@2', 'c@3']);
    expect(cmd.undo(after).chordTrack!.map((c) => c.measure)).toEqual([0, 1, 2]);
  });

  it('appending a bar at the end leaves chords unchanged', () => {
    const score = wholeNoteScore(2, [chord('a', 0, 0), chord('b', 1, 0)]);
    const after = new AddMeasureCommand().execute(score); // append (no index)
    expect(after.chordTrack!.map((c) => c.measure)).toEqual([0, 1]);
  });

  it('does not shift chords when there are no staves (index would be -1)', () => {
    const score = wholeNoteScore(1, [chord('a', 0, 0)]);
    score.staves = []; // degenerate score (e.g. a malformed loaded object)
    const after = new AddMeasureCommand(0).execute(score);
    expect(after.chordTrack!.map((c) => c.measure)).toEqual([0]); // unchanged, not shifted to 1
  });
});

describe('DeleteMeasureCommand re-anchors chords', () => {
  it('deleting a bar drops its chords and pulls later ones back (and undo restores)', () => {
    const score = wholeNoteScore(3, [chord('a', 0, 0), chord('b', 1, 0), chord('c', 2, 0)]);
    const cmd = new DeleteMeasureCommand(1);
    const after = cmd.execute(score);
    expect(after.chordTrack!.map((c) => `${c.id}@${c.measure}`)).toEqual(['a@0', 'c@1']);
    // undo restores the dropped chord and original anchors.
    expect(cmd.undo(after).chordTrack!.map((c) => `${c.id}@${c.measure}`)).toEqual([
      'a@0',
      'b@1',
      'c@2',
    ]);
  });
});

describe('SetTimeSignatureCommand drops chords orphaned by the reflow', () => {
  it('keeps chords on a still-valid anchor and drops the rest (undo restores all)', () => {
    // One 4/4 bar of four quarters; chords on beat 1 (quant 0) and beat 4 (quant 48).
    const s = createDefaultScore();
    s.timeSignature = '4/4';
    s.staves = [
      {
        ...s.staves[0],
        measures: [
          {
            id: 'm0',
            events: [0, 1, 2, 3].map((i) => ({
              id: `e${i}`,
              duration: 'quarter',
              dotted: false,
              notes: [{ id: `n${i}`, pitch: 'C4' }],
            })),
          },
        ],
      },
    ];
    s.chordTrack = [chord('beat1', 0, 0), chord('beat4', 0, 48)];

    const cmd = new SetTimeSignatureCommand('2/4');
    const after = cmd.execute(s);
    // Reflow → two 2/4 bars of two quarters; bar 0's anchors are {0,16}, so beat1 (0) survives
    // and beat4 (48) is orphaned and dropped.
    expect(after.chordTrack!.map((c) => c.id)).toEqual(['beat1']);
    // Lossless undo restores both chords.
    expect(cmd.undo(after).chordTrack!.map((c) => c.id)).toEqual(['beat1', 'beat4']);
  });
});

// ---------------------------------------------------------------------------
// Edits inside a bar
// ---------------------------------------------------------------------------

/** The chord track in short: `F@16` stands on quant 16 of the first bar, `C@1:0` opens the second. */
const placesOf = (s: Score): string =>
  (s.chordTrack ?? [])
    .map((c) => `${c.symbol}@${c.measure ? `${c.measure}:` : ''}${c.quant}`)
    .join(' ');

/** The same, read back for the score builder. */
const chordsAt = (places: string): [number, number, string][] =>
  places
    .split(' ')
    .filter(Boolean)
    .map((place) => {
      const [, symbol, bar, quant] = place.match(/^(.+)@(?:(\d+):)?([\d.]+)$/)!;
      return [Number(bar ?? 0), Number(quant), symbol];
    });

/** A treble staff with these bars, over an empty bass staff, as a new editor has it. */
const melody = (bars: ScoreEvent[][], chords: string, bass: ScoreEvent[][] = []): Score =>
  buildScore(
    { timeSignature: '3/4', chords: chordsAt(chords) },
    { clef: 'treble', measures: bars },
    { clef: 'bass', measures: bars.map((_, i) => bass[i] ?? []) }
  );

/** Run `command` on `score`, check that undo gives the very same track back and that redo
 * repeats the result, and return where the chords stand after it. */
const placesAfter = (score: Score, command: Command): string => {
  const after = command.execute(score);
  const undone = command.undo(after);
  expect(undone.chordTrack).toEqual(score.chordTrack);
  expect(undone.staves).toEqual(score.staves);
  expect(placesOf(command.execute(undone))).toBe(placesOf(after));
  return placesOf(after);
};

describe('chords follow their notes through a delete', () => {
  it('moves the chords of the later notes with them', () => {
    const bar = [ev('C5:q'), ev('D5:q'), ev('E5:q')];
    const score = melody([bar], 'F@16 G7@32');
    expect(placesAfter(score, new DeleteEventCommand(0, bar[0].id))).toBe('F@0 G7@16');
  });

  it('gives the same through DeleteNoteCommand, the Delete key on a single note', () => {
    const bar = [ev('C5:q'), ev('D5:q'), ev('E5:q')];
    const score = melody([bar], 'F@16 G7@32');
    const command = new DeleteNoteCommand(0, bar[0].id, bar[0].notes[0].id);
    expect(placesAfter(score, command)).toBe('F@0 G7@16');
  });

  it('keeps the chord of the deleted note on its beat when the note that arrives has none', () => {
    const bar = [ev('C5:q'), ev('D5:q'), ev('E5:q')];
    const score = melody([bar], 'C@0 G7@32');
    expect(placesAfter(score, new DeleteEventCommand(0, bar[0].id))).toBe('C@0 G7@16');
  });

  it('lets the chord of the note that arrives replace it otherwise', () => {
    const bar = [ev('C5:q'), ev('D5:q'), ev('E5:q')];
    const score = melody([bar], 'C@0 F@16 G7@32');
    expect(placesAfter(score, new DeleteEventCommand(0, bar[0].id))).toBe('F@0 G7@16');
  });

  it('keeps the chord of the last note on its beat, over the room the note leaves', () => {
    const bar = [ev('C5:q'), ev('D5:q'), ev('E5:q')];
    const score = melody([bar], 'C@0 G7@32');
    const after = new DeleteEventCommand(0, bar[2].id).execute(score);
    expect(placesOf(after)).toBe('C@0 G7@32');
    // A note entered there again finds its chord.
    const refill = new InsertEventCommand(0, ev('F5:q'));
    expect(placesAfter(after, refill)).toBe('C@0 G7@32');
  });

  it('leaves a chord over that room where it is, and gives way to one that arrives there', () => {
    const bar = [ev('C5:q'), ev('D5:q')];
    const score = melody([bar], 'F@16 G7@32 C@40');
    const longer = new UpdateEventCommand(0, bar[0].id, { duration: 'half' });
    expect(placesAfter(score, longer)).toBe('F@32 C@40');
  });

  it('keeps the last chord of a deleted held note for a next note that has none', () => {
    const bar = [ev('C5:h'), ev('D5:q')];
    const score = melody([bar], 'C@0 G7@16');
    expect(placesAfter(score, new DeleteEventCommand(0, bar[0].id))).toBe('G7@0');
  });

  it('leaves the track alone when one note of a chord goes: nothing moves', () => {
    const bar = [ev(['C5:q', 'E5']), ev('D5:q')];
    const score = melody([bar], 'F@16');
    const after = new DeleteNoteCommand(0, bar[0].id, bar[0].notes[1].id).execute(score);
    expect(after.chordTrack).toBe(score.chordTrack);
  });

  it('follows tuplet members: the survivors move up and leave a blank slot', () => {
    const bar = [...tuplet([3, 2], ['C5:8', 'D5:8', 'E5:8']), ev('F5:q')];
    const score = melody([bar], 'G7@10.667 C@16');
    expect(placesAfter(score, new DeleteEventCommand(0, bar[0].id))).toBe('G7@5.333 C@16');
  });
});

describe('chords follow their notes through a change of length', () => {
  it('a shorter note pulls the later chords back', () => {
    const bar = [ev('C5:q'), ev('D5:q'), ev('E5:q')];
    const score = melody([bar], 'C@0 F@16 G7@32');
    const command = new UpdateEventCommand(0, bar[0].id, { duration: 'eighth' });
    expect(placesAfter(score, command)).toBe('C@0 F@8 G7@24');
  });

  it('a longer note pushes them on', () => {
    const bar = [ev('C5:8'), ev('D5:q'), ev('E5:q')];
    const score = melody([bar], 'F@8 G7@24');
    const command = new UpdateEventCommand(0, bar[0].id, { duration: 'quarter' });
    expect(placesAfter(score, command)).toBe('F@16 G7@32');
  });

  it('a chord inside a held note keeps its distance from the start of that note', () => {
    const bar = [ev('C5:q'), ev('D5:h')];
    const score = melody([bar], 'F@16 G7@32');
    const command = new UpdateEventCommand(0, bar[0].id, { duration: 'eighth' });
    expect(placesAfter(score, command)).toBe('F@8 G7@24');
  });

  it('a chord the note no longer holds goes to the note that follows', () => {
    const bar = [ev('C5:h'), ev('D5:q')];
    const score = melody([bar], 'C@0 G7@16');
    const command = new UpdateEventCommand(0, bar[0].id, { duration: 'eighth' });
    expect(placesAfter(score, command)).toBe('C@0 G7@8');
  });

  it('making a triplet and taking it apart again', () => {
    const bar = [ev('C5:8'), ev('D5:8'), ev('E5:8'), ev('F5:q')];
    const score = melody([bar], 'F@8 G7@16 C@24');
    const make = new ApplyTupletCommand(0, 0, 3, [3, 2]);
    expect(placesAfter(score, make)).toBe('F@5.333 G7@10.667 C@16');
    expect(placesAfter(make.execute(score), new RemoveTupletCommand(0, 1))).toBe('F@8 G7@16 C@24');
  });
});

describe('chords follow their notes when a note goes in before them', () => {
  it('AddEventCommand', () => {
    const bar = [ev('C5:q'), ev('D5:q')];
    const score = melody([bar], 'C@0 F@16');
    const command = new AddEventCommand(
      0,
      false,
      { id: 'n', pitch: 'E5' },
      'eighth',
      false,
      1,
      'e'
    );
    expect(placesAfter(score, command)).toBe('C@0 F@24');
  });

  it('InsertEventCommand', () => {
    const bar = [ev('C5:q'), ev('D5:q')];
    const score = melody([bar], 'C@0 F@16');
    expect(placesAfter(score, new InsertEventCommand(0, ev('E5:8'), 0))).toBe('C@8 F@24');
  });

  it('InsertTupletMemberCommand', () => {
    const bar = tuplet([3, 2], ['C5:8', 'D5:8', 'E5:8']);
    const full = melody([bar], 'F@10.667');
    const score = new DeleteEventCommand(0, bar[1].id).execute(full);
    expect(placesOf(score)).toBe('F@5.333');
    const command = new InsertTupletMemberCommand(0, bar[0].id, 1, ev('A4:8'));
    expect(placesAfter(score, command)).toBe('F@10.667');
  });
});

describe('EventBatchCommand moves the chords once, for the edit as a whole', () => {
  it('a longer note over two others leaves every chord on its beat', () => {
    const bar = [ev('C5:q'), ev('D5:q'), ev('E5:q')];
    const score = melody([bar], 'C@0 F@16 G7@32');
    const overwrite = new EventBatchCommand([
      new DeleteEventCommand(0, bar[0].id, 0, { vanish: true }),
      new DeleteEventCommand(0, bar[1].id, 0, { vanish: true }),
      new InsertEventCommand(0, ev('A4:h'), 0),
    ]);
    expect(placesAfter(score, overwrite)).toBe('C@0 F@16 G7@32');
  });

  it('events carried to the next bar take their chords along', () => {
    const bars = [[ev('C5:q'), ev('D5:h')], [ev('E5:h')]];
    const score = melody(bars, 'F@16 G7@32 C@1:0');
    const carry = new EventBatchCommand([
      new DeleteEventCommand(0, bars[0][1].id, 0, { vanish: true }),
      new InsertEventCommand(1, bars[0][1], 0),
    ]);
    expect(placesAfter(score, carry)).toBe('F@1:0 G7@1:16 C@1:32');
  });
});

describe('chords stay on their beats when another staff holds them there', () => {
  const chords = 'C@0 F@16 G7@32';

  it('a bass note in the bar keeps them', () => {
    const bar = [ev('C5:q'), ev('D5:q'), ev('E5:q')];
    const score = melody([bar], chords, [[ev('C3:h.')]]);
    const after = new DeleteEventCommand(0, bar[0].id).execute(score);
    expect(after.chordTrack).toBe(score.chordTrack);
  });

  it('rests alone do not', () => {
    const bar = [ev('C5:q'), ev('D5:q'), ev('E5:q')];
    const score = melody([bar], chords, [[ev({ rest: 'h' }), ev({ rest: 'q' })]]);
    expect(placesAfter(score, new DeleteEventCommand(0, bar[0].id))).toBe('F@0 G7@16');
  });

  it('an edit of the lower staff moves the chords that only its notes carry', () => {
    const bass = [ev('C3:q'), ev('D3:q'), ev('E3:q')];
    const score = melody([[]], chords, [bass]);
    const command = new UpdateEventCommand(0, bass[0].id, { duration: 'eighth' }, 1);
    expect(placesAfter(score, command)).toBe('C@0 F@8 G7@24');
  });
});

describe('an edit that moves nothing leaves the very same track', () => {
  it('for a note added after the others', () => {
    const score = melody([[ev('C5:q')]], 'C@0');
    const after = new InsertEventCommand(0, ev('D5:q')).execute(score);
    expect(after.chordTrack).toBe(score.chordTrack);
  });

  it('for events without ids, which a host may load for display', () => {
    const bar = [ev('C5:q'), ev('D5:q')].map(({ id: _id, ...event }) => event as ScoreEvent);
    const score = melody([bar], 'C@0 F@16');
    const after = new InsertEventCommand(0, ev('E5:q')).execute(score);
    expect(after.chordTrack).toBe(score.chordTrack);
  });

  it('for a score without chords, or a chord in a bar the score does not have', () => {
    const bar = [ev('C5:q'), ev('D5:q')];
    const bare = { ...melody([bar], ''), chordTrack: undefined };
    expect(new DeleteEventCommand(0, bar[0].id).execute(bare).chordTrack).toBeUndefined();
    const beyond = melody([bar], 'C@7:0');
    const after = new DeleteEventCommand(0, bar[0].id).execute(beyond);
    expect(after.chordTrack).toBe(beyond.chordTrack);
  });
});
