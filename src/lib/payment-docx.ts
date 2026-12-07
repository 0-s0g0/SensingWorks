import {
  AlignmentType,
  BorderStyle,
  Document,
  HeadingLevel,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import {
  savedPaymentResult,
  hasManualAmount,
  type PaymentStatement,
  validPaymentDate,
} from './payment';
import { type PointAward, yen } from './domain';
import { fixedPayRole, pointYen } from './rewards';
const border = { style: BorderStyle.SINGLE, size: 4, color: 'D9D9D9' };
const borders = {
  top: border,
  bottom: border,
  left: border,
  right: border,
  insideHorizontal: border,
  insideVertical: border,
};
function grid(rows: string[][], widths: number[], boldRows: number[] = [0], rightFrom = 1) {
  return new Table({
    width: { size: widths.reduce((a, b) => a + b, 0), type: WidthType.DXA },
    columnWidths: widths,
    borders,
    rows: rows.map(
      (row, i) =>
        new TableRow({
          children: row.map(
            (text, j) =>
              new TableCell({
                width: { size: widths[j], type: WidthType.DXA },
                margins: { top: 120, bottom: 120, left: 160, right: 160 },
                shading: i === 0 ? { fill: 'E8EEF3' } : undefined,
                children: [
                  new Paragraph({
                    alignment: j >= rightFrom ? AlignmentType.RIGHT : AlignmentType.LEFT,
                    children: [new TextRun({ text, bold: boldRows.includes(i) })],
                  }),
                ],
              }),
          ),
        }),
    ),
  });
}
const clip = (text: string, n = 60) => (text.length > n ? `${text.slice(0, n)}…` : text);
/** 報酬条件方式：保存済みの確定データ（固定委託料・確定ポイントの内訳・金額）だけを使います。 */
async function termsDocx(p: PaymentStatement, name: string, outputDate: string) {
  if (!p.calculation || !p.lines || p.fixedFee == null)
    throw Error('発行済みの明細のみWord出力できます。先に明細を保存してください。');
  const c = p.calculation;
  // LEADERは固定委託料のみ。ポイントは「-」で表示し、変動委託料・内訳は載せません。
  const fixedPay = fixedPayRole(p.roleAtSave) && !p.lines?.some((l) => l.kind === 'trial');
  const rows = [
    ['項目', '金額'],
    ['固定委託料', yen(p.fixedFee)],
    fixedPay
      ? ['ポイント', '-']
      : [
          `変動委託料（確定ポイント ${c.points.toLocaleString('ja-JP')} pt × ${pointYen}円）`,
          yen(c.variable),
        ],
    ['AI利用料（定額）', yen(p.aiFee)],
    ['交通費', yen(p.travelCost)],
    ['支払合計（消費税込）', yen(c.total)],
  ];
  const lines = [
    ['工程・条件', '版', 'ポイント', '計上月'],
    ...p.lines.map((l) => [
      l.kind === 'other'
        ? l.wbsCode
          ? `中工程 ${l.wbsCode} ${l.missionTitle}${l.reason ? `（${clip(l.reason)}）` : ''}`
          : `その他：${clip(l.reason ?? '')}`
        : l.kind === 'trial' || l.kind === 'submission'
          ? `${l.missionTitle}（${clip(l.reason ?? '')}）`
          : l.kind === 'correction'
            ? `訂正：${l.wbsCode} ${l.missionTitle}（${clip(l.reason ?? '')}）`
            : `${l.wbsCode} ${l.missionTitle}／達成条件：${clip(l.terms?.criteria ?? '')}／期限 ${l.terms?.deadline ?? ''}`,
      l.termVersion ? String(l.termVersion) : '—',
      `${l.points.toLocaleString('ja-JP')} pt`,
      l.countedMonth,
    ]),
  ];
  const document = new Document({
    styles: {
      default: {
        document: {
          run: { font: 'Yu Gothic', size: 22, color: '000000' },
          paragraph: { spacing: { after: 160 } },
        },
      },
    },
    sections: [
      {
        properties: {
          page: {
            size: { width: 11906, height: 16838 },
            margin: { top: 1134, bottom: 1134, left: 1134, right: 1134 },
          },
        },
        children: [
          new Paragraph({
            heading: HeadingLevel.TITLE,
            children: [
              new TextRun({ text: '電磁波PJ 支払明細書', color: '000000', size: 36, bold: true }),
            ],
          }),
          ...[
            `出力日：${outputDate}`,
            `氏名：${name}`,
            `支払い対象期間：${p.periodStart} ～ ${p.periodEnd}（第${p.revision ?? 1}版）`,
            '発注者：一般社団法人TSUNAGU',
          ].map((text) => new Paragraph(text)),
          grid(rows, [6000, 3638], [0, 5]),
          ...(fixedPay
            ? []
            : [
                new Paragraph({
                  text: '確定ポイントの内訳（発行時点の記録）',
                  spacing: { before: 320, after: 160 },
                }),
                lines.length > 1
                  ? grid(lines, [5000, 700, 1800, 2138], [0], 1)
                  : new Paragraph('この月に確定したポイントはありません。'),
              ]),
          new Paragraph({ text: '計算方法・注記', spacing: { before: 320, after: 160 } }),
          new Paragraph(
            `変動委託料＝確定ポイント × ${pointYen}円（1ポイント＝${pointYen}円、消費税込）。固定委託料は、継続参画・役割に応じた基本業務・進捗共有等の対価です。`,
          ),
          new Paragraph(
            '確定ポイントは、作業前に提示し本人が確認した報酬条件のうち、成果の提出後に承認されたものです。計上月は提出日（日本時間）の月です。',
          ),
          new Paragraph('支払いは月末締め・翌月15日払いです。'),
          new Paragraph(
            '本業務はPoC（概念実証）であり、期待した性能や技術的成功そのものを保証する契約ではありません。',
          ),
          ...(p.changeReason ? [new Paragraph(`発行・訂正の理由：${p.changeReason}`)] : []),
          new Paragraph(
            '金額・内訳は発行時点の記録であり、元の週報やWBSを編集しても変わりません。',
          ),
        ],
      },
    ],
  });
  return Packer.toBlob(document);
}
export async function paymentDocx(
  p: PaymentStatement,
  name: string,
  outputDate: string,
  awards: PointAward[],
) {
  if (!validPaymentDate(outputDate)) throw Error('出力日を確認してください。');
  if (p.method === 'terms') return termsDocx(p, name, outputDate);
  const c = savedPaymentResult(p, awards);
  const rows = [
    ['項目', '金額'],
    ['AI利用料（定額）', yen(p.aiFee)],
    ['交通費', yen(p.travelCost)],
    [hasManualAmount(p) ? '作業報酬（手動設定）' : '作業報酬（ポイント計算）', yen(c.workAmount)],
    ['支払合計', yen(c.total)],
  ];
  const document = new Document({
    styles: {
      default: {
        document: {
          run: { font: 'Yu Gothic', size: 22, color: '000000' },
          paragraph: { spacing: { after: 160 } },
        },
      },
    },
    sections: [
      {
        properties: {
          page: {
            size: { width: 11906, height: 16838 },
            margin: { top: 1134, bottom: 1134, left: 1134, right: 1134 },
          },
        },
        children: [
          new Paragraph({
            heading: HeadingLevel.TITLE,
            children: [
              new TextRun({ text: '電磁波PJ 支払明細書', color: '000000', size: 36, bold: true }),
            ],
          }),
          ...[
            `出力日：${outputDate}`,
            `氏名：${name}`,
            `支払い対象期間：${p.periodStart} ～ ${p.periodEnd}`,
          ].map((text) => new Paragraph(text)),
          new Table({
            width: { size: 9638, type: WidthType.DXA },
            columnWidths: [6000, 3638],
            borders: {
              top: border,
              bottom: border,
              left: border,
              right: border,
              insideHorizontal: border,
              insideVertical: border,
            },
            rows: rows.map(
              (row, i) =>
                new TableRow({
                  children: row.map(
                    (text, j) =>
                      new TableCell({
                        width: { size: j ? 3638 : 6000, type: WidthType.DXA },
                        margins: { top: 160, bottom: 160, left: 180, right: 180 },
                        shading: i === 0 ? { fill: 'E8EEF3' } : undefined,
                        children: [
                          new Paragraph({
                            alignment: j ? AlignmentType.RIGHT : AlignmentType.LEFT,
                            children: [new TextRun({ text, bold: i === 0 || i === 4 })],
                          }),
                        ],
                      }),
                  ),
                }),
            ),
          }),
          new Paragraph({ text: '作業報酬の計算・調整', spacing: { before: 320, after: 160 } }),
          new Paragraph(`対象期間のポイント：${c.points.toLocaleString('ja-JP')} pt`),
          new Paragraph(
            `計算額：${c.points.toLocaleString('ja-JP')} pt × ${yen(p.pointRate)} / pt ＝ ${yen(c.rawVariable)}`,
          ),
          new Paragraph(
            `上限額：${yen(p.variableCap)}　ポイント計算額（上限適用後）：${yen(c.variable)}`,
          ),
          new Paragraph(
            `採用する作業報酬：${yen(c.workAmount)}（${hasManualAmount(p) ? '手動設定' : 'ポイント計算'}）`,
          ),
          ...(p.changeReason ? [new Paragraph(`変更理由：${p.changeReason}`)] : []),
          new Paragraph(
            p.calculation
              ? 'ポイント・金額は明細の保存時点の記録です。'
              : '旧形式の明細のため、現在のポイントから計算しています。',
          ),
          new Paragraph(
            'ポイントは、週ごとの点数は週の開始日（月曜日）、その他加算は対象月、承認済みの中工程は承認日（日本時間）で集計します。',
          ),
        ],
      },
    ],
  });
  return Packer.toBlob(document);
}
