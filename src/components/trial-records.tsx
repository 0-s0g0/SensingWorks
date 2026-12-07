'use client';
import { useState } from 'react';
import { isParticipant } from '@/lib/domain';
import { useStore } from '@/lib/store';
import { format } from '@/lib/time';
import { trialDescription, trialPointCents, type TrialRecord } from '@/lib/trials';
import { AccordionCard } from './ui/accordion-card';
import { Button } from './ui/button';
import { Field, Notice } from './ui/primitives';

export function TrialRecords() {
  const { state, user, act, busy } = useStore();
  const [date, setDate] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [userId, setUserId] = useState('');
  const [driving, setDriving] = useState('');
  const [passenger, setPassenger] = useState('');
  const [other, setOther] = useState('');
  const [rate, setRate] = useState('');
  const [description, setDescription] = useState('');
  const [editing, setEditing] = useState<TrialRecord | null>(null);
  const [message, setMessage] = useState('');
  const participants = state.users.filter((u) => isParticipant(u) && u.active);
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
    <AccordionCard title="実証ポイント">
      <p>
        実証日と参加者を選び、運転・同乗・その他の合計時間を入力します。同じ人が複数の役割を担当した場合は、それぞれ入力できます。
      </p>
      {user.role === 'ADMIN' && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const item: TrialRecord = {
              id: editing?.id ?? crypto.randomUUID(),
              date,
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
                reset();
                setMessage('実証記録を保存しました。');
              })
              .catch((error) => setMessage(error.message));
          }}
        >
          <div className="form-grid">
            <Field label="実証日">
              <input type="date" required value={date} onChange={(e) => setDate(e.target.value)} />
            </Field>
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
              <Button variant="outline" onClick={() => edit(t)}>
                編集
              </Button>
            )}
          </div>
        ))}
    </AccordionCard>
  );
}
