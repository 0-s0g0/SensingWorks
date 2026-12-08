'use client';
import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { useStore } from '@/lib/store';
import {
  canManage,
  isParticipant,
  missionsOf,
  type Action,
  type Profile,
  type State,
} from '@/lib/domain';
import {
  correctionKinds,
  legacyCases,
  pointYen,
  rewardStatus,
  rewardStatusLabels,
  termsStartMonth,
  type CorrectionKind,
  type RewardStatus,
  type RewardSubmission,
  type RewardTerm,
  type TermContent,
  type TermTerms,
} from '@/lib/rewards';
import { format } from '@/lib/time';
import { Button } from './ui/button';
import { AccordionCard } from './ui/accordion-card';
import { Empty, Field, Notice, PageHeading } from './ui/primitives';

const when = (iso: string | null | undefined) => (iso ? format(iso, 'yyyy/MM/dd HH:mm') : '—');
const nameOf = (state: State, id: string | null | undefined) =>
  state.users.find((u) => u.id === id)?.name ?? '（不明）';
const startedStatuses = ['IN_PROGRESS', 'REPORT_SUBMITTED', 'REVIEW', 'REVISION', 'COMPLETED'];

function useRun() {
  const { act, busy } = useStore();
  const [message, setMessage] = useState('');
  const run = async (action: Action, ok = '保存しました。') => {
    setMessage('');
    try {
      await act(action);
      setMessage(ok);
      return true;
    } catch (e) {
      setMessage((e as Error).message);
      return false;
    }
  };
  return { run, message, busy };
}

function StatusPill({ status }: { status: RewardStatus }) {
  return (
    <span className={`reward-status reward-${status.toLowerCase()}`}>
      {rewardStatusLabels[status]}
    </span>
  );
}

/** その版の条件（有効・提示中・履歴から探す）。 */
function contentAt(term: RewardTerm, version: number): TermContent | null {
  if (term.effective?.version === version) return term.effective;
  if (term.proposed?.version === version) return term.proposed;
  for (const h of [...term.history].reverse()) if (h.after?.version === version) return h.after;
  return null;
}

function TermBody({ c, label }: { c: TermTerms & Partial<TermContent>; label?: string }) {
  const { state, user } = useStore();
  return (
    <dl className="term-grid">
      {label && <h4>{label}</h4>}
      <dt>業務内容</dt>
      <dd className="prewrap">{c.duties}</dd>
      <dt>提出物・成果物</dt>
      <dd className="prewrap">{c.deliverables}</dd>
      <dt>提出物数</dt>
      <dd>{c.deliverableCount ? `${c.deliverableCount}件` : '指定なし'}</dd>
      <dt>達成条件</dt>
      <dd className="prewrap">{c.criteria}</dd>
      {canManage(user) && (
        <>
          <dt>ポイント</dt>
          <dd>
            <strong>{c.points}pt</strong>（{(c.points * pointYen).toLocaleString('ja-JP')}円・税込）
          </dd>
        </>
      )}
      <dt>提出期限</dt>
      <dd>{c.deadline}</dd>
      {c.presentedBy && (
        <>
          <dt>提示</dt>
          <dd>
            {nameOf(state, c.presentedBy)} · {when(c.presentedAt)} · 版 {c.version}
          </dd>
        </>
      )}
      {c.reason && (
        <>
          <dt>変更理由</dt>
          <dd className="prewrap">{c.reason}</dd>
        </>
      )}
    </dl>
  );
}

const kindLabels = {
  present: '条件を提示',
  change: '条件を変更',
  ack: '本人が確認',
  submit: '成果を提出',
  approve: '承認（ポイント確定）',
  reject: '差し戻し',
} as const;
function TermHistoryList({ term }: { term: RewardTerm }) {
  const { state } = useStore();
  if (!term.history.length) return null;
  return (
    <details className="reward-history">
      <summary>変更・確認の履歴（{term.history.length}件）</summary>
      <ol>
        {term.history.map((h, i) => (
          <li key={i}>
            <strong>{kindLabels[h.kind]}</strong> · {nameOf(state, h.by)} · {when(h.at)}
            {h.reason && <span className="prewrap"> · 理由：{h.reason}</span>}
            {h.kind === 'change' && h.before && h.after && (
              <div className="term-diff">
                <TermBody c={h.before} label={`変更前（版 ${h.before.version}）`} />
                <TermBody c={h.after} label={`変更後（版 ${h.after.version}）`} />
              </div>
            )}
          </li>
        ))}
      </ol>
    </details>
  );
}

function TermEditor({
  initial,
  submitLabel,
  withReason,
  disabled,
  onSubmit,
}: {
  initial?: TermTerms | null;
  submitLabel: string;
  withReason?: boolean;
  disabled?: boolean;
  onSubmit: (content: TermTerms, reason: string) => Promise<unknown>;
}) {
  const [f, setF] = useState({
    duties: initial?.duties ?? '',
    deliverables: initial?.deliverables ?? '',
    deliverableCount: initial?.deliverableCount ? String(initial.deliverableCount) : '',
    criteria: initial?.criteria ?? '',
    points: initial ? String(initial.points) : '',
    deadline: initial?.deadline ?? '',
  });
  const [reason, setReason] = useState('');
  const set = (key: keyof typeof f) => (e: { target: { value: string } }) =>
    setF((old) => ({ ...old, [key]: e.target.value }));
  return (
    <form
      className="term-form"
      onSubmit={async (e) => {
        e.preventDefault();
        await onSubmit(
          { ...f, points: Number(f.points), deliverableCount: Number(f.deliverableCount || 0) },
          reason,
        );
      }}
    >
      <Field label="業務内容">
        <textarea value={f.duties} onChange={set('duties')} rows={3} maxLength={5000} required />
      </Field>
      <Field label="提出物・成果物">
        <textarea
          value={f.deliverables}
          onChange={set('deliverables')}
          rows={2}
          maxLength={5000}
          required
        />
      </Field>
      <Field label="達成条件（承認時はこの条件と提出内容を照合します）">
        <textarea
          value={f.criteria}
          onChange={set('criteria')}
          rows={3}
          maxLength={5000}
          required
        />
      </Field>
      <Field label="提出物数（任意・件）">
        <input
          type="number"
          min={0}
          max={1000}
          step={1}
          value={f.deliverableCount}
          onChange={set('deliverableCount')}
        />
      </Field>
      <div className="form-grid">
        <Field label={`ポイント数（1pt＝${pointYen}円・税込）`}>
          <input
            type="number"
            min={1}
            step={1}
            value={f.points}
            onChange={set('points')}
            required
          />
        </Field>
        <Field label="提出期限">
          <input type="date" value={f.deadline} onChange={set('deadline')} required />
        </Field>
      </div>
      {withReason && (
        <Field label="変更理由（必須）">
          <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} required />
        </Field>
      )}
      <Button type="submit" disabled={disabled}>
        {submitLabel}
      </Button>
    </form>
  );
}

function SubmissionView({ sub, term }: { sub: RewardSubmission; term?: RewardTerm }) {
  const { state } = useStore();
  const comments = state.rewardComments
    .filter((c) => c.submissionId === sub.id)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  return (
    <div className="submission">
      <p>
        <strong>第{sub.attempt}回の提出</strong> · {when(sub.submittedAt)} · 条件の版{' '}
        {sub.termVersion}
        {term && term.missionTitle ? '' : ''}
      </p>
      <p className="prewrap">{sub.workSummary}</p>
      {sub.deliverableCount > 0 && <p>提出物数：{sub.deliverableCount}件</p>}
      {sub.links.length > 0 && (
        <ul className="artifact-links">
          {sub.links.map((l) => (
            <li key={l}>
              <a href={l} target="_blank" rel="noreferrer">
                {l}
              </a>
            </li>
          ))}
        </ul>
      )}
      {sub.reportIds.length > 0 && (
        <p>関連する週報：{sub.reportIds.map((id) => `${id.split('_').pop()}の週`).join('、')}</p>
      )}
      {sub.note && <p className="prewrap">補足：{sub.note}</p>}
      {sub.status !== 'SUBMITTED' && (
        <p>
          {sub.status === 'APPROVED' ? '承認' : '差し戻し'}：{nameOf(state, sub.decidedBy)} ·{' '}
          {when(sub.decidedAt)}
          {sub.decisionReason && <span className="prewrap"> · {sub.decisionReason}</span>}
        </p>
      )}
      {comments.map((c) => (
        <p key={c.id} className="comment">
          💬 {nameOf(state, c.authorId)}（{when(c.createdAt)}）：
          <span className="prewrap">{c.text}</span>
        </p>
      ))}
    </div>
  );
}

function SubmitForm({ term }: { term: RewardTerm }) {
  const { state, user } = useStore();
  const { run, message, busy } = useRun();
  const reports = state.weeklyReports
    .filter((r) => r.userId === user.id)
    .sort((a, b) => b.weekStart.localeCompare(a.weekStart))
    .slice(0, 16);
  const [summary, setSummary] = useState('');
  const [links, setLinks] = useState('');
  const [count, setCount] = useState('');
  const [note, setNote] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  return (
    <form
      className="term-form"
      onSubmit={async (e) => {
        e.preventDefault();
        const ok = await run(
          {
            type: 'rewardSubmit',
            payload: {
              termId: term.id,
              workSummary: summary,
              deliverableCount: Number(count || 0),
              links: links
                .split('\n')
                .map((l) => l.trim())
                .filter(Boolean),
              reportIds: picked,
              note,
            },
          },
          '成果を提出しました。',
        );
        if (ok) {
          setSummary('');
          setLinks('');
          setCount('');
          setNote('');
          setPicked([]);
        }
      }}
    >
      <h4>成果を提出</h4>
      <Field label="作業内容">
        <textarea
          value={summary}
          onChange={(e) => setSummary(e.target.value)}
          rows={3}
          maxLength={5000}
          required
        />
      </Field>
      <Field label="成果物・保存先のリンク（1行に1つ、https://…）">
        <textarea value={links} onChange={(e) => setLinks(e.target.value)} rows={2} />
      </Field>
      <Field label="提出物数（任意・件）">
        <input
          type="number"
          min={0}
          max={1000}
          step={1}
          value={count}
          onChange={(e) => setCount(e.target.value)}
        />
      </Field>
      <fieldset>
        <legend>関連する週報（任意）</legend>
        {reports.length ? (
          reports.map((r) => (
            <label className="checklist" key={r.id}>
              <input
                type="checkbox"
                checked={picked.includes(r.id)}
                disabled={!picked.includes(r.id) && picked.length >= 12}
                onChange={(e) =>
                  setPicked(e.target.checked ? [...picked, r.id] : picked.filter((x) => x !== r.id))
                }
              />
              {r.weekStart}の週（{r.status === 'SUBMITTED' ? '提出済み' : '下書き'}）
            </label>
          ))
        ) : (
          <p className="muted">週報がまだありません。</p>
        )}
      </fieldset>
      <Field label="補足事項（任意）">
        <textarea
          value={note}
          onChange={(e) => setNote(e.target.value)}
          rows={2}
          maxLength={2000}
        />
      </Field>
      <Button type="submit" disabled={busy}>
        提出する
      </Button>
      <Notice text={message} />
    </form>
  );
}

function CorrectionForm({ term }: { term: RewardTerm }) {
  const { run, message, busy } = useRun();
  const [kind, setKind] = useState<CorrectionKind>('INPUT_ERROR');
  const [delta, setDelta] = useState('');
  const [reason, setReason] = useState('');
  return (
    <form
      className="term-form"
      onSubmit={async (e) => {
        e.preventDefault();
        if (
          !window.confirm(
            '確定済みの報酬は書き換えず、増減の訂正記録を残します。訂正は今月の計上になります。記録しますか？',
          )
        )
          return;
        const ok = await run(
          {
            type: 'rewardCorrect',
            payload: { ledgerId: term.id, kind, deltaPoints: Number(delta), reason },
          },
          '訂正を記録しました。',
        );
        if (ok) {
          setDelta('');
          setReason('');
        }
      }}
    >
      <p className="help-text">
        確定済みのポイントは直接変更できません。入力・集計の誤り、重複計上、確定した条件との相違に限り、理由と元の記録を残して訂正します（任意の割合での減点はできません）。
      </p>
      <div className="form-grid">
        <Field label="訂正の種類">
          <select value={kind} onChange={(e) => setKind(e.target.value as CorrectionKind)}>
            {Object.entries(correctionKinds).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="増減ポイント（例：-10、+5）">
          <input
            type="number"
            step={1}
            value={delta}
            onChange={(e) => setDelta(e.target.value)}
            required
          />
        </Field>
      </div>
      <Field label="理由（必須）">
        <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} required />
      </Field>
      <Button type="submit" variant="outline" disabled={busy}>
        訂正を記録
      </Button>
      <Notice text={message} />
    </form>
  );
}

function TermCard({ term, view }: { term: RewardTerm; view: 'member' | 'manage' }) {
  const { state, user } = useStore();
  const { run, message, busy } = useRun();
  const [mode, setMode] = useState<'' | 'draft' | 'change' | 'correct'>('');
  const status = rewardStatus(state, term);
  const subs = state.rewardSubmissions
    .filter((s) => s.termId === term.id)
    .sort((a, b) => a.attempt - b.attempt);
  const ledger = state.rewardLedger.find((l) => l.id === term.id);
  const corrections = state.rewardCorrections.filter((c) => c.ledgerId === term.id);
  const own = term.userId === user.id;
  const manage = view === 'manage' && canManage(user) && !own;
  const shown = term.proposed ?? term.effective ?? term.draft;
  return (
    <section className="reward-card">
      <header className="reward-card-head">
        <div>
          <h3>
            {term.wbsCode} {term.missionTitle}
            {term.version > 1 ? <small> · 版 {term.version}</small> : null}
          </h3>
          <p className="muted">
            担当：{nameOf(state, term.userId)}
            {shown && ` · ${canManage(user) ? `${shown.points}pt · ` : ''}期限 ${shown.deadline}`}
          </p>
        </div>
        <StatusPill status={status} />
      </header>
      {term.origin === 'legacy' && (
        <p className="help-text">
          事前提示なしに着手していた既存案件を、管理者が個別に整理した条件です。経緯：
          <span className="prewrap">{term.legacyNote}</span>
        </p>
      )}
      {term.state === 'DRAFT' && term.draft && (
        <>
          {mode === 'draft' && manage ? (
            <TermEditor
              initial={term.draft}
              submitLabel="下書きを保存"
              disabled={busy}
              onSubmit={async (content) => {
                if (
                  await run({
                    type: 'termSave',
                    payload: { operation: 'draft', id: term.id, content },
                  })
                )
                  setMode('');
              }}
            />
          ) : (
            <TermBody c={term.draft} label="下書き（担当者にはまだ表示されません）" />
          )}
        </>
      )}
      {term.proposed && (
        <>
          <TermBody
            c={term.proposed}
            label={term.effective ? '変更後の条件（再確認待ち）' : '提示された条件（確認待ち）'}
          />
          {term.effective && (
            <>
              <TermBody c={term.effective} label="現在有効な条件（変更前）" />
              <p className="help-text">
                担当者が再確認するまで、新しい条件は適用されません。それまでは現在有効な条件のままです。
              </p>
            </>
          )}
        </>
      )}
      {!term.proposed && term.effective && (
        <TermBody
          c={term.effective}
          label={`有効な条件（${nameOf(state, term.effective.ackedBy)}が${when(term.effective.ackedAt)}に確認）`}
        />
      )}
      {own && term.state === 'PRESENTED' && term.proposed && (
        <div>
          <Button
            disabled={busy}
            onClick={() =>
              run({ type: 'termAck', payload: { id: term.id } }, '内容を確認しました。')
            }
          >
            内容を確認しました
          </Button>
          <p className="help-text">
            これはアプリ上の確認記録であり、電子署名ではありません。着手の前に内容を確認してください。
          </p>
        </div>
      )}
      {own && term.state === 'PRESENTED' && !term.proposed && term.effective && (
        <SubmitForm term={term} />
      )}
      {own && term.state === 'PRESENTED' && term.proposed && term.effective && (
        <p className="help-text">条件が変更されました。再確認するまで成果は提出できません。</p>
      )}
      {subs.length > 0 && (
        <details open={status === 'REVISION' || status === 'AWAITING_REVIEW'}>
          <summary>提出の記録（{subs.length}件）</summary>
          {subs.map((s) => (
            <SubmissionView key={s.id} sub={s} term={term} />
          ))}
        </details>
      )}
      {ledger && canManage(user) && (
        <p className="reward-confirmed">
          確定：<strong>{ledger.points}pt</strong>（{ledger.points * pointYen}円）· 承認{' '}
          {nameOf(state, ledger.approvedBy)} {when(ledger.approvedAt)} · 計上月{' '}
          {ledger.countedMonth}
          {corrections.map((c) => (
            <span key={c.id} className="prewrap">
              <br />
              訂正 {c.deltaPoints > 0 ? '+' : ''}
              {c.deltaPoints}pt（{correctionKinds[c.kind]}・{when(c.createdAt)}・計上月{' '}
              {c.countedMonth}）：
              {c.reason}
            </span>
          ))}
        </p>
      )}
      {manage && (
        <div className="panel-actions">
          {term.state === 'DRAFT' && (
            <>
              <Button
                variant="outline"
                disabled={busy}
                onClick={() => setMode(mode === 'draft' ? '' : 'draft')}
              >
                下書きを編集
              </Button>
              <Button
                disabled={busy}
                onClick={() =>
                  run(
                    { type: 'termSave', payload: { operation: 'present', id: term.id } },
                    '条件を提示しました。',
                  )
                }
              >
                担当者に提示する
              </Button>
            </>
          )}
          {term.state === 'PRESENTED' && (
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => setMode(mode === 'change' ? '' : 'change')}
            >
              条件を変更
            </Button>
          )}
          {term.state === 'CONFIRMED' && (
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => setMode(mode === 'correct' ? '' : 'correct')}
            >
              訂正を記録
            </Button>
          )}
        </div>
      )}
      {view === 'manage' && own && term.state !== 'CONFIRMED' && (
        <p className="help-text">自分自身の条件の操作は、他の管理者が行います。</p>
      )}
      {mode === 'change' && manage && (
        <>
          <p className="help-text">
            変更理由を記録し、担当者が再確認するまで新しい条件は適用されません。元の条件は履歴に残ります。
          </p>
          <TermEditor
            initial={shown}
            submitLabel="変更を提示"
            withReason
            disabled={busy}
            onSubmit={async (content, reason) => {
              if (
                await run(
                  {
                    type: 'termSave',
                    payload: { operation: 'change', id: term.id, content, reason },
                  },
                  '変更を提示しました。担当者の再確認を待ちます。',
                )
              )
                setMode('');
            }}
          />
        </>
      )}
      {mode === 'correct' && manage && <CorrectionForm term={term} />}
      <TermHistoryList term={term} />
      <Notice text={message} />
    </section>
  );
}

function MyTerms() {
  const { state, user } = useStore();
  const mine = state.rewardTerms
    .filter((t) => t.userId === user.id && t.state !== 'DRAFT')
    .sort((a, b) => a.id.localeCompare(b.id));
  const order: RewardStatus[] = [
    'AWAITING_ACK',
    'REVISION',
    'NOT_SUBMITTED',
    'AWAITING_REVIEW',
    'CONFIRMED',
  ];
  const sorted = [...mine].sort(
    (a, b) => order.indexOf(rewardStatus(state, a)) - order.indexOf(rewardStatus(state, b)),
  );
  return (
    <AccordionCard title="自分の報酬条件" collapsible={false}>
      <p className="help-text">
        着手の前に、管理者が提示した業務内容・成果物・達成条件・期限を確認してください。
        {!canManage(user) && 'ポイントはこの画面に表示されません。'}
        週報の提出や報告会の出欠だけで、報酬が自動的に増減することはありません。
      </p>
      {sorted.length ? (
        sorted.map((t) => <TermCard key={t.id} term={t} view="member" />)
      ) : (
        <Empty
          title="報酬条件はまだ提示されていません"
          description="提示されるとここに表示されます。"
        />
      )}
    </AccordionCard>
  );
}

function ReviewForm({ sub }: { sub: RewardSubmission }) {
  const { run, message, busy } = useRun();
  const [reason, setReason] = useState('');
  const { state } = useStore();
  const term = state.rewardTerms.find((t) => t.id === sub.termId);
  const points = contentAt(term!, sub.termVersion)?.points;
  return (
    <div className="review-panel">
      <Field label="承認のコメント／差し戻しの理由（差し戻しは必須）">
        <textarea
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          rows={2}
          maxLength={2000}
        />
      </Field>
      <div className="panel-actions">
        <Button
          disabled={busy}
          onClick={() =>
            run(
              {
                type: 'rewardDecide',
                payload: { submissionId: sub.id, decision: 'approve', reason },
              },
              'ポイントを確定しました。',
            )
          }
        >
          承認してポイントを確定
        </Button>
        <Button
          variant="outline"
          disabled={busy || !reason.trim()}
          onClick={() =>
            run(
              {
                type: 'rewardDecide',
                payload: { submissionId: sub.id, decision: 'reject', reason },
              },
              '差し戻しました。',
            )
          }
        >
          理由を付けて差し戻し
        </Button>
      </div>
      <p className="help-text">
        事前に提示した{points ?? '—'}ptがそのまま確定します。承認時に点数は変えられません。
      </p>
      <Notice text={message} />
    </div>
  );
}

function CommentForm({ sub }: { sub: RewardSubmission }) {
  const { run, message, busy } = useRun();
  const [text, setText] = useState('');
  return (
    <form
      className="term-form"
      onSubmit={async (e) => {
        e.preventDefault();
        if (
          await run(
            { type: 'rewardComment', payload: { submissionId: sub.id, text } },
            '記録しました。',
          )
        )
          setText('');
      }}
    >
      <Field label="確認コメント（承認・ポイント確定は管理者が行います）">
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={2}
          maxLength={2000}
          required
        />
      </Field>
      <Button type="submit" variant="outline" disabled={busy}>
        コメントを記録
      </Button>
      <Notice text={message} />
    </form>
  );
}

/** 確認待ちの提出を、月に関係なく全件表示します（承認待ちのまま埋もれないようにするためです）。 */
export function SubmissionsBoard() {
  const { state, user } = useStore();
  const reviewer = user.role === 'LEADER' || canManage(user);
  const pending = state.rewardSubmissions
    .filter((s) => s.status === 'SUBMITTED')
    .sort((a, b) => a.submittedAt.localeCompare(b.submittedAt));
  if (!reviewer) return null;
  return (
    <AccordionCard title={`確認待ちの提出 ${pending.length}件`} collapsible={false}>
      <p className="help-text">
        月をまたいでいても、未承認の提出はすべてここに表示します。計上月は提出日（日本時間）の月で、承認日では動きません（
        {termsStartMonth}より前に提出された分は{termsStartMonth}に計上します）。
        {!canManage(user) &&
          ' LEADERは確認コメントを記録できます。承認・ポイントの確定は管理者が行います。'}
      </p>
      {pending.length ? (
        pending.map((s) => {
          const term = state.rewardTerms.find((t) => t.id === s.termId);
          const c = term ? contentAt(term, s.termVersion) : null;
          return (
            <section key={s.id} className="reward-card">
              <header className="reward-card-head">
                <div>
                  <h3>
                    {term?.wbsCode} {term?.missionTitle}
                  </h3>
                  <p className="muted">
                    提出：{nameOf(state, s.userId)} · {when(s.submittedAt)}
                  </p>
                </div>
                <StatusPill status="AWAITING_REVIEW" />
              </header>
              {c && <TermBody c={c} label={`提示済みの条件（版 ${c.version}）`} />}
              <SubmissionView sub={s} term={term} />
              {s.userId === user.id ? (
                <p className="help-text">自分の提出には操作できません。他の管理者が確認します。</p>
              ) : (
                <>
                  <CommentForm sub={s} />
                  {canManage(user) && <ReviewForm sub={s} />}
                </>
              )}
            </section>
          );
        })
      ) : (
        <p>確認待ちの提出はありません。</p>
      )}
    </AccordionCard>
  );
}

function CreateTerm({
  prefill,
  onDone,
}: {
  prefill: { missionId: string; userId: string } | null;
  onDone: () => void;
}) {
  const { state, user } = useStore();
  const { run, message, busy } = useRun();
  const missions = missionsOf(state).sort((a, b) => a.order - b.order);
  const [missionId, setMissionId] = useState(prefill?.missionId ?? '');
  const [userId, setUserId] = useState(prefill?.userId ?? '');
  const [legacyNote, setLegacyNote] = useState('');
  const mission = missions.find((m) => m.id === missionId);
  const assignees = (mission?.assigneeIds ?? [])
    .map((id) => state.users.find((u) => u.id === id))
    .filter((u): u is Profile => !!u && u.active && isParticipant(u) && u.id !== user.id);
  const started = !!mission && startedStatuses.includes(mission.status);
  // 工程を登録する前に作業を終えていた場合は、未着手の工程でも既存案件として整理できます。
  const [afterTheFact, setAfterTheFact] = useState(false);
  const legacy = started || (!!mission && afterTheFact);
  return (
    <AccordionCard title="報酬条件を作成" collapsible={false}>
      <p className="help-text">
        工程と担当者ごとに、着手前に条件を作成して提示します。まず下書きとして保存し、内容を確認してから担当者に提示してください。同じ工程・担当者に複数の条件（分割した条件）を作れます。部分達成を扱うときも、作業前に条件とポイントを分けて提示します。
      </p>
      <div className="form-grid">
        <Field label="工程（中工程）">
          <select
            value={missionId}
            onChange={(e) => {
              setMissionId(e.target.value);
              setUserId('');
            }}
          >
            <option value="">選択してください</option>
            {missions.map((m) => (
              <option key={m.id} value={m.id}>
                {m.wbsCode} {m.title}
              </option>
            ))}
          </select>
        </Field>
        <Field label="担当者">
          <select value={userId} onChange={(e) => setUserId(e.target.value)} disabled={!mission}>
            <option value="">選択してください</option>
            {assignees.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </select>
        </Field>
      </div>
      {mission && !assignees.length && (
        <p className="help-text">
          この工程には、条件を作成できる担当者がいません。WBSで担当者を決めてください（自分自身の条件は作成できません）。
        </p>
      )}
      {mission && !started && (
        <label className="check-row">
          <input
            type="checkbox"
            checked={afterTheFact}
            onChange={(e) => setAfterTheFact(e.target.checked)}
          />
          作業はすでに実施済み（事前に条件を提示していなかった既存案件として整理する）
        </label>
      )}
      {legacy && (
        <>
          <p className="help-text">
            この工程はすでに着手済みです。事前提示の条件は作成できないため、
            <strong>既存案件として整理</strong>
            します。条件の提示日時を遡らせることはなく、担当者の確認も改めて記録します。旧方式でポイントを付与済みの工程は対象外です。
          </p>
          <Field label="既存案件の経緯（必須）">
            <textarea
              value={legacyNote}
              onChange={(e) => setLegacyNote(e.target.value)}
              rows={2}
              maxLength={2000}
            />
          </Field>
        </>
      )}
      {mission && userId && (
        <TermEditor
          submitLabel="下書きとして作成"
          disabled={busy}
          onSubmit={async (content) => {
            const ok = await run(
              {
                type: 'termSave',
                payload: {
                  operation: 'create',
                  missionId,
                  userId,
                  content,
                  ...(legacy ? { origin: 'legacy', legacyNote } : {}),
                },
              },
              '下書きを作成しました。内容を確認して担当者に提示してください。',
            );
            if (ok) onDone();
          }}
        />
      )}
      <Notice text={message} />
    </AccordionCard>
  );
}

function LegacyCases({ pick }: { pick: (c: { missionId: string; userId: string }) => void }) {
  const { state } = useStore();
  const rows = legacyCases(state);
  if (!rows.length) return null;
  return (
    <AccordionCard title={`要整理の既存案件 ${rows.length}件`} collapsible={false}>
      <p className="help-text">
        事前に報酬条件を提示しないまま着手済みの工程と担当者です。自動的に0ポイントにはしません。管理者が条件を整理し、本人の確認を記録してください。
      </p>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>工程</th>
              <th>担当者</th>
              <th>工程の状態</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const m = state.wbsItems.find((x) => x.id === r.missionId)!;
              return (
                <tr key={`${r.missionId}_${r.userId}`}>
                  <td>
                    {m.wbsCode} {m.title}
                  </td>
                  <td>{nameOf(state, r.userId)}</td>
                  <td>{m.status}</td>
                  <td>
                    <Button size="sm" variant="outline" onClick={() => pick(r)}>
                      この案件を整理
                    </Button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </AccordionCard>
  );
}

export function RewardsAdmin() {
  const { state } = useStore();
  const [prefill, setPrefill] = useState<{ missionId: string; userId: string } | null>(null);
  const [filter, setFilter] = useState<'' | RewardStatus>('');
  const [formKey, setFormKey] = useState(0);
  const terms = state.rewardTerms
    .filter((t) => !filter || rewardStatus(state, t) === filter)
    .sort(
      (a, b) =>
        a.wbsCode.localeCompare(b.wbsCode, undefined, { numeric: true }) ||
        a.id.localeCompare(b.id),
    );
  return (
    <>
      <SubmissionsBoard />
      <LegacyCases
        pick={(c) => {
          setPrefill(c);
          setFormKey((k) => k + 1);
        }}
      />
      <CreateTerm key={formKey} prefill={prefill} onDone={() => setPrefill(null)} />
      <AccordionCard title={`報酬条件の一覧 ${terms.length}件`} collapsible={false}>
        <Field label="状態で絞り込み">
          <select value={filter} onChange={(e) => setFilter(e.target.value as '' | RewardStatus)}>
            <option value="">すべて</option>
            {Object.entries(rewardStatusLabels).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>
        </Field>
        {terms.length ? (
          terms.map((t) => <TermCard key={t.id} term={t} view="manage" />)
        ) : (
          <p>該当する条件はありません。</p>
        )}
      </AccordionCard>
    </>
  );
}

export function RewardsPage() {
  const { user } = useStore();
  const reviewer = user.role === 'LEADER' || canManage(user);
  return (
    <>
      <PageHeading
        eyebrow="REWARD TERMS"
        title="報酬"
        description="作業前に提示された報酬条件の確認、成果の提出、承認までをここで進めます。"
      />
      {isParticipant(user) && <MyTerms />}
      {user.role === 'LEADER' && <SubmissionsBoard />}
      {canManage(user) && <RewardsAdmin />}
      {!reviewer && !isParticipant(user) && (
        <Empty title="この画面は利用できません" description="管理メニューから開いてください。" />
      )}
    </>
  );
}

/** 工程の詳細に、その工程の報酬条件（担当者別の状態）を表示します。 */
export function MissionRewardTerms({ missionId }: { missionId: string }): ReactNode {
  const { state, user } = useStore();
  const terms = state.rewardTerms
    .filter((t) => t.missionId === missionId && (t.state !== 'DRAFT' || canManage(user)))
    .sort((a, b) => a.id.localeCompare(b.id));
  return (
    <section className="detail-section">
      <h3>報酬条件</h3>
      {terms.length ? (
        terms.map((t) => {
          const shown = t.proposed ?? t.effective ?? t.draft;
          return (
            <p key={t.id}>
              {nameOf(state, t.userId)} · <StatusPill status={rewardStatus(state, t)} />
              {shown && ` · ${canManage(user) ? `${shown.points}pt · ` : ''}期限 ${shown.deadline}`}
            </p>
          );
        })
      ) : (
        <p>報酬条件はまだ提示されていません。</p>
      )}
      <p>
        <Link href="/rewards/">「報酬」画面で確認する</Link>
      </p>
    </section>
  );
}
