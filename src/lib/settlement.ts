import { endOfMonth } from 'date-fns';
import { compareUsers, isParticipant, type State } from './domain';
import { savedPaymentResult, validPaymentDate } from './payment';
import { awardDate } from './points';
import {
  fixedPayRole,
  linePoints,
  openRewards,
  statementLines,
  trialLines,
  usesTerms,
  type RewardStatus,
  type StatementLine,
} from './rewards';
import { format, jstDate } from './time';
import { approvedTravelTotal } from './travel';

export function monthPeriod(month: string) {
  const start = `${month}-01`;
  if (!validPaymentDate(start)) throw Error('対象月を確認してください。');
  return { start, end: format(endOfMonth(jstDate(start)), 'yyyy-MM-dd') };
}

/** 前回までの明細の固定委託料（新しい明細の初期値）。 */
export const suggestedFixedFee = (state: State, userId: string) =>
  state.paymentStatements
    .filter((p) => p.userId === userId && p.method === 'terms')
    .sort((a, b) => a.periodStart.localeCompare(b.periodStart))
    .at(-1)?.fixedFee ?? 0;

export function monthlySettlement(state: State, month: string) {
  const { start, end } = monthPeriod(month);
  const monthUsesTerms = usesTerms(month);
  return state.users
    .filter((u) => isParticipant(u))
    .map((person) => {
      const claims = state.travelClaims.filter(
        (c) => c.userId === person.id && c.date >= start && c.date <= end,
      );
      const statement = state.paymentStatements.find(
        (p) => p.userId === person.id && p.periodStart === start && p.periodEnd === end,
      );
      // 新方式の開始月以降でも、旧方式で発行済みの明細がある月は、その明細のとおり旧方式で表示します。
      const termsMonth = monthUsesTerms && (!statement || statement.method === 'terms');
      // 旧方式（週次の採点など）の記録は、新方式の月には計上しません。
      const awards = termsMonth
        ? []
        : state.pointAwards.filter(
            (a) => a.userId === person.id && awardDate(a) >= start && awardDate(a) <= end,
          );
      // LEADERは固定委託料のみ。ポイントは数えず、明細では「-」で表示します。
      const fixedRole = termsMonth && fixedPayRole(person.role);
      const lines: StatementLine[] = termsMonth
        ? fixedRole
          ? trialLines(state, person.id, month)
          : statementLines(state, person.id, month)
        : [];
      const fixedPay =
        fixedRole && lines.length === 0 && !statement?.lines?.some((l) => l.kind === 'trial');
      const trialPoints = linePoints(trialLines(state, person.id, month));
      const savedTrialPoints =
        statement?.method === 'terms'
          ? linePoints((statement.lines ?? []).filter((l) => l.kind === 'trial'))
          : null;
      const declaration = state.travelDeclarations.find(
        (d) => d.userId === person.id && d.month === month,
      );
      const noTravel = declaration?.status === 'NONE' && claims.length === 0;
      const travel = approvedTravelTotal(claims, person.id, start, end);
      const draftCount = claims.filter((c) => c.status === 'DRAFT').length;
      const result = statement ? savedPaymentResult(statement, awards) : undefined;
      // 発行済みの明細に加えた「その他」のポイントは、確定ポイントの再計算（ずれの判定）に含めます。
      const savedOther = (statement?.lines ?? [])
        .filter((l) => l.kind === 'other')
        .reduce((n, l) => n + l.points, 0);
      const livePoints = termsMonth
        ? linePoints(lines) + savedOther
        : awards.reduce((sum, a) => sum + a.points, 0);
      const open = termsMonth ? openRewards(state, person.id) : [];
      const counts: Record<RewardStatus, number> = {
        DRAFT: 0,
        AWAITING_ACK: 0,
        NOT_SUBMITTED: 0,
        REVISION: 0,
        AWAITING_REVIEW: 0,
        CONFIRMED: 0,
      };
      for (const { status } of open) counts[status]++;
      const dueOpen = open.filter(
        ({ term, status }) =>
          status !== 'DRAFT' &&
          ((term.proposed ?? term.effective)?.deadline ?? '9999-12-31') <= end,
      );
      const paymentState = statement
        ? state.paymentStates.find((x) => x.id === statement.id)
        : undefined;
      const issues: string[] = [];
      if (statement?.calculation && statement.calculation.points !== livePoints)
        issues.push(termsMonth ? '発行後にポイントの確定・訂正あり' : '保存後にポイント変更あり');
      if (statement && savedTrialPoints !== null && savedTrialPoints !== trialPoints)
        issues.push('実証ポイントに差額あり');
      if (statement && statement.travelCost !== travel) issues.push('交通費に差額あり');
      if (!statement) issues.push('明細未作成');
      if (draftCount) issues.push(`交通費の下書き ${draftCount}件`);
      const awaiting = claims.filter((c) => c.status === 'SUBMITTED').length;
      const rejected = claims.filter((c) => c.status === 'REJECTED').length;
      if (awaiting) issues.push(`交通費の承認待ち ${awaiting}件`);
      if (rejected) issues.push(`交通費の不承認 ${rejected}件`);
      if (!noTravel && !claims.some((c) => c.status !== 'DRAFT')) issues.push('交通費の申告待ち');
      if (declaration?.status === 'NONE' && claims.length > 0)
        issues.push('交通費なしの申告と記録が不一致');
      if (termsMonth) {
        // 確認待ち・差し戻し・期限が来た未提出は、月をまたいでも見えるようにします。
        if (counts.AWAITING_REVIEW) issues.push(`成果の確認待ち ${counts.AWAITING_REVIEW}件`);
        if (counts.REVISION) issues.push(`差し戻し中 ${counts.REVISION}件`);
        const late = dueOpen.filter((x) => ['NOT_SUBMITTED', 'AWAITING_ACK'].includes(x.status));
        if (late.length) issues.push(`未提出・本人の確認待ち（期限到来） ${late.length}件`);
      }
      return {
        person,
        claims,
        awards,
        lines,
        statement,
        paymentState,
        noTravel,
        travel,
        result,
        issues,
        termsMonth,
        fixedPay,
        rewardCounts: counts,
        openRewards: open,
        points: result?.points ?? livePoints,
        livePoints,
        trialPoints,
        savedTrialPoints,
        fixedFee: statement?.fixedFee ?? suggestedFixedFee(state, person.id),
        aiFee:
          statement?.aiFee ?? state.aiFeeSettings.find((s) => s.id === person.id)?.monthlyFee ?? 0,
        included:
          person.active ||
          claims.length > 0 ||
          awards.length > 0 ||
          lines.length > 0 ||
          !!statement ||
          noTravel,
      };
    })
    .filter((r) => r.included)
    .sort((a, b) => compareUsers(a.person, b.person));
}

export function teamPointProgress(state: State, month: string) {
  const { start, end } = monthPeriod(month);
  const teamIds = new Set(state.users.filter((u) => u.role === 'TEAM').map((u) => u.id));
  const earned = usesTerms(month)
    ? [...teamIds].reduce((sum, id) => sum + linePoints(statementLines(state, id, month)), 0)
    : state.pointAwards
        .filter((a) => teamIds.has(a.userId) && awardDate(a) >= start && awardDate(a) <= end)
        .reduce((sum, a) => sum + a.points, 0);
  const target = 7500;
  return {
    earned,
    target,
    remaining: Math.max(0, target - earned),
    excess: Math.max(0, earned - target),
    percent: (earned / target) * 100,
  };
}
