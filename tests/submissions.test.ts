import { expect, it } from 'vitest';
import { initialSubmissions, submissionWeekEnd, submissionAccountingMonth } from '../src/lib/submissions';
import { createSeed } from '../src/lib/seed';
import { transition } from '../src/lib/domain';
import { submissionLines, linePoints } from '../src/lib/rewards';

it('groups Tuesday through Monday including month boundaries', () => {
  expect(initialSubmissions).toHaveLength(27);
  expect(submissionWeekEnd('2026-09-29')).toBe('2026-10-05');
  expect(submissionWeekEnd('2026-10-05')).toBe('2026-10-05');
  expect(submissionWeekEnd('2026-10-30')).toBe('2026-11-02');
  expect(submissionWeekEnd('2026-11-02')).toBe('2026-11-02');
  expect(submissionAccountingMonth('2026-09-29')).toBe('2026-09');
  expect(submissionAccountingMonth('2026-10-05')).toBe('2026-09');
  expect(submissionAccountingMonth('2026-10-06')).toBe('2026-10');
  expect(submissionAccountingMonth('2026-11-02')).toBe('2026-10');
  expect(initialSubmissions.filter((s) => submissionWeekEnd(s.date) === '2026-11-16')).toHaveLength(
    5,
  );
});

it('credits a TEAM submission in the start month of a cross-month week', () => {
  const state = createSeed();
  const team = state.users.find((u) => u.role === 'TEAM')!;
  state.submissions.push({ id: 'cross-month', date: '2026-11-02', authorNumber: 3, kind: 'Report', title: '月またぎ' });
  state.submissionScores.push({ id: 'cross-month', userId: team.id, points: 30, updatedBy: 'admin', updatedAt: '2026-11-03' });
  expect(linePoints(submissionLines(state, team.id, '2026-10'))).toBe(30);
  expect(submissionLines(state, team.id, '2026-11')).toEqual([]);
});

it('allows only ADMIN scoring and credits TEAM in the submission month without altering original data', () => {
  const state = createSeed();
  const actor = { id: 'admin', name: '管理', role: 'ADMIN' as const, active: true };
  const team = state.users.find((u) => u.role === 'TEAM')!;
  team.userNumber = 3;
  const report = initialSubmissions.find((s) => s.date === '2026-12-08' && s.authorNumber === 3)!;
  const action = {
    type: 'submissionScore' as const,
    payload: { id: report.id, userId: team.id, points: 80 },
  };
  const result = transition(state, action, actor);
  expect(state.submissionScores).toEqual([]);
  expect(linePoints(submissionLines(result, team.id, '2026-12'))).toBe(80);
  expect(submissionLines(result, team.id, '2026-11')).toEqual([]);
  expect(() => transition(state, action, team)).toThrow();
  expect(() => transition(result, action, { ...actor, id: 'other-admin' })).toThrow();
  result.users.find((u) => u.id === team.id)!.role = 'LEADER';
  expect(submissionLines(result, team.id, '2026-12')).toEqual([]);
});

it('preserves an issued statement until reissue and credits the submission month once', () => {
  const state = createSeed();
  const actor = { id: 'admin', name: '管理', role: 'ADMIN' as const, active: true };
  const team = state.users.find((u) => u.role === 'TEAM')!;
  team.userNumber = 3;
  const report = initialSubmissions.find((s) => s.date === '2026-12-08' && s.authorNumber === 3)!;
  const item = { id: `${team.id}_2026-12-01_2026-12-31`, userId: team.id, periodStart: '2026-12-01', periodEnd: '2026-12-31', aiFee: 0, travelCost: 0, fixedFee: 0, otherPoints: 0, otherNote: '', otherMissionId: '', changeReason: '' };
  const issued = transition(state, { type: 'payment', payload: { item } }, actor);
  const scored = transition(issued, { type: 'submissionScore', payload: { id: report.id, userId: team.id, points: 80 } }, actor);
  expect(scored.paymentStatements[0].calculation?.total).toBe(0);
  const revised = transition(scored, { type: 'payment', payload: { item: { ...item, changeReason: '報告書ポイントを反映' } } }, actor);
  expect(revised.paymentStatements[0].calculation?.total).toBe(8000);
  expect(revised.paymentStatements[0].lines?.filter((x) => x.kind === 'submission')).toHaveLength(1);
  expect(revised.paymentRevisions).toHaveLength(2);
});
