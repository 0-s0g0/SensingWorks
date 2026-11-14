import { describe, it, expect } from 'vitest';
import { transition, type Action, type PointAward, type State } from '../src/lib/domain';
import { pointFlow, wholeMonth } from '../src/lib/points';
import { calculatePayment, type PaymentStatement } from '../src/lib/payment';
import { createSeed } from '../src/lib/seed';

const award = (awardedAt: string, points: number, userId = 'demo-aoki'): PointAward => ({
  id: `${userId}_${awardedAt}_${points}`,
  missionId: '',
  userId,
  points,
  awardedAt,
  approvedBy: 'demo-owner',
});
const withSettings = (caps: Record<string, number>, awards: PointAward[]): State => ({
  ...createSeed(),
  pointAwards: awards,
  monthlySettings: Object.entries(caps).map(([id, cap]) => ({ id, cap })),
});

describe('monthly point flow', () => {
  it('pays up to the monthly cap and carries the excess forward until it fits', () => {
    const s = withSettings({ '2026-09': 100, '2026-10': 150, '2026-11': 200 }, [
      award('2026-09-10T00:00:00Z', 250),
      award('2026-10-10T00:00:00Z', 20),
      award('2026-11-10T00:00:00Z', 10),
    ]);
    expect(pointFlow(s, 'demo-aoki', '2026-09')).toMatchObject({
      carriedIn: 0,
      earned: 250,
      payable: 100,
      carryOut: 150,
    });
    expect(pointFlow(s, 'demo-aoki', '2026-10')).toMatchObject({
      carriedIn: 150,
      earned: 20,
      cap: 150,
      payable: 150,
      carryOut: 20,
    });
    expect(pointFlow(s, 'demo-aoki', '2026-11')).toMatchObject({
      carriedIn: 20,
      earned: 10,
      cap: 200,
      payable: 30,
      carryOut: 0,
    });
  });
  it('inherits the latest cap for months without a setting, and has no cap before the first setting', () => {
    const s = withSettings({ '2026-10': 100 }, [
      award('2026-09-10T00:00:00Z', 500),
      award('2026-11-10T00:00:00Z', 300),
    ]);
    expect(pointFlow(s, 'demo-aoki', '2026-09')).toMatchObject({
      cap: null,
      payable: 500,
      carryOut: 0,
    });
    expect(pointFlow(s, 'demo-aoki', '2026-11')).toMatchObject({
      cap: 100,
      carriedIn: 0,
      carryOut: 200,
    });
    expect(pointFlow(s, 'demo-aoki', '2026-12')).toMatchObject({
      cap: 100,
      carriedIn: 200,
      payable: 100,
      carryOut: 100,
    });
  });
  it('applies per-person override and add-on to the cap', () => {
    const s = withSettings({ '2026-09': 100 }, [award('2026-09-10T00:00:00Z', 250)]);
    s.memberMonthSettings = [
      {
        id: 'demo-aoki_2026-09',
        userId: 'demo-aoki',
        month: '2026-09',
        capOverride: 120,
        extra: 30,
      },
    ];
    expect(pointFlow(s, 'demo-aoki', '2026-09')).toMatchObject({
      cap: 150,
      payable: 150,
      carryOut: 100,
    });
    expect(pointFlow(s, 'demo-tanaka', '2026-09')).toMatchObject({ cap: 100 });
  });
  it('recognises only whole calendar months', () => {
    expect(wholeMonth('2026-09-01', '2026-09-30')).toBe('2026-09');
    expect(wholeMonth('2027-02-01', '2027-02-28')).toBe('2027-02');
    expect(wholeMonth('2026-09-02', '2026-09-30')).toBeNull();
    expect(wholeMonth('2026-09-01', '2026-10-31')).toBeNull();
  });
});

describe('payment with carryover', () => {
  const item: PaymentStatement = {
    id: 'demo-aoki_2026-10-01_2026-10-31',
    userId: 'demo-aoki',
    periodStart: '2026-10-01',
    periodEnd: '2026-10-31',
    aiFee: 0,
    travelCost: 0,
    pointRate: 999,
    variableCap: 999,
  };
  it('freezes earned, carried-in and carried-out, and ignores a client-supplied rate or cap', () => {
    const s = withSettings({ '2026-09': 100, '2026-10': 150 }, [
      award('2026-09-10T00:00:00Z', 250),
      award('2026-10-10T00:00:00Z', 20),
    ]);
    const owner = s.users.find((u) => u.role === 'OWNER')!;
    const saved = transition(s, { type: 'payment', payload: { item } }, owner);
    expect(saved.paymentStatements[0]).toMatchObject({
      pointRate: 1,
      variableCap: 150,
      calculation: {
        points: 170,
        earned: 20,
        carriedIn: 150,
        carryOut: 20,
        workAmount: 150,
        total: 150,
      },
    });
    expect(calculatePayment(item, s.pointAwards, s)).toMatchObject({
      workAmount: 150,
      carryOut: 20,
    });
  });
});

describe('weekly awards and monthly settings', () => {
  const run = (s: State, action: Action, who: string) =>
    transition(
      s,
      action,
      s.users.find((u) => u.id === who)!,
    );
  const base = () => {
    const s = createSeed();
    s.users.find((u) => u.id === 'demo-sato')!.role = 'LEADER';
    return s;
  };
  const payload = {
    userId: 'demo-aoki',
    weekStart: '2026-09-21',
    points: 80,
    note: '手順書を提出',
  };
  it('lets LEADER and management award, keeps the first award date, and rejects TEAM and self-awards', () => {
    const s = base();
    const first = run(s, { type: 'weeklyAward', payload }, 'demo-sato');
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
      { type: 'weeklyAward', payload: { ...payload, points: 90 } },
      'demo-owner',
    );
    const b = edited.pointAwards.filter((x) => x.id === a.id);
    expect(b).toHaveLength(1);
    expect(b[0]).toMatchObject({ points: 90, approvedBy: 'demo-owner', awardedAt: a.awardedAt });
    expect(() => run(s, { type: 'weeklyAward', payload }, 'demo-tanaka')).toThrow();
    expect(() =>
      run(s, { type: 'weeklyAward', payload: { ...payload, userId: 'demo-sato' } }, 'demo-sato'),
    ).toThrow();
    for (const change of [
      { weekStart: '2026-09-22' },
      { points: -1 },
      { points: 1.5 },
      { points: 1000001 },
      { userId: 'nobody' },
    ])
      expect(() =>
        run(s, { type: 'weeklyAward', payload: { ...payload, ...change } }, 'demo-sato'),
      ).toThrow();
  });
  it('restricts monthly settings to management and removes empty personal settings', () => {
    const s = base();
    const cap = { type: 'monthSetting' as const, payload: { month: '2026-09', cap: 300 } };
    expect(() => run(s, cap, 'demo-sato')).toThrow();
    const next = run(s, cap, 'demo-owner');
    expect(next.monthlySettings).toEqual([{ id: '2026-09', cap: 300 }]);
    expect(() => run(s, { ...cap, payload: { month: '2026-13', cap: 1 } }, 'demo-owner')).toThrow();
    const personal = {
      type: 'memberMonthSetting' as const,
      payload: { userId: 'demo-aoki', month: '2026-09', capOverride: null, extra: 50 },
    };
    const set = run(next, personal, 'demo-owner');
    expect(set.memberMonthSettings).toHaveLength(1);
    const cleared = run(
      set,
      { ...personal, payload: { ...personal.payload, extra: 0 } },
      'demo-owner',
    );
    expect(cleared.memberMonthSettings).toHaveLength(0);
    expect(() => run(next, personal, 'demo-sato')).toThrow();
  });
});
