import { Score } from '@/types';
import { moveChordsWithEvents } from '@/services/chord/ChordQuants';
import { BatchCommand } from './BatchCommand';
import { Command } from './types';

/**
 * EventBatchCommand
 *
 * Commands on events that are steps of ONE edit: events taken out only to make room for others
 * (overwrite entry), or to be put back in the next measure (insert overflow).
 *
 * Each step moves the chord symbols with the notes by itself, and a note that is deleted can lose
 * its chord to the one that takes its place. Here that place is filled again a step later, so the
 * chords are moved once, from where they stood before the first step to where the events are after
 * the last.
 *
 * @tested src/__tests__/commands/chordReanchor.test.ts
 */
export class EventBatchCommand implements Command {
  public readonly type = 'EVENT_BATCH';
  private batch: BatchCommand;

  /** @param commands - The steps, in order */
  constructor(commands: Command[]) {
    this.batch = new BatchCommand(commands);
  }

  execute(score: Score): Score {
    return moveChordsWithEvents(score, this.batch.execute(score));
  }

  undo(score: Score): Score {
    // The steps give back the track each of them found, the first one the original.
    return this.batch.undo(score);
  }
}
