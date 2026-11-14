import { it, expect } from 'vitest';
import { createSeed } from '../src/lib/seed';
import { transition, type Action } from '../src/lib/domain';

for (const role of ['TEAM', 'LEADER'] as const) {
  it(`${role} can create and edit all levels and cascade delete while preserving history`, () => {
    let state = createSeed();
    const actor = { ...state.users[0], role };
    state.users[0] = actor;
    const apply = (payload: Action['payload']) => {
      state = transition(state, { type: 'wbsStructure', payload }, actor);
    };
    apply({ operation: 'create', id: 'new-phase', level: 1, title: '追加大工程' });
    apply({
      operation: 'create',
      id: 'new-mission',
      level: 2,
      parentId: 'new-phase',
      title: '追加中工程',
      pointValue: 80,
    });
    expect(() =>
      apply({ operation: 'create', id: 'new-step', level: 3, parentId: 'new-mission', title: 'x' }),
    ).toThrow();
    for (const id of ['new-phase', 'new-mission'])
      apply({ operation: 'update', id, title: `${id}更新`, pointValue: 90 });
    expect(state.wbsItems.find((x) => x.id === 'new-mission')?.pointValue).toBe(90);
    expect(state.rewardPrivate.some((r) => r.id === 'new-mission')).toBe(false);
    const done = state.wbsItems.find((x) => x.level === 2 && x.status === 'COMPLETED')!;
    const awards = structuredClone(state.pointAwards);
    apply({ operation: 'update', id: done.id, title: '完了後の名前変更', pointValue: 999 });
    expect(state.wbsItems.find((x) => x.id === done.id)?.finalPoints).toEqual(done.finalPoints);
    const phaseId = done.parentId!;
    const removed = new Set(
      state.wbsItems.filter((x) => x.id === phaseId || x.parentId === phaseId).map((x) => x.id),
    );
    const reports = structuredClone(state.completionReports);
    const rewards = structuredClone(state.rewardPrivate);
    apply({ operation: 'delete', id: phaseId });
    expect(
      state.wbsItems.some(
        (x) =>
          removed.has(x.id) ||
          removed.has(x.parentId ?? '') ||
          x.dependencyIds.some((id) => removed.has(id)),
      ),
    ).toBe(false);
    expect(state.taskAssignments.some((x) => removed.has(x.missionId))).toBe(false);
    expect(
      state.taskDependencies.some((x) => removed.has(x.missionId) || removed.has(x.dependsOnId)),
    ).toBe(false);
    expect(state.pointAwards).toEqual(awards);
    expect(state.completionReports).toEqual(reports);
    expect(state.rewardPrivate).toEqual(rewards);
    apply({ operation: 'delete', id: 'new-phase' });
    expect(state.wbsItems.some((x) => ['new-phase', 'new-mission'].includes(x.id))).toBe(false);
  });
}

it('validates structure fields and never accepts approval or money fields from the editor', () => {
  const state = createSeed();
  const actor = state.users[0];
  const run = (payload: Action['payload']) =>
    transition(state, { type: 'wbsStructure', payload }, actor);
  for (const payload of [
    { operation: 'create', id: 'bad', level: 2, parentId: 'missing', title: 'bad', pointValue: 1 },
    { operation: 'update', id: 'mission-2-2', title: '', pointValue: 1 },
    { operation: 'update', id: 'mission-2-2', title: 'bad', pointValue: 1.5 },
  ])
    expect(() => run(payload)).toThrow();
  const next = run({
    operation: 'update',
    id: 'mission-2-2',
    title: '名称',
    pointValue: 50,
    status: 'COMPLETED',
    finalPoints: { fake: 50 },
    totalAmount: 999,
  });
  expect(next.wbsItems.find((x) => x.id === 'mission-2-2')?.status).toBe('IN_PROGRESS');
  expect(next.pointAwards).toEqual(state.pointAwards);
  expect(next.rewardPrivate).toEqual(state.rewardPrivate);
});
