import { Command } from './types';
import { Score, Staff, ChordSymbol, Measure } from '@/types';
import { TIME_SYMBOLS, getMeasureCapacity } from '@/constants';
import { rebarMeasures, reflowScore, repairTies, tupletsFitTimeSignature } from '@/utils/core';
import { measureId } from '@/utils/id';
import { isBarUnderFull } from '@/services/MeasureTiming';
import { findOrphanedChords, removeOrphanedChords } from '@/services/chord/ChordQuants';
import {
  RepeatStructure,
  getSectionBounds,
  moveToSections,
  withRepeatStructure,
} from '@/services/repeats/RepeatStructure';

/** `measures` with empty bars after them, up to `length`. */
const padMeasures = (measures: Measure[], length: number): Measure[] => [
  ...measures,
  ...Array.from({ length: length - measures.length }, () => ({ id: measureId(), events: [] })),
];

export class SetTimeSignatureCommand implements Command {
  type = 'SET_TIME_SIGNATURE';
  private previousTimeSignature: string | null = null;
  private previousTimeSymbol: boolean | undefined = undefined;
  private previousStaves: Staff[] | null = null;
  private previousChordTrack: ChordSymbol[] | undefined = undefined;
  private previousRepeats: RepeatStructure = {};

  /**
   * @param newSignature - The meter, such as '3/4'
   * @param asSymbol - Write it as its sign (C, cut C); a meter that has none stays in numbers
   */
  constructor(
    private newSignature: string,
    private asSymbol = false
  ) {}

  execute(score: Score): Score {
    this.previousTimeSignature = score.timeSignature;
    this.previousTimeSymbol = score.timeSymbol;
    this.previousStaves = score.staves;
    this.previousChordTrack = score.chordTrack;
    this.previousRepeats = score;

    // The sign goes with the meter it was chosen for: a meter set without it drops it.
    const timeSymbol = (this.asSymbol && this.newSignature in TIME_SYMBOLS) || undefined;

    if (this.newSignature === score.timeSignature) {
      // The same meter written the other way: the bars stay as they are.
      return timeSymbol === score.timeSymbol ? score : { ...score, timeSymbol };
    }

    // A tuplet group is atomic (reflow never splits it); a group whose footprint exceeds a whole bar
    // of the new meter has no valid placement. Refuse rather than emit an overfull, invalid bar — the
    // call sites pre-check this and surface feedback, this is defense-in-depth. (#256)
    if (!tupletsFitTimeSignature(score.staves, this.newSignature)) {
      return score;
    }

    // Repeat signs and endings cut the music into sections. Each is re-barred on its own, so a
    // sign stays between the two notes it stood between.
    const measureCount = Math.max(0, ...score.staves.map((staff) => staff.measures.length));
    const bounds = getSectionBounds(score, measureCount);
    const sections = bounds.slice(0, -1);
    const reflowedStaves = score.staves.map((staff) =>
      sections.map((from, section) =>
        sections.length === 1
          ? reflowScore(staff.measures, this.newSignature)
          : rebarMeasures(staff.measures.slice(from, bounds[section + 1]), this.newSignature)
      )
    );

    // Atomic tuplet placement can leave staves with different measure counts (a tuplet that doesn't
    // fit the remaining space is pushed to a fresh bar, while a plain run on another staff packs
    // denser). Pad shorter staves with empty bars so the grand-staff timeline stays aligned —
    // exporters and playback index every staff by staves[0]'s measure count. (#256 QA)
    const lengths = sections.map((_, section) =>
      Math.max(0, ...reflowedStaves.map((staff) => staff[section].length))
    );
    const newStaves = score.staves.map((staff, staffIndex) => {
      const measures = reflowedStaves[staffIndex].flatMap((section, index) =>
        padMeasures(section, lengths[index])
      );
      return { ...staff, measures: sections.length === 1 ? measures : repairTies(measures) };
    });
    const newBounds = [0];
    lengths.forEach((length, section) => newBounds.push(newBounds[section] + length));

    // A section the music does not fill goes straight on into the next one, so its last bar is
    // short. The last of all is so only if it was meant to be (it gives back the pickup).
    const capacity = getMeasureCapacity(this.newSignature);
    const endsShort =
      measureCount > 1 && score.staves.some((staff) => staff.measures.at(-1)?.isPickup);
    newBounds.slice(1, endsShort ? undefined : -1).forEach((bound) => {
      const bar = newStaves.map((staff) => staff.measures[bound - 1]);
      if (isBarUnderFull(bar, capacity)) bar.forEach((measure) => (measure.isPickup = true));
    });

    const reflowed = withRepeatStructure(
      { ...score, timeSignature: this.newSignature, timeSymbol, staves: newStaves },
      moveToSections(score, bounds, newBounds)
    );

    // Reflow re-bars the events. Chords whose (measure, quant) no longer resolves to ANY valid
    // anchor are dropped (no phantom chords). Chords whose coordinate still resolves are kept
    // as-is and may now sit over different music — full global-time re-anchoring that moves them
    // to follow their original event is a follow-up (#255; needs #237's exact tuplet grid for
    // robust fractional-position matching).
    const orphanedIds = findOrphanedChords(score, reflowed);
    return removeOrphanedChords(reflowed, orphanedIds);
  }

  undo(score: Score): Score {
    if (!this.previousTimeSignature || !this.previousStaves) return score;

    return withRepeatStructure(
      {
        ...score,
        timeSignature: this.previousTimeSignature,
        timeSymbol: this.previousTimeSymbol,
        staves: this.previousStaves,
        chordTrack: this.previousChordTrack,
      },
      this.previousRepeats
    );
  }
}
