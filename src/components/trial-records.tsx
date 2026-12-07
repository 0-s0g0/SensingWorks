'use client';
import { useState } from 'react';
import { isParticipant } from '@/lib/domain';
import { useStore } from '@/lib/store';
import { format } from '@/lib/time';
import { trialDescription, trialPointCents, type TrialRecord } from '@/lib/trials';
import { Button } from './ui/button';
import { Field, Notice, PageHeading } from './ui/primitives';

export function TrialRecords() {
  const { state, user, act, busy } = useStore();
  const [date, setDate] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [open, setOpen] = useState(false);
  const [newDate, setNewDate] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [userId, setUserId] = useState('');
  const [driving, setDriving] = useState('');
  const [passenger, setPassenger] = useState('');
  const [other, setOther] = useState('');
  const [rate, setRate] = useState('');
  const [description, setDescription] = useState('');
  const [editing, setEditing] = useState<TrialRecord | null>(null);
  const [editDate, setEditDate] = useState('');
  const [message, setMessage] = useState('');
  const participants = state.users.filter((u) => isParticipant(u) && u.active);
  const dates = [
    ...new Set([...state.trialRecords.map((t) => t.date), ...(open ? [date] : [])]),
  ].sort((a, b) => b.localeCompare(a));
  const reset = () => {
    setEditing(null);
    setDriving('');
    setPassenger('');
    setOther('');
    setRate('');
    setDescription('');
  };
  const edit = (item: TrialRecord) => {
    setEditing(item);
    setEditDate(item.date);
    setDate(item.date);
    setUserId(item.userId);
    setDriving(item.drivingHours ? String(item.drivingHours) : '');
    setPassenger(item.passengerHours ? String(item.passengerHours) : '');
    setOther(item.otherHours ? String(item.otherHours) : '');
    setRate(item.otherRate ? String(item.otherRate) : '');
    setDescription(item.otherDescription);
    setMessage('');
  };
  return (
    <>
      <PageHeading
        eyebrow="TRIAL"
        title="実証"
        description="実証日を開いて、参加者と時間を記録します。"
      />
      <section className="panel detail-section" aria-label="実証日の一覧">
        <h2>実証日</h2>
        <div className="form-actions">
          <Field label="新しい実証日">
            <input type="date" value={newDate} onChange={(e) => setNewDate(e.target.value)} />
          </Field>
          <Button
            type="button"
            disabled={!newDate}
            onClick={() => {
              setDate(newDate);
              setOpen(true);
              reset();
              setMessage('');
            }}
          >
            この日を開く
          </Button>
        </div>
        {dates.length === 0 && <p>記録済みの実証日はまだありません。</p>}
        {dates.map((day) => (
          <div key={day} className="trial-date-row">
            <button
              type="button"
              className="trial-date-toggle"
              aria-expanded={open && date === day}
              onClick={() => {
                const isOpen = open && date === day;
                setDate(day);
                setOpen(!isOpen);
                reset();
                setMessage('');
              }}
            >
              {day}　{state.trialRecords.filter((t) => t.date === day).length}件　
              {open && date === day ? '閉じる' : '開く'}
            </button>
            {open && date === day && (
              <section className="panel detail-section">
                <h2>{date} の実証</h2>
                <p>
                  実証日と参加者を選び、運転・同乗・その他の合計時間を入力します。同じ人が複数の役割を担当した場合は、それぞれ入力できます。
                </p>
                {user.role === 'ADMIN' && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const item: TrialRecord = {
                        id: editing?.id ?? crypto.randomUUID(),
                        date: editing ? editDate : date,
                        userId: userId || participants[0]?.id || '',
                        drivingHours: Number(driving || 0),
                        passengerHours: Number(passenger || 0),
                        otherHours: Number(other || 0),
                        otherRate: Number(rate || 0),
                        otherDescription: description,
                        createdBy: user.id,
                        createdAt: editing?.createdAt ?? '',
                      };
                      setMessage('');
                      void act({ type: 'trialSave', payload: { item } })
                        .then(() => {
                          setDate(item.date);
                          reset();
                          setMessage('実証記録を保存しました。');
                        })
                        .catch((error) => setMessage(error.message));
                    }}
                  >
                    <div className="form-grid">
                      {editing && (
                        <Field label="実証日を変更">
                          <input
                            type="date"
                            required
                            value={editDate}
                            onChange={(e) => setEditDate(e.target.value)}
                          />
                        </Field>
                      )}
                      <Field label="参加者">
                        <select
                          value={userId || participants[0]?.id || ''}
                          required
                          onChange={(e) => setUserId(e.target.value)}
                        >
                          {participants.map((p) => (
                            <option value={p.id} key={p.id}>
                              {p.name}
                            </option>
                          ))}
                        </select>
                      </Field>
                      <Field label="運転（15pt / 時間）">
                        <input
                          type="number"
                          min="0"
                          max="24"
                          step="0.01"
                          value={driving}
                          onChange={(e) => setDriving(e.target.value)}
                          placeholder="時間"
                        />
                      </Field>
                      <Field label="同乗（12pt / 時間）">
                        <input
                          type="number"
                          min="0"
                          max="24"
                          step="0.01"
                          value={passenger}
                          onChange={(e) => setPassenger(e.target.value)}
                          placeholder="時間"
                        />
                      </Field>
                      <Field label="その他の内容">
                        <input
                          maxLength={500}
                          value={description}
                          onChange={(e) => setDescription(e.target.value)}
                        />
                      </Field>
                      <Field label="その他の単価（pt / 時間）">
                        <input
                          type="number"
                          min="0"
                          max="1000000"
                          step="1"
                          value={rate}
                          onChange={(e) => setRate(e.target.value)}
                        />
                      </Field>
                      <Field label="その他の時間">
                        <input
                          type="number"
                          min="0"
                          max="24"
                          step="0.01"
                          value={other}
                          onChange={(e) => setOther(e.target.value)}
                        />
                      </Field>
                    </div>
                    <div className="form-actions">
                      <Button disabled={busy} type="submit">
                        {editing ? '変更を保存' : '参加者を追加'}
                      </Button>
                      {editing && (
                        <Button type="button" variant="outline" onClick={reset}>
                          キャンセル
                        </Button>
                      )}
                    </div>
                  </form>
                )}
                <Notice text={message} />
                <p>
                  記録は実証日の月に計上します。明細発行後の追加・変更は、明細を訂正して再発行すると反映されます。
                </p>
                {[...state.trialRecords]
                  .filter((t) => t.date === date)
                  .sort((a, b) => b.date.localeCompare(a.date))
                  .map((t) => (
                    <div className="travel-detail-row" key={t.id}>
                      <div>
                        <strong>
                          {t.date} · {state.users.find((u) => u.id === t.userId)?.name ?? t.userId}
                        </strong>
                        <p>
                          {trialDescription(t)} ＝ {trialPointCents(t) / 100} pt
                        </p>
                      </div>
                      {user.role === 'ADMIN' && t.createdBy === user.id && (
                        <div className="form-actions">
                          <Button variant="outline" onClick={() => edit(t)}>
                            編集
                          </Button>
                          <Button
                            variant="outline"
                            disabled={busy}
                            onClick={() => {
                              const name =
                                state.users.find((u) => u.id === t.userId)?.name ?? t.userId;
                              if (
                                !window.confirm(
                                  `${t.date}の${name}さんの実証記録を削除しますか？ 発行済み明細は自動では変わりません。`,
                                )
                              )
                                return;
                              setMessage('');
                              void act({ type: 'trialDelete', payload: { id: t.id } })
                                .then(() => {
                                  if (editing?.id === t.id) reset();
                                  setMessage('実証記録を削除しました。');
                                })
                                .catch((error) => setMessage(error.message));
                            }}
                          >
                            削除
                          </Button>
                        </div>
                      )}
                    </div>
                  ))}
                {state.trialRecords.every((t) => t.date !== date) && (
                  <p>この日の実証記録はまだありません。</p>
                )}
              </section>
            )}
          </div>
        ))}
      </section>
    </>
  );
}
