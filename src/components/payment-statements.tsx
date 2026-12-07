'use client';
import { AccordionCard } from './ui/accordion-card';
import { approvedTravelTotal } from '@/lib/travel';
import { useState } from 'react';
import { addDays, endOfMonth, startOfMonth } from 'date-fns';
import { useStore } from '@/lib/store';
import { isParticipant, missionsOf, yen, type PointAward } from '@/lib/domain';
import {
  awardDate,
  defaultPointRate,
  extraAwardId,
  noCap,
  weekMaxPoints,
  weeklyAwardId,
  weeksIn,
} from '@/lib/points';
import { weeklyEnd, weeklyFields, weeklyStart, weeklyStatus } from '@/lib/weekly';
import {
  calculatePayment,
  calculateTermsPayment,
  defaultAmountMode,
  hasManualAmount,
  validPaymentDate,
  type PaymentStatement,
} from '@/lib/payment';
import {
  fixedPayRole,
  linePoints,
  otherLine,
  pointYen,
  statementLines,
  trialLines,
  termsStartDate,
  type StatementLine,
} from '@/lib/rewards';
import { suggestedFixedFee } from '@/lib/settlement';
import { format, jstDate } from '@/lib/time';
import { Button } from './ui/button';
import { Field, Notice } from './ui/primitives';
export function PaymentStatements({ month, personId }: { month?: string; personId?: string }) {
  const { state } = useStore();
  const people = state.users.filter(isParticipant);
  const [selected, setSelected] = useState('');
  const userId = personId || selected || people[0]?.id || '';
  return (
    <AccordionCard title="電磁波PJ・個人別支払明細">
      <p>個人・期間ごとに費用を保存し、Word形式で出力できます。</p>
      {!personId && (
        <Field label="明細の対象者">
          <select value={userId} onChange={(e) => setSelected(e.target.value)}>
            {people.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
                {u.active ? '' : '（無効）'}
              </option>
            ))}
          </select>
        </Field>
      )}
      {userId ? (
        <PaymentEditor key={userId + month} userId={userId} month={month} />
      ) : (
        <p>対象者がいません。</p>
      )}
    </AccordionCard>
  );
}
function PaymentEditor({ userId, month }: { userId: string; month?: string }) {
  const { state, act, busy } = useStore();
  const [start, setStart] = useState(
    format(startOfMonth(jstDate(month ? `${month}-01` : undefined)), 'yyyy-MM-dd'),
  );
  const [end, setEnd] = useState(
    format(endOfMonth(jstDate(month ? `${month}-01` : undefined)), 'yyyy-MM-dd'),
  );
  const id = `${userId}_${start}_${end}`;
  const saved = state.paymentStatements.find((p) => p.id === id);
  const validDates = validPaymentDate(start) && validPaymentDate(end);
  const termsPeriod = validDates && start >= termsStartDate;
  const straddle = validDates && start < termsStartDate && end >= termsStartDate;
  const fullMonth =
    validDates && start.endsWith('-01') && end === format(endOfMonth(jstDate(start)), 'yyyy-MM-dd');
  return (
    <>
      <div className="form-grid">
        <Field label="対象期間の開始日">
          <input required type="date" value={start} onChange={(e) => setStart(e.target.value)} />
        </Field>
        <Field label="対象期間の終了日">
          <input required type="date" value={end} onChange={(e) => setEnd(e.target.value)} />
        </Field>
      </div>
      {straddle && (
        <Notice
          text={`${termsStartDate}をまたぐ期間の明細は作成できません。月ごとに分けてください。`}
        />
      )}
      {termsPeriod && !fullMonth && (
        <Notice text="報酬条件方式の明細は、1か月分（月初〜月末）で作成してください。" />
      )}
      {termsPeriod && fullMonth && (
        <TermsPaymentForm
          key={JSON.stringify(saved) + id}
          userId={userId}
          start={start}
          end={end}
        />
      )}
      {!termsPeriod && !straddle && (
        <PaymentForm
          key={JSON.stringify(saved) + id + state.users.find((u) => u.id === userId)!.role}
          initial={
            saved ?? {
              id,
              userId,
              periodStart: start,
              periodEnd: end,
              aiFee: state.aiFeeSettings.find((s) => s.id === userId)?.monthlyFee ?? 0,
              travelCost: approvedTravelTotal(state.travelClaims, userId, start, end),
              pointRate: defaultPointRate,
              variableCap: noCap,
              amountMode: defaultAmountMode(state.users.find((u) => u.id === userId)!.role),
              manualAmount: null,
              changeReason: '',
            }
          }
          busy={busy}
          save={async (item) => {
            await act({ type: 'payment', payload: { item } });
          }}
        />
      )}
      <Field label="保存済みの対象期間">
        <select
          value={saved ? id : ''}
          onChange={(e) => {
            const p = state.paymentStatements.find((p) => p.id === e.target.value);
            if (p) {
              setStart(p.periodStart);
              setEnd(p.periodEnd);
            }
          }}
        >
          <option value="">期間を選択</option>
          {state.paymentStatements
            .filter((p) => p.userId === userId)
            .sort((a, b) => b.periodStart.localeCompare(a.periodStart))
            .map((p) => (
              <option key={p.id} value={p.id}>
                {p.periodStart} ～ {p.periodEnd}
              </option>
            ))}
        </select>
      </Field>
      <PaymentHistory statementId={id} />
    </>
  );
}
function PaymentForm({
  initial,
  busy,
  save,
}: {
  initial: PaymentStatement;
  busy: boolean;
  save: (p: PaymentStatement) => Promise<void>;
}) {
  const { state } = useStore();
  const isLeader = state.users.find((u) => u.id === initial.userId)?.role === 'LEADER';
  const [item, setItem] = useState<PaymentStatement>(() =>
    isLeader
      ? { ...initial, amountMode: 'manual', changeReason: initial.changeReason || 'LEADER定額報酬' }
      : initial,
  );
  const [outputDate, setOutputDate] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [message, setMessage] = useState('');
  const [working, setWorking] = useState(false);
  let result: ReturnType<typeof calculatePayment> | undefined;
  let error = '';
  try {
    if (isLeader && !hasManualAmount(item)) throw Error('LEADERの定額作業報酬を入力してください。');
    result = calculatePayment(item, state.pointAwards);
  } catch (e) {
    error = (e as Error).message;
  }
  async function submit(download: boolean, asPdf = false) {
    setWorking(true);
    setMessage('');
    try {
      const name = state.users.find((u) => u.id === item.userId)!.name;
      // Generate before saving so invalid output dates or generation failures do not save a partial operation.
      const blob = download
        ? await (
            await import('@/lib/payment-docx')
          ).paymentDocx(
            { ...item, calculation: calculatePayment(item, state.pointAwards) },
            name,
            outputDate,
            state.pointAwards,
          )
        : null;
      // PDFは、保存前に内容を生成して検証し、保存後に印刷ダイアログを開きます。
      const printHtml = asPdf
        ? (await import('@/lib/payment-print')).paymentPrintHtml(
            { ...item, calculation: calculatePayment(item, state.pointAwards) },
            name,
            outputDate,
            state.pointAwards,
          )
        : null;
      await save(item);
      if (printHtml) (await import('@/lib/payment-print')).printStatement(printHtml);
      if (blob) {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `支払明細_${name.replace(/[\\/:*?"<>|]/g, '_')}_${item.periodStart}_${item.periodEnd}.docx`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
      setMessage(
        asPdf
          ? '保存しました。印刷画面で「PDFとして保存」を選んでください。'
          : download
            ? '保存してWordを出力しました。'
            : '明細を保存しました。',
      );
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setWorking(false);
    }
  }
  return (
    <>
      {(item.amountMode ?? 'points') === 'points' && (
        <WeeklyScoring userId={item.userId} start={item.periodStart} end={item.periodEnd} />
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const kind = (e.nativeEvent as SubmitEvent).submitter?.getAttribute('value');
          void submit(kind === 'word', kind === 'pdf');
        }}
      >
        <fieldset className="payment-mode">
          <legend>今月の作業報酬</legend>
          <label>
            <input
              type="radio"
              name="amount-mode"
              disabled={isLeader}
              checked={(item.amountMode ?? 'points') === 'points'}
              onChange={() =>
                setItem({ ...item, amountMode: 'points', manualAmount: null, changeReason: '' })
              }
            />
            ポイントから自動計算
          </label>
          <label>
            <input
              type="radio"
              name="amount-mode"
              checked={item.amountMode === 'manual'}
              onChange={() =>
                setItem({ ...item, amountMode: 'manual', manualAmount: null, changeReason: '' })
              }
            />
            {isLeader ? '定額で支払い（ポイント数に関係なし）' : '手動で金額を設定'}
          </label>
        </fieldset>
        {item.amountMode === 'manual' && (
          <Field label={isLeader ? '定額作業報酬（円）' : '手動設定する作業報酬（円）'}>
            <input
              type="number"
              min={0}
              max={100000000}
              step={1}
              value={
                item.manualAmount == null || Number.isNaN(item.manualAmount)
                  ? ''
                  : item.manualAmount
              }
              required={isLeader}
              placeholder={isLeader ? '定額を入力（0円も可）' : '未入力ならポイントから計算'}
              onChange={(e) =>
                setItem({
                  ...item,
                  manualAmount: e.target.value === '' ? null : e.target.valueAsNumber,
                })
              }
            />
          </Field>
        )}
        <Field label="変更理由">
          <textarea
            aria-label="変更理由"
            maxLength={1000}
            required={hasManualAmount(item)}
            value={item.changeReason ?? ''}
            placeholder="例：今月のリーダー業務を含めて調整"
            onChange={(e) => setItem({ ...item, changeReason: e.target.value })}
          />
        </Field>
        <p>
          AI利用料と交通費は、作業報酬に別途加算します。
          {isLeader
            ? 'LEADERは定額の入力が必要です。0円も指定できます。'
            : '手動金額が未入力の場合はポイント計算額を採用します。0円の指定もできます。'}
        </p>
        <div className="form-grid">
          <Field label="出力日">
            <input
              required
              type="date"
              value={outputDate}
              onChange={(e) => setOutputDate(e.target.value)}
            />
          </Field>
          {(
            [
              ['aiFee', 'AI利用料（定額・円）'],
              ['travelCost', '交通費（円）'],
              ['pointRate', 'ポイント単価（円 / pt）'],
              ['variableCap', '変動費の上限（円・上限なしは100,000,000）'],
            ] as const
          ).map(([key, label]) => (
            <Field key={key} label={label}>
              <input
                type="number"
                required
                min={0}
                max={100000000}
                step={1}
                value={Number.isNaN(item[key]) ? '' : item[key]}
                onChange={(e) => setItem({ ...item, [key]: e.target.valueAsNumber })}
              />
            </Field>
          ))}
        </div>
        <p>
          現在の月額AI利用料：
          {yen(state.aiFeeSettings.find((s) => s.id === item.userId)?.monthlyFee ?? 0)}
          （本人への支払いに加算）
        </p>
        <Button
          type="button"
          variant="outline"
          disabled={busy || working}
          onClick={() =>
            setItem({
              ...item,
              aiFee: state.aiFeeSettings.find((s) => s.id === item.userId)?.monthlyFee ?? 0,
            })
          }
        >
          月額AI利用料を明細に反映
        </Button>
        <p>
          対象期間の承認済み交通費：
          {yen(
            approvedTravelTotal(state.travelClaims, item.userId, item.periodStart, item.periodEnd),
          )}
          （承認済みのみ）
        </p>
        <Button
          type="button"
          variant="outline"
          disabled={busy || working}
          onClick={() =>
            setItem({
              ...item,
              travelCost: approvedTravelTotal(
                state.travelClaims,
                item.userId,
                item.periodStart,
                item.periodEnd,
              ),
            })
          }
        >
          承認済み交通費を明細に反映
        </Button>
        <p>
          反映ボタンで交通費欄を置き換えます。交通費の承認後は再度反映し、明細を保存してください。
        </p>
        <p>
          作業報酬（ポイント計算）＝ 対象期間のポイント × 単価（上限まで）。ポイントは、週ごとの点数
          （100点満点）とその他加算、以前の中工程の承認ポイントの合計です。
        </p>
        {result && (
          <div aria-label="支払明細プレビュー">
            <p>
              {breakdown(state.pointAwards, item)}＝ {result.points} pt
            </p>
            <p>
              ポイント計算額：{yen(result.rawVariable)}（{result.points} pt × {yen(item.pointRate)}
              ）→ 上限適用後 {yen(result.variable)}
            </p>
            <p>
              採用する作業報酬：{yen(result.workAmount)}（
              {hasManualAmount(item) ? '手動設定' : 'ポイント計算'}）
            </p>
            {initial.calculation && initial.calculation.points !== result.points && (
              <p>
                保存時点は{initial.calculation.points} ptです。再保存すると現在の{result.points} pt
                で明細を更新します。
              </p>
            )}
            <p>
              <strong>支払合計：{yen(result.total)}</strong>
            </p>
          </div>
        )}
        <Notice text={error || message} />
        <div className="form-actions">
          <Button type="submit" value="save" disabled={busy || working || !!error}>
            明細を保存
          </Button>
          <Button
            type="submit"
            value="word"
            variant="outline"
            disabled={busy || working || !!error}
          >
            保存してWord出力
          </Button>
          <Button type="submit" value="pdf" variant="outline" disabled={busy || working || !!error}>
            保存してPDF出力
          </Button>
        </div>
      </form>
    </>
  );
}
function breakdown(awards: PointAward[], item: PaymentStatement) {
  const mine = awards.filter(
    (a) =>
      a.userId === item.userId &&
      awardDate(a) >= item.periodStart &&
      awardDate(a) <= item.periodEnd,
  );
  const sum = (pick: (a: PointAward) => boolean) =>
    mine.filter(pick).reduce((total, a) => total + a.points, 0);
  const weeks = mine.filter((a) => a.source === 'weekly').length;
  const parts = [
    `週ごとの点数 ${sum((a) => a.source === 'weekly')} pt（${weeks}週）`,
    `その他加算 ${sum((a) => a.source === 'extra')} pt`,
  ];
  const legacy = sum((a) => !a.source);
  if (legacy) parts.push(`中工程の承認ポイント ${legacy} pt`);
  return parts.join(' ＋ ') + ' ';
}
/** 明細を作るときに、各週の週報を見ながら100点満点で採点し、その他加算を付けます。 */
function WeeklyScoring({ userId, start, end }: { userId: string; start: string; end: string }) {
  const { state } = useStore();
  const weeks = weeksIn(start, end).filter((w) => w >= weeklyStart && w <= weeklyEnd);
  const extraMonth = start.endsWith('-01') ? start.slice(0, 7) : null;
  const name = state.users.find((u) => u.id === userId)?.name ?? '';
  return (
    <section className="detail-section" aria-label="週ごとの採点">
      <h3>
        {name}の週ごとの採点（{weekMaxPoints}点満点）
      </h3>
      <p className="help-text">
        対象期間に月曜日がある週です。週報を見ながら点数を付けて保存すると、下の明細に反映されます。
      </p>
      {weeks.length ? (
        weeks.map((week) => {
          const award = state.pointAwards.find((a) => a.id === weeklyAwardId(userId, week));
          return (
            <ScoreRow
              key={`${week}-${award?.points}-${award?.note}`}
              userId={userId}
              week={week}
              initialPoints={award?.points ?? null}
              initialNote={award?.note ?? ''}
            />
          );
        })
      ) : (
        <p>この期間に採点する週はありません。</p>
      )}
      {extraMonth ? (
        <ExtraRow
          key={`${extraMonth}-${state.pointAwards.find((a) => a.id === extraAwardId(userId, extraMonth))?.points}`}
          userId={userId}
          month={extraMonth}
        />
      ) : (
        <p className="help-text">その他加算は、月初から始まる期間のときに入力できます。</p>
      )}
    </section>
  );
}
function ScoreRow({
  userId,
  week,
  initialPoints,
  initialNote,
}: {
  userId: string;
  week: string;
  initialPoints: number | null;
  initialNote: string;
}) {
  const { state, act, busy } = useStore();
  const report = state.weeklyReports.find((r) => r.userId === userId && r.weekStart === week);
  const status = weeklyStatus(week, report);
  const [points, setPoints] = useState<number>(initialPoints ?? 0);
  const [note, setNote] = useState(initialNote);
  const [message, setMessage] = useState('');
  const save = async () => {
    setMessage('');
    try {
      await act({ type: 'weeklyAward', payload: { userId, weekStart: week, points, note } });
      setMessage('保存しました。');
    } catch (e) {
      setMessage((e as Error).message);
    }
  };
  return (
    <div className="detail-section" data-testid={`score-${week}`}>
      <strong>
        {week} 〜 {format(addDays(jstDate(week), 6), 'yyyy-MM-dd')}
      </strong>
      <span className="muted"> · 週報：{status.label}</span>
      {initialPoints !== null && <span className="muted"> · 採点済み {initialPoints} pt</span>}
      <details>
        <summary>週報を見る</summary>
        {report ? (
          weeklyFields.map(([key, label]) => (
            <div className="report-read" key={key}>
              <h4>{label}</h4>
              <p className="prewrap">{report[key] || '—'}</p>
            </div>
          ))
        ) : (
          <p>この週の週報はありません。</p>
        )}
      </details>
      <div className="form-grid">
        <Field label={`${week}の週の点数（0〜${weekMaxPoints}）`}>
          <input
            aria-label={`${week}の週の点数`}
            type="number"
            min={0}
            max={weekMaxPoints}
            step={1}
            value={Number.isNaN(points) ? '' : points}
            onChange={(e) => setPoints(e.target.valueAsNumber)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void save();
              }
            }}
          />
        </Field>
        <Field label="成果物・判断の理由">
          <input
            aria-label={`${week}の週の理由`}
            maxLength={2000}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void save();
              }
            }}
          />
        </Field>
      </div>
      <Button type="button" size="sm" variant="outline" disabled={busy} onClick={save}>
        この週の点数を保存
      </Button>
      <Notice text={message} />
    </div>
  );
}
function ExtraRow({ userId, month }: { userId: string; month: string }) {
  const { state, act, busy } = useStore();
  const saved = state.pointAwards.find((a) => a.id === extraAwardId(userId, month));
  const [points, setPoints] = useState<number>(saved?.points ?? 0);
  const [note, setNote] = useState(saved?.note ?? '');
  const [message, setMessage] = useState('');
  const save = async () => {
    setMessage('');
    try {
      await act({ type: 'extraAward', payload: { userId, month, points, note } });
      setMessage('保存しました。');
    } catch (e) {
      setMessage((e as Error).message);
    }
  };
  return (
    <div className="detail-section" data-testid="score-extra">
      <strong>{month}のその他加算</strong>
      <span className="muted"> · 週報以外の分を、自由な点数で加算します</span>
      <div className="form-grid">
        <Field label="その他加算の点数（pt）">
          <input
            aria-label="その他加算の点数"
            type="number"
            min={0}
            max={1000000}
            step={1}
            value={Number.isNaN(points) ? '' : points}
            onChange={(e) => setPoints(e.target.valueAsNumber)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void save();
              }
            }}
          />
        </Field>
        <Field label="加算の内容・理由">
          <input
            aria-label="その他加算の理由"
            maxLength={2000}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void save();
              }
            }}
          />
        </Field>
      </div>
      <Button type="button" size="sm" variant="outline" disabled={busy} onClick={save}>
        その他加算を保存
      </Button>
      <Notice text={message} />
    </div>
  );
}

function PaymentHistory({ statementId }: { statementId: string }) {
  const { state } = useStore();
  const entries = state.paymentRevisions
    .filter((r) => r.statementId === statementId)
    .sort((a, b) => (b.after.revision ?? 0) - (a.after.revision ?? 0));
  return (
    <section className="payment-history">
      <h3>変更履歴</h3>
      {!entries.length && <p>記録された変更履歴はありません。次回保存時から記録します。</p>}
      {entries.map((entry) => (
        <details key={entry.id}>
          <summary>
            第{entry.after.revision}版 ·{' '}
            {entry.after.updatedAt
              ? format(entry.after.updatedAt, 'yyyy/MM/dd HH:mm:ss')
              : '日時不明'}{' '}
            · {yen(entry.after.calculation?.total ?? 0)}
          </summary>
          <p>
            変更者：
            {state.users.find((u) => u.id === entry.after.updatedBy)?.name ??
              entry.after.updatedBy}{' '}
            / 保存時のロール：{entry.after.roleAtSave}
          </p>
          <p>理由：{entry.after.changeReason}</p>
          <p>
            金額決定方法：
            {entry.after.amountMode === 'manual' && entry.after.manualAmount != null
              ? '手動設定'
              : 'ポイント計算'}{' '}
            / 手動設定額：
            {entry.after.manualAmount != null ? yen(entry.after.manualAmount) : '未設定'}
          </p>
          {entry.after.method === 'terms' ? (
            <p>
              報酬条件方式：固定委託料 {yen(entry.after.fixedFee ?? 0)} ＋ 確定ポイント{' '}
              {entry.after.calculation?.points} pt × {yen(pointYen)} ＝{' '}
              {yen(entry.after.calculation?.variable ?? 0)}（内訳 {entry.after.lines?.length ?? 0}
              行）
            </p>
          ) : (
            <p>
              保存時点：{entry.after.calculation?.points} pt × {yen(entry.after.pointRate)}
              、ポイント計算額 {yen(entry.after.calculation?.rawVariable ?? 0)} → 上限適用後{' '}
              {yen(entry.after.calculation?.variable ?? 0)}
            </p>
          )}
          <p>
            作業報酬：{yen(entry.after.calculation?.workAmount ?? 0)} ＋ AI利用料{' '}
            {yen(entry.after.aiFee)} ＋ 交通費 {yen(entry.after.travelCost)} ＝ 支払合計{' '}
            {yen(entry.after.calculation?.total ?? 0)}
          </p>
          {entry.before ? (
            <div>
              <h4>変更前の明細</h4>
              <p>
                AI利用料 {yen(entry.before.aiFee)} / 交通費 {yen(entry.before.travelCost)} / 単価{' '}
                {yen(entry.before.pointRate)} / 上限 {yen(entry.before.variableCap)}
              </p>
              {entry.before.calculation ? (
                <p>
                  ポイント計算額 {yen(entry.before.calculation.rawVariable)} / 作業報酬{' '}
                  {yen(entry.before.calculation.workAmount)} / 支払合計{' '}
                  {yen(entry.before.calculation.total)}
                </p>
              ) : (
                <p>旧形式の明細のため、保存時点のポイント・支払合計の記録はありません。</p>
              )}
              <p>変更理由：{entry.before.changeReason || '記録なし'}</p>
            </div>
          ) : (
            <p>新規作成</p>
          )}
        </details>
      ))}
    </section>
  );
}

const sameLines = (a: StatementLine[], b: StatementLine[]) =>
  a.length === b.length &&
  a.every((l, i) => l.refId === b[i].refId && l.points === b[i].points && l.reason === b[i].reason);

function LinesTable({ lines }: { lines: StatementLine[] }) {
  if (!lines.length) return <p>この月に確定したポイントはありません。</p>;
  return (
    <div className="table-wrap">
      <table className="reward-line-table" aria-label="確定ポイントの内訳">
        <thead>
          <tr>
            <th>工程</th>
            <th>版</th>
            <th>ポイント</th>
            <th>計上月</th>
            <th>対象条件・理由</th>
          </tr>
        </thead>
        <tbody>
          {lines.map((l) => (
            <tr key={l.refId}>
              <td>
                {l.kind === 'correction' ? '訂正：' : ''}
                {l.kind === 'other' && l.wbsCode ? '中工程 ' : ''}
                {l.wbsCode} {l.missionTitle}
              </td>
              <td>{l.termVersion || '—'}</td>
              <td>{l.points} pt</td>
              <td>{l.countedMonth}</td>
              <td className="prewrap">
                {l.kind === 'correction' ||
                l.kind === 'other' ||
                l.kind === 'trial' ||
                l.kind === 'submission'
                  ? l.reason
                  : `${l.terms?.criteria ?? ''}（期限 ${l.terms?.deadline ?? ''}）`}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** 報酬条件方式の明細：固定委託料＋（確定ポイント×単価）＋AI利用料＋交通費。発行後は内訳を写しとして保存します。 */
function TermsPaymentForm({ userId, start, end }: { userId: string; start: string; end: string }) {
  const { state, act, busy } = useStore();
  const month = start.slice(0, 7);
  const id = `${userId}_${start}_${end}`;
  const saved = state.paymentStatements.find((p) => p.id === id);
  const person = state.users.find((u) => u.id === userId)!;
  const approvedTravel = approvedTravelTotal(state.travelClaims, userId, start, end);
  // LEADERは固定委託料のみ。ポイントは数えず、「-」で表示します。
  const fixedRole = fixedPayRole(person.role);
  const live = fixedRole ? trialLines(state, userId, month) : statementLines(state, userId, month);
  const fixedPay = fixedRole && live.length === 0 && !saved?.lines?.some((l) => l.kind === 'trial');
  const [reissue, setReissue] = useState(!saved);
  const [item, setItem] = useState<PaymentStatement>(
    () =>
      saved ?? {
        id,
        userId,
        periodStart: start,
        periodEnd: end,
        aiFee: state.aiFeeSettings.find((s) => s.id === userId)?.monthlyFee ?? 0,
        travelCost: approvedTravel,
        pointRate: pointYen,
        variableCap: noCap,
        amountMode: 'points',
        manualAmount: null,
        fixedFee: suggestedFixedFee(state, userId),
        changeReason: '',
      },
  );
  const [reason, setReason] = useState('');
  // 「その他」（任意）：確定ポイントとは別に、明細を発行するときに加えるポイントです。
  const savedOther = saved?.lines?.find((l) => l.kind === 'other');
  const [otherPoints, setOtherPoints] = useState(savedOther ? String(savedOther.points) : '');
  const [otherNote, setOtherNote] = useState(savedOther?.reason ?? '');
  const [otherMissionId, setOtherMissionId] = useState(savedOther?.missionId ?? '');
  const otherMission = (() => {
    const m = state.wbsItems.find((x) => x.id === otherMissionId && x.level === 2);
    return m ? { id: m.id, title: m.title, wbsCode: m.wbsCode } : null;
  })();
  const [outputDate, setOutputDate] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [message, setMessage] = useState('');
  const [working, setWorking] = useState(false);
  let other: StatementLine | null = null;
  let otherError = '';
  try {
    other = otherLine(
      id,
      month,
      otherPoints === '' ? 0 : Number(otherPoints),
      otherNote,
      otherMission,
    );
  } catch (e) {
    otherError = (e as Error).message;
  }
  const lines = [...live, ...(other ? [other] : [])];
  const preview = { ...item, method: 'terms' as const, lines, changeReason: reason };
  let result: ReturnType<typeof calculateTermsPayment> | undefined;
  let error = '';
  try {
    result = calculateTermsPayment(preview);
  } catch (e) {
    error = (e as Error).message;
  }
  const stale =
    !!saved &&
    !sameLines(
      (saved.lines ?? []).filter((l) => l.kind !== 'other'),
      live,
    );
  const word = async (statement: PaymentStatement) => {
    const blob = await (
      await import('@/lib/payment-docx')
    ).paymentDocx(statement, person.name, outputDate, state.pointAwards);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `支払明細_${person.name.replace(/[\\/:*?"<>|]/g, '_')}_${start}_${end}.docx`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const pdf = async (statement: PaymentStatement) => {
    const { paymentPrintHtml, printStatement } = await import('@/lib/payment-print');
    printStatement(paymentPrintHtml(statement, person.name, outputDate, state.pointAwards));
  };
  const submit = async (download: boolean) => {
    setWorking(true);
    setMessage('');
    try {
      if (saved && !reason.trim()) throw Error('発行済みの明細を訂正する理由を入力してください。');
      await act({
        type: 'payment',
        payload: {
          item: {
            id,
            userId,
            periodStart: start,
            periodEnd: end,
            aiFee: item.aiFee,
            travelCost: item.travelCost,
            pointRate: pointYen,
            variableCap: noCap,
            fixedFee: item.fixedFee,
            otherPoints: otherPoints === '' ? 0 : Number(otherPoints),
            otherNote,
            otherMissionId,
            changeReason: reason,
          },
        },
      });
      setMessage(saved ? '訂正して再発行しました。' : '明細を発行しました。');
      if (download) setMessage('発行しました。下の「Word出力」から出力できます。');
      setReissue(false);
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setWorking(false);
    }
  };
  return (
    <>
      {saved?.calculation && (
        <section className="detail-section" aria-label="発行済みの明細">
          <h3>発行済みの明細（第{saved.revision ?? 1}版・発行時点の記録）</h3>
          <p>
            固定委託料 {yen(saved.fixedFee ?? 0)}
            {fixedPay
              ? '（ポイント：-）'
              : ` ＋ 変動委託料 ${yen(saved.calculation.variable)}（${saved.calculation.points} pt × ${yen(pointYen)}）`}{' '}
            ＋ AI利用料 {yen(saved.aiFee)} ＋ 交通費 {yen(saved.travelCost)}
          </p>
          <p>
            <strong>支払合計：{yen(saved.calculation.total)}</strong>
          </p>
          {!fixedPay && <LinesTable lines={saved.lines ?? []} />}
          <p className="help-text">
            金額・内訳・対象条件は発行時点の記録です。元の週報や工程を編集しても変わりません。変更が必要なときは、理由を記録して訂正（再発行）します。
          </p>
          {stale && (
            <Notice text="発行後にポイントの確定・訂正がありました。訂正して再発行すると反映されます。" />
          )}
          {saved.travelCost !== approvedTravel && (
            <Notice
              text={`承認済み交通費は現在${yen(approvedTravel)}です。発行済み明細の${yen(saved.travelCost)}との差額を反映するには、訂正して再発行してください。`}
            />
          )}
          <div className="form-grid">
            <Field label="出力日">
              <input
                type="date"
                required
                value={outputDate}
                onChange={(e) => setOutputDate(e.target.value)}
              />
            </Field>
          </div>
          <Button
            variant="outline"
            disabled={busy || working}
            onClick={() => word(saved).catch((e) => setMessage(e.message))}
          >
            Word出力
          </Button>
          <Button
            variant="outline"
            disabled={busy || working}
            onClick={() => pdf(saved).catch((e) => setMessage(e.message))}
          >
            PDF出力
          </Button>
          <Button
            variant="outline"
            disabled={busy || working}
            onClick={() => {
              if (!reissue) setItem((current) => ({ ...current, travelCost: approvedTravel }));
              setReissue(!reissue);
            }}
          >
            {reissue ? '訂正をやめる' : '訂正して再発行'}
          </Button>
          <PaymentStateControl statement={saved} />
        </section>
      )}
      {(!saved || reissue) && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submit((e.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'word');
          }}
        >
          <h3>{saved ? '訂正して再発行' : `${person.name}の明細を発行`}</h3>
          <p className="help-text">
            {month}は報酬条件方式です。確定したポイント（提出日の月に計上）に1ポイント＝{pointYen}
            円（税込）を掛けた変動委託料を、固定委託料・AI利用料・交通費に加えて支払います。週ごとの採点・その他加算は使用しません。
          </p>
          <div className="form-grid">
            {(
              [
                ['fixedFee', '固定委託料（円）'],
                ['aiFee', 'AI利用料（定額・円）'],
                ['travelCost', '交通費（円）'],
              ] as const
            ).map(([key, label]) => (
              <Field key={key} label={label}>
                <input
                  type="number"
                  required
                  min={0}
                  max={100000000}
                  step={1}
                  value={Number.isNaN(item[key] ?? 0) ? '' : (item[key] ?? 0)}
                  onChange={(e) => setItem({ ...item, [key]: e.target.valueAsNumber })}
                />
              </Field>
            ))}
          </div>
          <Button
            type="button"
            variant="outline"
            disabled={busy || working}
            onClick={() =>
              setItem({
                ...item,
                aiFee: state.aiFeeSettings.find((s) => s.id === userId)?.monthlyFee ?? 0,
                travelCost: approvedTravel,
              })
            }
          >
            月額AI利用料・承認済み交通費を反映
          </Button>
          {fixedPay && (
            <p className="help-text">
              {person.name}
              はLEADERのため、固定委託料のみの支払いです。明細のポイントは「-」で表示します。
            </p>
          )}
          {!fixedPay && <h4>このポイント：{linePoints(live)} pt（確定した報酬・訂正の合計）</h4>}
          {!fixedPay && <LinesTable lines={live} />}
          {!fixedRole && (
            <>
              <div className="form-grid">
                <Field label="対象の中工程（任意）">
                  <select
                    value={otherMissionId}
                    onChange={(e) => setOtherMissionId(e.target.value)}
                  >
                    <option value="">指定しない（その他）</option>
                    {missionsOf(state)
                      .sort((a, b) => a.order - b.order)
                      .map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.wbsCode} {m.title}
                        </option>
                      ))}
                  </select>
                </Field>
                <Field label="加えるポイント（任意）">
                  <input
                    type="number"
                    min={0}
                    max={1000000}
                    step={1}
                    value={otherPoints}
                    onChange={(e) => setOtherPoints(e.target.value)}
                  />
                </Field>
                <Field label="内容（中工程を選ばないときは必須）">
                  <input
                    value={otherNote}
                    maxLength={2000}
                    onChange={(e) => setOtherNote(e.target.value)}
                  />
                </Field>
              </div>
              <p className="help-text">
                確定した報酬とは別に、この明細に加える任意のポイントです。中工程を選ぶと、内訳に「中工程
                02.2
                …」として残ります（選ばないときは「その他」）。変更するときは訂正（再発行）になります。
              </p>
            </>
          )}
          {result && (
            <div aria-label="支払明細プレビュー">
              <p>
                ポイント：
                {fixedPay
                  ? '-'
                  : `合計 ${result.points} pt（確定 ${linePoints(live)} pt${other ? ` ＋ ${other.wbsCode ? `中工程 ${other.wbsCode}` : 'その他'} ${other.points} pt` : ''}）`}
              </p>
              <p>
                固定委託料 {yen(item.fixedFee ?? 0)}
                {fixedPay
                  ? ''
                  : ` ＋ 変動委託料 ${yen(result.variable)}（${result.points} pt × ${yen(pointYen)}）`}{' '}
                ＋ AI利用料 {yen(item.aiFee)} ＋ 交通費 {yen(item.travelCost)}
              </p>
              <p>
                <strong>支払合計：{yen(result.total)}</strong>
              </p>
            </div>
          )}
          <Field label={saved ? '訂正の理由（必須）' : '備考（任意）'}>
            <textarea
              aria-label="変更理由"
              maxLength={1000}
              required={!!saved}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </Field>
          <Notice text={error || otherError || message} />
          <div className="form-actions">
            <Button
              type="submit"
              value="save"
              disabled={busy || working || !!error || !!otherError}
            >
              {saved ? '訂正して再発行' : '明細を発行'}
            </Button>
          </div>
        </form>
      )}
      {saved && !reissue && <Notice text={message} />}
    </>
  );
}

/** 明細ごとの支払い状態。変更するたびに、誰がいつ・理由を履歴に残します。 */
function PaymentStateControl({ statement }: { statement: PaymentStatement }) {
  const { state, act, busy, user } = useStore();
  const current = state.paymentStates.find((x) => x.id === statement.id);
  const paid = current?.status === 'PAID';
  const [memo, setMemo] = useState('');
  const [reason, setReason] = useState('');
  const [message, setMessage] = useState('');
  const own = statement.userId === user.id;
  const send = async (status: 'PAID' | 'UNPAID') => {
    setMessage('');
    try {
      await act({
        type: 'paymentState',
        payload: { statementId: statement.id, status, memo, reason },
      });
      setMemo('');
      setReason('');
      setMessage(status === 'PAID' ? '支払済みにしました。' : '支払済みを取り消しました。');
    } catch (e) {
      setMessage((e as Error).message);
    }
  };
  return (
    <div className="payment-history">
      <h4>
        支払い状態：
        {paid
          ? `支払済み（${format(current!.paidAt ?? current!.updatedAt, 'yyyy/MM/dd')}）`
          : '未払い'}
      </h4>
      <p className="help-text">
        月末締め・翌月15日払いです。状態を変えると、変更者・日時・理由を記録します。
      </p>
      {own ? (
        <p className="help-text">自分の明細の支払い状態は、他の管理者が変更します。</p>
      ) : (
        <>
          <Field label={paid ? '取り消しの理由（必須）' : 'メモ（任意）'}>
            <input
              value={paid ? reason : memo}
              maxLength={1000}
              onChange={(e) => (paid ? setReason(e.target.value) : setMemo(e.target.value))}
            />
          </Field>
          {paid ? (
            <Button
              variant="outline"
              disabled={busy || !reason.trim()}
              onClick={() => send('UNPAID')}
            >
              支払済みを取り消す
            </Button>
          ) : (
            <Button variant="outline" disabled={busy} onClick={() => send('PAID')}>
              支払済みにする
            </Button>
          )}
        </>
      )}
      {current?.history.map((h, i) => (
        <p key={i} className="help-text">
          {format(h.at, 'yyyy/MM/dd HH:mm')} · {state.users.find((u) => u.id === h.by)?.name} ·{' '}
          {h.from === 'PAID' ? '支払済み' : '未払い'}→{h.to === 'PAID' ? '支払済み' : '未払い'}
          {h.reason ? ` · ${h.reason}` : ''}
        </p>
      ))}
      <Notice text={message} />
    </div>
  );
}
