import type { PointAward, Profile } from './domain';
import { awardDate, noCap } from './points';
import { linePoints, pointYen, termsStartDate, usesTerms, type StatementLine } from './rewards';
export type PaymentCalculation = {
  points: number;
  rawVariable: number;
  variable: number;
  workAmount: number;
  total: number;
  /** 報酬条件方式の明細のみ：固定委託料。workAmount＝固定委託料＋変動委託料です。 */
  fixedFee?: number;
};
export type PaymentStatement = {
  id: string;
  userId: string;
  periodStart: string;
  periodEnd: string;
  aiFee: number;
  travelCost: number;
  pointRate: number;
  variableCap: number;
  // Optional for legacy statements, which used automatic calculation only.
  amountMode?: 'points' | 'manual';
  manualAmount?: number | null;
  changeReason?: string;
  roleAtSave?: Profile['role'];
  calculation?: PaymentCalculation;
  /** 'terms'＝報酬条件方式（確定したポイント×単価）。未設定は旧方式（週次の採点など）です。 */
  method?: 'terms';
  /** 報酬条件方式：固定委託料（継続参画・役割に応じた基本業務等の対価）。 */
  fixedFee?: number;
  /** 報酬条件方式：発行時点の確定ポイント・対象条件・訂正の写し。発行後は元データを編集しても変わりません。 */
  lines?: StatementLine[];
  revision?: number;
  updatedBy?: string;
  updatedAt?: string;
};
export type PaymentRevision = {
  id: string;
  statementId: string;
  before: Omit<PaymentStatement, 'id'> | null;
  after: Omit<PaymentStatement, 'id'>;
};
export const defaultAmountMode = (role: Profile['role']) =>
  role === 'OWNER' || role === 'LEADER' ? 'manual' : 'points';
export const hasManualAmount = (p: PaymentStatement) =>
  p.amountMode === 'manual' && p.manualAmount != null;
export function validPaymentDate(value: string) {
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 10) === value
  );
}
const monthEnd = (month: string) => {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
};
export function validatePayment(p: PaymentStatement) {
  if (
    !validPaymentDate(p.periodStart) ||
    !validPaymentDate(p.periodEnd) ||
    p.periodStart > p.periodEnd
  )
    throw Error('支払い対象期間を正しい日付・順序で入力してください。');
  for (const value of [
    p.aiFee,
    p.travelCost,
    p.pointRate,
    p.variableCap,
    ...(p.manualAmount == null ? [] : [p.manualAmount]),
  ])
    if (!Number.isSafeInteger(value) || value < 0 || value > 100000000)
      throw Error('金額・単価・上限は0〜100,000,000円の整数で入力してください。');
  if (p.amountMode !== undefined && !['points', 'manual'].includes(p.amountMode))
    throw Error('金額の決定方法が不正です。');
  if (p.manualAmount != null && p.amountMode !== 'manual')
    throw Error('手動金額は手動設定を選択したときのみ入力できます。');
  if (
    p.changeReason !== undefined &&
    (typeof p.changeReason !== 'string' || p.changeReason.length > 1000)
  )
    throw Error('変更理由は1,000文字以内で入力してください。');
  if (hasManualAmount(p) && !p.changeReason?.trim())
    throw Error('手動設定の変更理由を入力してください。');
  if (p.id !== `${p.userId}_${p.periodStart}_${p.periodEnd}`) throw Error('明細IDが不正です。');
  if (p.method === 'terms') {
    const month = p.periodStart.slice(0, 7);
    if (
      !usesTerms(month) ||
      p.periodStart !== `${month}-01` ||
      p.periodEnd !== monthEnd(month) ||
      p.periodStart < termsStartDate
    )
      throw Error('報酬条件方式の明細は、1か月分（月初〜月末）で作成してください。');
    if (!Number.isSafeInteger(p.fixedFee) || p.fixedFee! < 0 || p.fixedFee! > 100000000)
      throw Error('固定委託料は0〜100,000,000円の整数で入力してください。');
    if (p.pointRate !== pointYen) throw Error(`単価は1ポイント＝${pointYen}円です。`);
    if (p.amountMode === 'manual' || p.manualAmount != null)
      throw Error('報酬条件方式では手動の金額は使用できません。');
    if (!Array.isArray(p.lines)) throw Error('明細の内訳がありません。');
  }
}
export function calculatePayment(p: PaymentStatement, awards: PointAward[]): PaymentCalculation {
  validatePayment(p);
  // 週次の点数は週の開始日、その他加算は対象月の1日で数えます。
  const points = awards
    .filter(
      (a) => a.userId === p.userId && awardDate(a) >= p.periodStart && awardDate(a) <= p.periodEnd,
    )
    .reduce((sum, a) => sum + a.points, 0);
  const rawVariable = points * p.pointRate;
  if (!Number.isSafeInteger(points) || !Number.isSafeInteger(rawVariable))
    throw Error('計算可能な金額の範囲を超えています。');
  const variable = Math.min(rawVariable, p.variableCap);
  const workAmount = hasManualAmount(p) ? p.manualAmount! : variable;
  return { points, rawVariable, variable, workAmount, total: p.aiFee + p.travelCost + workAmount };
}
/** 報酬条件方式：固定委託料＋（確定ポイント×単価）＋交通費＋AI利用料。 */
export function calculateTermsPayment(p: PaymentStatement): PaymentCalculation {
  validatePayment(p);
  const points = linePoints(p.lines ?? []);
  const rawVariable = Math.round(points * pointYen);
  if (!Number.isFinite(points) || !Number.isSafeInteger(rawVariable))
    throw Error('計算可能な金額の範囲を超えています。');
  const workAmount = p.fixedFee! + rawVariable;
  const total = p.aiFee + p.travelCost + workAmount;
  if (total < 0) throw Error('訂正額が当月の報酬を超えています。個別に精算してください。');
  return { points, rawVariable, variable: rawVariable, workAmount, total, fixedFee: p.fixedFee! };
}
export function savedPaymentResult(p: PaymentStatement, awards: PointAward[]) {
  return (
    p.calculation ?? (p.method === 'terms' ? calculateTermsPayment(p) : calculatePayment(p, awards))
  );
}
export function preparePayment(
  p: PaymentStatement,
  awards: PointAward[],
  role: Profile['role'],
  actorId: string,
  now: string,
  revision: number,
  lines?: StatementLine[],
  /** 新方式の開始月以降でも、旧方式で発行済みの明細だけは、理由付きで再発行（訂正）できます。 */
  legacyReissue = false,
): PaymentStatement {
  if (!legacyReissue && p.periodEnd >= termsStartDate && usesTerms(p.periodStart.slice(0, 7))) {
    const draft: PaymentStatement = {
      id: p.id,
      userId: p.userId,
      periodStart: p.periodStart,
      periodEnd: p.periodEnd,
      aiFee: p.aiFee,
      travelCost: p.travelCost,
      pointRate: pointYen,
      variableCap: noCap,
      amountMode: 'points',
      manualAmount: null,
      method: 'terms',
      fixedFee: p.fixedFee ?? 0,
      lines: lines ?? [],
    };
    const calculation = calculateTermsPayment(draft);
    return {
      ...draft,
      changeReason: p.changeReason?.trim() || '確定したポイントから作成',
      roleAtSave: role,
      calculation,
      revision,
      updatedBy: actorId,
      updatedAt: now,
    };
  }
  if (p.periodEnd >= termsStartDate && !legacyReissue)
    throw Error('この期間の明細は、報酬条件方式（確定したポイント）で作成してください。');
  if (role === 'LEADER' && !hasManualAmount(p))
    throw Error('LEADERの作業報酬は定額を入力してください。');
  const calculation = calculatePayment(p, awards);
  return {
    id: p.id,
    userId: p.userId,
    periodStart: p.periodStart,
    periodEnd: p.periodEnd,
    aiFee: p.aiFee,
    travelCost: p.travelCost,
    pointRate: p.pointRate,
    variableCap: p.variableCap,
    amountMode: p.amountMode ?? 'points',
    manualAmount: p.manualAmount ?? null,
    changeReason: p.changeReason?.trim() || 'ポイントから自動計算',
    roleAtSave: role,
    calculation,
    revision,
    updatedBy: actorId,
    updatedAt: now,
  };
}
