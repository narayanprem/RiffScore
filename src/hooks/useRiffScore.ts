/**
 * useRiffScore Hook
 *
 * Config-aware wrapper around useScoreLogic that normalizes configuration
 * and derives initial score state from config options.
 */

import { useMemo, useState, useEffect, useSyncExternalStore } from 'react';
import { InteractionConfigStore } from '@/services/InteractionConfigStore';
import {
  RiffScoreConfig,
  DeepPartial,
  Score,
  createDefaultScore,
  DEFAULT_RIFF_CONFIG,
} from '@/types';
import { mergeRiffConfig } from '@/utils/mergeConfig';
import { generateStaves } from '@/utils/generateScore';
import { importScoreText } from '@/importers';
import { readSeedScore } from '@/utils/scoreStructure';
import { logger, LogLevel } from '@/utils/debug';

export interface UseRiffScoreResult {
  config: RiffScoreConfig;
  initialScore: Score;
  interaction: InteractionConfigStore;
}

/**
 * Hook that processes RiffScore configuration and derives initial score.
 *
 * Logic:
 * 1. Merge user config with defaults
 * 2. If config.score.abc or config.score.musicxml is provided, import it (Import Mode); on
 *    failure fall through
 * 3. If config.score.staves is provided, use it directly (Render Mode)
 * 4. Otherwise, generate staves from template (Generator Mode)
 * 5. In Render and Generator Mode, config.score.chordTrack travels with the staves
 */
export const useRiffScore = (userConfig: DeepPartial<RiffScoreConfig> = {}): UseRiffScoreResult => {
  // 1. Merge with defaults
  const baseConfig = useMemo(() => mergeRiffConfig(userConfig), [userConfig]);
  const [interaction] = useState(() => new InteractionConfigStore(baseConfig.interaction));
  useEffect(
    () => interaction.setBase(baseConfig.interaction),
    [interaction, baseConfig.interaction]
  );
  const interactionConfig = useSyncExternalStore(
    interaction.subscribe,
    interaction.getSnapshot,
    interaction.getSnapshot
  );
  const config = useMemo(
    () => ({ ...baseConfig, interaction: interactionConfig }),
    [baseConfig, interactionConfig]
  );

  // 2. Derive initial score. The memo keys on the seed values themselves, not the merged config
  //    object (rebuilt on every host render), so a multi-megabyte MusicXML seed is parsed once.
  const {
    abc,
    musicxml,
    staves,
    staff,
    measureCount,
    title,
    timeSignature,
    timeSymbol,
    keySignature,
    bpm,
    chordTrack,
    repeatSigns,
    endings,
  } = config.score;
  const initialScore = useMemo((): Score => {
    // Import Mode: the tune carries its own title, key, meter and tempo.
    const seeds: [string, string | undefined, 'abc' | 'musicxml'][] = [
      ['ABC', abc, 'abc'],
      ['MusicXML', musicxml, 'musicxml'],
    ];
    for (const [label, text, format] of seeds) {
      if (!text) continue;
      const result = importScoreText(text, format);
      if (result.ok) {
        result.warnings.forEach((w) =>
          logger.log(`${label} import: ${w}`, undefined, LogLevel.WARN)
        );
        return result.score;
      }
      logger.log(`${label} import failed: ${result.error}`, undefined, LogLevel.WARN);
    }

    // A host's own JSON is checked like any other score from outside; one the editor cannot hold
    // would otherwise take the whole tree down on first render. What is sound is kept, field by
    // field: a bad title does not cost the score its meter, and bad staves do not cost it its
    // header. A field that is set aside, or given as null, reads as the default.
    const {
      title: t,
      timeSignature: meter,
      keySignature: key,
      bpm: tempo,
    } = DEFAULT_RIFF_CONFIG.score;
    const defaults = { title: t, timeSignature: meter, keySignature: key, bpm: tempo };
    // The chord track and the repeats are part of the document, like the staves: without them the
    // seed score would differ from the same score passed to api.loadScore(). Omitted (not
    // `undefined`) when absent.
    const given = Object.entries({
      title,
      timeSignature,
      timeSymbol,
      keySignature,
      bpm,
      chordTrack,
      repeatSigns,
      endings,
    }).filter(([, value]) => value != null);
    const document = { ...defaults, ...Object.fromEntries(given) };
    const kept = () => ({
      ...defaults,
      ...Object.fromEntries(
        given.filter(
          ([field, value]) =>
            readSeedScore({ staves: generateStaves('treble', 1, 'C'), [field]: value }).ok
        )
      ),
    });
    const generated = (inKey: string) => generateStaves(staff ?? 'grand', measureCount ?? 2, inKey);
    const hasStaves = Array.isArray(staves) && staves.length > 0;
    const candidates: (() => unknown)[] = [
      // Render Mode: explicit staves. Generator Mode: staves from the template.
      () => ({ ...document, staves: hasStaves ? staves : generated(document.keySignature) }),
      ...(hasStaves ? [() => ({ ...kept(), staves })] : []),
      () => {
        const header = kept();
        return { ...header, staves: generated(header.keySignature) };
      },
      // A template the generator cannot follow: the header over the default staves.
      () => {
        const header = kept();
        return { ...header, staves: generateStaves('grand', 2, header.keySignature) };
      },
      () => ({ ...defaults, staves: generateStaves('grand', 2, 'C') }),
    ];
    let warned = false;
    for (const candidate of candidates) {
      let problem: string;
      try {
        const read = readSeedScore(candidate());
        if (read.ok) return read.score;
        problem = read.error;
      } catch (e) {
        problem = e instanceof Error ? e.message : String(e);
      }
      if (!warned) logger.log(`config.score ignored: ${problem}`, undefined, LogLevel.WARN);
      warned = true;
    }
    return createDefaultScore();
  }, [
    abc,
    musicxml,
    staves,
    staff,
    measureCount,
    title,
    timeSignature,
    timeSymbol,
    keySignature,
    bpm,
    chordTrack,
    repeatSigns,
    endings,
  ]);

  return { config, initialScore, interaction };
};
