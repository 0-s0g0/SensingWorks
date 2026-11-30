import { afterEach, describe, expect, it, vi } from 'vitest';
import JSZip from 'jszip';
import { paymentDocx } from '../src/lib/payment-docx';
import { paymentPrintHtml } from '../src/lib/payment-print';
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
    // LEADERの明細は、ポイントを「-」で表示し、変動委託料・内訳は載せない。
    const leader = await text(
      await paymentDocx(
        {
          ...saved,
          roleAtSave: 'LEADER',
          lines: [],
          calculation: { ...saved.calculation!, points: 0, variable: 0 },
        },
        '十河伶衣',
        '2027-01-05',
        [],
      ),
    );
    expect(leader).toContain('ポイント-');
    expect(leader).not.toContain('変動委託料（確定ポイント');
    expect(leader).not.toContain('確定ポイントの内訳');
    // PDF（印刷用HTML）も、Wordと同じ保存済みデータだけから作る。
    const html = paymentPrintHtml(saved, '青木 海斗 <b>', '2027-01-05', s.pointAwards).replace(
      /<[^>]+>/g,
      '',
    );
    for (const word of [
      '支払明細書',
      '固定委託料',
      '¥50,000',
      '¥12,000',
      '¥66,200',
      '一般社団法人TSUNAGU',
      '翌月15日',
    ])
      expect(html).toContain(word);
    expect(paymentPrintHtml(saved, '青木 <b>', '2027-01-05', [])).toContain('&lt;b&gt;');
    const leaderHtml = paymentPrintHtml(
      { ...saved, roleAtSave: 'LEADER', lines: [] },
      '十河伶衣',
      '2027-01-05',
      [],
    );
    expect(leaderHtml).not.toContain('確定ポイントの内訳');
    expect(() => paymentPrintHtml(saved, 'x', '2027-13-45', [])).toThrow('出力日');
    expect(() =>
      paymentPrintHtml({ ...saved, lines: undefined } as never, 'x', '2027-01-05', []),
    ).toThrow();
    // 確定データのない明細は出力しない。
    await expect(
      paymentDocx({ ...saved, lines: undefined } as never, 'x', '2027-01-05', []),
    ).rejects.toThrow();
  });
});

describe('旧方式の明細（PDF用HTML）', () => {
  it('保存済みの金額・ポイントから、Wordと同じ内容を作る', () => {
    const html = paymentPrintHtml(
      {
        id: 'u_2026-09-01_2026-09-30',
        userId: 'u',
        periodStart: '2026-09-01',
        periodEnd: '2026-09-30',
        aiFee: 3000,
        travelCost: 1200,
        pointRate: 100,
        variableCap: 100000000,
        calculation: {
          points: 40,
          rawVariable: 4000,
          variable: 4000,
          workAmount: 4000,
          total: 8200,
        },
        changeReason: 'ポイントから自動計算',
      },
      '青木 海斗',
      '2026-10-05',
      [],
    ).replace(/<[^>]+>/g, '');
    for (const word of ['作業報酬（ポイント計算）', '¥8,200', '40 pt', '明細の保存時点の記録'])
      expect(html).toContain(word);
  });
});
