import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import * as planUtils from '../src/components/plan/planUtils.ts';
import type {
  ExerciseItem,
  FocusArea,
  RoutineExercise,
  WorkoutSplitDay,
} from '../src/components/plan/planUtils.ts';

type ReconcileFn = (
  savedRoutines: Record<number, RoutineExercise[]> | null | undefined,
  exercises: ExerciseItem[],
  weeklyWorkoutSplit: WorkoutSplitDay[]
) => Record<number, RoutineExercise[]>;

const { buildInitialDailyRoutines, buildWeeklyWorkoutSplit } = planUtils;

function makeExercise(id: string, bodyPart: string): ExerciseItem {
  return {
    id,
    name: `Sample ${bodyPart} Exercise ${id}`,
    category: bodyPart,
    body_part: bodyPart,
    equipment: 'barbell',
    instructions: 'Perform with controlled tempo.',
    instruction_steps: ['Set stance', 'Execute rep'],
    gif_filename: `${id}.gif`,
    gif_url: `/assets/exercises/${id}.gif`,
  };
}

const SAMPLE_EXERCISES: ExerciseItem[] = [
  makeExercise('ch-1', 'chest'),
  makeExercise('ch-2', 'chest'),
  makeExercise('bk-1', 'back'),
  makeExercise('bk-2', 'back'),
  makeExercise('sh-1', 'shoulders'),
  makeExercise('sh-2', 'shoulders'),
  makeExercise('ua-1', 'upper arms'),
  makeExercise('ua-2', 'upper arms'),
  makeExercise('wa-1', 'waist'),
  makeExercise('wa-2', 'waist'),
  makeExercise('ul-1', 'upper legs'),
  makeExercise('ul-2', 'upper legs'),
  makeExercise('ca-1', 'cardio'),
];

const FOCUS_CASES: FocusArea[][] = [
  ['chest', 'shoulder'],
  ['full body'],
  ['butt'],
  ['leg', 'abs', 'arm'],
];

describe('buildWeeklyWorkoutSplit', () => {
  it('generates exact N active days and (7 - N) rest days for frequencies 1..7', () => {
    for (let freq = 1; freq <= 7; freq += 1) {
      for (const focus of FOCUS_CASES) {
        const split = buildWeeklyWorkoutSplit(focus, freq);
        assert.equal(split.length, 7, `expected 7 days for freq=${freq}`);
        assert.deepEqual(
          split.map((d) => d.dayNumber),
          [1, 2, 3, 4, 5, 6, 7],
          `expected day numbers 1..7 for freq=${freq}`
        );

        const activeDays = split.filter((d) => !d.isRest);
        const restDays = split.filter((d) => d.isRest);

        assert.equal(
          activeDays.length,
          freq,
          `expected ${freq} active workout days for focus=${focus.join(',')}, got ${activeDays.length}`
        );
        assert.equal(
          restDays.length,
          7 - freq,
          `expected ${7 - freq} rest days for focus=${focus.join(',')}, got ${restDays.length}`
        );

        for (const restDay of restDays) {
          assert.notEqual(
            restDay.duration,
            '55 min',
            `rest day ${restDay.dayNumber} (freq=${freq}) must not leak workout duration`
          );
          assert.notEqual(
            restDay.intensity,
            'Heavy Compound',
            `rest day ${restDay.dayNumber} (freq=${freq}) must not leak workout intensity`
          );
          assert.match(restDay.duration, /rest|recovery/i);
          assert.match(restDay.intensity, /recovery|restorative/i);
        }
      }
    }
  });

  it('uses balanced non-consecutive spacing for 2 and 3 workout days per week', () => {
    const split2 = buildWeeklyWorkoutSplit(['chest', 'shoulder'], 2);
    assert.deepEqual(
      split2.filter((d) => !d.isRest).map((d) => d.dayNumber),
      [1, 4]
    );
    assert.equal(split2.filter((d) => d.isRest).length, 5);

    const split3 = buildWeeklyWorkoutSplit(['chest', 'shoulder'], 3);
    assert.deepEqual(
      split3.filter((d) => !d.isRest).map((d) => d.dayNumber),
      [1, 3, 5]
    );
    assert.equal(split3.filter((d) => d.isRest).length, 4);
  });

  it('clamps out-of-range frequencies into 1..7', () => {
    const low = buildWeeklyWorkoutSplit(['chest'], 0);
    assert.deepEqual(
      low.filter((d) => !d.isRest).map((d) => d.dayNumber),
      [1]
    );

    const high = buildWeeklyWorkoutSplit(['chest'], 9);
    assert.equal(high.filter((d) => !d.isRest).length, 7);
    assert.equal(high.filter((d) => d.isRest).length, 0);

    const nanSplit = buildWeeklyWorkoutSplit(['chest'], Number.NaN);
    assert.deepEqual(
      nanSplit.filter((d) => !d.isRest).map((d) => d.dayNumber),
      [1]
    );
  });
});

describe('buildInitialDailyRoutines', () => {
  it('populates exercises for every active day including butt and full body focus, and omits rest days', () => {
    const targetCases: FocusArea[][] = [['butt'], ['full body'], ['chest', 'shoulder']];
    for (let freq = 1; freq <= 7; freq += 1) {
      for (const focus of targetCases) {
        const split = buildWeeklyWorkoutSplit(focus, freq);
        const routines = buildInitialDailyRoutines(SAMPLE_EXERCISES, split);

        for (const day of split) {
          if (day.isRest) {
            assert.equal(
              routines[day.dayNumber],
              undefined,
              `rest day ${day.dayNumber} (freq=${freq}) should not contain workout routines`
            );
          } else {
            const list = routines[day.dayNumber] ?? [];
            assert.ok(
              list.length > 0,
              `active day ${day.dayNumber} (freq=${freq}, focus=${focus.join(',')}) must have exercises`
            );
          }
        }
      }
    }
  });
});

describe('reconcileDailyRoutines', () => {
  it('preserves valid custom active days, backfills missing active days, and strips rest days', () => {
    const reconcile = (planUtils as { reconcileDailyRoutines?: ReconcileFn }).reconcileDailyRoutines;
    assert.equal(typeof reconcile, 'function', 'reconcileDailyRoutines must be exported');

    const split3 = buildWeeklyWorkoutSplit(['chest', 'shoulder'], 3);
    const customChest: RoutineExercise = {
      id: 'custom-chest',
      name: 'Custom Bench Press',
      category: 'chest',
      body_part: 'chest',
      equipment: 'barbell',
      gif_url: '/assets/exercises/ch-1.gif',
      sets: 5,
      reps: '5',
      isDone: true,
    };
    const customBack: RoutineExercise = {
      id: 'custom-back',
      name: 'Custom Barbell Row',
      category: 'back',
      body_part: 'back',
      equipment: 'barbell',
      gif_url: '/assets/exercises/bk-1.gif',
      sets: 4,
      reps: '8-10',
      isDone: false,
    };
    const customCore: RoutineExercise = {
      id: 'custom-core',
      name: 'Custom Hanging Leg Raise',
      category: 'waist',
      body_part: 'waist',
      equipment: 'body weight',
      gif_url: '/assets/exercises/wa-1.gif',
      sets: 3,
      reps: '12-15',
      isDone: false,
    };
    const customLeg: RoutineExercise = {
      id: 'custom-leg',
      name: 'Custom Squat',
      category: 'upper legs',
      body_part: 'upper legs',
      equipment: 'barbell',
      gif_url: '/assets/exercises/ul-1.gif',
      sets: 4,
      reps: '6-8',
      isDone: false,
    };

    // Case 1: Stale 4-day routines reconciled to 3-day split [1, 3, 5]
    const from4Day = reconcile!(
      { 1: [customChest], 2: [customBack], 3: [customCore], 4: [customChest] },
      SAMPLE_EXERCISES,
      split3
    );
    assert.deepEqual(from4Day[1], [customChest]);
    assert.deepEqual(from4Day[3], [customCore]);
    assert.ok((from4Day[5] ?? []).length > 0, 'newly active day 5 must be backfilled');
    assert.equal(from4Day[2], undefined);
    assert.equal(from4Day[4], undefined);
    assert.equal(from4Day[6], undefined);
    assert.equal(from4Day[7], undefined);

    // Case 2: Legacy 3-day routines ({ 1, 2, 5 }) reconciled to balanced [1, 3, 5]
    const fromLegacy3Day = reconcile!(
      { 1: [customChest], 2: [customBack], 5: [customLeg] },
      SAMPLE_EXERCISES,
      split3
    );
    assert.deepEqual(fromLegacy3Day[1], [customChest]);
    assert.ok((fromLegacy3Day[3] ?? []).length > 0, 'balanced day 3 must be backfilled');
    assert.deepEqual(fromLegacy3Day[5], [customLeg]);
    assert.equal(fromLegacy3Day[2], undefined);
  });
});
