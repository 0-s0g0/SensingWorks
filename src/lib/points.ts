import type { PointAward } from './domain';
import { format } from './time';

/** 週次の点数の満点です。 */
export const weekMaxPoints = 100;
/** 1ptあたりの金額（円）の初期値です。明細ごとに変更できます。 */
export const defaultPointRate = 100;
/** 変動費に上限をかけない場合の値です（明細の上限欄の最大値）。 */
export const noCap = 100000000;

export const validMonth = (value: string) =>
  /^\d{4}-(0[1-9]|1[0-2])$/.test(value) &&
  Number.isFinite(Date.parse(`${value}-01`)) &&
  new Date(`${value}-01`).toISOString().slice(0, 7) === value;
export const weeklyAwardId = (userId: string, weekStart: string) => `weekly_${userId}_${weekStart}`;
export const extraAwardId = (userId: string, month: string) => `extra_${userId}_${month}`;

/**
 * 点数をどの日に数えるかです。
 * 週次の点数は週の開始日（月曜日）、その他加算は対象月の1日、
 * 以前の中工程の点数は付与日（日本時間）で数えます。
 * 明細を翌月に作っても、点数は対象の週・月に入ります。
 */
export const awardDate = (award: PointAward) =>
  award.weekStart ?? award.countedOn ?? format(award.awardedAt, 'yyyy-MM-dd');

/** 期間（開始日・終了日を含む）に月曜日がある週の開始日を、順に返します。 */
export function weeksIn(periodStart: string, periodEnd: string): string[] {
  const weeks: string[] = [];
  const day = new Date(`${periodStart}T00:00:00Z`);
  if (Number.isNaN(day.getTime())) return weeks;
  while (day.getUTCDay() !== 1) day.setUTCDate(day.getUTCDate() + 1);
  for (; day.toISOString().slice(0, 10) <= periodEnd; day.setUTCDate(day.getUTCDate() + 7))
    weeks.push(day.toISOString().slice(0, 10));
  return weeks;
}
