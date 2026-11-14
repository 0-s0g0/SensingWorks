import { describe, it, expect } from 'vitest';
import { transition, type Action, type PointAward, type State } from '../src/lib/domain';
import { awardDate, weeksIn } from '../src/lib/points';
import { calculatePayment, type PaymentStatement } from '../src/lib/payment';
import { monthlySettlement } from '../src/lib/settlement';
import { createSeed } from '../src/lib/seed';

const run = (s: State, action: Action, who: string) =>
  transition(
    s,
    action,
    s.users.find((u) => u.id === who)!,
  );
const base = () => {
  const s = createSeed();
  s.pointAwards = [];
  s.users.find((u) => u.id === 'demo-sato')!.role = 'LEADER';
  return s;
};
const weekly = { userId: 'demo-aoki', weekStart: '2026-09-21', points: 80, note: '手順書を提出' };

describe('weeks in a period', () => {
  it('lists the Mondays inside the period, boundaries included', () => {
    expect(weeksIn('2026-09-01', '2026-09-30')).toEqual([
      '2026-09-07',
      '2026-09-14',
      '2026-09-21',
      '2026-09-28',
    ]);
    expect(weeksIn('2026-10-01', '2026-10-31')).toEqual([
      '2026-10-05',
      '2026-10-12',
      '2026-10-19',
      '2026-10-26',
    ]);
    expect(weeksIn('2026-09-07', '2026-09-07')).toEqual(['2026-09-07']);
    expect(weeksIn('2026-09-08', '2026-09-13')).toEqual([]);
  });
});

describe('weekly scores (100 points max) and other additions', () => {
  it('lets LEADER and management score, keeps the first award time, and refuses TEAM and self-scoring', () => {
    const s = base();
    const first = run(s, { type: 'weeklyAward', payload: weekly }, 'demo-sato');
    const a = first.pointAwards.find((x) => x.id === 'weekly_demo-aoki_2026-09-21')!;
    expect(a).toMatchObject({
      points: 80,
      source: 'weekly',
      weekStart: '2026-09-21',
      note: '手順書を提出',
      approvedBy: 'demo-sato',
    });
    const edited = run(
      first,
      { type: 'weeklyAward', payload: { ...weekly, points: 100 } },
      'demo-owner',
    );
    const b = edited.pointAwards.filter((x) => x.id === a.id);
    expect(b).toHaveLength(1);
    expect(b[0]).toMatchObject({ points: 100, approvedBy: 'demo-owner', awardedAt: a.awardedAt });
    expect(() => run(s, { type: 'weeklyAward', payload: weekly }, 'demo-tanaka')).toThrow();
    expect(() =>
      run(s, { type: 'weeklyAward', payload: { ...weekly, userId: 'demo-sato' } }, 'demo-sato'),
    ).toThrow();
    for (const change of [
      { weekStart: '2026-09-22' },
      { points: -1 },
      { points: 1.5 },
      { points: 101 },
      { userId: 'nobody' },
    ])
      expect(() =>
        run(s, { type: 'weeklyAward', payload: { ...weekly, ...change } }, 'demo-sato'),
      ).toThrow();
  });
  it('lets only management add free "other" points, one per person and month', () => {
    const s = base();
    const extra = {
      type: 'extraAward' as const,
      payload: { userId: 'demo-aoki', month: '2026-09', points: 450, note: '追加調査' },
    };
    expect(() => run(s, extra, 'demo-sato')).toThrow();
    const next = run(s, extra, 'demo-owner');
    expect(next.pointAwards).toHaveLength(1);
    expect(next.pointAwards[0]).toMatchObject({
      id: 'extra_demo-aoki_2026-09',
      source: 'extra',
      countedOn: '2026-09-01',
      points: 450,
    });
    const edited = run(
      next,
      { ...extra, payload: { ...extra.payload, points: 600 } },
      'demo-owner',
    );
    expect(edited.pointAwards).toHaveLength(1);
    expect(edited.pointAwards[0].points).toBe(600);
    for (const change of [
      { month: '2026-13' },
      { points: -1 },
      { points: 1000001 },
      { userId: 'x' },
    ])
      expect(() =>
        run(s, { ...extra, payload: { ...extra.payload, ...change } }, 'demo-owner'),
      ).toThrow();
  });
});

describe('payment at 100 yen per point', () => {
  const item: PaymentStatement = {
    id: 'demo-aoki_2026-09-01_2026-09-30',
    userId: 'demo-aoki',
    periodStart: '2026-09-01',
    periodEnd: '2026-09-30',
    aiFee: 0,
    travelCost: 0,
    pointRate: 100,
    variableCap: 100000000,
  };
  const award = (over: Partial<PointAward>): PointAward => ({
    id: 'x',
    missionId: '',
    userId: 'demo-aoki',
    points: 0,
    awardedAt: '2026-10-02T00:00:00.000Z',
    approvedBy: 'demo-owner',
    ...over,
  });
  it('counts a week by its Monday and extra points by their month, even when scored after the month ends', () => {
    const awards = [
      award({ id: 'w1', points: 100, weekStart: '2026-09-28', source: 'weekly' }),
      award({ id: 'w2', points: 70, weekStart: '2026-10-05', source: 'weekly' }),
      award({ id: 'e1', points: 50, countedOn: '2026-09-01', source: 'extra' }),
      award({
        id: 'o',
        points: 999,
        userId: 'demo-tanaka',
        weekStart: '2026-09-07',
        source: 'weekly',
      }),
    ];
    expect(awards.map(awardDate)).toEqual(['2026-09-28', '2026-10-05', '2026-09-01', '2026-09-07']);
    expect(calculatePayment(item, awards)).toMatchObject({
      points: 150,
      rawVariable: 15000,
      workAmount: 15000,
      total: 15000,
    });
  });
  it('freezes the saved points and includes them in the monthly settlement', () => {
    const s = base();
    let state = run(s, { type: 'weeklyAward', payload: weekly }, 'demo-sato');
    state = run(
      state,
      {
        type: 'weeklyAward',
        payload: { userId: 'demo-aoki', weekStart: '2026-09-28', points: 90, note: '' },
      },
      'demo-owner',
    );
    state = run(
      state,
      {
        type: 'extraAward',
        payload: { userId: 'demo-aoki', month: '2026-09', points: 30, note: '' },
      },
      'demo-owner',
    );
    const saved = run(state, { type: 'payment', payload: { item } }, 'demo-owner');
    expect(saved.paymentStatements[0].calculation).toMatchObject({
      points: 200,
      workAmount: 20000,
      total: 20000,
    });
    const row = monthlySettlement(saved, '2026-09').find((r) => r.person.id === 'demo-aoki')!;
    expect(row.points).toBe(200);
    expect(row.issues).not.toContain('保存後にポイント変更あり');
  });
});
