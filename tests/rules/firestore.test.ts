import { beforeAll, beforeEach, afterAll, it, expect } from 'vitest';
import {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { readFileSync } from 'node:fs';
import {
  serverTimestamp,
  doc,
  setDoc,
  getDoc,
  getDocs,
  query,
  where,
  collection,
  updateDoc,
  writeBatch,
  deleteDoc,
} from 'firebase/firestore';
import { ref, uploadBytes, getBytes } from 'firebase/storage';
import { saveAction, initializeProject } from '../../src/lib/firebase';
import type { Firestore } from 'firebase/firestore';
import { createSeed } from '../../src/lib/seed';
import { transition, type CompletionReport, type State } from '../../src/lib/domain';
let env: RulesTestEnvironment;
const token = {
  email: 'a@example.ac.jp',
  email_verified: true,
  firebase: { sign_in_provider: 'google.com' as const },
};
const as = (id: string) => env.authenticatedContext(id, token).firestore();
const body = <T extends { id: string }>(v: T) => {
  const { id, ...rest } = v;
  void id;
  return rest;
};
async function seed() {
  await env.withSecurityRulesDisabled(async (c) => {
    const db = c.firestore(),
      s = createSeed(),
      b = writeBatch(db);
    for (const key of Object.keys(s) as (keyof State)[])
      for (const item of s[key]) b.set(doc(db, key, item.id), body(item));
    b.set(doc(db, 'settings', 'access'), {
      allowedDomains: ['example.ac.jp'],
      allowedEmails: ['friend@gmail.com'],
    });
    await b.commit();
  });
}
beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-sensingworks',
    firestore: { rules: readFileSync('firestore.rules', 'utf8') },
    storage: { rules: readFileSync('storage.rules', 'utf8') },
  });
});
beforeEach(async () => {
  await env.clearFirestore();
  await seed();
});
afterAll(async () => {
  await env.cleanup();
});
it('only allows an ADMIN to exclude and restore a report without deleting source data', async () => {
  await env.withSecurityRulesDisabled(async (c) => {
    await setDoc(doc(c.firestore(), 'users', 'admin-visibility'), { name: '管理', role: 'ADMIN', active: true });
  });
  const data = { excluded: true, updatedBy: 'admin-visibility', updatedAt: new Date().toISOString() };
  const target = doc(as('admin-visibility'), 'submissionVisibility', 'image-1');
  await assertFails(setDoc(doc(as('demo-aoki'), 'submissionVisibility', 'image-1'), data));
  await assertSucceeds(setDoc(target, data));
  await assertFails(updateDoc(doc(as('demo-aoki'), 'submissionVisibility', 'image-1'), { excluded: false }));
  await assertFails(deleteDoc(target));
  await assertSucceeds(updateDoc(target, { excluded: false, updatedAt: new Date().toISOString() }));
});
it('restricts submission scoring to ADMIN and scores to the relevant member', async () => {
  const actor = { id: 'admin-score', name: '管理', role: 'ADMIN' as const, active: true };
  await env.withSecurityRulesDisabled(async (c) => {
    await setDoc(doc(c.firestore(), 'users', actor.id), {
      name: actor.name,
      role: actor.role,
      active: true,
    });
  });
  const state = createSeed();
  state.users.push(actor);
  state.users.find((u) => u.id === 'demo-aoki')!.userNumber = 1;
  const action = {
    type: 'submissionScore' as const,
    payload: { id: 'image-1', userId: 'demo-aoki', points: 70 },
  };
  await assertSucceeds(saveAction(state, action, actor, as(actor.id) as unknown as Firestore));
  await assertSucceeds(getDoc(doc(as('demo-aoki'), 'submissionScores', 'image-1')));
  await assertFails(getDoc(doc(as('demo-tanaka'), 'submissionScores', 'image-1')));
  await assertFails(
    updateDoc(doc(as('demo-aoki'), 'submissionScores', 'image-1'), { points: 100 }),
  );
});
it('stores trial hours and fractional points without allowing other users to alter records', async () => {
  const actor = { id: 'admin', name: '管理', role: 'ADMIN' as const, active: true };
  await env.withSecurityRulesDisabled(async (c) => {
    await setDoc(doc(c.firestore(), 'users', actor.id), {
      name: actor.name,
      role: actor.role,
      active: true,
    });
  });
  const state = createSeed();
  state.users.push(actor);
  const item = {
    id: 'trial-1',
    userId: 'demo-aoki',
    date: '2026-11-15',
    drivingHours: 0.5,
    passengerHours: 1,
    otherHours: 0,
    otherRate: 0,
    otherDescription: '',
    createdBy: '',
    createdAt: '',
  };
  await assertSucceeds(
    saveAction(
      state,
      { type: 'trialSave', payload: { item } },
      actor,
      as(actor.id) as unknown as Firestore,
    ),
  );
  const saved = transition(state, { type: 'trialSave', payload: { item } }, actor);
  await assertFails(updateDoc(doc(as('demo-aoki'), 'trialRecords', item.id), { drivingHours: 5 }));
  await assertFails(getDoc(doc(as('demo-aoki'), 'trialRecords', item.id)));
  await assertSucceeds(
    saveAction(
      saved,
      {
        type: 'payment',
        payload: {
          item: {
            id: 'demo-aoki_2026-11-01_2026-11-30',
            userId: 'demo-aoki',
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
      actor,
      as(actor.id) as unknown as Firestore,
    ),
  );
  const statement = await getDoc(
    doc(as(actor.id), 'paymentStatements', 'demo-aoki_2026-11-01_2026-11-30'),
  );
  expect(statement.data()?.calculation.points).toBe(19.5);
  expect(statement.data()?.calculation.total).toBe(1950);
  await assertFails(deleteDoc(doc(as('demo-aoki'), 'trialRecords', item.id)));
  await assertSucceeds(deleteDoc(doc(as(actor.id), 'trialRecords', item.id)));
});
it('blocks unauthenticated access, reward reads, embedded money and privilege escalation', async () => {
  const a = as('demo-aoki');
  await assertFails(getDocs(collection(env.unauthenticatedContext().firestore(), 'wbsItems')));
  await assertSucceeds(getDocs(collection(a, 'wbsItems')));
  await assertFails(getDoc(doc(a, 'rewardPrivate', 'mission-2-2')));
  await assertFails(getDocs(collection(a, 'rewardPrivate')));
  await assertSucceeds(getDoc(doc(as('demo-owner'), 'rewardPrivate', 'mission-2-2')));
  await assertFails(updateDoc(doc(a, 'users', 'demo-aoki'), { role: 'OWNER' }));
  await assertFails(
    updateDoc(doc(as('demo-owner'), 'wbsItems', 'mission-2-3'), { rewardAmount: 3000 }),
  );
  await assertSucceeds(updateDoc(doc(a, 'wbsItems', 'mission-2-2'), { pointValue: 99999 }));
});
it('permits verified Google domain and individually allowed accounts, rejects others', async () => {
  for (const [id, email, ok] of [
    ['new', 'new@example.ac.jp', true],
    ['friend', 'friend@gmail.com', true],
    ['bad', 'bad@gmail.com', false],
  ] as const) {
    const db = env.authenticatedContext(id, { ...token, email }).firestore();
    const attempt = setDoc(doc(db, 'users', id), { name: id, role: 'TEAM', active: true });
    if (ok) await assertSucceeds(attempt);
    else await assertFails(attempt);
  }
  const spoof = env.authenticatedContext('spoof', { ...token, email_verified: false }).firestore();
  await assertFails(
    setDoc(doc(spoof, 'users', 'spoof'), { name: 'x', role: 'TEAM', active: true }),
  );
});
it('shares weekly reports and schedules, restricts weekly editing to author, supports Owner deletions', async () => {
  const s = createSeed(),
    r = s.weeklyReports[0],
    a = as('demo-aoki'),
    owner = as('demo-owner');
  await assertSucceeds(getDoc(doc(a, 'weeklyReports', r.id)));
  await assertFails(updateDoc(doc(a, 'weeklyReports', r.id), { wentWell: '他人の変更' }));
  await assertFails(updateDoc(doc(owner, 'weeklyReports', r.id), { wentWell: 'Ownerの変更' }));
  const cell = doc(a, 'availability', 'demo-aoki_2026-09-25_15');
  await assertSucceeds(
    setDoc(cell, { userId: 'demo-aoki', date: '2026-09-25', hour: 15, status: 'AVAILABLE' }),
  );
  await assertSucceeds(getDoc(doc(as('demo-tanaka'), 'availability', cell.id)));
  await assertFails(deleteDoc(doc(as('demo-tanaka'), 'availability', cell.id)));
  await assertSucceeds(deleteDoc(doc(owner, 'availability', cell.id)));
});
function report(shares: Record<string, number>): CompletionReport {
  return {
    id: 'mission-2-2',
    missionId: 'mission-2-2',
    workSummary: '実装',
    result: '検証済み',
    wentWell: '',
    didNotGoWell: '',
    findings: '',
    remainingIssues: '',
    handoverNotes: '',
    workHours: 2,
    githubUrl: '',
    externalUrl: '',
    attachments: [],
    contributionShares: shares,
    status: 'SUBMITTED',
    submittedAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    updatedBy: 'demo-aoki',
    version: 1,
    reviewComment: '',
  };
}
async function submit(shares: Record<string, number>, id = 'demo-aoki') {
  const db = as(id),
    b = writeBatch(db);
  b.set(doc(db, 'completionReports', 'mission-2-2'), body({ ...report(shares), updatedBy: id }));
  b.update(doc(db, 'wbsItems', 'mission-2-2'), { status: 'REPORT_SUBMITTED' });
  return b.commit();
}
it('requires an exact 100% report and atomically links submission to status', async () => {
  await assertFails(submit({ 'demo-aoki': 50, 'demo-tanaka': 30, 'demo-sato': 30 }));
  await assertFails(submit({ 'demo-aoki': 40, 'demo-tanaka': 30, 'demo-sato': 30 }, 'demo-owner'));
  await assertSucceeds(submit({ 'demo-aoki': 40, 'demo-tanaka': 30, 'demo-sato': 30 }));
  await assertSucceeds(getDoc(doc(as('demo-sato'), 'completionReports', 'mission-2-2')));
  await assertFails(
    updateDoc(doc(as('demo-aoki'), 'completionReports', 'mission-2-2'), {
      result: '変更',
      version: 2,
    }),
  );
});
it('completes a six-person mission without awarding points and rejects retired mission awards', async () => {
  const base = createSeed(),
    m = base.wbsItems.find((m) => m.id === 'mission-2-2')!;
  await env.withSecurityRulesDisabled(async (c) => {
    const b = writeBatch(c.firestore());
    for (let i = 4; i <= 6; i++) {
      const id = `team-${i}`;
      base.users.push({ id, name: id, role: 'TEAM', active: true });
      m.assigneeIds.push(id);
      b.set(doc(c.firestore(), 'users', id), { name: id, role: 'TEAM', active: true });
    }
    b.update(doc(c.firestore(), 'wbsItems', m.id), { assigneeIds: m.assigneeIds });
    await b.commit();
  });
  const shares = Object.fromEntries(m.assigneeIds.map((id, i) => [id, i === 0 ? 50 : 10]));
  await assertSucceeds(submit(shares));
  const submitted = transition(
    base,
    { type: 'completion', payload: { missionId: m.id, baseVersion: 0, report: report(shares) } },
    base.users[0],
  );
  // 承認は工程の完了確認だけです。旧方式の points／amounts を渡しても、ポイントは付与されません。
  const approved = transition(
    submitted,
    {
      type: 'review',
      payload: {
        missionId: m.id,
        decision: 'approve',
        points: Object.fromEntries(m.assigneeIds.map((id) => [id, 1])),
      },
    },
    base.users[3],
  );
  expect(approved.pointAwards.filter((a) => a.missionId === m.id)).toHaveLength(0);
  expect(approved.wbsItems.find((x) => x.id === m.id)?.finalPoints).toEqual({});
  const db = as('demo-owner');
  async function approve(overrides?: Record<string, unknown>, award = false) {
    const batch = writeBatch(db);
    batch.set(doc(db, 'wbsItems', m.id), {
      ...body(approved.wbsItems.find((x) => x.id === m.id)!),
      ...overrides,
    });
    batch.set(
      doc(db, 'completionReports', m.id),
      body(approved.completionReports.find((x) => x.id === m.id)!),
    );
    if (award)
      batch.set(doc(db, 'pointAwards', `${m.id}_demo-aoki`), {
        missionId: m.id,
        userId: 'demo-aoki',
        points: 40,
        awardedAt: approved.wbsItems.find((x) => x.id === m.id)!.completedAt,
        approvedBy: 'demo-owner',
      });
    return batch.commit();
  }
  // 点数の付与（旧方式）と、finalPoints の書き込みは拒否されます。
  await assertFails(approve({ finalPoints: { 'demo-aoki': 40 } }, true));
  await assertFails(approve({ finalPoints: { 'demo-aoki': 40 } }));
  // Copy exact submitted timestamps from the real document: owner may only change review fields.
  const real = (await getDoc(doc(db, 'completionReports', m.id))).data()!;
  Object.assign(
    approved.completionReports.find((r) => r.id === m.id)!,
    { submittedAt: real.submittedAt },
  );
  await assertFails(approve(undefined, true));
  await assertSucceeds(approve());
  const visible = await getDocs(collection(as('demo-aoki'), 'pointAwards'));
  expect(visible.docs.filter((d) => d.data().missionId === m.id)).toHaveLength(0);
});
it('refuses direct mission completion', async () => {
  await assertFails(
    updateDoc(doc(as('demo-aoki'), 'wbsItems', 'mission-2-2'), { status: 'COMPLETED' }),
  );
});
it('protects emulator Storage uploads and permits team attachment reads', async () => {
  const a = env.authenticatedContext('demo-aoki', token).storage(),
    path = 'attachments/mission-2-2/demo-aoki/test.txt';
  await assertSucceeds(
    uploadBytes(ref(a, path), new TextEncoder().encode('experiment results'), {
      contentType: 'text/plain',
    }),
  );
  await assertSucceeds(
    getBytes(ref(env.authenticatedContext('demo-tanaka', token).storage(), path)),
  );
  await assertFails(
    uploadBytes(
      ref(
        env.authenticatedContext('demo-tanaka', token).storage(),
        'attachments/mission-2-2/demo-aoki/spoof.txt',
      ),
      new Uint8Array([1]),
    ),
  );
});

it('persists real client transactions: edits, collaborative report, Owner approval and shared reads', async () => {
  const ownerDb = as('demo-owner');
  async function snapshot(): Promise<State> {
    const data = createSeed();
    for (const key of Object.keys(data) as (keyof State)[]) {
      const rows = await getDocs(
        key === 'travelTemplates'
          ? query(collection(ownerDb, key), where('userId', '==', 'demo-owner'))
          : collection(ownerDb, key),
      );
      (data[key] as unknown[]) = rows.docs.map((d) => ({ id: d.id, ...d.data() }));
    }
    return data;
  }
  let s = await snapshot();
  const owner = s.users.find((u) => u.id === 'demo-owner')!,
    team = s.users.find((u) => u.id === 'demo-aoki')!;
  const target = s.wbsItems.find((m) => m.id === 'mission-2-3')!;
  await assertSucceeds(
    saveAction(
      s,
      {
        type: 'mission',
        payload: {
          item: { ...target, title: '更新した中工程' },
          totalAmount: 3200,
        },
      },
      owner,
      ownerDb as unknown as Firestore,
    ),
  );
  s = await snapshot();
  expect(s.wbsItems.find((m) => m.id === target.id)?.title).toBe('更新した中工程');
  await assertSucceeds(
    saveAction(
      { ...s, rewardPrivate: [] },
      {
        type: 'completion',
        payload: {
          missionId: 'mission-2-2',
          report: report({ 'demo-aoki': 40, 'demo-tanaka': 30, 'demo-sato': 30 }),
          baseVersion: 0,
        },
      },
      team,
      as(team.id) as unknown as Firestore,
    ),
  );
  s = await snapshot();
  await assertSucceeds(
    saveAction(
      s,
      {
        type: 'review',
        payload: {
          missionId: 'mission-2-2',
          decision: 'approve',
          points: { 'demo-aoki': 50, 'demo-tanaka': 30, 'demo-sato': 20 },
          amounts: { 'demo-aoki': 4000, 'demo-tanaka': 3000, 'demo-sato': 3000 },
        },
      },
      owner,
      ownerDb as unknown as Firestore,
    ),
  );
  // 承認は工程の完了確認のみです（ポイントは報酬条件の承認で確定します）。
  const after = await snapshot();
  expect(after.wbsItems.find((m) => m.id === 'mission-2-2')?.status).toBe('COMPLETED');
  expect(after.pointAwards.filter((a) => a.missionId === 'mission-2-2')).toHaveLength(0);
});

it('defaults to the requested 0-s0g0.com domain without granting Owner automatically', async () => {
  await env.withSecurityRulesDisabled((c) => deleteDoc(doc(c.firestore(), 'settings', 'access')));
  const db = env
    .authenticatedContext('domain-member', { ...token, email: 'info@0-s0g0.com' })
    .firestore();
  await assertSucceeds(
    setDoc(doc(db, 'users', 'domain-member'), { name: 'Info', role: 'TEAM', active: true }),
  );
  await assertFails(getDoc(doc(db, 'rewardPrivate', 'mission-2-2')));
  const lookalike = env
    .authenticatedContext('lookalike', { ...token, email: 'info@0-s0g0.com.attacker.example' })
    .firestore();
  await assertFails(
    setDoc(doc(lookalike, 'users', 'lookalike'), { name: 'x', role: 'TEAM', active: true }),
  );
});

it('initialization resumes and preserves existing mission edits without fake awards', async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (c) => {
    await setDoc(doc(c.firestore(), 'users', 'demo-owner'), {
      name: 'Owner',
      role: 'OWNER',
      active: true,
    });
  });
  const db = as('demo-owner');
  await initializeProject(db as unknown as Firestore);
  expect((await getDocs(collection(db, 'wbsItems'))).size).toBe(66);
  const mission = (await getDocs(collection(db, 'wbsItems'))).docs.find(
    (d) => d.data().level === 2,
  )!;
  await updateDoc(mission.ref, { title: 'Edited mission' });
  await initializeProject(db as unknown as Firestore);
  expect((await getDoc(mission.ref)).data()?.title).toBe('Edited mission');
  expect((await getDocs(collection(db, 'pointAwards'))).size).toBe(0);
});

it('unassigned Team can replace active assignees atomically but cannot alter points or finalized work', async () => {
  const s = createSeed();
  for (const key of Object.keys(s) as (keyof State)[]) {
    const rows = await getDocs(
      key === 'travelTemplates'
        ? query(collection(as('demo-owner'), key), where('userId', '==', 'demo-owner'))
        : collection(as('demo-owner'), key),
    );
    (s[key] as unknown[]) = rows.docs.map((d) => ({ id: d.id, ...d.data() }));
  }
  const actor = s.users.find((u) => u.id === 'demo-sato')!;
  const db = as(actor.id);
  await assertSucceeds(
    saveAction(
      s,
      {
        type: 'assignment',
        payload: { missionId: 'mission-2-3', assigneeIds: [actor.id], primaryId: actor.id },
      },
      actor,
      db as unknown as Firestore,
    ),
  );
  expect((await getDoc(doc(db, 'wbsItems', 'mission-2-3'))).data()?.assigneeIds).toEqual([
    actor.id,
  ]);
  await assertSucceeds(updateDoc(doc(db, 'wbsItems', 'mission-2-3'), { pointValue: 999 }));
  await assertFails(
    updateDoc(doc(db, 'wbsItems', 'mission-1-1'), { assigneeIds: [actor.id], primaryId: actor.id }),
  );
  await assertFails(
    updateDoc(doc(db, 'wbsItems', 'mission-2-3'), {
      assigneeIds: ['missing'],
      primaryId: 'missing',
    }),
  );
});

it('login history is immutable, token-bound and readable only by Owner', async () => {
  const db = env.authenticatedContext('demo-aoki', { ...token, auth_time: 123456 }).firestore();
  const target = doc(db, 'loginSessions', 'demo-aoki_123456');
  const record = {
    userId: 'demo-aoki',
    email: token.email,
    authTime: 123456,
    recordedAt: serverTimestamp(),
  };
  await assertSucceeds(setDoc(target, record));
  await assertSucceeds(getDoc(target));
  await assertSucceeds(getDocs(collection(as('demo-owner'), 'loginSessions')));
  await assertFails(getDocs(collection(db, 'loginSessions')));
  await assertFails(getDoc(doc(as('demo-sato'), 'loginSessions', 'demo-aoki_123456')));
  await assertFails(
    setDoc(doc(db, 'loginSessions', 'demo-sato_123456'), { ...record, userId: 'demo-sato' }),
  );
  await assertFails(updateDoc(target, { authTime: 42 }));
  await assertFails(deleteDoc(target));
});

it('allows any member to rename a mission', async () => {
  await assertSucceeds(
    updateDoc(doc(as('demo-tanaka'), 'wbsItems', 'mission-2-3'), { title: 'Renamed' }),
  );
});

it('start date updates preserve legacy documents and allow all members', async () => {
  const target = doc(as('demo-aoki'), 'wbsItems', 'mission-2-3');
  await assertSucceeds(updateDoc(target, { startDate: '2026-09-21' }));
  await assertFails(updateDoc(target, { startDate: '2027-04-01' }));
  await assertSucceeds(
    updateDoc(doc(as('demo-tanaka'), 'wbsItems', 'mission-2-3'), { startDate: '2026-09-22' }),
  );
  await assertSucceeds(
    updateDoc(doc(as('demo-owner'), 'wbsItems', 'mission-2-3'), { startDate: '' }),
  );
});

it('Admin manages the app, is excluded from participation, and cannot self-register privileges', async () => {
  await env.withSecurityRulesDisabled(async (c) =>
    setDoc(doc(c.firestore(), 'users', 'admin'), { name: 'Admin', role: 'ADMIN', active: true }),
  );
  const db = as('admin');
  await assertSucceeds(getDocs(collection(db, 'rewardPrivate')));
  await assertSucceeds(getDocs(collection(db, 'loginSessions')));
  await assertSucceeds(updateDoc(doc(db, 'wbsItems', 'phase-1'), { title: 'Admin edit' }));
  await assertSucceeds(updateDoc(doc(db, 'users', 'demo-sato'), { active: false }));
  await assertFails(
    updateDoc(doc(db, 'wbsItems', 'mission-2-3'), { assigneeIds: ['admin'], primaryId: 'admin' }),
  );
  await assertFails(
    setDoc(doc(db, 'availability', 'admin_2026-09-21_10'), {
      userId: 'admin',
      date: '2026-09-21',
      hour: 10,
      status: 'AVAILABLE',
    }),
  );
  await assertFails(
    setDoc(doc(db, 'weeklyReports', 'admin_2026-09-21'), {
      userId: 'admin',
      weekStart: '2026-09-21',
      wentWell: '',
      challenges: '',
      nextWeek: '',
      needHelp: '',
      mostTimeSpent: '',
      status: 'DRAFT',
      updatedAt: '',
    }),
  );
  await assertFails(
    setDoc(doc(as('new-admin'), 'users', 'new-admin'), { name: 'x', role: 'ADMIN', active: true }),
  );
  await assertFails(updateDoc(doc(as('demo-aoki'), 'users', 'demo-aoki'), { role: 'ADMIN' }));
});

it('MID mixed save and repeated clearing of empty slots succeeds for Team', async () => {
  const state = createSeed(),
    actor = state.users.find((u) => u.id === 'demo-aoki')!;
  const db = as(actor.id);
  const action = {
    type: 'availability' as const,
    payload: {
      userId: actor.id,
      cells: [
        { date: '2026-10-05', hour: 10, status: 'AVAILABLE' },
        { date: '2026-10-05', hour: 11, status: null },
      ],
    },
  };
  await assertSucceeds(saveAction(state, action, actor, db as unknown as Firestore));
  expect((await getDoc(doc(db, 'availability', `${actor.id}_2026-10-05_10`))).data()?.status).toBe(
    'AVAILABLE',
  );
  const clear = {
    type: 'availability' as const,
    payload: {
      userId: actor.id,
      cells: [
        { date: '2026-10-05', hour: 10, status: null },
        { date: '2026-10-05', hour: 11, status: null },
      ],
    },
  };
  await assertSucceeds(saveAction(state, clear, actor, db as unknown as Firestore));
  await assertSucceeds(saveAction(state, clear, actor, db as unknown as Firestore));
});

it('restricts individual payment statements to management and validates amounts', async () => {
  const s = createSeed();
  const owner = s.users.find((u) => u.role === 'OWNER')!;
  const id = 'demo-aoki_2026-09-01_2026-09-30';
  const payment = {
    userId: 'demo-aoki',
    periodStart: '2026-09-01',
    periodEnd: '2026-09-30',
    aiFee: 3000,
    travelCost: 1200,
    pointRate: 100,
    variableCap: 5000,
  };
  await assertSucceeds(setDoc(doc(as(owner.id), 'paymentStatements', id), payment));
  await assertSucceeds(getDoc(doc(as(owner.id), 'paymentStatements', id)));
  await assertFails(getDoc(doc(as('demo-aoki'), 'paymentStatements', id)));
  await assertFails(getDocs(collection(as('demo-aoki'), 'paymentStatements')));
  await assertFails(setDoc(doc(as('demo-aoki'), 'paymentStatements', id), payment));
  await assertFails(updateDoc(doc(as(owner.id), 'paymentStatements', id), { variableCap: -1 }));
  await assertFails(updateDoc(doc(as(owner.id), 'paymentStatements', id), { pointRate: 1.5 }));
});

it('allows own travel claims and templates, management reads, and blocks other users', async () => {
  const state = createSeed();
  const team = state.users.find((u) => u.id === 'demo-aoki')!;
  const owner = state.users.find((u) => u.role === 'OWNER')!;
  const item = {
    id: `${team.id}_2026-09-24`,
    userId: team.id,
    date: '2026-09-24',
    status: 'SUBMITTED' as const,
    departure: '自宅',
    arrival: '研究室',
    trip: 'ROUND_TRIP' as const,
    busFare: 220,
    trainFare: 350,
    parkingFee: 500,
  };
  await assertSucceeds(
    saveAction(
      state,
      { type: 'travelClaim', payload: { item } },
      team,
      as(team.id) as unknown as Firestore,
    ),
  );
  const { date, status, ...route } = item;
  const template = { ...route, id: `${team.id}_通勤`, name: '通勤' };
  await assertSucceeds(
    saveAction(
      state,
      { type: 'travelTemplate', payload: { item: template } },
      team,
      as(team.id) as unknown as Firestore,
    ),
  );
  await assertSucceeds(getDoc(doc(as(owner.id), 'travelClaims', item.id)));
  await assertSucceeds(getDocs(collection(as(owner.id), 'travelClaims')));
  await assertFails(getDocs(collection(as(team.id), 'travelClaims')));
  await assertSucceeds(
    getDocs(query(collection(as(team.id), 'travelClaims'), where('userId', '==', team.id))),
  );
  await assertSucceeds(
    getDocs(query(collection(as(team.id), 'travelTemplates'), where('userId', '==', team.id))),
  );
  const other = state.users.find((u) => u.role === 'TEAM' && u.id !== team.id)!;
  await assertFails(getDoc(doc(as(other.id), 'travelClaims', item.id)));
  await assertFails(getDoc(doc(as(owner.id), 'travelTemplates', template.id)));
  await assertFails(updateDoc(doc(as(other.id), 'travelClaims', item.id), { busFare: 1 }));
  await assertFails(updateDoc(doc(as(owner.id), 'travelClaims', item.id), { busFare: 1 }));
  await assertFails(updateDoc(doc(as(team.id), 'travelClaims', item.id), { busFare: -1 }));
  await assertSucceeds(updateDoc(doc(as(team.id), 'travelClaims', item.id), { status: 'DRAFT' }));
  await assertSucceeds(
    saveAction(
      state,
      {
        type: 'travelClaim',
        payload: { item: { ...item, id: `${owner.id}_${item.date}`, userId: owner.id } },
      },
      owner,
      as(owner.id) as unknown as Firestore,
    ),
  );
});

it('protects recurring AI fees and persists through saveAction', async () => {
  const state = createSeed();
  const owner = state.users.find((u) => u.role === 'OWNER')!;
  const db = as(owner.id);
  await saveAction(
    state,
    { type: 'aiFeeSetting', payload: { item: { id: 'demo-aoki', monthlyFee: 3000 } } },
    owner,
    db as unknown as Firestore,
  );
  expect((await getDoc(doc(db, 'aiFeeSettings', 'demo-aoki'))).data()).toEqual({
    monthlyFee: 3000,
  });
  await assertFails(getDoc(doc(as('demo-aoki'), 'aiFeeSettings', 'demo-aoki')));
  await assertFails(getDocs(collection(as('demo-aoki'), 'aiFeeSettings')));
  await assertFails(setDoc(doc(as('demo-aoki'), 'aiFeeSettings', 'demo-aoki'), { monthlyFee: 1 }));
  await assertFails(setDoc(doc(db, 'aiFeeSettings', 'missing'), { monthlyFee: 1 }));
  for (const monthlyFee of [-1, 1.5, 100000001]) {
    await assertFails(updateDoc(doc(db, 'aiFeeSettings', 'demo-aoki'), { monthlyFee }));
  }
  await assertFails(updateDoc(doc(db, 'aiFeeSettings', 'demo-aoki'), { extra: true }));
});

it('limits no-travel declarations to the person and atomically cancels them when a claim is saved', async () => {
  const state = createSeed();
  const actor = state.users.find((u) => u.id === 'demo-aoki')!;
  const db = as(actor.id);
  const action = {
    type: 'travelDeclaration' as const,
    payload: { month: '2026-09', status: 'NONE' },
  };
  await saveAction(state, action, actor, db as unknown as Firestore);
  const target = doc(db, 'travelDeclarations', 'demo-aoki_2026-09');
  expect((await getDoc(target)).data()?.status).toBe('NONE');
  await assertFails(getDoc(doc(as('demo-tanaka'), 'travelDeclarations', 'demo-aoki_2026-09')));
  await assertFails(
    setDoc(doc(as('demo-tanaka'), 'travelDeclarations', 'demo-aoki_2026-09'), {
      userId: actor.id,
      month: '2026-09',
      status: 'NONE',
    }),
  );
  await assertFails(
    setDoc(doc(db, 'travelDeclarations', 'demo-aoki_2026-13'), {
      userId: actor.id,
      month: '2026-13',
      status: 'NONE',
    }),
  );
  await assertSucceeds(getDoc(doc(as('demo-owner'), 'travelDeclarations', 'demo-aoki_2026-09')));
  const item = {
    id: 'demo-aoki_2026-09-24',
    userId: actor.id,
    date: '2026-09-24',
    status: 'SUBMITTED' as const,
    departure: '自宅',
    arrival: '研究室',
    trip: 'ONE_WAY' as const,
    busFare: 200,
    trainFare: 0,
    parkingFee: 0,
  };
  await assertFails(setDoc(doc(db, 'travelClaims', item.id), body(item)));
  const next = transition(state, action, actor);
  // Use persisted logs so the transaction's optimistic checks see the same documents.
  next.activityLogs = (await getDocs(collection(db, 'activityLogs'))).docs.map(
    (d) => ({ ...d.data(), id: d.id }) as State['activityLogs'][number],
  );
  await saveAction(
    next,
    { type: 'travelClaim', payload: { item } },
    actor,
    db as unknown as Firestore,
  );
  expect((await getDoc(target)).data()?.status).toBe('CANCELLED');
  expect((await getDoc(doc(db, 'travelClaims', item.id))).data()?.busFare).toBe(200);
});

it('atomically saves payment revisions, rejects forged metadata and protects history from edits', async () => {
  const state = createSeed();
  const actor = state.users.find((u) => u.role === 'OWNER')!;
  const db = as(actor.id);
  const item = {
    id: 'demo-aoki_2026-09-01_2026-09-30',
    userId: 'demo-aoki',
    periodStart: '2026-09-01',
    periodEnd: '2026-09-30',
    aiFee: 3000,
    travelCost: 1200,
    pointRate: 100,
    variableCap: 10000,
    amountMode: 'manual' as const,
    manualAmount: 40000,
    changeReason: '追加の作業を反映',
  };
  await saveAction(
    state,
    { type: 'payment', payload: { item } },
    actor,
    db as unknown as Firestore,
  );
  const target = doc(db, 'paymentStatements', item.id);
  const history = doc(db, 'paymentRevisions', `${item.id}_v1`);
  const saved = (await getDoc(target)).data()!;
  expect(saved.calculation.workAmount).toBe(40000);
  expect(saved.calculation.total).toBe(44200);
  expect((await getDoc(history)).data()?.after).toEqual(saved);
  await assertFails(updateDoc(target, { manualAmount: 45000 }));
  await assertFails(updateDoc(target, { updatedBy: 'demo-aoki' }));
  await assertFails(updateDoc(history, { before: {} }));
  await assertFails(deleteDoc(history));
  await assertFails(getDocs(collection(as('demo-aoki'), 'paymentRevisions')));
  await assertFails(
    setDoc(target, {
      userId: item.userId,
      periodStart: item.periodStart,
      periodEnd: item.periodEnd,
      aiFee: 0,
      travelCost: 0,
      pointRate: 1,
      variableCap: 100,
    }),
  );
  const next = { ...state, paymentStatements: [{ ...saved, id: item.id }] } as State;
  next.paymentRevisions = [
    { ...(await getDoc(history)).data(), id: `${item.id}_v1` },
  ] as State['paymentRevisions'];
  next.activityLogs = (await getDocs(collection(db, 'activityLogs'))).docs.map(
    (d) => ({ ...d.data(), id: d.id }) as State['activityLogs'][number],
  );
  await saveAction(
    next,
    {
      type: 'payment',
      payload: { item: { ...item, manualAmount: 0, changeReason: '今月は支給なし' } },
    },
    actor,
    db as unknown as Firestore,
  );
  const second = (await getDoc(doc(db, 'paymentRevisions', `${item.id}_v2`))).data()!;
  expect(second.before).toEqual(saved);
  expect(second.after.calculation.total).toBe(4200);
});

it('lets managers assign LEADER while preserving TEAM access and enforcing fixed pay', async () => {
  const state = createSeed();
  const leader = state.users.find((u) => u.id === 'demo-aoki')!;
  const owner = state.users.find((u) => u.role === 'OWNER')!;
  const db = as(owner.id);
  await assertFails(updateDoc(doc(as(leader.id), 'users', leader.id), { role: 'LEADER' }));
  await assertSucceeds(updateDoc(doc(db, 'users', leader.id), { role: 'LEADER' }));
  leader.role = 'LEADER';
  await assertSucceeds(getDocs(collection(as(leader.id), 'wbsItems')));
  await assertFails(getDocs(collection(as(leader.id), 'paymentStatements')));
  await assertFails(updateDoc(doc(as(leader.id), 'users', 'demo-tanaka'), { role: 'LEADER' }));
  await assertSucceeds(
    setDoc(doc(as(leader.id), 'travelDeclarations', `${leader.id}_2026-09`), {
      userId: leader.id,
      month: '2026-09',
      status: 'NONE',
    }),
  );
  const item = {
    id: `${leader.id}_2026-09-01_2026-09-30`,
    userId: leader.id,
    periodStart: '2026-09-01',
    periodEnd: '2026-09-30',
    aiFee: 0,
    travelCost: 0,
    pointRate: 100,
    variableCap: 10000,
  };
  await assertFails(setDoc(doc(db, 'paymentStatements', item.id), body(item)));
  const fixed = {
    ...item,
    amountMode: 'manual' as const,
    manualAmount: 40000,
    changeReason: 'LEADER定額報酬',
  };
  await assertSucceeds(
    saveAction(
      state,
      { type: 'payment', payload: { item: fixed } },
      owner,
      db as unknown as Firestore,
    ),
  );
});

it('retires new OWNER assignments while preserving existing accounts until migration', async () => {
  const db = as('demo-owner');
  await assertFails(updateDoc(doc(db, 'users', 'demo-aoki'), { role: 'OWNER' }));
  await assertSucceeds(updateDoc(doc(db, 'users', 'demo-owner'), { role: 'OWNER', active: true }));
  await assertSucceeds(updateDoc(doc(db, 'users', 'demo-owner'), { role: 'ADMIN' }));
  await assertFails(updateDoc(doc(db, 'users', 'demo-owner'), { role: 'OWNER' }));
  await assertSucceeds(updateDoc(doc(db, 'users', 'demo-aoki'), { role: 'LEADER' }));
});

it('allows the last MID hour before midnight but rejects out-of-range hours', async () => {
  const db = as('demo-aoki');
  for (const hour of [8, 9, 23, 24]) {
    const operation = setDoc(doc(db, 'availability', `demo-aoki_2026-09-25_${hour}`), {
      userId: 'demo-aoki',
      date: '2026-09-25',
      hour,
      status: 'AVAILABLE',
    });
    if (hour === 9 || hour === 23) await assertSucceeds(operation);
    else await assertFails(operation);
  }
});

it('makes ADMIN availability read-only, including other participants and deletes', async () => {
  await env.withSecurityRulesDisabled(async (c) => {
    await setDoc(doc(c.firestore(), 'users', 'admin'), {
      name: 'Admin',
      role: 'ADMIN',
      active: true,
    });
    await setDoc(doc(c.firestore(), 'availability', 'demo-aoki_2026-09-25_23'), {
      userId: 'demo-aoki',
      date: '2026-09-25',
      hour: 23,
      status: 'AVAILABLE',
    });
  });
  const db = as('admin');
  const cell = doc(db, 'availability', 'demo-aoki_2026-09-25_23');
  await assertSucceeds(getDocs(collection(db, 'availability')));
  await assertFails(updateDoc(cell, { status: 'UNAVAILABLE' }));
  await assertFails(deleteDoc(cell));
  await assertFails(
    setDoc(doc(db, 'availability', 'demo-aoki_2026-09-25_22'), {
      userId: 'demo-aoki',
      date: '2026-09-25',
      hour: 22,
      status: 'AVAILABLE',
    }),
  );
});

it('restricts user numbers to management and preserves them on role updates', async () => {
  const db = as('demo-owner');
  const target = doc(db, 'users', 'demo-aoki');
  const state = createSeed();
  const actor = state.users.find((u) => u.role === 'OWNER')!;
  await assertSucceeds(
    saveAction(
      state,
      { type: 'userNumber', payload: { userId: 'demo-aoki', userNumber: 10 } },
      actor,
      db as unknown as Firestore,
    ),
  );
  await assertFails(updateDoc(doc(as('demo-aoki'), 'users', 'demo-aoki'), { userNumber: 2 }));
  for (const userNumber of [0, -1, 1.5, 1000000, '3'])
    await assertFails(updateDoc(target, { userNumber }));
  await assertSucceeds(updateDoc(target, { role: 'LEADER' }));
  expect((await getDoc(target)).data()?.userNumber).toBe(10);
  await assertSucceeds(updateDoc(target, { userNumber: null }));
  await assertSucceeds(updateDoc(doc(db, 'users', 'demo-owner'), { userNumber: 1 }));
});

it('only ADMIN can review pending travel; approval locks costs and rejection allows resubmission', async () => {
  const state = createSeed();
  const team = state.users.find((u) => u.id === 'demo-aoki')!;
  const admin = { id: 'admin', name: 'Admin', role: 'ADMIN' as const, active: true };
  state.users.push(admin);
  await env.withSecurityRulesDisabled(async (c) =>
    setDoc(doc(c.firestore(), 'users', admin.id), body(admin)),
  );
  const item = {
    id: `${team.id}_2026-09-24`,
    userId: team.id,
    date: '2026-09-24',
    status: 'SUBMITTED' as const,
    departure: '自宅',
    arrival: 'MID.',
    trip: 'ONE_WAY' as const,
    busFare: 200,
    trainFare: 0,
    parkingFee: 0,
  };
  const submit = { type: 'travelClaim' as const, payload: { item } };
  await assertSucceeds(saveAction(state, submit, team, as(team.id) as unknown as Firestore));
  const pending = transition(state, submit, team);
  const fields = { status: 'APPROVED', reviewedBy: admin.id, reviewedAt: new Date().toISOString() };
  await assertFails(updateDoc(doc(as(team.id), 'travelClaims', item.id), fields));
  await assertFails(updateDoc(doc(as('demo-owner'), 'travelClaims', item.id), fields));
  await assertFails(
    updateDoc(doc(as(admin.id), 'travelClaims', item.id), { ...fields, busFare: 999 }),
  );
  await assertFails(
    updateDoc(doc(as(admin.id), 'travelClaims', item.id), { ...fields, reviewedBy: team.id }),
  );
  const reject = { type: 'travelReview' as const, payload: { id: item.id, status: 'REJECTED' } };
  await assertSucceeds(saveAction(pending, reject, admin, as(admin.id) as unknown as Firestore));
  const rejected = transition(pending, reject, admin);
  // Reload the saved review timestamp, just as the client subscription does.
  rejected.travelClaims = [
    {
      id: item.id,
      ...(await getDoc(doc(as(team.id), 'travelClaims', item.id))).data(),
    } as typeof item,
  ];
  await assertSucceeds(saveAction(rejected, submit, team, as(team.id) as unknown as Firestore));
  const resubmitted = transition(rejected, submit, team);
  await assertSucceeds(
    saveAction(
      resubmitted,
      { type: 'travelReview', payload: { id: item.id, status: 'APPROVED' } },
      admin,
      as(admin.id) as unknown as Firestore,
    ),
  );
  await assertFails(setDoc(doc(as(team.id), 'travelClaims', item.id), body(item)));
  await assertFails(
    updateDoc(doc(as(admin.id), 'travelClaims', item.id), { ...fields, status: 'REJECTED' }),
  );
  await assertFails(deleteDoc(doc(as(team.id), 'travelClaims', item.id)));
});

for (const role of ['TEAM', 'LEADER'] as const) {
  it(`${role} can create/edit/delete WBS structure but cannot forge awards or access private amounts`, async () => {
    let state = createSeed();
    const actor = state.users[0];
    actor.role = role;
    await assertSucceeds(updateDoc(doc(as('demo-owner'), 'users', actor.id), { role }));
    const db = as(actor.id);
    async function apply(payload: Record<string, unknown>) {
      for (const key of ['wbsItems', 'taskAssignments', 'taskDependencies'] as const) {
        const rows = await getDocs(collection(db, key));
        (state[key] as unknown[]) = rows.docs.map((d) => ({ ...d.data(), id: d.id }));
      }
      const action = { type: 'wbsStructure' as const, payload };
      await assertSucceeds(saveAction(state, action, actor, db as unknown as Firestore));
      state = transition(state, action, actor);
    }
    await apply({ operation: 'create', id: 'test-phase', level: 1, title: '大工程追加' });
    await apply({
      operation: 'create',
      id: 'test-mission',
      level: 2,
      parentId: 'test-phase',
      title: '中工程追加',
      pointValue: 50,
    });
    await apply({ operation: 'update', id: 'test-mission', title: '変更', pointValue: 75 });
    await apply({
      operation: 'update',
      id: 'mission-1-1',
      title: '完了済みも名称変更',
      pointValue: 120,
    });
    await assertFails(
      updateDoc(doc(db, 'wbsItems', 'test-mission'), { finalPoints: { [actor.id]: 75 } }),
    );
    await assertFails(updateDoc(doc(db, 'wbsItems', 'test-mission'), { status: 'COMPLETED' }));
    await assertFails(updateDoc(doc(db, 'wbsItems', 'test-mission'), { rewardAmount: 1000 }));
    await assertFails(getDoc(doc(db, 'rewardPrivate', 'mission-1-1')));
    await apply({ operation: 'delete', id: 'test-phase' });
    expect((await getDoc(doc(db, 'wbsItems', 'test-mission'))).exists()).toBe(false);
    // Existing phase deletion also removes assignee and dependency links, not historical awards.
    const awards = await getDocs(collection(db, 'pointAwards'));
    await apply({ operation: 'delete', id: 'phase-1' });
    expect((await getDoc(doc(db, 'wbsItems', 'mission-1-1'))).exists()).toBe(false);
    expect((await getDocs(collection(db, 'pointAwards'))).size).toBe(awards.size);
  });
}

it('management can approve a participant-created mission without a private reward record', async () => {
  const state = createSeed();
  const db = as('demo-owner');
  const mission = state.wbsItems.find((m) => m.status === 'REPORT_SUBMITTED')!;
  await env.withSecurityRulesDisabled(async (c) =>
    deleteDoc(doc(c.firestore(), 'rewardPrivate', mission.id)),
  );
  for (const key of ['wbsItems', 'completionReports', 'rewardPrivate', 'pointAwards'] as const) {
    const rows = await getDocs(collection(db, key));
    (state[key] as unknown[]) = rows.docs.map((d) => ({ ...d.data(), id: d.id }));
  }
  const points = Object.fromEntries(
    mission.assigneeIds.map((id, i) => [id, i === 0 ? mission.pointValue : 0]),
  );
  const amounts = Object.fromEntries(mission.assigneeIds.map((id) => [id, 0]));
  await assertSucceeds(
    saveAction(
      state,
      { type: 'review', payload: { missionId: mission.id, decision: 'approve', points, amounts } },
      state.users.find((u) => u.role === 'OWNER')!,
      db as unknown as Firestore,
    ),
  );
  expect((await getDoc(doc(db, 'wbsItems', mission.id))).data()?.status).toBe('COMPLETED');
  expect((await getDoc(doc(db, 'rewardPrivate', mission.id))).exists()).toBe(false);
});

it('weekly scores are capped at 100 and extra points are management-only', async () => {
  await env.withSecurityRulesDisabled(async (c) =>
    updateDoc(doc(c.firestore(), 'users', 'demo-sato'), { role: 'LEADER' }),
  );
  const id = 'weekly_demo-aoki_2026-09-21';
  const weekly = (userId: string, by: string, points = 80) => ({
    missionId: '',
    userId,
    points,
    awardedAt: '2026-09-28T00:00:00.000Z',
    approvedBy: by,
    source: 'weekly',
    weekStart: '2026-09-21',
    note: '手順書を提出',
  });
  await assertSucceeds(
    setDoc(doc(as('demo-sato'), 'pointAwards', id), weekly('demo-aoki', 'demo-sato')),
  );
  await assertSucceeds(
    updateDoc(doc(as('demo-owner'), 'pointAwards', id), { points: 100, approvedBy: 'demo-owner' }),
  );
  await assertFails(
    updateDoc(doc(as('demo-owner'), 'pointAwards', id), { points: 101, approvedBy: 'demo-owner' }),
  );
  await assertFails(
    updateDoc(doc(as('demo-owner'), 'pointAwards', id), { awardedAt: '2026-10-01T00:00:00.000Z' }),
  );
  await assertFails(
    setDoc(
      doc(as('demo-tanaka'), 'pointAwards', 'weekly_demo-sato_2026-09-21'),
      weekly('demo-sato', 'demo-tanaka'),
    ),
  );
  await assertFails(
    setDoc(
      doc(as('demo-sato'), 'pointAwards', 'weekly_demo-sato_2026-09-21'),
      weekly('demo-sato', 'demo-sato'),
    ),
  );
  await assertFails(deleteDoc(doc(as('demo-owner'), 'pointAwards', id)));
  const extra = (by: string, points = 500) => ({
    missionId: '',
    userId: 'demo-aoki',
    points,
    awardedAt: '2026-10-02T00:00:00.000Z',
    approvedBy: by,
    source: 'extra',
    countedOn: '2026-09-01',
    note: '追加の調査',
  });
  const extraId = 'extra_demo-aoki_2026-09';
  await assertSucceeds(setDoc(doc(as('demo-owner'), 'pointAwards', extraId), extra('demo-owner')));
  await assertSucceeds(updateDoc(doc(as('demo-owner'), 'pointAwards', extraId), { points: 800 }));
  await assertFails(
    setDoc(doc(as('demo-sato'), 'pointAwards', 'extra_demo-aoki_2026-10'), {
      ...extra('demo-sato'),
      countedOn: '2026-10-01',
    }),
  );
  await assertFails(
    setDoc(doc(as('demo-owner'), 'pointAwards', 'extra_demo-aoki_2026-10'), {
      ...extra('demo-owner'),
      countedOn: '2026-10-05',
    }),
  );
  await assertFails(deleteDoc(doc(as('demo-owner'), 'pointAwards', extraId)));
});
