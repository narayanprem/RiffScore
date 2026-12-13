/**
 * What an ABC or MusicXML export leaves out, in words a person can act on.
 *
 * Both formats write a chord symbol in front of a note or rest, one symbol to a beat, and only
 * MusicXML can say that it stands later, inside a held note. MusicXML can only name a chord it can
 * describe by root and kind, and ABC cannot write one that holds a double quote. A symbol that
 * falls outside that is not written. The export still succeeds; this says what is missing from it,
 * so that nothing is left out in silence.
 *
 * @tested src/__tests__/ScoreAPI.chordExport.test.tsx
 */
import type { Score } from '@/types';
import { toDisplayMeasureNumber } from '@/utils/measureIndex';
import { canWriteAbcChord, chordExportPlan } from './chordPlacement';
import { canWriteHarmony } from './musicXmlExporter';

export const exportWarnings = (score: Score, format: 'abc' | 'musicxml'): string[] => {
  const plan = chordExportPlan(score, format);
  const unplaced = new Set(plan.unplaced);
  const displaced = new Set(plan.displaced);
  const warnings: string[] = [];

  // Each chord once, however often the track lists the same object.
  for (const chord of new Set(score.chordTrack ?? [])) {
    const what = `Chord symbol "${chord.symbol}" in bar ${toDisplayMeasureNumber(chord.measure)}`;
    if (unplaced.has(chord)) {
      const place = format === 'abc' ? 'on the start of' : 'over';
      warnings.push(`${what} is not ${place} a note or rest and was left out`);
    } else if (displaced.has(chord)) {
      warnings.push(`${what} shares its beat with a later chord symbol and was left out`);
    } else if (format === 'musicxml' && !canWriteHarmony(chord.symbol)) {
      warnings.push(`${what} cannot be written in MusicXML and was left out`);
    } else if (format === 'abc' && !canWriteAbcChord(chord.symbol)) {
      warnings.push(`${what} cannot be written in ABC and was left out`);
    }
  }
  return warnings;
};
