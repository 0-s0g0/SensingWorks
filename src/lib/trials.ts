import { validPaymentDate } from './payment';

export type TrialRecord = {
  id: string;
  date: string;
  userId: string;
  drivingHours: number;
  passengerHours: number;
  otherHours: number;
  otherRate: number;
  otherDescription: string;
  createdBy: string;
  createdAt: string;
};

export function validateTrial(t: TrialRecord) {
  if (!validPaymentDate(t.date) || !t.userId || !t.id || !t.createdBy)
    throw Error('実証日と参加者を選択してください。');
  for (const n of [t.drivingHours, t.passengerHours, t.otherHours])
    if (!Number.isFinite(n) || n < 0 || n > 24 || Math.abs(n * 100 - Math.round(n * 100)) > 1e-7)
      throw Error('時間は0〜24の小数第2位まで入力してください。');
  if (![t.drivingHours, t.passengerHours, t.otherHours].some((n) => n > 0))
    throw Error('時間を入力してください。');
  if (!Number.isSafeInteger(t.otherRate) || t.otherRate < 0 || t.otherRate > 1000000)
    throw Error('その他の単価は0以上の整数で入力してください。');
  if (t.otherHours > 0 && !t.otherDescription.trim())
    throw Error('その他の内容を入力してください。');
  if (t.otherDescription.length > 500) throw Error('その他の内容は500文字以内にしてください。');
}

export function trialPointCents(t: TrialRecord) {
  return (
    15 * Math.round(t.drivingHours * 100) +
    12 * Math.round(t.passengerHours * 100) +
    t.otherRate * Math.round(t.otherHours * 100)
  );
}

export function trialDescription(t: TrialRecord) {
  return [
    t.drivingHours ? `運転 15pt × ${t.drivingHours}h` : '',
    t.passengerHours ? `同乗 12pt × ${t.passengerHours}h` : '',
    t.otherHours ? `その他（${t.otherDescription}） ${t.otherRate}pt × ${t.otherHours}h` : '',
  ]
    .filter(Boolean)
    .join('、');
}
