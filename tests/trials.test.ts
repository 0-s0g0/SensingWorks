import { expect, it } from 'vitest';
import { createSeed } from '../src/lib/seed';
import { transition } from '../src/lib/domain';
import { trialPointCents, type TrialRecord } from '../src/lib/trials';
import { trialLines, linePoints } from '../src/lib/rewards';
import { calculateTermsPayment } from '../src/lib/payment';
import { monthlySettlement } from '../src/lib/settlement';

const entry: TrialRecord = {
  id: 'trial-1',
  userId: 'demo-aoki',
  date: '2026-11-15',
  drivingHours: 1.5,
  passengerHours: 2,
  otherHours: 0.25,
  otherRate: 20,
  otherDescription: '準備',
  createdBy: 'admin',
  createdAt: '',
};
const admin = { id: 'admin', name: '管理', role: 'ADMIN' as const, active: true };
it('calculates several activities for a participant on a trial day including fractional hours', () => {
  expect(trialPointCents(entry)).toBe(5150);
  const state = createSeed();
  const updated = transition(state, { type: 'trialSave', payload: { item: entry } }, admin);
  expect(state.trialRecords).toEqual([]);
  expect(linePoints(trialLines(updated, entry.userId, '2026-11'))).toBe(51.5);
  expect(trialLines(updated, entry.userId, '2026-12')).toHaveLength(0);
  const lines = trialLines(updated, entry.userId, '2026-11');
  expect(
    calculateTermsPayment({
      id: `${entry.userId}_2026-11-01_2026-11-30`,
      userId: entry.userId,
      periodStart: '2026-11-01',
      periodEnd: '2026-11-30',
      pointRate: 100,
      variableCap: 100000000,
      aiFee: 0,
      travelCost: 0,
      fixedFee: 0,
      method: 'terms',
      lines,
    }).total,
  ).toBe(5150);
});
it('prevents changes to entries created by another user', () => {
  const state = createSeed();
  const saved = transition(state, { type: 'trialSave', payload: { item: entry } }, admin);
  expect(() =>
    transition(
      saved,
      { type: 'trialSave', payload: { item: { ...entry, drivingHours: 3 } } },
      { ...admin, id: 'other-admin' },
    ),
  ).toThrow();
});

it('shows current trial points separately from the issued statement without changing its total', () => {
  const state = createSeed();
  const saved = transition(state, { type: 'trialSave', payload: { item: entry } }, admin);
  const issued = transition(
    saved,
    {
      type: 'payment',
      payload: {
        item: {
          id: `${entry.userId}_2026-11-01_2026-11-30`,
          userId: entry.userId,
          periodStart: '2026-11-01',
          periodEnd: '2026-11-30',
          aiFee: 0,
          travelCost: 0,
          fixedFee: 0,
          otherPoints: 0,
          otherNote: '',
          otherMissionId: '',
          changeReason: '',
        },
      },
    },
    admin,
  );
  const changed = transition(
    issued,
    { type: 'trialSave', payload: { item: { ...issued.trialRecords[0], passengerHours: 3 } } },
    admin,
  );
  const row = monthlySettlement(changed, '2026-11').find((r) => r.person.id === entry.userId)!;
  expect(row.savedTrialPoints).toBe(51.5);
  expect(row.trialPoints).toBe(63.5);
  expect(row.points).toBe(51.5);
  expect(row.result?.total).toBe(5150);
  expect(row.issues).toContain('実証ポイントに差額あり');
});

it('moves or deletes only the selected admin-created record and preserves issued snapshots', () => {
  const state = createSeed();
  const saved = transition(state, { type: 'trialSave', payload: { item: entry } }, admin);
  const snapshot = trialLines(saved, entry.userId, '2026-11');
  const moved = transition(
    saved,
    { type: 'trialSave', payload: { item: { ...saved.trialRecords[0], date: '2026-12-01' } } },
    admin,
  );
  expect(trialLines(moved, entry.userId, '2026-11')).toHaveLength(0);
  expect(trialLines(moved, entry.userId, '2026-12')).toHaveLength(1);
  expect(snapshot[0].countedMonth).toBe('2026-11');
  expect(() =>
    transition(
      moved,
      { type: 'trialDelete', payload: { id: entry.id } },
      { ...admin, id: 'other-admin' },
    ),
  ).toThrow();
  const deleted = transition(moved, { type: 'trialDelete', payload: { id: entry.id } }, admin);
  expect(deleted.trialRecords).toHaveLength(0);
  expect(moved.trialRecords).toHaveLength(1);
});
