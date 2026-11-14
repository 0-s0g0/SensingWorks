import { beforeAll, beforeEach, afterAll, describe, it, expect } from 'vitest';
import {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { readFileSync } from 'node:fs';
import {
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
  type Firestore,
} from 'firebase/firestore';
import { saveAction } from '../../src/lib/firebase';
import { createSeed } from '../../src/lib/seed';
import { transition, type Action, type State } from '../../src/lib/domain';
import { termsStartMonth } from '../../src/lib/rewards';

// 時刻はサーバー時刻に合わせる必要があるため、確定・明細の月は「いまの月（日本時間）」を使います。
const M = new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 7);
const END = new Date(Date.UTC(Number(M.slice(0, 4)), Number(M.slice(5, 7)), 0))
  .toISOString()
  .slice(0, 10);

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
const content = {
  duties: 'ESP32でCSIを取得し、手順書を作る',
  deliverables: '手順書（PDF）と取得データのリンク',
  deliverableCount: 2,
  criteria: '3条件でCSIを取得でき、再現手順が第三者に通じること',
  points: 120,
  deadline: '2026-12-20',
};
const TERM = 'mission-2-3_demo-aoki_1';
const SUB = `${TERM}_s1`;

async function seed() {
  await env.withSecurityRulesDisabled(async (c) => {
    const db = c.firestore(),
      s = createSeed(),
      b = writeBatch(db);
    s.users.push({ id: 'demo-admin', name: '管理 者', role: 'ADMIN', active: true });
    s.users.find((u) => u.id === 'demo-sato')!.role = 'LEADER';
    for (const key of Object.keys(s) as (keyof State)[])
      for (const item of s[key]) b.set(doc(db, key, item.id), body(item));
    b.set(doc(db, 'settings', 'access'), { allowedDomains: ['example.ac.jp'], allowedEmails: [] });
    await b.commit();
  });
}
async function snap(): Promise<State> {
  const ownerDb = as('demo-owner');
  const data = createSeed();
  data.users.push({ id: 'demo-admin', name: '管理 者', role: 'ADMIN', active: true });
  data.users.find((u) => u.id === 'demo-sato')!.role = 'LEADER';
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
/** 実際のクライアントと同じく、transition → saveAction（トランザクション）で保存します。 */
async function act(who: string, action: Action) {
  const s = await snap();
  const user = s.users.find((u) => u.id === who)!;
  return saveAction(s, action, user, as(who) as unknown as Firestore);
}
const term = async () => (await getDoc(doc(as('demo-owner'), 'rewardTerms', TERM))).data();
const create = (who = 'demo-owner', over: Record<string, unknown> = {}) =>
  act(who, {
    type: 'termSave',
    payload: {
      operation: 'create',
      missionId: 'mission-2-3',
      userId: 'demo-aoki',
      content,
      ...over,
    },
  });
const present = (who = 'demo-owner') =>
  act(who, { type: 'termSave', payload: { operation: 'present', id: TERM } });
const ack = (who = 'demo-aoki') => act(who, { type: 'termAck', payload: { id: TERM } });
const submit = (who = 'demo-aoki') =>
  act(who, {
    type: 'rewardSubmit',
    payload: {
      termId: TERM,
      workSummary: '3条件でCSIを取得しました',
      links: ['https://example.com/report'],
      reportIds: [],
      note: '',
    },
  });
const decide = (who: string, decision: 'approve' | 'reject', reason = '') =>
  act(who, { type: 'rewardDecide', payload: { submissionId: SUB, decision, reason } });
const toActive = async () => {
  await create();
  await present();
  await ack();
};
const toSubmitted = async () => {
  await toActive();
  await submit();
};
const toConfirmed = async () => {
  await toSubmitted();
  await decide('demo-owner', 'approve');
};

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

describe('報酬条件の提示から確定まで（実際のトランザクション）', () => {
  it('提示→本人確認→着手→提出→承認で、事前に決めたポイントがそのまま確定する', async () => {
    await assertSucceeds(create());
    expect((await term())?.state).toBe('DRAFT');
    // 下書きは編集でき、履歴は残らない。
    await assertSucceeds(
      act('demo-owner', {
        type: 'termSave',
        payload: { operation: 'draft', id: TERM, content: { ...content, points: 150 } },
      }),
    );
    await assertSucceeds(present());
    expect((await term())?.proposed?.points).toBe(150);
    // 着手は本人の確認後。確認前は、アプリ上も Firestore へ直接書いても拒否される。
    await expect(
      act('demo-aoki', { type: 'start', payload: { missionId: 'mission-2-3' } }),
    ).rejects.toThrow('報酬条件');
    await assertFails(
      updateDoc(doc(as('demo-aoki'), 'wbsItems', 'mission-2-3'), { status: 'IN_PROGRESS' }),
    );
    await assertSucceeds(ack());
    const acked = await term();
    expect(acked?.proposed).toBeNull();
    expect(acked?.effective).toMatchObject({ points: 150, version: 1, ackedBy: 'demo-aoki' });
    await assertSucceeds(
      act('demo-aoki', { type: 'start', payload: { missionId: 'mission-2-3' } }),
    );
    await assertSucceeds(submit());
    expect((await term())?.state).toBe('SUBMITTED');
    await assertSucceeds(decide('demo-owner', 'approve'));
    const ledger = (await getDoc(doc(as('demo-owner'), 'rewardLedger', TERM))).data()!;
    expect(ledger).toMatchObject({
      points: 150,
      userId: 'demo-aoki',
      termVersion: 1,
      approvedBy: 'demo-owner',
      submissionId: SUB,
    });
    // 提出日時（日本時間）の月に計上される。
    expect(ledger.countedMonth).toBe(M);
    expect((await term())?.state).toBe('CONFIRMED');
    expect((await term())?.history.map((h: { kind: string }) => h.kind)).toEqual([
      'present',
      'ack',
      'submit',
      'approve',
    ]);
  });

  it('同じ提出を二重に承認できず、ポイントも二重に計上されない', async () => {
    await toSubmitted();
    // 同時に2人が承認しようとしても、片方だけが通る。
    const results = await Promise.allSettled([
      decide('demo-owner', 'approve'),
      decide('demo-admin', 'approve'),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const ledgers = await getDocs(collection(as('demo-owner'), 'rewardLedger'));
    expect(ledgers.docs.map((d) => d.id)).toEqual([TERM]);
    await expect(decide('demo-admin', 'approve')).rejects.toThrow();
    // 確定済みの記録は書き換え・削除できない。
    await assertFails(updateDoc(doc(as('demo-owner'), 'rewardLedger', TERM), { points: 1 }));
    await assertFails(deleteDoc(doc(as('demo-owner'), 'rewardLedger', TERM)));
    await assertFails(
      setDoc(
        doc(as('demo-owner'), 'rewardLedger', TERM),
        body({ ...ledgers.docs[0].data(), id: TERM } as never),
      ),
    );
  });

  it('差し戻しには理由が必要で、再提出は別の記録として残り、再度承認できる', async () => {
    await toSubmitted();
    await expect(decide('demo-owner', 'reject')).rejects.toThrow('理由');
    await assertSucceeds(decide('demo-owner', 'reject', '達成条件の3条件目が未確認です'));
    expect((await term())?.state).toBe('PRESENTED');
    await assertSucceeds(submit());
    const subs = await getDocs(collection(as('demo-owner'), 'rewardSubmissions'));
    expect(subs.docs.map((d) => d.id).sort()).toEqual([SUB, `${TERM}_s2`]);
    expect(subs.docs.find((d) => d.id === SUB)?.data()).toMatchObject({
      status: 'REJECTED',
      decisionReason: '達成条件の3条件目が未確認です',
    });
    await assertSucceeds(
      act('demo-admin', {
        type: 'rewardDecide',
        payload: { submissionId: `${TERM}_s2`, decision: 'approve', reason: '' },
      }),
    );
    expect((await term())?.state).toBe('CONFIRMED');
  });

  it('承認時にポイントを変更できない', async () => {
    await toSubmitted();
    await expect(
      act('demo-owner', {
        type: 'rewardDecide',
        payload: { submissionId: SUB, decision: 'approve', points: 9999 },
      }),
    ).rejects.toThrow('変更できません');
    // 台帳へ別のポイントを直接書いても拒否される。
    const real = await term();
    const ownerDb = as('demo-owner');
    const batch = writeBatch(ownerDb);
    batch.update(doc(ownerDb, 'rewardSubmissions', SUB), {
      status: 'APPROVED',
      decidedBy: 'demo-owner',
      decidedAt: new Date().toISOString(),
      decisionReason: '',
    });
    batch.update(doc(ownerDb, 'rewardTerms', TERM), {
      state: 'CONFIRMED',
      history: [
        ...real!.history,
        {
          kind: 'approve',
          at: new Date().toISOString(),
          by: 'demo-owner',
          reason: '',
          stateBefore: 'SUBMITTED',
          stateAfter: 'CONFIRMED',
          before: real!.effective,
          after: real!.effective,
        },
      ],
    });
    batch.set(doc(ownerDb, 'rewardLedger', TERM), {
      termId: TERM,
      missionId: 'mission-2-3',
      userId: 'demo-aoki',
      missionTitle: real!.missionTitle,
      wbsCode: real!.wbsCode,
      origin: 'new',
      termVersion: 1,
      terms: { ...content },
      points: 9999,
      submissionId: SUB,
      submittedAt: new Date().toISOString(),
      approvedAt: new Date().toISOString(),
      approvedBy: 'demo-owner',
      countedMonth: M,
    });
    await assertFails(batch.commit());
  });
});

describe('権限と不正な書き込み', () => {
  it('管理者以外は条件を作成・提示・変更・承認できず、LEADERにはコメント権限のみ', async () => {
    await expect(create('demo-aoki')).rejects.toThrow();
    await expect(create('demo-sato')).rejects.toThrow('Owner');
    await assertFails(
      setDoc(doc(as('demo-sato'), 'rewardTerms', TERM), {
        missionId: 'mission-2-3',
        userId: 'demo-aoki',
        missionTitle: 'x',
        wbsCode: '2.3',
        origin: 'new',
        legacyNote: '',
        draft: content,
        version: 0,
        proposed: null,
        effective: null,
        state: 'DRAFT',
        attempts: 0,
        createdBy: 'demo-sato',
        createdAt: new Date().toISOString(),
        history: [],
      }),
    );
    await toSubmitted();
    await expect(decide('demo-sato', 'approve')).rejects.toThrow('Owner');
    await expect(decide('demo-aoki', 'approve')).rejects.toThrow('Owner');
    await assertFails(
      updateDoc(doc(as('demo-sato'), 'rewardSubmissions', SUB), {
        status: 'APPROVED',
        decidedBy: 'demo-sato',
        decidedAt: new Date().toISOString(),
        decisionReason: '',
      }),
    );
    // 担当者本人も、自分の提出を承認できない。
    await assertFails(
      updateDoc(doc(as('demo-aoki'), 'rewardSubmissions', SUB), {
        status: 'APPROVED',
        decidedBy: 'demo-aoki',
        decidedAt: new Date().toISOString(),
        decisionReason: '',
      }),
    );
    // LEADERは確認コメントを記録できる（本人・他の担当者は不可）。
    await assertSucceeds(
      act('demo-sato', {
        type: 'rewardComment',
        payload: { submissionId: SUB, text: '手順書を確認しました。条件を満たしています。' },
      }),
    );
    await expect(
      act('demo-tanaka', { type: 'rewardComment', payload: { submissionId: SUB, text: 'x' } }),
    ).rejects.toThrow();
    await expect(
      act('demo-aoki', { type: 'rewardComment', payload: { submissionId: SUB, text: 'x' } }),
    ).rejects.toThrow();
    const comments = await getDocs(collection(as('demo-sato'), 'rewardComments'));
    expect(comments.size).toBe(1);
    await assertFails(deleteDoc(doc(as('demo-sato'), 'rewardComments', comments.docs[0].id)));
    await assertFails(
      updateDoc(doc(as('demo-sato'), 'rewardComments', comments.docs[0].id), { text: 'y' }),
    );
  });

  it('自分の報酬は作成・提示・承認・訂正できない（別の管理者が必要）', async () => {
    // demo-owner が担当の工程に条件を作り、ADMINが提示、本人が確認・提出する。
    await env.withSecurityRulesDisabled((c) =>
      updateDoc(doc(c.firestore(), 'wbsItems', 'mission-2-3'), {
        assigneeIds: ['demo-aoki', 'demo-owner'],
      }),
    );
    const own = 'mission-2-3_demo-owner_1';
    await expect(create('demo-owner', { userId: 'demo-owner' })).rejects.toThrow('自分自身');
    await assertSucceeds(create('demo-admin', { userId: 'demo-owner' }));
    await expect(
      act('demo-owner', { type: 'termSave', payload: { operation: 'present', id: own } }),
    ).rejects.toThrow('自分自身');
    await assertSucceeds(
      act('demo-admin', { type: 'termSave', payload: { operation: 'present', id: own } }),
    );
    await assertSucceeds(act('demo-owner', { type: 'termAck', payload: { id: own } }));
    await assertSucceeds(
      act('demo-owner', {
        type: 'rewardSubmit',
        payload: { termId: own, workSummary: '実施しました', links: [], reportIds: [], note: '' },
      }),
    );
    const sub = `${own}_s1`;
    await expect(
      act('demo-owner', {
        type: 'rewardDecide',
        payload: { submissionId: sub, decision: 'approve', reason: '' },
      }),
    ).rejects.toThrow('自分の報酬');
    await assertFails(
      updateDoc(doc(as('demo-owner'), 'rewardSubmissions', sub), {
        status: 'APPROVED',
        decidedBy: 'demo-owner',
        decidedAt: new Date().toISOString(),
        decisionReason: '',
      }),
    );
    await assertSucceeds(
      act('demo-admin', {
        type: 'rewardDecide',
        payload: { submissionId: sub, decision: 'approve', reason: '' },
      }),
    );
    // 確定した自分の報酬は、自分では訂正できない。
    await expect(
      act('demo-owner', {
        type: 'rewardCorrect',
        payload: { ledgerId: own, kind: 'INPUT_ERROR', deltaPoints: -10, reason: '入力誤り' },
      }),
    ).rejects.toThrow('自分の報酬');
  });

  it('他人の条件を確認・提出できず、条件・履歴・確認記録を直接書き換えられない', async () => {
    await toActive();
    await expect(ack('demo-tanaka')).rejects.toThrow();
    await expect(submit('demo-tanaka')).rejects.toThrow();
    const t = (await term())!;
    const ownerDb = as('demo-owner'),
      aoki = as('demo-aoki');
    await assertFails(updateDoc(doc(ownerDb, 'rewardTerms', TERM), { 'effective.points': 9999 }));
    await assertFails(updateDoc(doc(aoki, 'rewardTerms', TERM), { 'effective.points': 9999 }));
    await assertFails(updateDoc(doc(ownerDb, 'rewardTerms', TERM), { history: [] }));
    await assertFails(
      updateDoc(doc(ownerDb, 'rewardTerms', TERM), { history: t.history.slice(1) }),
    );
    await assertFails(deleteDoc(doc(ownerDb, 'rewardTerms', TERM)));
    await assertFails(deleteDoc(doc(aoki, 'rewardTerms', TERM)));
    await assertFails(updateDoc(doc(aoki, 'rewardTerms', TERM), { state: 'CONFIRMED' }));
    // 日付を遡った提出は、Firestoreが拒否する。
    await expect(submit('demo-aoki')).resolves.toBeUndefined();
    await assertFails(
      setDoc(doc(aoki, 'rewardSubmissions', `${TERM}_s2`), {
        termId: TERM,
        missionId: 'mission-2-3',
        userId: 'demo-aoki',
        termVersion: 1,
        attempt: 2,
        workSummary: 'x',
        links: [],
        reportIds: [],
        note: '',
        submittedAt: '2026-10-01T00:00:00.000Z',
        status: 'SUBMITTED',
        decidedBy: null,
        decidedAt: null,
        decisionReason: '',
      }),
    );
  });

  it('条件の読み取りは本人・LEADER・管理者に限る', async () => {
    await toActive();
    await assertSucceeds(getDoc(doc(as('demo-aoki'), 'rewardTerms', TERM)));
    await assertSucceeds(getDoc(doc(as('demo-sato'), 'rewardTerms', TERM)));
    await assertFails(getDoc(doc(as('demo-tanaka'), 'rewardTerms', TERM)));
    await assertFails(getDocs(collection(as('demo-tanaka'), 'rewardTerms')));
    await assertSucceeds(
      getDocs(
        query(collection(as('demo-tanaka'), 'rewardTerms'), where('userId', '==', 'demo-tanaka')),
      ),
    );
  });
});

describe('条件の変更と再確認', () => {
  it('変更には理由が必要で、担当者が再確認するまで新条件は適用されず、元の条件も残る', async () => {
    await toActive();
    const change = (reason: string, points = 200) =>
      act('demo-owner', {
        type: 'termSave',
        payload: {
          operation: 'change',
          id: TERM,
          reason,
          content: { ...content, points },
        },
      });
    await expect(change('')).rejects.toThrow('変更理由');
    await expect(change('調整', content.points)).rejects.toThrow('変更内容がありません');
    // 理由なしの直接書き込みも拒否される。
    const real = (await term())!;
    await assertFails(
      updateDoc(doc(as('demo-owner'), 'rewardTerms', TERM), {
        version: 2,
        proposed: {
          ...content,
          points: 200,
          version: 2,
          presentedBy: 'demo-owner',
          presentedAt: new Date().toISOString(),
          reason: '',
        },
        history: [
          ...real.history,
          {
            kind: 'change',
            at: new Date().toISOString(),
            by: 'demo-owner',
            reason: '',
            stateBefore: 'PRESENTED',
            stateAfter: 'PRESENTED',
            before: real.effective,
            after: null,
          },
        ],
      }),
    );
    await assertSucceeds(change('検証項目が増えたため'));
    const changed = (await term())!;
    expect(changed.effective).toMatchObject({ points: 120, version: 1 });
    expect(changed.proposed).toMatchObject({
      points: 200,
      version: 2,
      reason: '検証項目が増えたため',
    });
    expect(changed.history.at(-1)).toMatchObject({
      kind: 'change',
      reason: '検証項目が増えたため',
    });
    expect(changed.history.at(-1).before).toMatchObject({ points: 120 });
    // 再確認するまで提出できない（アプリ上も、Firestoreへ直接でも）。
    await expect(submit()).rejects.toThrow('新しい条件を確認');
    await assertFails(
      updateDoc(doc(as('demo-aoki'), 'rewardTerms', TERM), {
        state: 'SUBMITTED',
        attempts: 1,
        history: [
          ...changed.history,
          {
            kind: 'submit',
            at: new Date().toISOString(),
            by: 'demo-aoki',
            reason: '',
            stateBefore: 'PRESENTED',
            stateAfter: 'SUBMITTED',
            before: changed.effective,
            after: changed.effective,
          },
        ],
      }),
    );
    await assertSucceeds(ack());
    expect((await term())?.effective).toMatchObject({ points: 200, version: 2 });
    await assertSucceeds(submit());
    // 提出後は条件を変更できない。
    await expect(change('もう一度', 300)).rejects.toThrow('提出済み');
  });

  it('確定済みの条件は変更できず、訂正は種類・理由・元の記録を伴う追加記録になる', async () => {
    await toConfirmed();
    await expect(
      act('demo-owner', {
        type: 'termSave',
        payload: {
          operation: 'change',
          id: TERM,
          reason: '後から変更',
          content: { ...content, points: 1 },
        },
      }),
    ).rejects.toThrow('確定済み');
    const correct = (over: Record<string, unknown>) =>
      act('demo-admin', {
        type: 'rewardCorrect',
        payload: {
          ledgerId: TERM,
          kind: 'INPUT_ERROR',
          deltaPoints: -20,
          reason: '入力時に桁を誤った',
          ...over,
        },
      });
    await expect(correct({ reason: '' })).rejects.toThrow('理由');
    await expect(correct({ kind: 'OTHER' })).rejects.toThrow('種類');
    await expect(correct({ deltaPoints: -121 })).rejects.toThrow('0未満');
    await expect(correct({ deltaPoints: 0 })).rejects.toThrow();
    await assertSucceeds(correct({}));
    const rows = await getDocs(collection(as('demo-owner'), 'rewardCorrections'));
    expect(rows.docs[0].data()).toMatchObject({
      ledgerId: TERM,
      deltaPoints: -20,
      kind: 'INPUT_ERROR',
      createdBy: 'demo-admin',
      countedMonth: M,
    });
    // 元の確定記録は変わらない。
    expect((await getDoc(doc(as('demo-owner'), 'rewardLedger', TERM))).data()?.points).toBe(120);
    await assertFails(updateDoc(rows.docs[0].ref, { deltaPoints: -100 }));
    await assertFails(deleteDoc(rows.docs[0].ref));
    // 直接の書き込みでも、理由なし・計上月の改ざん・増減の範囲外・種類外は拒否される。
    const direct = (over: Record<string, unknown>) =>
      setDoc(doc(as('demo-owner'), 'rewardCorrections', `${TERM}_c2`), {
        ledgerId: TERM,
        termId: TERM,
        userId: 'demo-aoki',
        deltaPoints: -5,
        kind: 'INPUT_ERROR',
        reason: '入力誤り',
        createdBy: 'demo-owner',
        createdAt: new Date().toISOString(),
        countedMonth: M,
        ...over,
      });
    await assertFails(direct({ reason: '' }));
    await assertFails(direct({ countedMonth: '2027-02' }));
    await assertFails(direct({ deltaPoints: -121 }));
    await assertFails(direct({ kind: 'OTHER' }));
    await assertFails(direct({ createdAt: '2026-01-01T00:00:00.000Z' }));
    await assertFails(direct({ userId: 'demo-tanaka' }));
    await assertSucceeds(direct({}));
  });
});

describe('WBSの編集と報酬記録', () => {
  it('WBSを編集・アーカイブしても条件・ポイント・担当者は変わらず、削除と担当者の取り外しはできない', async () => {
    await toActive();
    const before = (await term())!;
    // 点数・名称を編集しても条件のポイントは変わらない。
    await assertSucceeds(
      act('demo-aoki', {
        type: 'wbsStructure',
        payload: {
          operation: 'update',
          id: 'mission-2-3',
          title: '名称を変更した工程',
          description: '',
          deadline: '2026-12-31',
          startDate: '',
          pointValue: 999,
        },
      }),
    );
    const edited = (await term())!;
    expect(edited.effective).toEqual(before.effective);
    expect(edited.missionTitle).toBe(before.missionTitle);
    // 削除はできない（アプリ上も Firestore へ直接でも）。
    await expect(
      act('demo-aoki', {
        type: 'wbsStructure',
        payload: { operation: 'delete', id: 'mission-2-3' },
      }),
    ).rejects.toThrow('アーカイブ');
    await expect(
      act('demo-aoki', { type: 'wbsStructure', payload: { operation: 'delete', id: 'phase-2' } }),
    ).rejects.toThrow('アーカイブ');
    await assertFails(deleteDoc(doc(as('demo-aoki'), 'wbsItems', 'mission-2-3')));
    await assertFails(deleteDoc(doc(as('demo-tanaka'), 'wbsItems', 'mission-2-3')));
    // 条件がある担当者は、WBSの編集で外せない。
    await expect(
      act('demo-owner', {
        type: 'assignment',
        payload: {
          missionId: 'mission-2-3',
          assigneeIds: ['demo-tanaka'],
          primaryId: 'demo-tanaka',
        },
      }),
    ).rejects.toThrow('外せません');
    await assertFails(
      updateDoc(doc(as('demo-tanaka'), 'wbsItems', 'mission-2-3'), {
        assigneeIds: ['demo-tanaka'],
        primaryId: 'demo-tanaka',
      }),
    );
    // アーカイブは可能で、記録はそのまま残る。
    await assertSucceeds(
      act('demo-aoki', { type: 'wbsStructure', payload: { operation: 'archive', id: 'phase-2' } }),
    );
    const s = await snap();
    expect(s.wbsItems.find((m) => m.id === 'mission-2-3')?.archived).toBe(true);
    expect((await term())?.effective).toEqual(before.effective);
    await assertFails(
      updateDoc(doc(as('demo-aoki'), 'wbsItems', 'mission-2-3'), { archived: false }),
    );
    // 条件のない工程は従来どおり削除できる。
    await assertSucceeds(
      act('demo-aoki', { type: 'wbsStructure', payload: { operation: 'delete', id: 'phase-8' } }),
    );
  });
});

describe('明細のスナップショットと支払い状態', () => {
  const statement = (over: Record<string, unknown> = {}) => ({
    id: `demo-aoki_${M}-01_${END}`,
    userId: 'demo-aoki',
    periodStart: `${M}-01`,
    periodEnd: `${END}`,
    aiFee: 0,
    travelCost: 0,
    fixedFee: 50000,
    ...over,
  });
  const issue = (over: Record<string, unknown> = {}, who = 'demo-owner') =>
    act(who, { type: 'payment', payload: { item: statement(over) } });

  it('発行済みの明細は、元の条件・工程名・週報を編集しても変わらず、訂正には理由が必要', async () => {
    await toConfirmed();
    await assertSucceeds(issue());
    const sid = statement().id;
    const saved = (await getDoc(doc(as('demo-owner'), 'paymentStatements', sid))).data()!;
    expect(saved.method).toBe('terms');
    expect(saved.calculation).toMatchObject({
      points: 120,
      variable: 12000,
      fixedFee: 50000,
      workAmount: 62000,
      total: 62000,
    });
    expect(saved.lines).toHaveLength(1);
    expect(saved.lines[0]).toMatchObject({
      kind: 'reward',
      points: 120,
      termVersion: 1,
      missionTitle: expect.any(String),
      terms: { criteria: content.criteria },
    });
    // 工程名を変えても、明細の内訳は変わらない。
    await act('demo-aoki', {
      type: 'wbsStructure',
      payload: {
        operation: 'update',
        id: 'mission-2-3',
        title: '改名',
        description: '',
        deadline: '2026-12-31',
        startDate: '',
        pointValue: 1,
      },
    });
    expect((await getDoc(doc(as('demo-owner'), 'paymentStatements', sid))).data()).toEqual(saved);
    // 直接の上書きは拒否される。
    await assertFails(
      updateDoc(doc(as('demo-owner'), 'paymentStatements', sid), { 'calculation.total': 1 }),
    );
    await assertFails(updateDoc(doc(as('demo-owner'), 'paymentStatements', sid), { fixedFee: 1 }));
    // 再発行（訂正）には理由が必要。履歴には変更前後が残る。
    await expect(issue({ fixedFee: 60000 })).rejects.toThrow('理由');
    await assertSucceeds(issue({ fixedFee: 60000, changeReason: '固定委託料の訂正' }));
    const rev = (await getDoc(doc(as('demo-owner'), 'paymentRevisions', `${sid}_v2`))).data()!;
    expect(rev.before).toEqual(saved);
    expect(rev.after.calculation.total).toBe(72000);
    expect(rev.after.changeReason).toBe('固定委託料の訂正');
    // 他のメンバーは明細を読めない。
    await assertFails(getDoc(doc(as('demo-aoki'), 'paymentStatements', sid)));
  });

  it('明細に「その他」のポイントを加えて発行でき、内訳に残る', async () => {
    await toConfirmed();
    await assertSucceeds(issue({ otherPoints: 40, otherNote: '追加の実験の対応' }));
    const saved = (
      await getDoc(doc(as('demo-owner'), 'paymentStatements', statement().id))
    ).data()!;
    expect(saved.calculation).toMatchObject({ points: 120 + 40, total: 50000 + (120 + 40) * 100 });
    expect(saved.lines.map((l: { kind: string }) => l.kind)).toEqual(['reward', 'other']);
  });

  it('旧方式の記録は新方式の月に計上されず、新方式の月に旧方式の明細・採点は作れない', async () => {
    const s = await snap();
    expect(s.pointAwards.length).toBeGreaterThan(0);
    await toConfirmed();
    await assertSucceeds(issue());
    const saved = (
      await getDoc(doc(as('demo-owner'), 'paymentStatements', statement().id))
    ).data()!;
    // 旧方式の点数（seedの230ptなど）は混ざらず、確定した120ptだけ。
    expect(saved.calculation.points).toBe(120);
    // 新方式の月に旧方式（週次の点数・その他加算・手動金額）は作れない。
    await expect(
      act('demo-owner', {
        type: 'weeklyAward',
        payload: { userId: 'demo-aoki', weekStart: '2026-10-05', points: 50, note: '' },
      }),
    ).rejects.toThrow('報酬条件方式');
    await expect(
      act('demo-owner', {
        type: 'extraAward',
        payload: { userId: 'demo-aoki', month: termsStartMonth, points: 50, note: '' },
      }),
    ).rejects.toThrow('報酬条件方式');
    await assertFails(
      setDoc(doc(as('demo-owner'), 'pointAwards', `weekly_demo-aoki_2026-10-05`), {
        missionId: '',
        userId: 'demo-aoki',
        points: 50,
        awardedAt: new Date().toISOString(),
        approvedBy: 'demo-owner',
        source: 'weekly',
        weekStart: '2026-10-05',
        note: '',
      }),
    );
    await assertFails(
      setDoc(doc(as('demo-owner'), 'paymentStatements', 'demo-aoki_2026-12-01_2026-12-31x'), {}),
    );
    await expect(
      issue({
        periodStart: '2026-11-01',
        periodEnd: '2026-12-31',
        id: 'demo-aoki_2026-11-01_2026-12-31',
      }),
    ).rejects.toThrow();
  });

  it('支払い状態の変更は履歴に残り、取り消しには理由が必要で、自分の明細は変更できない', async () => {
    await toConfirmed();
    await assertSucceeds(issue());
    const sid = statement().id;
    const pay = (who: string, status: string, reason = '') =>
      act(who, { type: 'paymentState', payload: { statementId: sid, status, memo: '', reason } });
    await assertSucceeds(pay('demo-owner', 'PAID'));
    expect((await getDoc(doc(as('demo-owner'), 'paymentStates', sid))).data()).toMatchObject({
      status: 'PAID',
      updatedBy: 'demo-owner',
    });
    await expect(pay('demo-owner', 'PAID')).rejects.toThrow('すでに');
    await expect(pay('demo-owner', 'UNPAID')).rejects.toThrow('理由');
    await assertSucceeds(pay('demo-admin', 'UNPAID', '振込先の誤りのため'));
    const state = (await getDoc(doc(as('demo-owner'), 'paymentStates', sid))).data()!;
    expect(state.history.map((h: { to: string }) => h.to)).toEqual(['PAID', 'UNPAID']);
    await assertFails(updateDoc(doc(as('demo-owner'), 'paymentStates', sid), { history: [] }));
    await assertFails(deleteDoc(doc(as('demo-owner'), 'paymentStates', sid)));
    // 本人は自分の支払い状態を読めるが、書き換えられない。
    await assertSucceeds(getDoc(doc(as('demo-aoki'), 'paymentStates', sid)));
    await assertFails(updateDoc(doc(as('demo-aoki'), 'paymentStates', sid), { status: 'PAID' }));
    await assertFails(getDoc(doc(as('demo-tanaka'), 'paymentStates', sid)));
  });
});

describe('既存案件（事前提示なしで着手済み）の整理', () => {
  it('既存案件として経緯付きで条件を作成でき、日時は遡らず、旧方式で付与済みの工程は対象外', async () => {
    // 着手済みの工程に「新規」の条件は作れない。
    await expect(
      create('demo-owner', { missionId: 'mission-2-2', userId: 'demo-aoki' }),
    ).rejects.toThrow('既存案件');
    await expect(
      create('demo-owner', {
        missionId: 'mission-2-2',
        userId: 'demo-aoki',
        origin: 'legacy',
        legacyNote: '',
      }),
    ).rejects.toThrow('経緯');
    await assertSucceeds(
      create('demo-owner', {
        missionId: 'mission-2-2',
        userId: 'demo-aoki',
        origin: 'legacy',
        legacyNote: '9月に口頭で依頼。ポイントは事前に決めていなかったため、個別に整理した。',
      }),
    );
    const id = 'mission-2-2_demo-aoki_1';
    const before = Date.now();
    await act('demo-owner', { type: 'termSave', payload: { operation: 'present', id } });
    const t = (await getDoc(doc(as('demo-owner'), 'rewardTerms', id))).data()!;
    expect(t.origin).toBe('legacy');
    expect(t.legacyNote).toContain('口頭');
    // 提示日時は実際の操作時刻（遡らない）。
    expect(Date.parse(t.proposed.presentedAt)).toBeGreaterThanOrEqual(before - 1000);
    expect(t.effective).toBeNull();
    // 旧方式でポイント付与済みの工程（mission-1-1）は、新方式の条件を作れない。
    await expect(
      create('demo-owner', {
        missionId: 'mission-1-1',
        userId: 'demo-aoki',
        origin: 'legacy',
        legacyNote: '再整理',
      }),
    ).rejects.toThrow('旧方式');
    await assertFails(
      setDoc(doc(as('demo-owner'), 'rewardTerms', 'mission-1-1_demo-aoki_1'), {
        missionId: 'mission-1-1',
        userId: 'demo-aoki',
        missionTitle: 'x',
        wbsCode: '1.1',
        origin: 'legacy',
        legacyNote: '再整理',
        draft: content,
        version: 0,
        proposed: null,
        effective: null,
        state: 'DRAFT',
        attempts: 0,
        createdBy: 'demo-owner',
        createdAt: new Date().toISOString(),
        history: [],
      }),
    );
  });
});

describe('デモモード（localStorage）とFirebaseの一致', () => {
  it('同じ操作列が、transition だけの結果と Firestore へ保存した結果で一致する', async () => {
    const owner = 'demo-owner',
      admin = 'demo-admin',
      aoki = 'demo-aoki';
    const steps: [string, Action][] = [
      [
        owner,
        {
          type: 'termSave',
          payload: { operation: 'create', missionId: 'mission-2-3', userId: aoki, content },
        },
      ],
      [
        owner,
        {
          type: 'termSave',
          payload: { operation: 'draft', id: TERM, content: { ...content, points: 130 } },
        },
      ],
      [owner, { type: 'termSave', payload: { operation: 'present', id: TERM } }],
      [aoki, { type: 'termAck', payload: { id: TERM } }],
      [
        owner,
        {
          type: 'termSave',
          payload: {
            operation: 'change',
            id: TERM,
            reason: '範囲の追加',
            content: { ...content, points: 150 },
          },
        },
      ],
      [aoki, { type: 'termAck', payload: { id: TERM } }],
      [aoki, { type: 'start', payload: { missionId: 'mission-2-3' } }],
      [
        aoki,
        {
          type: 'rewardSubmit',
          payload: {
            termId: TERM,
            workSummary: '実施',
            links: ['https://example.com/a'],
            reportIds: [],
            note: '補足',
          },
        },
      ],
      [
        admin,
        {
          type: 'rewardDecide',
          payload: { submissionId: SUB, decision: 'reject', reason: '再確認' },
        },
      ],
      [
        aoki,
        {
          type: 'rewardSubmit',
          payload: { termId: TERM, workSummary: '再実施', links: [], reportIds: [], note: '' },
        },
      ],
      [
        owner,
        {
          type: 'rewardDecide',
          payload: { submissionId: `${TERM}_s2`, decision: 'approve', reason: '条件を満たす' },
        },
      ],
      [
        admin,
        {
          type: 'rewardCorrect',
          payload: { ledgerId: TERM, kind: 'INPUT_ERROR', deltaPoints: -10, reason: '入力誤り' },
        },
      ],
      [
        owner,
        {
          type: 'payment',
          payload: {
            item: {
              id: `demo-aoki_${M}-01_${END}`,
              userId: aoki,
              periodStart: `${M}-01`,
              periodEnd: `${END}`,
              aiFee: 3000,
              travelCost: 0,
              fixedFee: 40000,
            },
          },
        },
      ],
      [
        admin,
        {
          type: 'paymentState',
          payload: {
            statementId: `demo-aoki_${M}-01_${END}`,
            status: 'PAID',
            memo: '',
            reason: '',
          },
        },
      ],
      [aoki, { type: 'wbsStructure', payload: { operation: 'archive', id: 'phase-2' } }],
    ];
    let local = await snap();
    for (const [who, action] of steps) {
      local = transition(
        local,
        action,
        local.users.find((u) => u.id === who)!,
      );
      await act(who, action);
    }
    const remote = await snap();
    const norm = (rows: unknown[]) =>
      JSON.parse(
        JSON.stringify(
          [...(rows as { id: string }[])].sort((a, b) => a.id.localeCompare(b.id)),
        ).replace(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z/g, 'TS'),
      );
    for (const key of [
      'rewardTerms',
      'termAnchors',
      'rewardSubmissions',
      'rewardLedger',
      'rewardCorrections',
      'paymentStatements',
      'paymentRevisions',
      'paymentStates',
      'wbsItems',
    ] as const)
      expect(norm(remote[key]), key).toEqual(norm(local[key]));
    expect(remote.rewardLedger[0].points).toBe(150);
    expect(remote.paymentStatements[0].calculation).toMatchObject({ points: 140, total: 57000 });
  });
});

describe('新方式の開始月と旧方式の明細', () => {
  const legacyId = 'demo-aoki_2026-10-01_2026-10-31';
  const item = (over: Record<string, unknown> = {}) => ({
    id: legacyId,
    userId: 'demo-aoki',
    periodStart: '2026-10-01',
    periodEnd: '2026-10-31',
    aiFee: 1000,
    travelCost: 0,
    pointRate: 100,
    variableCap: 100000000,
    ...over,
  });
  it('旧方式で発行済みの明細は、開始月以降も理由付きで訂正でき、新しい旧方式の明細は作れない', async () => {
    const legacy = {
      userId: 'demo-aoki',
      periodStart: '2026-10-01',
      periodEnd: '2026-10-31',
      aiFee: 0,
      travelCost: 0,
      pointRate: 100,
      variableCap: 100000000,
      amountMode: 'points',
      manualAmount: null,
      changeReason: 'ポイントから自動計算',
      roleAtSave: 'TEAM',
      calculation: { points: 50, rawVariable: 5000, variable: 5000, workAmount: 5000, total: 5000 },
      revision: 1,
      updatedBy: 'demo-owner',
      updatedAt: '2026-11-01T00:00:00.000Z',
    };
    await env.withSecurityRulesDisabled(async (c) => {
      await setDoc(doc(c.firestore(), 'paymentStatements', legacyId), legacy);
      await setDoc(doc(c.firestore(), 'paymentRevisions', `${legacyId}_v1`), {
        statementId: legacyId,
        before: null,
        after: legacy,
      });
    });
    // 発行済みの旧方式の明細は、理由なしでは訂正できない。
    await expect(act('demo-owner', { type: 'payment', payload: { item: item() } })).rejects.toThrow(
      '理由',
    );
    await assertSucceeds(
      act('demo-owner', {
        type: 'payment',
        payload: { item: item({ changeReason: 'AI利用料の追加' }) },
      }),
    );
    const v2 = (await getDoc(doc(as('demo-owner'), 'paymentRevisions', `${legacyId}_v2`))).data()!;
    expect(v2.before).toMatchObject({ calculation: { points: 50 } });
    expect(v2.after).toMatchObject({ aiFee: 1000, changeReason: 'AI利用料の追加', revision: 2 });
    expect(v2.after.method).toBeUndefined();
    // まだ明細のない月には、旧方式の明細を新しく作れない（画面側も、Firestoreへ直接でも）。
    await expect(
      act('demo-owner', {
        type: 'payment',
        payload: {
          item: item({
            id: 'demo-aoki_2026-11-01_2026-11-30',
            periodStart: '2026-11-01',
            periodEnd: '2026-11-30',
          }),
        },
      }),
    ).resolves.toBeUndefined(); // 新方式（確定ポイントから作成）になる
    const nov = (
      await getDoc(doc(as('demo-owner'), 'paymentStatements', 'demo-aoki_2026-11-01_2026-11-30'))
    ).data()!;
    expect(nov.method).toBe('terms');
    await assertFails(
      setDoc(doc(as('demo-owner'), 'paymentStatements', 'demo-tanaka_2026-10-01_2026-10-31'), {
        userId: 'demo-tanaka',
        periodStart: '2026-10-01',
        periodEnd: '2026-10-31',
        aiFee: 0,
        travelCost: 0,
        pointRate: 100,
        variableCap: 100000000,
      }),
    );
    // 旧方式の週ごとの点数・その他加算も、開始月以降は作れない。
    await expect(
      act('demo-owner', {
        type: 'weeklyAward',
        payload: { userId: 'demo-aoki', weekStart: '2026-10-05', points: 50, note: '' },
      }),
    ).rejects.toThrow('報酬条件方式');
    await expect(
      act('demo-owner', {
        type: 'weeklyAward',
        payload: { userId: 'demo-aoki', weekStart: '2026-09-28', points: 50, note: '' },
      }),
    ).resolves.toBeUndefined();
  });
});
