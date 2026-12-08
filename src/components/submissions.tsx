'use client';
import { useEffect, useState } from 'react';
import { addDays } from 'date-fns';
import { useStore } from '@/lib/store';
import { canManage } from '@/lib/domain';
import { format, jstDate } from '@/lib/time';
import {
  initialSubmissions,
  submissionAuthors,
  submissionAccountingMonth,
  submissionWeekEnd,
  type Submission,
} from '@/lib/submissions';
import { Button } from './ui/button';
import { Field, Notice, PageHeading, Modal } from './ui/primitives';

function Score({ item }: { item: Submission }) {
  const { state, user, act, busy } = useStore();
  const score = state.submissionScores.find((s) => s.id === item.id);
  const matching = state.users.filter(
    (u) => u.userNumber === item.authorNumber && u.role !== 'ADMIN',
  );
  const person = score
    ? state.users.find((u) => u.id === score.userId)
    : matching.length === 1
      ? matching[0]
      : undefined;
  const [points, setPoints] = useState(score ? String(score.points) : '');
  const [message, setMessage] = useState('');
  useEffect(() => {
    setPoints(score ? String(score.points) : '');
  }, [item.id, score?.points]);
  if (user.role !== 'ADMIN')
    return canManage(user) ? <span>{score ? `${score.points} pt` : '未採点'}</span> : null;
  return (
    <div className="submission-score">
      <label>
        ポイント{' '}
        <input
          type="number"
          min="0"
          max="1000000"
          step="1"
          value={points}
          onChange={(e) => setPoints(e.target.value)}
          aria-label={`${item.title}のポイント`}
        />
      </label>{' '}
      <Button
        type="button"
        variant="outline"
        disabled={busy || !person || points === '' || (!!score && score.updatedBy !== user.id)}
        onClick={() => {
          setMessage('');
          void act({
            type: 'submissionScore',
            payload: { id: item.id, userId: person?.id, points: Number(points) },
          })
            .then(() => setMessage('保存しました'))
            .catch((e) => setMessage(e.message));
        }}
      >
        保存
      </Button>
      {!person && <small>担当者のユーザー番号を確認してください</small>}
      {score && score.updatedBy !== user.id && <small>他の管理者が入力したポイントです</small>}
      <Notice text={message} />
    </div>
  );
}

function SubmissionDetails({
  week,
  author,
  items,
  close,
}: {
  week: string;
  author: number;
  items: Submission[];
  close: () => void;
}) {
  const { state, user, act, busy } = useStore();
  const [adding, setAdding] = useState(false);
  const [date, setDate] = useState(week);
  const [kind, setKind] = useState('Report');
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const active = items.filter(
    (item) => !state.submissionVisibility.some((x) => x.id === item.id && x.excluded),
  );
  const excluded = items.filter((item) =>
    state.submissionVisibility.some((x) => x.id === item.id && x.excluded),
  );
  const name = submissionAuthors.find((a) => a.number === author)?.name ?? '';
  const toggle = (item: Submission, exclude: boolean) => {
    setMessage('');
    void act({ type: 'submissionVisibility', payload: { id: item.id, excluded: exclude } }).catch(
      (e) => setMessage(e.message),
    );
  };
  return (
    <Modal title={`${week}の週 · ${name}`} close={close}>
      <p>
        {active.length}件。{canManage(user) && 'ポイントは報告書ごとに入力します。'}
      </p>
      {active.length === 0 && <p>この週の提出物はありません。</p>}
      {active.map((item) => (
        <div className="travel-detail-row submission-detail" key={item.id}>
          <div>
            <strong>
              {item.date} · {item.kind}
            </strong>
            <p>{item.title}</p>
          </div>
          <Score item={item} />
          {user.role === 'ADMIN' && (
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => toggle(item, true)}
            >
              集計から除外
            </Button>
          )}
        </div>
      ))}
      {user.role === 'ADMIN' && (
        <>
          <Button type="button" variant="outline" onClick={() => setAdding(!adding)}>
            {adding ? '追加を閉じる' : '報告書を追加'}
          </Button>
          {adding && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setMessage('');
                if (submissionWeekEnd(date) !== week) {
                  setMessage('この週の提出日を選んでください。');
                  return;
                }
                void act({
                  type: 'submissionAdd',
                  payload: { date, authorNumber: author, kind, title },
                })
                  .then(() => {
                    setTitle('');
                    setAdding(false);
                    setMessage('報告書を追加しました。');
                  })
                  .catch((e) => setMessage(e.message));
              }}
            >
              <div className="form-grid">
                <Field label="提出日">
                  <input
                    type="date"
                    required
                    value={date}
                    min={format(addDays(jstDate(week), -6), 'yyyy-MM-dd')}
                    max={week}
                    onChange={(e) => setDate(e.target.value)}
                  />
                </Field>
                <Field label="種類">
                  <select value={kind} onChange={(e) => setKind(e.target.value)}>
                    <option>Report</option>
                    <option>Research</option>
                    <option>Appendix</option>
                  </select>
                </Field>
                <Field label="タイトル">
                  <input
                    required
                    maxLength={500}
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                  />
                </Field>
              </div>
              <Button type="submit" disabled={busy}>
                追加
              </Button>
            </form>
          )}
          {excluded.length > 0 && (
            <details>
              <summary>集計から除外した報告書（{excluded.length}件）</summary>
              <p>元の提出データは削除していません。戻すとポイントも再び計上されます。</p>
              {excluded.map((item) => {
                const record = state.submissionVisibility.find((x) => x.id === item.id);
                return (
                  <div className="travel-detail-row submission-detail" key={item.id}>
                    <span>
                      {item.date} · {item.title}
                    </span>
                    <Button
                      type="button"
                      variant="outline"
                      disabled={busy || record?.updatedBy !== user.id}
                      onClick={() => toggle(item, false)}
                    >
                      集計に戻す
                    </Button>
                  </div>
                );
              })}
            </details>
          )}
          <Notice text={message} />
        </>
      )}
    </Modal>
  );
}

export function SubmissionsPage() {
  const { state, user, act, busy } = useStore();
  const management = canManage(user);
  const matches = state.users.filter(
    (u) => u.role !== 'ADMIN' && u.userNumber != null && u.userNumber === user.userNumber,
  );
  const visibleAuthors = management
    ? submissionAuthors
    : submissionAuthors.filter((a) => a.number === user.userNumber && matches.length === 1);
  const allEntries = [...initialSubmissions, ...state.submissions].filter((item) =>
    visibleAuthors.some((a) => a.number === item.authorNumber),
  );
  const entries = allEntries.filter(
    (item) => !state.submissionVisibility.some((x) => x.id === item.id && x.excluded),
  );
  const [selected, setSelected] = useState<{ week: string; author: number } | null>(null);
  const [date, setDate] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [author, setAuthor] = useState(1);
  const [kind, setKind] = useState('Report');
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const todayWeek = submissionWeekEnd(format(new Date(), 'yyyy-MM-dd'));
  const latest = entries.reduce(
    (m, x) => (submissionWeekEnd(x.date) > m ? submissionWeekEnd(x.date) : m),
    todayWeek,
  );
  const weeks: string[] = [];
  for (
    let day = '2026-09-28';
    day <= latest && weeks.length < 600;
    day = format(addDays(jstDate(day), 7), 'yyyy-MM-dd')
  )
    weeks.push(day);
  const selection = selected
    ? allEntries.filter(
        (x) => submissionWeekEnd(x.date) === selected.week && x.authorNumber === selected.author,
      )
    : [];
  return (
    <>
      <PageHeading
        eyebrow="SUBMISSIONS"
        title="提出物"
        description={
          management
            ? '週ごとの提出数を押すと、提出物とポイントを確認できます。'
            : '週ごとの提出数を押すと、提出物を確認できます。'
        }
      />
      <section className="panel detail-section">
        <p>
          火曜日から翌月曜日までを1週間として表示します。提出日はファイル名の日付です。Report・Research・Appendixを含みます。
        </p>
        {management && (
          <>
            <p>
              TEAMの報告書ポイントは週の開始日（火曜）の月に計上します。月をまたぐ週も同じ月にまとめます。LEADERは定額です。発行済み明細へは訂正・再発行で反映します。
            </p>
            <p className="help-text">
              2026年9月以前や旧方式で作成済みの明細には、報告書ポイントは自動反映されません。
            </p>
          </>
        )}
        {management && <p>ポイントはADMIN・OWNERが確認できます。入力できるのはADMINです。</p>}
        {user.role === 'ADMIN' && (
          <p>
            過去に同じ作業を別のポイントとして計上している場合は、重複しないよう確認してから採点してください。
          </p>
        )}
        <p className="help-text">
          初期表示は共有された画像から読み取った一覧です。画像以外のファイルは自動で追加されません。
        </p>
        {!management && visibleAuthors.length === 0 && (
          <p>本人のユーザー番号を確認できません。管理者に確認してください。</p>
        )}
        <div className="table-wrap">
          <table aria-label="週ごとの提出数" className="submissions-table">
            <colgroup>
              <col className="submission-narrow" />
              <col className="submission-narrow" />
              {visibleAuthors.map((a) => (
                <col key={a.number} />
              ))}
              <col className="submission-narrow" />
            </colgroup>
            <thead>
              <tr>
                <th>計上月</th>
                <th>報告日（月曜）</th>
                {visibleAuthors.map((a) => (
                  <th key={a.number}>{a.name}</th>
                ))}
                <th>合計</th>
              </tr>
            </thead>
            <tbody>
              {weeks.map((week, index) => (
                <tr key={week}>
                  {(index === 0 ||
                    submissionAccountingMonth(weeks[index - 1]) !==
                      submissionAccountingMonth(week)) && (
                    <th
                      scope="rowgroup"
                      rowSpan={
                        weeks.filter(
                          (w) => submissionAccountingMonth(w) === submissionAccountingMonth(week),
                        ).length
                      }
                      className="submission-month"
                    >
                      {Number(submissionAccountingMonth(week).slice(5))}月
                    </th>
                  )}
                  <th scope="row">
                    {format(jstDate(week), 'M/d')}
                    <small className="cell-note">
                      {format(addDays(jstDate(week), -6), 'M/d')}〜{format(jstDate(week), 'M/d')}
                    </small>
                  </th>
                  {visibleAuthors.map((a) => {
                    const items = entries.filter(
                      (x) => x.authorNumber === a.number && submissionWeekEnd(x.date) === week,
                    );
                    const count = items.length;
                    const scores = items
                      .map((x) => state.submissionScores.find((s) => s.id === x.id))
                      .filter((x) => x !== undefined);
                    const points = scores.reduce((sum, x) => sum + x.points, 0);
                    return (
                      <td key={a.number}>
                        <button
                          type="button"
                          className="member-detail-button"
                          aria-label={`${week} ${a.name} ${count}件`}
                          onClick={() => setSelected({ week, author: a.number })}
                        >
                          {count}件
                          {management && (
                            <>
                              {' '}
                              · {scores.length ? `${points} pt` : count ? '未採点' : '—'}
                              {scores.length < count && scores.length > 0 ? '（一部未採点）' : ''}
                            </>
                          )}
                        </button>
                      </td>
                    );
                  })}
                  <td>{entries.filter((x) => submissionWeekEnd(x.date) === week).length}件</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      {selected && visibleAuthors.some((a) => a.number === selected.author) && (
        <SubmissionDetails
          key={`${selected.week}_${selected.author}`}
          week={selected.week}
          author={selected.author}
          items={selection}
          close={() => setSelected(null)}
        />
      )}
      {user.role === 'ADMIN' && (
        <section className="panel detail-section">
          <h2>提出物を追加</h2>
          <p>ファイル名の提出日・種類・タイトル・担当を登録します。</p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setMessage('');
              void act({
                type: 'submissionAdd',
                payload: { date, authorNumber: author, kind, title },
              })
                .then(() => {
                  setTitle('');
                  setMessage('提出物を追加しました。');
                })
                .catch((error) => setMessage(error.message));
            }}
          >
            <div className="form-grid">
              <Field label="提出日">
                <input
                  required
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                />
              </Field>
              <Field label="担当">
                <select value={author} onChange={(e) => setAuthor(Number(e.target.value))}>
                  {submissionAuthors.map((a) => (
                    <option key={a.number} value={a.number}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="種類">
                <select value={kind} onChange={(e) => setKind(e.target.value)}>
                  <option>Report</option>
                  <option>Research</option>
                  <option>Appendix</option>
                </select>
              </Field>
              <Field label="タイトル">
                <input
                  value={title}
                  required
                  maxLength={500}
                  onChange={(e) => setTitle(e.target.value)}
                />
              </Field>
            </div>
            <Button disabled={busy} type="submit">
              追加
            </Button>
          </form>
          <Notice text={message} />
        </section>
      )}
    </>
  );
}
