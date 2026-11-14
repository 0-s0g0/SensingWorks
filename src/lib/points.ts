import type { PointAward, State } from './domain';
import { format } from './time';

/** 1ptは1円です。月の上限と繰り越しは、すべてこのポイントで管理します。 */
export type MonthlySetting = { id: string; cap: number };
export type MemberMonthSetting = {
  id: string;
  userId: string;
  month: string;
  /** 設定すると、その月の全体の上限の代わりにこの値を使います。 */
  capOverride: number | null;
  /** 上限に上乗せするポイントです。 */
  extra: number;
};
export type PointFlow = {
  month: string;
  /** 当月に獲得した点数 */
  earned: number;
  /** 前月から繰り越してきた点数 */
  carriedIn: number;
  /** 繰り越し＋当月獲得 */
  available: number;
  /** 当月の上限。null は上限なし（上限の設定が始まる前の月） */
  cap: number | null;
  /** 当月に支払う点数 */
  payable: number;
  /** 上限を超えて翌月へ繰り越す点数 */
  carryOut: number;
};

export const noCap = 100000000;
export const validMonth = (value: string) =>
  /^\d{4}-(0[1-9]|1[0-2])$/.test(value) &&
  Number.isFinite(Date.parse(`${value}-01`)) &&
  new Date(`${value}-01`).toISOString().slice(0, 7) === value;
export const memberMonthId = (userId: string, month: string) => `${userId}_${month}`;
export const nextMonth = (month: string) => {
  const [y, m] = month.split('-').map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
};
export const awardMonth = (award: PointAward) => format(award.awardedAt, 'yyyy-MM-dd').slice(0, 7);
export const earnedInMonth = (awards: PointAward[], userId: string, month: string) =>
  awards
    .filter((a) => a.userId === userId && awardMonth(a) === month)
    .reduce((sum, a) => sum + a.points, 0);

type Settings = Pick<State, 'monthlySettings' | 'memberMonthSettings' | 'pointAwards'>;

/** その月の全体の上限です。未設定の月は、直前に設定した月の値を引き継ぎます。 */
export function baseCap(settings: Pick<State, 'monthlySettings'>, month: string): number | null {
  const found = settings.monthlySettings
    .filter((s) => s.id <= month)
    .sort((a, b) => b.id.localeCompare(a.id))[0];
  return found ? found.cap : null;
}

/** その人のその月の上限です（個別設定 → 全体の上限、その後に上乗せ）。 */
export function capFor(settings: Settings, userId: string, month: string): number | null {
  const base = baseCap(settings, month);
  const personal = settings.memberMonthSettings.find((s) => s.id === memberMonthId(userId, month));
  const cap = personal?.capOverride ?? base;
  return cap === null ? null : cap + (personal?.extra ?? 0);
}

/**
 * 月ごとの獲得・繰り越し・上限・支払対象を、最初に上限を設定した月から順に計算します。
 * 上限を設定した月より前は上限なしで、獲得した点数はすべてその月に支払い、繰り越しはありません。
 */
export function pointFlow(settings: Settings, userId: string, month: string): PointFlow {
  const first = settings.monthlySettings.map((s) => s.id).sort()[0];
  let carry = 0;
  if (first && first <= month) {
    for (let m = first; m < month; m = nextMonth(m)) {
      const available = carry + earnedInMonth(settings.pointAwards, userId, m);
      const cap = capFor(settings, userId, m);
      carry = available - (cap === null ? available : Math.min(available, cap));
    }
  }
  const earned = earnedInMonth(settings.pointAwards, userId, month);
  const available = carry + earned;
  const cap = first && first <= month ? capFor(settings, userId, month) : null;
  const payable = cap === null ? available : Math.min(available, cap);
  return {
    month,
    earned,
    carriedIn: carry,
    available,
    cap,
    payable,
    carryOut: available - payable,
  };
}

/** 対象期間が1か月ちょうど（月初〜月末）なら、その月（YYYY-MM）を返します。 */
export function wholeMonth(periodStart: string, periodEnd: string): string | null {
  const month = periodStart.slice(0, 7);
  if (!validMonth(month) || periodStart !== `${month}-01`) return null;
  const last = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0))
    .toISOString()
    .slice(0, 10);
  return periodEnd === last ? month : null;
}
