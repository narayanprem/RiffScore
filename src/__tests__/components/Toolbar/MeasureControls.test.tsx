/**
 * Add and Remove Measure in the toolbar act where the selection is, and at the end of the score
 * without one.
 */
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { RiffScore } from '@/RiffScore';
import type { MusicEditorAPI } from '@/api.types';
import type { Measure } from '@/types';

const measure = (id: string): Measure => ({
  id,
  events: [
    {
      id: `${id}-e`,
      duration: 'whole',
      dotted: false,
      notes: [{ id: `${id}-n`, pitch: 'C5' }],
    },
  ],
});

const openScore = (measures: Measure[]): MusicEditorAPI => {
  const staves = [{ id: 's', clef: 'treble' as const, keySignature: 'C', measures }];
  render(<RiffScore id="measure-controls" config={{ score: { staves } }} />);
  return window.riffScore.get('measure-controls')!;
};

/** The ids of the score's measures; one that was added reads as `new`. */
const measureIds = (api: MusicEditorAPI): string[] =>
  api.getScore().staves[0].measures.map(({ id }) => (/^m\d$/.test(id) ? id : 'new'));

const press = (name: string): Promise<void> =>
  userEvent.setup().click(screen.getByRole('button', { name }));

describe('with a selection', () => {
  const openAt = (index: number, measures = [measure('m0'), measure('m1'), measure('m2')]) => {
    const api = openScore(measures);
    act(() => {
      api.select(index);
    });
    return api;
  };

  test('a measure is added after the selected one', async () => {
    const api = openAt(0);

    await press('Add Measure');
    expect(measureIds(api)).toEqual(['m0', 'new', 'm1', 'm2']);
    expect(api.getSelection()).toMatchObject({ measureIndex: 0, eventId: 'm0-e' });
  });

  test('the selected measure is removed, and the one that takes its place is selected', async () => {
    const api = openAt(1);

    await press('Remove Measure');
    expect(measureIds(api)).toEqual(['m0', 'm2']);
    expect(api.getSelection()).toMatchObject({ measureIndex: 1, eventId: 'm2-e' });
  });

  test('pressing Remove again goes on from there, backwards from the end', async () => {
    const api = openAt(1);

    await press('Remove Measure');
    await press('Remove Measure');
    expect(measureIds(api)).toEqual(['m0']);
    expect(api.getSelection()).toMatchObject({ measureIndex: 0, eventId: 'm0-e' });
  });

  test('an empty measure that takes the place stays the target', async () => {
    const api = openAt(0, [measure('m0'), { id: 'm1', events: [] }, measure('m2')]);

    await press('Remove Measure');
    expect(api.getSelection()).toMatchObject({ measureIndex: 0, eventId: null });

    await press('Remove Measure');
    expect(measureIds(api)).toEqual(['m2']);
  });
});

test('a removal the host does not permit leaves the selection where it is', async () => {
  const api = openScore([measure('m0'), measure('m1')]);
  act(() => {
    api.select(0).setInteractionConfig({ allowEventDeletion: false });
  });

  await press('Remove Measure');
  expect(measureIds(api)).toEqual(['m0', 'm1']);
  expect(api.getSelection()).toMatchObject({ measureIndex: 0, eventId: 'm0-e' });
});

describe('without a selection', () => {
  test.each([
    ['Add Measure', ['m0', 'm1', 'new']],
    ['Remove Measure', ['m0']],
  ])('%s acts at the end of the score', async (name, expected) => {
    const api = openScore([measure('m0'), measure('m1')]);
    act(() => {
      api.deselectAll();
    });

    await press(name);
    expect(measureIds(api)).toEqual(expected);
  });
});
