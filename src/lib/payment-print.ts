import { yen, type PointAward } from './domain';
import {
  hasManualAmount,
  savedPaymentResult,
  validPaymentDate,
  type PaymentStatement,
} from './payment';
import { fixedPayRole, pointYen } from './rewards';

const esc = (v: unknown) =>
  String(v ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );
const clip = (text: string, n = 60) => (text.length > n ? `${text.slice(0, n)}…` : text);
const table = (rows: string[][], right: number[] = [1], bold: number[] = [0]) =>
  `<table>${rows
    .map(
      (row, i) =>
        `<tr>${row
          .map(
            (cell, j) =>
              `<${i === 0 ? 'th' : 'td'} class="${right.includes(j) ? 'r' : ''}${bold.includes(i) ? ' b' : ''}">${esc(cell)}</${i === 0 ? 'th' : 'td'}>`,
          )
          .join('')}</tr>`,
    )
    .join('')}</table>`;
const lead = (p: PaymentStatement, name: string, outputDate: string, version = false) =>
  `<h1>電磁波PJ 支払明細書</h1><p>出力日：${esc(outputDate)}</p><p>氏名：${esc(name)}</p><p>支払い対象期間：${esc(p.periodStart)} ～ ${esc(p.periodEnd)}${version ? `（第${p.revision ?? 1}版）` : ''}</p>`;

function termsBody(p: PaymentStatement, name: string, outputDate: string) {
  if (!p.calculation || !p.lines || p.fixedFee == null)
    throw Error('発行済みの明細のみ出力できます。先に明細を保存してください。');
  const c = p.calculation;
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
  return [
    lead(p, name, outputDate, true),
    '<p>発注者：一般社団法人TSUNAGU</p>',
    table(rows, [1], [0, 5]),
    ...(fixedPay
      ? []
      : [
          '<h2>確定ポイントの内訳（発行時点の記録）</h2>',
          lines.length > 1
            ? table(lines, [2], [0])
            : '<p>この月に確定したポイントはありません。</p>',
        ]),
    '<h2>計算方法・注記</h2>',
    `<p>変動委託料＝確定ポイント × ${pointYen}円（1ポイント＝${pointYen}円、消費税込）。固定委託料は、継続参画・役割に応じた基本業務・進捗共有等の対価です。</p>`,
    '<p>確定ポイントは、作業前に提示し本人が確認した報酬条件のうち、成果の提出後に承認されたものです。計上月は提出日（日本時間）の月です。</p>',
    '<p>支払いは月末締め・翌月15日払いです。</p>',
    '<p>本業務はPoC（概念実証）であり、期待した性能や技術的成功そのものを保証する契約ではありません。</p>',
    ...(p.changeReason ? [`<p>発行・訂正の理由：${esc(p.changeReason)}</p>`] : []),
    '<p>金額・内訳は発行時点の記録であり、元の週報やWBSを編集しても変わりません。</p>',
  ].join('');
}

function legacyBody(p: PaymentStatement, name: string, outputDate: string, awards: PointAward[]) {
  const c = savedPaymentResult(p, awards);
  const rows = [
    ['項目', '金額'],
    ['AI利用料（定額）', yen(p.aiFee)],
    ['交通費', yen(p.travelCost)],
    [hasManualAmount(p) ? '作業報酬（手動設定）' : '作業報酬（ポイント計算）', yen(c.workAmount)],
    ['支払合計', yen(c.total)],
  ];
  return [
    lead(p, name, outputDate),
    table(rows, [1], [0, 4]),
    '<h2>作業報酬の計算・調整</h2>',
    `<p>対象期間のポイント：${c.points.toLocaleString('ja-JP')} pt</p>`,
    `<p>計算額：${c.points.toLocaleString('ja-JP')} pt × ${yen(p.pointRate)} / pt ＝ ${yen(c.rawVariable)}</p>`,
    `<p>上限額：${yen(p.variableCap)}　ポイント計算額（上限適用後）：${yen(c.variable)}</p>`,
    `<p>採用する作業報酬：${yen(c.workAmount)}（${hasManualAmount(p) ? '手動設定' : 'ポイント計算'}）</p>`,
    ...(p.changeReason ? [`<p>変更理由：${esc(p.changeReason)}</p>`] : []),
    `<p>${p.calculation ? 'ポイント・金額は明細の保存時点の記録です。' : '旧形式の明細のため、現在のポイントから計算しています。'}</p>`,
    '<p>ポイントは、週ごとの点数は週の開始日（月曜日）、その他加算は対象月、承認済みの中工程は承認日（日本時間）で集計します。</p>',
  ].join('');
}

/** Word出力と同じ内容の、印刷・PDF保存用のHTMLです。 */
export function paymentPrintHtml(
  p: PaymentStatement,
  name: string,
  outputDate: string,
  awards: PointAward[],
) {
  if (!validPaymentDate(outputDate)) throw Error('出力日を確認してください。');
  const body =
    p.method === 'terms' ? termsBody(p, name, outputDate) : legacyBody(p, name, outputDate, awards);
  return `<!doctype html><html lang="ja"><head><meta charset="utf-8"><title>支払明細_${esc(name)}_${esc(p.periodStart)}_${esc(p.periodEnd)}</title><style>
@page{size:A4;margin:18mm}
body{font-family:"Yu Gothic","Hiragino Sans","Noto Sans JP",sans-serif;color:#000;font-size:11pt;line-height:1.6}
h1{font-size:18pt;margin:0 0 12pt}h2{font-size:12pt;margin:18pt 0 6pt}p{margin:0 0 6pt}
table{width:100%;border-collapse:collapse;margin:10pt 0}th,td{border:1px solid #d9d9d9;padding:6pt 8pt;text-align:left;vertical-align:top}
th{background:#e8eef3}.r{text-align:right}.b{font-weight:700}
</style></head><body>${body}</body></html>`;
}

/** 印刷ダイアログを開きます（「PDFとして保存」を選ぶとPDFになります）。 */
export function printStatement(html: string) {
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
  document.body.appendChild(frame);
  const doc = frame.contentDocument!;
  doc.open();
  doc.write(html);
  doc.close();
  const clean = () => setTimeout(() => frame.remove(), 1000);
  frame.contentWindow!.addEventListener('afterprint', clean);
  setTimeout(() => {
    frame.contentWindow!.focus();
    frame.contentWindow!.print();
    setTimeout(clean, 60000);
  }, 100);
}
