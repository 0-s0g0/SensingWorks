import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { transition, earnedPoints, missionsOf, type Action, type State } from '../src/lib/domain';
import { createSeed } from '../src/lib/seed';
import {
  countedMonthOf,
  legacyCases,
  rewardStatus,
  startConfirmed,
  statementLines,
  termsStartMonth,
} from '../src/lib/rewards';
import { monthlySettlement, teamPointProgress } from '../src/lib/settlement';
import { calculateTermsPayment, preparePayment, type PaymentStatement } from '../src/lib/payment';

const content = {
  duties: 'CSIを取得して手順書を作る',
  deliverables: '手順書（PDF）',
  deliverableCount: 2,
  criteria: '3条件で取得でき、再現手順が通じること',
  points: 120,
  deadline: '2026-10-25',
};
const TERM = 'mission-2-3_demo-aoki_1';
const SUB = `${TERM}_s1`;
const base = () => {
  const s = createSeed();
  s.users.push({ id: 'demo-admin', name: '管理 者', role: 'ADMIN', active: true });
  s.users.find((u) => u.id === 'demo-sato')!.role = 'LEADER';
  return s;
};
const run = (s: State, action: Action, who: string) =>
  transition(
    s,
    action,
    s.users.find((u) => u.id === who)!,
  );
const create = (s: State, who = 'demo-owner', over: Record<string, unknown> = {}) =>
  run(
    s,
    {
      type: 'termSave',
      payload: {
        operation: 'create',
        missionId: 'mission-2-3',
        userId: 'demo-aoki',
        content,
        ...over,
      },
    },
    who,
  );
const present = (s: State, id = TERM, who = 'demo-owner') =>
  run(s, { type: 'termSave', payload: { operation: 'present', id } }, who);
const ack = (s: State, id = TERM, who = 'demo-aoki') =>
  run(s, { type: 'termAck', payload: { id } }, who);
const submit = (s: State, termId = TERM, who = 'demo-aoki') =>
  run(
    s,
    {
      type: 'rewardSubmit',
      payload: {
        termId,
        workSummary: '3条件で取得しました',
        deliverableCount: 2,
        links: ['https://example.com/r'],
        reportIds: [],
        note: '',
      },
    },
    who,
  );
const decide = (
  s: State,
  submissionId: string,
  decision: string,
  who = 'demo-owner',
  reason = '',
) => run(s, { type: 'rewardDecide', payload: { submissionId, decision, reason } }, who);
const active = () => ack(present(create(base())));
const submitted = () => submit(active());
const confirmed = () => decide(submitted(), SUB, 'approve');
const issue = (s: State, over: Record<string, unknown> = {}, who = 'demo-owner') =>
  run(
    s,
    {
      type: 'payment',
      payload: {
        item: {
          id: `demo-aoki_${termsStartMonth}-01_${termsStartMonth}-31`,
          userId: 'demo-aoki',
          periodStart: `${termsStartMonth}-01`,
          periodEnd: `${termsStartMonth}-31`,
          aiFee: 0,
          travelCost: 0,
          fixedFee: 50000,
          ...over,
        },
      },
    },
    who,
  );

afterEach(() => vi.useRealTimers());

describe('報酬条件（作業前の提示と本人の確認）', () => {
  it('管理者が提示し、担当者が確認するまで着手できない。LEADER・TEAMは条件を作れない', () => {
    const s = base();
    expect(() => create(s, 'demo-aoki')).toThrow('Owner');
    expect(() => create(s, 'demo-sato')).toThrow('Owner');
    const drafted = create(s);
    expect(drafted.rewardTerms[0]).toMatchObject({
      id: TERM,
      state: 'DRAFT',
      version: 0,
      origin: 'new',
      missionTitle: s.wbsItems.find((m) => m.id === 'mission-2-3')!.title,
      draft: content,
    });
    expect(drafted.termAnchors.map((a) => a.missionId)).toEqual(['mission-2-3']);
    const presented = present(drafted);
    expect(presented.rewardTerms[0]).toMatchObject({ state: 'PRESENTED', version: 1, draft: null });
    expect(presented.rewardTerms[0].proposed).toMatchObject({
      points: 120,
      presentedBy: 'demo-owner',
      reason: '',
    });
    expect(presented.rewardTerms[0].effective).toBeNull();
    // 確認前は着手できない。
    expect(() =>
      run(presented, { type: 'start', payload: { missionId: 'mission-2-3' } }, 'demo-aoki'),
    ).toThrow('報酬条件');
    expect(startConfirmed(presented, 'mission-2-3', 'demo-aoki')).toBe(false);
    expect(() => ack(presented, TERM, 'demo-tanaka')).toThrow();
    expect(() => ack(presented, TERM, 'demo-owner')).toThrow();
    const acked = ack(presented);
    expect(acked.rewardTerms[0].effective).toMatchObject({
      points: 120,
      ackedBy: 'demo-aoki',
      version: 1,
    });
    expect(startConfirmed(acked, 'mission-2-3', 'demo-aoki')).toBe(true);
    const started = run(
      acked,
      { type: 'start', payload: { missionId: 'mission-2-3' } },
      'demo-aoki',
    );
    expect(started.wbsItems.find((m) => m.id === 'mission-2-3')?.status).toBe('IN_PROGRESS');
    // TEAM編集でステータスを直接 IN_PROGRESS にする経路でも、確認が必要。
    const m = presented.wbsItems.find((x) => x.id === 'mission-2-3')!;
    expect(() =>
      run(
        presented,
        { type: 'mission', payload: { item: { ...m, status: 'IN_PROGRESS' } } },
        'demo-aoki',
      ),
    ).toThrow('報酬条件');
    expect(presented.rewardTerms[0].history.map((h) => h.kind)).toEqual(['present']);
  });

  it('入力を検証し、担当者でないメンバーや自分自身の条件は作れない', () => {
    const s = base();
    expect(() => create(s, 'demo-owner', { userId: 'demo-tanaka' })).toThrow('担当者');
    expect(() => create(s, 'demo-owner', { userId: 'demo-admin' })).toThrow('担当者');
    for (const bad of [
      { points: 0 },
      { points: 1.5 },
      { points: 1000001 },
      { duties: ' ' },
      { criteria: '' },
      { deadline: '2026-02-30' },
    ])
      expect(() => create(s, 'demo-owner', { content: { ...content, ...bad } })).toThrow();
    // 着手済みの工程は、既存案件として整理するまで条件を作れない。
    expect(() => create(s, 'demo-owner', { missionId: 'mission-2-2' })).toThrow('既存案件');
    const own = structuredClone(s);
    own.wbsItems.find((m) => m.id === 'mission-2-3')!.assigneeIds.push('demo-owner');
    expect(() => create(own, 'demo-owner', { userId: 'demo-owner' })).toThrow('自分自身');
    expect(() => create(own, 'demo-admin', { userId: 'demo-owner' })).not.toThrow();
  });

  it('変更には理由が必要で、再確認するまで新条件は適用されず、元の条件は履歴に残る', () => {
    const s = active();
    const change = (st: State, reason: string, points = 200) =>
      run(
        st,
        {
          type: 'termSave',
          payload: { operation: 'change', id: TERM, reason, content: { ...content, points } },
        },
        'demo-owner',
      );
    expect(() => change(s, ' ')).toThrow('変更理由');
    expect(() => change(s, '調整', 120)).toThrow('変更内容がありません');
    expect(() =>
      run(
        s,
        { type: 'termSave', payload: { operation: 'draft', id: TERM, content } },
        'demo-owner',
      ),
    ).toThrow('変更');
    const changed = change(s, '検証項目が増えたため');
    const t = changed.rewardTerms[0];
    expect(t.effective).toMatchObject({ points: 120, version: 1 });
    expect(t.proposed).toMatchObject({ points: 200, version: 2, reason: '検証項目が増えたため' });
    expect(t.history.at(-1)).toMatchObject({ kind: 'change', reason: '検証項目が増えたため' });
    expect(t.history.at(-1)?.before).toMatchObject({ points: 120, version: 1 });
    expect(rewardStatus(changed, t)).toBe('AWAITING_ACK');
    expect(() => submit(changed)).toThrow('新しい条件を確認');
    const reacked = ack(changed);
    expect(reacked.rewardTerms[0].effective).toMatchObject({ points: 200, version: 2 });
    // 提出は新しい版に紐づく。
    expect(submit(reacked).rewardSubmissions[0].termVersion).toBe(2);
    // 提出後は変更できない。
    expect(() => change(submit(reacked), '再変更', 300)).toThrow('提出済み');
    // 自分自身の条件は変更できない。
    expect(() =>
      run(
        s,
        {
          type: 'termSave',
          payload: {
            operation: 'change',
            id: TERM,
            reason: 'x',
            content: { ...content, points: 5 },
          },
        },
        'demo-aoki',
      ),
    ).toThrow();
  });
});

describe('成果の提出と承認', () => {
  it('提出内容を検証し、再提出も過去の記録を残す', () => {
    const s = active();
    expect(() => submit(s, TERM, 'demo-tanaka')).toThrow();
    expect(() => submit(base(), TERM)).toThrow();
    expect(() =>
      run(
        s,
        {
          type: 'rewardSubmit',
          payload: { termId: TERM, workSummary: '', links: [], reportIds: [], note: '' },
        },
        'demo-aoki',
      ),
    ).toThrow('作業内容');
    expect(() =>
      run(
        s,
        {
          type: 'rewardSubmit',
          payload: {
            termId: TERM,
            workSummary: 'x',
            links: ['javascript:alert(1)'],
            reportIds: [],
            note: '',
          },
        },
        'demo-aoki',
      ),
    ).toThrow('リンク');
    expect(() =>
      run(
        s,
        {
          type: 'rewardSubmit',
          payload: {
            termId: TERM,
            workSummary: 'x',
            links: [],
            reportIds: ['demo-tanaka_2026-09-21'],
            note: '',
          },
        },
        'demo-aoki',
      ),
    ).toThrow('週報');
    const one = submit(s);
    expect(one.rewardSubmissions[0].deliverableCount).toBe(2);
    for (const bad of [-1, 1.5, 1001, '3'])
      expect(() =>
        run(
          s,
          {
            type: 'rewardSubmit',
            payload: {
              termId: TERM,
              workSummary: 'x',
              deliverableCount: bad,
              links: [],
              reportIds: [],
              note: '',
            },
          },
          'demo-aoki',
        ),
      ).toThrow('提出物数');
    // 提出物数は任意（未入力は0）。条件の提出物数も同様。
    const none = run(
      s,
      {
        type: 'rewardSubmit',
        payload: { termId: TERM, workSummary: 'x', links: [], reportIds: [], note: '' },
      },
      'demo-aoki',
    );
    expect(none.rewardSubmissions[0].deliverableCount).toBe(0);
    expect(() =>
      create(base(), 'demo-owner', { content: { ...content, deliverableCount: -1 } }),
    ).toThrow('提出物数');
    expect(
      create(base(), 'demo-owner', { content: { ...content, deliverableCount: undefined } })
        .rewardTerms[0].draft?.deliverableCount,
    ).toBe(0);
    expect(one.rewardSubmissions[0]).toMatchObject({
      id: SUB,
      attempt: 1,
      status: 'SUBMITTED',
      termVersion: 1,
    });
    expect(() => submit(one)).toThrow();
    const rejected = decide(one, SUB, 'reject', 'demo-owner', '3条件目が未確認');
    expect(rewardStatus(rejected, rejected.rewardTerms[0])).toBe('REVISION');
    expect(rejected.rewardLedger).toHaveLength(0);
    const second = submit(rejected);
    expect(second.rewardSubmissions.map((x) => [x.id, x.status])).toEqual([
      [SUB, 'REJECTED'],
      [`${TERM}_s2`, 'SUBMITTED'],
    ]);
    expect(second.rewardSubmissions[0].decisionReason).toBe('3条件目が未確認');
    expect(() => decide(second, SUB, 'approve')).toThrow();
  });

  it('管理者のみが事前のポイントをそのまま確定でき、自己承認・二重承認・点数変更はできない', () => {
    const s = submitted();
    expect(() => decide(s, SUB, 'approve', 'demo-sato')).toThrow('Owner');
    expect(() => decide(s, SUB, 'approve', 'demo-aoki')).toThrow('Owner');
    expect(() => decide(s, SUB, 'reject', 'demo-owner', '')).toThrow('理由');
    expect(() =>
      run(
        s,
        { type: 'rewardDecide', payload: { submissionId: SUB, decision: 'approve', points: 999 } },
        'demo-owner',
      ),
    ).toThrow('変更できません');
    const done = decide(s, SUB, 'approve');
    expect(done.rewardLedger).toHaveLength(1);
    expect(done.rewardLedger[0]).toMatchObject({
      id: TERM,
      points: 120,
      userId: 'demo-aoki',
      termVersion: 1,
      terms: content,
      approvedBy: 'demo-owner',
    });
    expect(done.rewardSubmissions[0]).toMatchObject({
      status: 'APPROVED',
      decidedBy: 'demo-owner',
    });
    expect(done.rewardTerms[0].state).toBe('CONFIRMED');
    expect(() => decide(done, SUB, 'approve', 'demo-admin')).toThrow();
    expect(() => decide(done, SUB, 'reject', 'demo-admin', 'x')).toThrow();
    // 累計ポイントは旧方式の記録＋新方式の確定。
    expect(earnedPoints(done, 'demo-aoki')).toBe(earnedPoints(s, 'demo-aoki') + 120);
    // 自分の報酬は承認できない（別の管理者が必要）。
    const own = structuredClone(base());
    own.wbsItems.find((m) => m.id === 'mission-2-3')!.assigneeIds.push('demo-owner');
    const ownId = 'mission-2-3_demo-owner_1';
    let o = create(own, 'demo-admin', { userId: 'demo-owner' });
    o = present(o, ownId, 'demo-admin');
    o = ack(o, ownId, 'demo-owner');
    o = submit(o, ownId, 'demo-owner');
    expect(() => decide(o, `${ownId}_s1`, 'approve', 'demo-owner')).toThrow('自分の報酬');
    expect(decide(o, `${ownId}_s1`, 'approve', 'demo-admin').rewardLedger).toHaveLength(1);
  });

  it('LEADERは確認コメントのみ。本人・TEAMはコメントできない', () => {
    const s = submitted();
    const c = run(
      s,
      { type: 'rewardComment', payload: { submissionId: SUB, text: '確認しました' } },
      'demo-sato',
    );
    expect(c.rewardComments).toHaveLength(1);
    expect(c.rewardComments[0]).toMatchObject({ authorId: 'demo-sato', userId: 'demo-aoki' });
    expect(c.rewardLedger).toHaveLength(0);
    expect(() =>
      run(s, { type: 'rewardComment', payload: { submissionId: SUB, text: 'x' } }, 'demo-tanaka'),
    ).toThrow();
    expect(() =>
      run(s, { type: 'rewardComment', payload: { submissionId: SUB, text: 'x' } }, 'demo-aoki'),
    ).toThrow();
    expect(() =>
      run(s, { type: 'rewardComment', payload: { submissionId: SUB, text: '' } }, 'demo-sato'),
    ).toThrow();
  });
});

describe('計上月のルール', () => {
  it('提出日時（日本時間）の月に計上し、承認が遅れても動かない。開始月より前は開始月', () => {
    expect(countedMonthOf('2026-09-30T10:00:00.000Z')).toBe(termsStartMonth);
    expect(countedMonthOf('2026-10-31T14:59:59.000Z')).toBe('2026-10');
    // 日本時間では翌月になる提出。
    expect(countedMonthOf('2026-10-31T15:00:00.000Z')).toBe('2026-11');
    expect(countedMonthOf('2026-11-30T23:59:00.000Z')).toBe('2026-12');
  });

  it('提出日・承認日・計上月を別々に保持し、承認が翌月でも提出月に計上する', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-10-28T03:00:00.000Z'));
    let s = active();
    s = submit(s);
    vi.setSystemTime(new Date('2026-11-12T03:00:00.000Z'));
    s = decide(s, SUB, 'approve');
    const l = s.rewardLedger[0];
    expect(l.submittedAt).toBe('2026-10-28T03:00:00.000Z');
    expect(l.approvedAt).toBe('2026-11-12T03:00:00.000Z');
    expect(l.countedMonth).toBe('2026-10');
    expect(statementLines(s, 'demo-aoki', '2026-10')).toHaveLength(1);
    expect(statementLines(s, 'demo-aoki', '2026-11')).toHaveLength(0);
  });

  it('発行済みの月に遅れて確定したポイントは、月次画面に表示され、明細の訂正（理由付き）で反映する', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-10-20T03:00:00.000Z'));
    let s = active();
    s = issue(s); // 12月の明細を、確定ポイントなしで先に発行
    expect(s.paymentStatements[0].calculation).toMatchObject({ points: 0, total: 50000 });
    s = submit(s);
    vi.setSystemTime(new Date('2026-11-05T03:00:00.000Z'));
    s = decide(s, SUB, 'approve');
    const row = monthlySettlement(s, '2026-10').find((r) => r.person.id === 'demo-aoki')!;
    expect(row.livePoints).toBe(120);
    expect(row.issues).toContain('発行後にポイントの確定・訂正あり');
    // 明細は黙って変わらず、再発行には理由が必要。
    expect(s.paymentStatements[0].calculation?.points).toBe(0);
    expect(() => issue(s)).toThrow('理由');
    const fixed = issue(s, { changeReason: '1月に確定した12月提出分を反映' });
    expect(fixed.paymentStatements[0].calculation).toMatchObject({ points: 120, total: 62000 });
    expect(fixed.paymentRevisions.map((r) => r.id.split('_').at(-1))).toEqual(['v1', 'v2']);
    expect(fixed.paymentRevisions[1].before?.calculation?.points).toBe(0);
  });
});

describe('WBS編集・アーカイブと報酬記録', () => {
  it('工程の編集・点数の変更で条件・ポイントは変わらず、削除はできずアーカイブできる', () => {
    let s = confirmed();
    const before = structuredClone(s.rewardTerms[0]);
    const ledger = structuredClone(s.rewardLedger[0]);
    const m = s.wbsItems.find((x) => x.id === 'mission-2-3')!;
    s = run(
      s,
      {
        type: 'wbsStructure',
        payload: {
          operation: 'update',
          id: m.id,
          title: '改名',
          description: m.description,
          deadline: '2026-11-30',
          startDate: '',
          pointValue: 999,
        },
      },
      'demo-aoki',
    );
    expect(s.wbsItems.find((x) => x.id === m.id)).toMatchObject({ title: '改名', pointValue: 999 });
    expect(s.rewardTerms[0]).toEqual(before);
    expect(s.rewardLedger[0]).toEqual(ledger);
    for (const id of ['mission-2-3', 'phase-2'])
      expect(() =>
        run(s, { type: 'wbsStructure', payload: { operation: 'delete', id } }, 'demo-aoki'),
      ).toThrow('アーカイブ');
    const archived = run(
      s,
      { type: 'wbsStructure', payload: { operation: 'archive', id: 'phase-2' } },
      'demo-aoki',
    );
    expect(
      archived.wbsItems
        .filter((x) => x.archived)
        .map((x) => x.id)
        .sort(),
    ).toEqual(['mission-2-1', 'mission-2-2', 'mission-2-3', 'phase-2']);
    expect(missionsOf(archived).some((x) => x.id === 'mission-2-3')).toBe(false);
    expect(archived.rewardTerms[0]).toEqual(before);
    expect(archived.rewardLedger[0]).toEqual(ledger);
    expect(archived.termAnchors).toHaveLength(1);
    // 条件のない大工程は従来どおり削除できる。
    expect(
      run(
        s,
        { type: 'wbsStructure', payload: { operation: 'delete', id: 'phase-8' } },
        'demo-aoki',
      ).wbsItems.some((x) => x.id === 'phase-8'),
    ).toBe(false);
  });

  it('条件のある担当者はWBSの編集で外せない', () => {
    const s = create(base());
    for (const who of ['demo-owner', 'demo-aoki'])
      expect(() =>
        run(
          s,
          {
            type: 'assignment',
            payload: {
              missionId: 'mission-2-3',
              assigneeIds: ['demo-tanaka'],
              primaryId: 'demo-tanaka',
            },
          },
          who,
        ),
      ).toThrow('外せません');
    // 担当者を増やすのは問題ない。
    const more = run(
      s,
      {
        type: 'assignment',
        payload: {
          missionId: 'mission-2-3',
          assigneeIds: ['demo-aoki', 'demo-tanaka'],
          primaryId: 'demo-aoki',
        },
      },
      'demo-owner',
    );
    expect(more.rewardTerms[0].userId).toBe('demo-aoki');
  });
});

describe('旧方式と新方式の切替・既存案件', () => {
  it('旧方式の採点・その他加算は新方式の月に作れず、旧方式の記録は新方式の月に計上されない', () => {
    const s = base();
    expect(() =>
      run(
        s,
        {
          type: 'weeklyAward',
          payload: { userId: 'demo-aoki', weekStart: '2026-10-05', points: 50, note: '' },
        },
        'demo-owner',
      ),
    ).toThrow('報酬条件方式');
    expect(() =>
      run(
        s,
        {
          type: 'extraAward',
          payload: { userId: 'demo-aoki', month: '2026-10', points: 50, note: '' },
        },
        'demo-owner',
      ),
    ).toThrow('報酬条件方式');
    // 開始月より前（9月）は従来どおり。
    const nov = run(
      s,
      {
        type: 'weeklyAward',
        payload: { userId: 'demo-aoki', weekStart: '2026-09-21', points: 50, note: '' },
      },
      'demo-owner',
    );
    expect(nov.pointAwards.some((a) => a.id === 'weekly_demo-aoki_2026-09-21')).toBe(true);
    const row = monthlySettlement(
      {
        ...confirmed(),
        pointAwards: [
          ...s.pointAwards,
          { ...s.pointAwards[0], id: 'late', weekStart: '2026-10-05', source: 'weekly' as const },
        ],
      },
      termsStartMonth,
    ).find((r) => r.person.id === 'demo-aoki')!;
    expect(row.points).toBe(120);
    expect(row.awards).toHaveLength(0);
    expect(row.termsMonth).toBe(true);
    // 新方式の月の明細は、旧方式の手動金額・単価変更を受け付けない。
    const item = {
      id: `demo-aoki_${termsStartMonth}-01_${termsStartMonth}-31`,
      userId: 'demo-aoki',
      periodStart: `${termsStartMonth}-01`,
      periodEnd: `${termsStartMonth}-31`,
      aiFee: 0,
      travelCost: 0,
      pointRate: 1,
      variableCap: 1,
      amountMode: 'manual' as const,
      manualAmount: 99999,
      changeReason: '手動',
      fixedFee: 10000,
    };
    const saved = run(confirmed(), { type: 'payment', payload: { item } }, 'demo-owner')
      .paymentStatements[0];
    expect(saved).toMatchObject({
      method: 'terms',
      pointRate: 100,
      amountMode: 'points',
      manualAmount: null,
    });
    expect(saved.calculation).toMatchObject({
      points: 120,
      variable: 12000,
      workAmount: 22000,
      total: 22000,
    });
    // 旧方式の期間（11月）は従来の計算のまま、期間をまたぐ明細は作れない。
    expect(() =>
      run(
        s,
        {
          type: 'payment',
          payload: {
            item: {
              id: 'demo-aoki_2026-09-01_2026-10-31',
              userId: 'demo-aoki',
              periodStart: '2026-09-01',
              periodEnd: '2026-10-31',
              aiFee: 0,
              travelCost: 0,
              pointRate: 100,
              variableCap: 100000000,
            },
          },
        },
        'demo-owner',
      ),
    ).toThrow();
    expect(
      run(
        s,
        {
          type: 'payment',
          payload: {
            item: {
              id: 'demo-aoki_2026-09-01_2026-09-30',
              userId: 'demo-aoki',
              periodStart: '2026-09-01',
              periodEnd: '2026-09-30',
              aiFee: 0,
              travelCost: 0,
              pointRate: 100,
              variableCap: 100000000,
            },
          },
        },
        'demo-owner',
      ).paymentStatements[0].method,
    ).toBeUndefined();
  });

  it('着手済みの既存案件は「要整理」に出て、経緯付きの条件で整理でき、旧方式で計上済みの工程は対象外', () => {
    const s = base();
    expect(
      legacyCases(s)
        .map((c) => `${c.missionId}/${c.userId}`)
        .sort(),
    ).toEqual([
      'mission-2-2/demo-aoki',
      'mission-2-2/demo-sato',
      'mission-2-2/demo-tanaka',
      'mission-3-1/demo-tanaka',
    ]);
    expect(() =>
      create(s, 'demo-owner', { missionId: 'mission-2-2', origin: 'legacy', legacyNote: '' }),
    ).toThrow('経緯');
    expect(() =>
      create(s, 'demo-owner', { missionId: 'mission-1-1', origin: 'legacy', legacyNote: '再整理' }),
    ).toThrow('旧方式');
    expect(() =>
      create(s, 'demo-owner', { origin: 'legacy', legacyNote: '未着手の工程' }),
    ).not.toThrow();
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-10-20T03:00:00.000Z'));
    let t = create(s, 'demo-owner', {
      missionId: 'mission-2-2',
      origin: 'legacy',
      legacyNote: '9月に口頭で依頼。ポイントは未合意だったため個別に整理した。',
    });
    const id = 'mission-2-2_demo-aoki_1';
    t = present(t, id);
    // 提示日時は実際の操作時刻で、遡らない。0ポイントにもならない。
    expect(t.rewardTerms[0].proposed?.presentedAt).toBe('2026-10-20T03:00:00.000Z');
    expect(t.rewardTerms[0]).toMatchObject({ origin: 'legacy', state: 'PRESENTED' });
    expect(t.rewardLedger).toHaveLength(0);
    expect(
      legacyCases(t).some((c) => c.missionId === 'mission-2-2' && c.userId === 'demo-aoki'),
    ).toBe(false);
    // 本人が確認し、提出・承認すれば、条件のポイントが確定する。
    t = ack(t, id);
    t = submit(t, id);
    t = decide(t, `${id}_s1`, 'approve');
    expect(t.rewardLedger[0]).toMatchObject({
      origin: 'legacy',
      points: 120,
      countedMonth: termsStartMonth,
    });
  });
});

describe('月次集計・明細（確定済みのデータだけを使う）', () => {
  it('固定委託料・確定ポイント・変動委託料・交通費・合計を分け、未確定の状態を区別する', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-10-10T03:00:00.000Z'));
    let s = create(base());
    s = present(s);
    let row = monthlySettlement(s, '2026-10').find((r) => r.person.id === 'demo-aoki')!;
    expect(row.rewardCounts.AWAITING_ACK).toBe(1);
    expect(row.points).toBe(0);
    s = ack(s);
    row = monthlySettlement(s, '2026-10').find((r) => r.person.id === 'demo-aoki')!;
    expect(row.rewardCounts.NOT_SUBMITTED).toBe(1);
    // 期限（12/20）が来ていれば、未提出は月次の確認事項に出る。
    expect(row.issues.some((i) => i.includes('未提出'))).toBe(true);
    s = submit(s);
    row = monthlySettlement(s, '2026-10').find((r) => r.person.id === 'demo-aoki')!;
    expect(row.rewardCounts.AWAITING_REVIEW).toBe(1);
    expect(row.issues).toContain('成果の確認待ち 1件');
    // 承認待ちは、別の月を見ても埋もれない。
    const jan = monthlySettlement(s, '2026-11').find((r) => r.person.id === 'demo-aoki')!;
    expect(jan.rewardCounts.AWAITING_REVIEW).toBe(1);
    expect(jan.issues).toContain('成果の確認待ち 1件');
    s = decide(s, SUB, 'reject', 'demo-owner', '追加の確認が必要');
    row = monthlySettlement(s, '2026-10').find((r) => r.person.id === 'demo-aoki')!;
    expect(row.rewardCounts.REVISION).toBe(1);
    s = submit(s);
    s = decide(s, `${TERM}_s2`, 'approve');
    s = issue(s, { aiFee: 3000, travelCost: 1200 });
    row = monthlySettlement(s, '2026-10').find((r) => r.person.id === 'demo-aoki')!;
    expect(row.rewardCounts.CONFIRMED).toBe(0);
    expect(row.result).toMatchObject({
      points: 120,
      variable: 12000,
      fixedFee: 50000,
      workAmount: 62000,
      total: 66200,
    });
    expect(row.fixedFee).toBe(50000);
    expect(row.lines).toHaveLength(1);
    expect(row.paymentState).toBeUndefined();
    expect(teamPointProgress(s, '2026-10').earned).toBe(120);
  });

  it('発行済みの明細は、工程・条件・週報を編集しても変わらない（スナップショット）', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-10-10T03:00:00.000Z'));
    let s = issue(confirmed());
    const saved = structuredClone(s.paymentStatements[0]);
    expect(saved.lines).toHaveLength(1);
    expect(saved.lines?.[0]).toMatchObject({
      kind: 'reward',
      points: 120,
      terms: content,
      missionTitle: expect.stringContaining(''),
    });
    s = run(
      s,
      {
        type: 'wbsStructure',
        payload: {
          operation: 'update',
          id: 'mission-2-3',
          title: '別の名前',
          description: '',
          deadline: '2026-11-01',
          startDate: '',
          pointValue: 5,
        },
      },
      'demo-aoki',
    );
    s = run(
      s,
      {
        type: 'report',
        payload: {
          report: {
            id: '',
            userId: 'demo-aoki',
            weekStart: '2026-10-05',
            wentWell: 'a',
            challenges: 'b',
            nextWeek: 'c',
            needHelp: '',
            mostTimeSpent: '',
            status: 'SUBMITTED',
            updatedAt: '',
          },
        },
      },
      'demo-aoki',
    );
    expect(s.paymentStatements[0]).toEqual(saved);
    // 再計算しても同じ（保存した内訳から計算）。
    expect(calculateTermsPayment(saved)).toEqual(saved.calculation);
  });

  it('訂正は元の確定記録を書き換えず、訂正月の明細に理由付きで載る。上限・理由・自己訂正を検証する', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-10-10T03:00:00.000Z'));
    let s = confirmed();
    const original = structuredClone(s.rewardLedger[0]);
    const correct = (st: State, over: Record<string, unknown>, who = 'demo-admin') =>
      run(
        st,
        {
          type: 'rewardCorrect',
          payload: {
            ledgerId: TERM,
            kind: 'DUPLICATE',
            deltaPoints: -20,
            reason: '重複して入力していた',
            ...over,
          },
        },
        who,
      );
    expect(() => correct(s, {}, 'demo-sato')).toThrow('Owner');
    expect(() => correct(s, { reason: '' })).toThrow('理由');
    expect(() => correct(s, { kind: 'x' })).toThrow('種類');
    expect(() => correct(s, { deltaPoints: -121 })).toThrow('0未満');
    expect(() => correct(s, { deltaPoints: 0.5 })).toThrow();
    s = correct(s, {});
    expect(s.rewardLedger[0]).toEqual(original);
    expect(s.rewardCorrections[0]).toMatchObject({
      ledgerId: TERM,
      deltaPoints: -20,
      countedMonth: '2026-10',
    });
    expect(() => correct(s, { deltaPoints: -101 })).toThrow('0未満');
    expect(statementLines(s, 'demo-aoki', '2026-10').map((l) => [l.kind, l.points])).toEqual([
      ['reward', 120],
      ['correction', -20],
    ]);
    expect(earnedPoints(s, 'demo-aoki') - earnedPoints(base(), 'demo-aoki')).toBe(100);
    s = issue(s);
    expect(s.paymentStatements[0].calculation?.points).toBe(100);
  });

  it('支払い状態の変更は履歴に残り、取り消しには理由が必要。自分の明細・未発行の明細は変更できない', () => {
    let s = issue(confirmed());
    const sid = s.paymentStatements[0].id;
    const pay = (st: State, status: string, who = 'demo-owner', reason = '') =>
      run(
        st,
        { type: 'paymentState', payload: { statementId: sid, status, memo: '', reason } },
        who,
      );
    expect(() => pay(s, 'PAID', 'demo-aoki')).toThrow('Owner');
    expect(() => pay(s, 'UNPAID')).toThrow('すでに');
    expect(() => pay(s, 'DONE')).toThrow('不正');
    s = pay(s, 'PAID');
    expect(s.paymentStates[0]).toMatchObject({
      status: 'PAID',
      updatedBy: 'demo-owner',
      userId: 'demo-aoki',
    });
    expect(() => pay(s, 'UNPAID')).toThrow('理由');
    s = pay(s, 'UNPAID', 'demo-admin', '振込先の誤り');
    expect(s.paymentStates[0].history.map((h) => [h.from, h.to])).toEqual([
      ['UNPAID', 'PAID'],
      ['PAID', 'UNPAID'],
    ]);
    expect(() =>
      run(
        base(),
        { type: 'paymentState', payload: { statementId: 'x', status: 'PAID' } },
        'demo-owner',
      ),
    ).toThrow('明細');
  });
});

describe('明細の「その他」（任意）', () => {
  it('確定ポイントとは別に、内容付きのポイントを明細に加えられる。発行後は内訳に残り、ずれ判定に影響しない', () => {
    const s = confirmed();
    const withOther = issue(s, { otherPoints: 50, otherNote: '追加の再測定' });
    const st = withOther.paymentStatements[0];
    expect(st.calculation).toMatchObject({ points: 170, variable: 17000, total: 67000 });
    expect(st.lines?.map((l) => [l.kind, l.points])).toEqual([
      ['reward', 120],
      ['other', 50],
    ]);
    expect(st.lines?.find((l) => l.kind === 'other')).toMatchObject({
      reason: '追加の再測定',
      countedMonth: termsStartMonth,
    });
    const row = monthlySettlement(withOther, termsStartMonth).find(
      (r) => r.person.id === 'demo-aoki',
    )!;
    expect(row.issues).not.toContain('発行後にポイントの確定・訂正あり');
    expect(row.points).toBe(170);
    // 空欄・0は加えない。理由なし・負数・小数・範囲外は拒否。
    expect(issue(s, { otherPoints: 0 }).paymentStatements[0].lines).toHaveLength(1);
    expect(issue(s, { otherPoints: undefined }).paymentStatements[0].calculation?.points).toBe(120);
    expect(() => issue(s, { otherPoints: 50, otherNote: ' ' })).toThrow('内容');
    for (const bad of [-1, 1.5, 1000001, '5'])
      expect(() => issue(s, { otherPoints: bad, otherNote: 'x' })).toThrow('その他');
    // 変更は訂正（再発行）になり、理由が必要。
    expect(() => issue(withOther, { otherPoints: 80, otherNote: '追加の再測定' })).toThrow('理由');
    const fixed = issue(withOther, {
      otherPoints: 80,
      otherNote: '追加の再測定',
      changeReason: 'その他を修正',
    });
    expect(fixed.paymentStatements[0].calculation?.points).toBe(200);
    expect(fixed.paymentRevisions[1].before?.calculation?.points).toBe(170);
  });
});

describe('明細に「中工程分」のポイントを加える', () => {
  it('対象の中工程を選ぶと、内訳に工程名・WBS番号で残り、内容は任意。存在しない工程は拒否', () => {
    const s = confirmed();
    const st = issue(s, { otherPoints: 300, otherMissionId: 'mission-2-3' }).paymentStatements[0];
    const mission = s.wbsItems.find((m) => m.id === 'mission-2-3')!;
    expect(st.calculation).toMatchObject({ points: 420 });
    expect(st.lines?.find((l) => l.kind === 'other')).toMatchObject({
      missionId: 'mission-2-3',
      missionTitle: mission.title,
      wbsCode: mission.wbsCode,
      points: 300,
    });
    // 発行後に工程名を変えても、明細の内訳は変わらない。
    const renamed = structuredClone(issue(s, { otherPoints: 300, otherMissionId: 'mission-2-3' }));
    renamed.wbsItems.find((m) => m.id === 'mission-2-3')!.title = '改名';
    expect(renamed.paymentStatements[0].lines?.find((l) => l.kind === 'other')?.missionTitle).toBe(
      mission.title,
    );
    expect(() => issue(s, { otherPoints: 300, otherMissionId: 'nope' })).toThrow('中工程');
    // 中工程を選ばないときは、従来どおり内容が必須。
    expect(() => issue(s, { otherPoints: 300 })).toThrow('内容');
  });
});

describe('LEADERは固定委託料のみ（ポイントは「-」）', () => {
  it('LEADERの明細はポイントを数えず、「その他」も加えない。月次ではfixedPayになる', () => {
    let s = base();
    // LEADER（demo-sato）に確定ポイントがあっても、明細には載せない。
    s.wbsItems.find((m) => m.id === 'mission-2-3')!.assigneeIds.push('demo-sato');
    s = create(s, 'demo-owner', { userId: 'demo-sato' });
    const id = 'mission-2-3_demo-sato_1';
    s = ack(present(s, id), id, 'demo-sato');
    s = submit(s, id, 'demo-sato');
    s = decide(s, `${id}_s1`, 'approve');
    expect(s.rewardLedger).toHaveLength(1);
    const issued = issue(s, {
      id: `demo-sato_${termsStartMonth}-01_${termsStartMonth}-31`,
      userId: 'demo-sato',
      otherPoints: 30,
      otherNote: '無視される',
      fixedFee: 80000,
    });
    const st = issued.paymentStatements[0];
    expect(st.roleAtSave).toBe('LEADER');
    expect(st.lines).toEqual([]);
    expect(st.calculation).toMatchObject({ points: 0, variable: 0, fixedFee: 80000, total: 80000 });
    const row = monthlySettlement(issued, termsStartMonth).find(
      (r) => r.person.id === 'demo-sato',
    )!;
    expect(row.fixedPay).toBe(true);
    expect(row.points).toBe(0);
    expect(row.issues).not.toContain('発行後にポイントの確定・訂正あり');
    // TEAMは従来どおりポイントを数える。
    expect(
      monthlySettlement(issued, termsStartMonth).find((r) => r.person.id === 'demo-aoki')!.fixedPay,
    ).toBe(false);
  });
});

describe('明細の計算', () => {
  it('固定委託料＋確定ポイント×100円＋交通費＋AI利用料。1か月分のみ、範囲外の値は拒否', () => {
    const item: PaymentStatement = {
      id: `demo-aoki_${termsStartMonth}-01_${termsStartMonth}-31`,
      userId: 'demo-aoki',
      periodStart: `${termsStartMonth}-01`,
      periodEnd: `${termsStartMonth}-31`,
      aiFee: 3000,
      travelCost: 1000,
      pointRate: 100,
      variableCap: 100000000,
      method: 'terms',
      fixedFee: 30000,
      lines: [
        {
          kind: 'reward',
          refId: 'a',
          termId: 'a',
          missionTitle: 'x',
          wbsCode: '1',
          termVersion: 1,
          points: 50,
          countedMonth: termsStartMonth,
        },
        {
          kind: 'correction',
          refId: 'a_c1',
          termId: 'a',
          missionTitle: 'x',
          wbsCode: '1',
          termVersion: 1,
          points: -10,
          countedMonth: termsStartMonth,
        },
      ],
    };
    expect(calculateTermsPayment(item)).toEqual({
      points: 40,
      rawVariable: 4000,
      variable: 4000,
      workAmount: 34000,
      total: 38000,
      fixedFee: 30000,
    });
    expect(() => calculateTermsPayment({ ...item, fixedFee: -1 })).toThrow();
    expect(() => calculateTermsPayment({ ...item, pointRate: 50 })).toThrow('単価');
    expect(() =>
      calculateTermsPayment({
        ...item,
        periodEnd: `${termsStartMonth}-30`,
        id: item.id.replace('31', '30'),
      }),
    ).toThrow('1か月');
    expect(() =>
      calculateTermsPayment({
        ...item,
        fixedFee: 0,
        aiFee: 0,
        travelCost: 0,
        lines: [{ ...item.lines![0], points: -5 }],
      }),
    ).toThrow('訂正額');
    expect(
      preparePayment(item, [], 'TEAM', 'demo-owner', '2026-10-31T00:00:00.000Z', 1, item.lines)
        .calculation,
    ).toMatchObject({ points: 40, total: 38000 });
  });
});

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-10-20T03:00:00.000Z'));
});
