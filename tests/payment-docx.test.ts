import { afterEach, describe, expect, it, vi } from 'vitest';
import JSZip from 'jszip';
import { paymentDocx } from '../src/lib/payment-docx';
import { transition, type Action, type State } from '../src/lib/domain';
import { createSeed } from '../src/lib/seed';
import { termsStartMonth } from '../src/lib/rewards';

const run = (s: State, a: Action, who: string) =>
  transition(
    s,
    a,
    s.users.find((u) => u.id === who)!,
  );
const text = async (blob: Blob) => {
  const zip = await JSZip.loadAsync(await blob.arrayBuffer());
  return (await zip.file('word/document.xml')!.async('string')).replace(/<[^>]+>/g, '');
};

afterEach(() => vi.useRealTimers());

describe('報酬条件方式の明細（Word）', () => {
  it('保存した確定データ（固定委託料・確定ポイントの内訳・条件）だけを出力し、元データを編集しても変わらない', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-10-20T03:00:00.000Z'));
    let s = createSeed();
    const content = {
      duties: 'CSIの取得',
      deliverables: '手順書',
      deliverableCount: 1,
      criteria: '3条件で取得できること',
      points: 120,
      deadline: '2026-10-25',
    };
    const id = 'mission-2-3_demo-aoki_1';
    s = run(
      s,
      {
        type: 'termSave',
        payload: { operation: 'create', missionId: 'mission-2-3', userId: 'demo-aoki', content },
      },
      'demo-owner',
    );
    s = run(s, { type: 'termSave', payload: { operation: 'present', id } }, 'demo-owner');
    s = run(s, { type: 'termAck', payload: { id } }, 'demo-aoki');
    s = run(
      s,
      {
        type: 'rewardSubmit',
        payload: { termId: id, workSummary: '実施', links: [], reportIds: [], note: '' },
      },
      'demo-aoki',
    );
    s = run(
      s,
      {
        type: 'rewardDecide',
        payload: { submissionId: `${id}_s1`, decision: 'approve', reason: '' },
      },
      'demo-owner',
    );
    s = run(
      s,
      {
        type: 'payment',
        payload: {
          item: {
            id: `demo-aoki_${termsStartMonth}-01_${termsStartMonth}-31`,
            userId: 'demo-aoki',
            periodStart: `${termsStartMonth}-01`,
            periodEnd: `${termsStartMonth}-31`,
            aiFee: 3000,
            travelCost: 1200,
            fixedFee: 50000,
          },
        },
      },
      'demo-owner',
    );
    vi.useRealTimers(); // docx の生成は実際のタイマーを使います。
    const saved = s.paymentStatements[0];
    const before = await text(await paymentDocx(saved, '青木 海斗', '2027-01-05', s.pointAwards));
    for (const word of [
      '固定委託料',
      '¥50,000',
      '120',
      '¥12,000',
      '¥66,200',
      '一般社団法人TSUNAGU',
      '翌月15日',
      '保証する契約ではありません',
    ])
      expect(before).toContain(word);
    // 工程名・旧方式の記録を変えても、保存済みの明細から同じ内容を出力する。
    const edited = structuredClone(s);
    edited.wbsItems.find((m) => m.id === 'mission-2-3')!.title = '改名後の工程';
    edited.pointAwards = [];
    expect(
      await text(await paymentDocx(saved, '青木 海斗', '2027-01-05', edited.pointAwards)),
    ).toBe(before);
    // 確定データのない明細は出力しない。
    await expect(
      paymentDocx({ ...saved, lines: undefined } as never, 'x', '2027-01-05', []),
    ).rejects.toThrow();
  });
});
