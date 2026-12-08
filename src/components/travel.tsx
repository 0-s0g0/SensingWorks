'use client';
import { useState } from 'react';
import { addDays, addMonths, endOfMonth, getDay, startOfMonth } from 'date-fns';
import { useStore } from '@/lib/store';
import { canManage, isParticipant, yen } from '@/lib/domain';
import {
  emptyRoute,
  travelStatusLabels,
  travelTotal,
  type TravelRoute,
  type TravelClaim,
} from '@/lib/travel';
import { format, jstDate } from '@/lib/time';
import { validPaymentDate } from '@/lib/payment';
import { Button } from './ui/button';
import { Field, Notice, PageHeading } from './ui/primitives';
export function TravelPage() {
  const { state, user } = useStore();
  const [date, setDate] = useState<string | null>(null);
  const [month, setMonth] = useState(format(new Date(), 'yyyy-MM'));
  const [person, setPerson] = useState(user.id);
  const saved = state.travelClaims.find((c) => c.userId === user.id && c.date === date);
  const claims = state.travelClaims
    .filter((c) => c.date.startsWith(month) && c.userId === person)
    .sort((a, b) => b.date.localeCompare(a.date));
  return (
    <>
      <PageHeading
        eyebrow="TRAVEL EXPENSES"
        title="交通費"
        description="日ごとの交通費を保存・申請できます。よく使う経路は保存して再利用できます。"
      />
      <section className="panel detail-section">
        <h2>交通費カレンダー</h2>
        <div className="form-grid">
          <Field label="表示月">
            <input
              type="month"
              value={month}
              onChange={(e) => {
                if (validPaymentDate(`${e.target.value}-01`)) {
                  setMonth(e.target.value);
                  setDate(null);
                }
              }}
            />
          </Field>
          {canManage(user) && (
            <Field label="申請者">
              <select
                value={person}
                onChange={(e) => {
                  setPerson(e.target.value);
                  setDate(null);
                }}
              >
                <option value={user.id}>自分</option>
                {state.users
                  .filter((u) => isParticipant(u) && u.id !== user.id)
                  .map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name}
                    </option>
                  ))}
              </select>
            </Field>
          )}
        </div>
        <div className="travel-calendar-toolbar">
          <Button
            variant="outline"
            onClick={() => {
              setMonth(format(addMonths(jstDate(`${month}-01`), -1), 'yyyy-MM'));
              setDate(null);
            }}
          >
            前の月
          </Button>
          <strong>{format(jstDate(`${month}-01`), 'yyyy年M月')}</strong>
          <Button
            variant="outline"
            onClick={() => {
              setMonth(format(addMonths(jstDate(`${month}-01`), 1), 'yyyy-MM'));
              setDate(null);
            }}
          >
            次の月
          </Button>
        </div>
        <p className="travel-calendar-help">日付を選ぶと、その日の交通費を確認・申請できます。</p>
        <div className="travel-calendar-legend" aria-label="交通費の状態">
          {(['DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED'] as const).map((status) => (
            <span key={status}>
              <i className={`travel-status-${status.toLowerCase()}`} />
              {travelStatusLabels[status]}
            </span>
          ))}
        </div>
        <div className="travel-calendar" role="region" aria-label={`${month}の交通費カレンダー`}>
          {['日', '月', '火', '水', '木', '金', '土'].map((d) => (
            <div key={d} className="travel-weekday">
              {d}
            </div>
          ))}
          {Array.from({ length: getDay(startOfMonth(jstDate(`${month}-01`))) }, (_, i) => (
            <div key={`empty-${i}`} aria-hidden="true" />
          ))}
          {Array.from(
            { length: Number(format(endOfMonth(jstDate(`${month}-01`)), 'd')) },
            (_, i) => {
              const day = format(addDays(jstDate(`${month}-01`), i), 'yyyy-MM-dd');
              const claim = claims.find((c) => c.date === day);
              return (
                <button
                  key={day}
                  type="button"
                  className={`travel-day ${claim ? `travel-status-${claim.status.toLowerCase()}` : ''} ${date === day ? 'selected' : ''}`}
                  aria-label={`${day} ${claim ? travelStatusLabels[claim.status] : '未登録'}`}
                  aria-pressed={date === day}
                  onClick={() => setDate(day)}
                >
                  <strong>{i + 1}</strong>
                  {claim && <span>{travelStatusLabels[claim.status]}</span>}
                </button>
              );
            },
          )}
        </div>
        {date && person === user.id && isParticipant(user) && (
          <div className="travel-selected-day">
            <h3>{format(jstDate(date), 'M月d日')}の交通費</h3>
            <TravelForm key={user.id + date + JSON.stringify(saved)} date={date} saved={saved} />
          </div>
        )}
        {date && person !== user.id && (
          <p>
            {date}：
            {claims.find((c) => c.date === date)
              ? travelStatusLabels[claims.find((c) => c.date === date)!.status]
              : '交通費の登録はありません'}
          </p>
        )}
        {person === user.id && isParticipant(user) && (
          <NoTravelDeclaration key={user.id + month} month={month} />
        )}
        <p>
          承認済み合計：
          {yen(
            claims
              .filter((c) => c.status === 'APPROVED')
              .reduce((sum, c) => sum + travelTotal(c), 0),
          )}
          （承認済みのみ）
        </p>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>利用日</th>
                <th>経路</th>
                <th>区分</th>
                <th>バス・片道</th>
                <th>電車・片道</th>
                <th>駐車場・1日</th>
                <th>合計</th>
                <th>状態</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              {claims.map((c) => (
                <tr key={c.id}>
                  <td>{c.date}</td>
                  <td>
                    {c.departure} → {c.arrival}
                  </td>
                  <td>{c.trip === 'ROUND_TRIP' ? '往復' : '片道'}</td>
                  <td>{yen(c.busFare)}</td>
                  <td>{yen(c.trainFare)}</td>
                  <td>{yen(c.parkingFee)}</td>
                  <td>{yen(travelTotal(c))}</td>
                  <td>{travelStatusLabels[c.status]}</td>
                  <td>
                    {c.userId === user.id && c.status !== 'APPROVED' && (
                      <Button
                        variant="outline"
                        onClick={() => {
                          setDate(c.date);
                          window.scrollTo({ top: 0, behavior: 'smooth' });
                        }}
                      >
                        編集
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!claims.length && <p>この月の交通費はありません。</p>}
      </section>
    </>
  );
}
function TravelForm({ date, saved }: { date: string; saved?: TravelClaim }) {
  const { state, user, act, busy } = useStore();
  const [route, setRoute] = useState<TravelRoute>(saved ?? emptyRoute());
  const [selectedRoute, setSelectedRoute] = useState('');
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState('');
  const [message, setMessage] = useState('');
  const templates = state.travelTemplates.filter((t) => t.userId === user.id);
  async function save(kind: string) {
    setMessage('');
    try {
      const fields: TravelRoute = {
        departure: route.departure.trim(),
        arrival: route.arrival.trim(),
        trip: route.trip,
        busFare: route.busFare,
        trainFare: route.trainFare,
        parkingFee: route.parkingFee,
      };
      if (kind === 'template') {
        const label = name.trim();
        await act({
          type: 'travelTemplate',
          payload: { item: { ...fields, id: `${user.id}_${label}`, userId: user.id, name: label } },
        });
        setMessage('経路を保存しました。同じ名前で保存すると更新されます。');
      } else {
        await act({
          type: 'travelClaim',
          payload: {
            item: {
              ...fields,
              id: `${user.id}_${date}`,
              userId: user.id,
              date,
              status: kind === 'submit' ? 'SUBMITTED' : 'DRAFT',
            },
          },
        });
        setMessage(kind === 'submit' ? '申請しました。' : '下書きを保存しました。');
      }
    } catch (e) {
      setMessage((e as Error).message);
    }
  }
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void save((e.nativeEvent as SubmitEvent).submitter?.getAttribute('value') ?? 'draft');
      }}
    >
      <p>保存した経路を選ぶか、新しい経路を追加してください。1日1件の申請です。</p>
      {saved && <p role="status">保存状態：{travelStatusLabels[saved.status]}</p>}
      <fieldset
        disabled={saved?.status === 'APPROVED'}
        style={{ border: 0, padding: 0, margin: 0 }}
      >
        <Field label="保存した経路を選択">
          <select
            value={selectedRoute}
            onChange={(e) => {
              const t = templates.find((t) => t.id === e.target.value);
              if (t) {
                setRoute(t);
                setName(t.name);
                setSelectedRoute(t.id);
                setEditing(false);
              }
            }}
          >
            <option value="">経路を選択</option>
            {templates.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </Field>
        <div className="form-actions">
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setRoute(emptyRoute());
              setName('');
              setSelectedRoute('');
              setEditing(true);
            }}
          >
            新しく追加する
          </Button>
          {(saved || selectedRoute) && (
            <Button type="button" variant="outline" onClick={() => setEditing(!editing)}>
              {editing ? '経路の入力を閉じる' : '経路を編集'}
            </Button>
          )}
        </div>
        {(saved || selectedRoute || editing) && (
          <>
            {editing ? (
              <>
                <div className="form-grid">
                  <Field label="出発地">
                    <input
                      required
                      maxLength={200}
                      value={route.departure}
                      onChange={(e) => setRoute({ ...route, departure: e.target.value })}
                    />
                  </Field>
                  <Field label="到着地">
                    <input
                      required
                      maxLength={200}
                      value={route.arrival}
                      onChange={(e) => setRoute({ ...route, arrival: e.target.value })}
                    />
                  </Field>
                  <Field label="片道・往復">
                    <select
                      value={route.trip}
                      onChange={(e) =>
                        setRoute({ ...route, trip: e.target.value as TravelRoute['trip'] })
                      }
                    >
                      <option value="ONE_WAY">片道</option>
                      <option value="ROUND_TRIP">往復</option>
                    </select>
                  </Field>
                  {(
                    [
                      ['busFare', 'バス代（片道・円）'],
                      ['trainFare', '電車代（片道・円）'],
                      ['parkingFee', '駐車場代（1日分・円）'],
                    ] as const
                  ).map(([key, label]) => (
                    <Field key={key} label={label}>
                      <input
                        type="number"
                        required
                        min={0}
                        max={1000000}
                        step={1}
                        value={Number.isNaN(route[key]) ? '' : route[key]}
                        onChange={(e) => setRoute({ ...route, [key]: e.target.valueAsNumber })}
                      />
                    </Field>
                  ))}
                </div>
                <p>往復は（バス代＋電車代）× 2 ＋ 駐車場代。利用しない項目は0円にしてください。</p>
                <p aria-label="交通費合計">
                  <strong>
                    合計：{Number.isFinite(travelTotal(route)) ? yen(travelTotal(route)) : '—'}
                  </strong>
                </p>
                <Field label="よく使う経路の名前">
                  <input
                    maxLength={100}
                    placeholder="例：九工大からMID."
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                  />
                </Field>
                <Button
                  type="submit"
                  value="template"
                  variant="outline"
                  disabled={busy || !name.trim()}
                >
                  この経路を保存
                </Button>
              </>
            ) : (
              <div className="travel-route-summary">
                <strong>
                  {route.departure} → {route.arrival}
                </strong>
                <span>
                  {route.trip === 'ROUND_TRIP' ? '往復' : '片道'} · {yen(travelTotal(route))}
                </span>
              </div>
            )}
            <Notice text={message} />
            <div className="form-actions">
              <Button type="submit" value="draft" variant="outline" disabled={busy}>
                {saved?.status === 'SUBMITTED' ? '下書きに戻す' : '下書き保存'}
              </Button>
              <Button type="submit" value="submit" disabled={busy}>
                交通費を申請
              </Button>
            </div>
          </>
        )}
      </fieldset>
      {saved?.status === 'APPROVED' && (
        <p>
          {saved.departure} → {saved.arrival} · {yen(travelTotal(saved))}
          （承認済みのため変更できません）
        </p>
      )}
    </form>
  );
}

function NoTravelDeclaration({ month }: { month: string }) {
  const { state, user, act, busy } = useStore();
  const [message, setMessage] = useState('');
  const hasClaims = state.travelClaims.some(
    (c) => c.userId === user.id && c.date.startsWith(`${month}-`),
  );
  const declared = state.travelDeclarations.some(
    (d) => d.userId === user.id && d.month === month && d.status === 'NONE',
  );
  const noTravel = declared && !hasClaims;
  return (
    <div className="no-travel-declaration">
      <div>
        <strong>
          {month}の交通費：{noTravel ? 'なし・申告済み' : hasClaims ? '記録あり' : '未申告'}
        </strong>
        <p>
          {hasClaims
            ? 'この月には交通費の記録があります。下書きは申請を完了してください。'
            : '交通費が発生していない月は「交通費なし」を申告してください。あとから交通費を登録すると、この申告は自動で取り消されます。'}
        </p>
      </div>
      <Button
        variant="outline"
        disabled={busy || (hasClaims && !declared)}
        onClick={async () => {
          setMessage('');
          try {
            await act({
              type: 'travelDeclaration',
              payload: { month, status: declared ? 'CANCELLED' : 'NONE' },
            });
            setMessage(
              declared ? '交通費なしの申告を取り消しました。' : '交通費なしを申告しました。',
            );
          } catch (e) {
            setMessage((e as Error).message);
          }
        }}
      >
        {declared ? '交通費なしの申告を取り消す' : 'この月は交通費なしと申告'}
      </Button>
      <Notice text={message} />
    </div>
  );
}
