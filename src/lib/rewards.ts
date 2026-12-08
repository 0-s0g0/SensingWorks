import type { State } from './domain';
import { format } from './time';
import { trialDescription, trialPointCents } from './trials';
import { initialSubmissions, submissionAccountingMonth } from './submissions';

/**
 * 報酬の決め方（新方式＝「報酬条件」方式）の共通定義です。
 *
 * 1. 管理者（OWNER/ADMIN）が、着手前に工程ごと・担当者ごとの「報酬条件」を提示する。
 * 2. 担当者が内容を確認する（アプリ上の確認記録。電子署名ではありません）。
 * 3. 担当者が成果を提出し、管理者が条件と照合して承認または差し戻す。
 * 4. 承認すると、事前に決めたポイントがそのまま確定する（承認時に点数は変更しない）。
 */

/** 新方式を適用する最初の月です。これより前の月は旧方式（週次の採点・その他加算）のまま扱います。 */
export const termsStartMonth = '2026-10';
export const termsStartDate = `${termsStartMonth}-01`;
/** 1ポイント＝100円（消費税込み）。 */
export const pointYen = 100;
export const maxTermPoints = 1000000;
export const maxTermsPerPair = 10;

/** 新方式の月かどうか（'YYYY-MM' で渡します）。 */
export const usesTerms = (month: string) => month >= termsStartMonth;

export type TermTerms = {
  /** 業務内容 */
  duties: string;
  /** 提出物・成果物 */
  deliverables: string;
  /** 提出物の数（任意。0は指定なし）。 */
  deliverableCount: number;
  /** 達成条件 */
  criteria: string;
  points: number;
  /** 提出期限（YYYY-MM-DD） */
  deadline: string;
};
export type TermContent = TermTerms & {
  version: number;
  presentedBy: string;
  presentedAt: string;
  /** 変更理由。最初の提示（version 1）では空です。 */
  reason: string;
};
export type AckedContent = TermContent & { ackedBy: string; ackedAt: string };
export type TermState = 'DRAFT' | 'PRESENTED' | 'SUBMITTED' | 'CONFIRMED';
export type TermHistory = {
  kind: 'present' | 'change' | 'ack' | 'submit' | 'approve' | 'reject';
  at: string;
  by: string;
  reason: string;
  stateBefore: TermState;
  stateAfter: TermState;
  before: TermContent | null;
  after: TermContent | null;
};
export type RewardTerm = {
  /** `${missionId}_${userId}_${n}`。同じ工程・担当者に複数の条件（分割した条件）を置けます。 */
  id: string;
  missionId: string;
  userId: string;
  /** 工程名・WBS番号は作成時点の写しです。WBSを編集しても変わりません。 */
  missionTitle: string;
  wbsCode: string;
  /** 'legacy' は、事前提示なしに着手済みだった既存案件を管理者が個別整理したものです。 */
  origin: 'new' | 'legacy';
  legacyNote: string;
  /** 提示前の下書き。提示すると null になります。 */
  draft: TermTerms | null;
  /** 最後に提示した条件の版番号（0＝未提示）。 */
  version: number;
  /** 提示済みで、担当者の確認待ちの条件。 */
  proposed: TermContent | null;
  /** 担当者が確認済みで、現在有効な条件。 */
  effective: AckedContent | null;
  state: TermState;
  /** 提出回数。 */
  attempts: number;
  createdBy: string;
  createdAt: string;
  history: TermHistory[];
};
export type RewardSubmission = {
  /** `${termId}_s${attempt}` 。再提出も別の記録として残します。 */
  id: string;
  termId: string;
  missionId: string;
  userId: string;
  termVersion: number;
  attempt: number;
  workSummary: string;
  /** 提出した成果物の数（任意。0は未記入）。 */
  deliverableCount: number;
  links: string[];
  /** 関連する週報のID（`${userId}_${weekStart}`）。 */
  reportIds: string[];
  note: string;
  submittedAt: string;
  status: 'SUBMITTED' | 'APPROVED' | 'REJECTED';
  decidedBy: string | null;
  decidedAt: string | null;
  decisionReason: string;
};
export type RewardLedger = {
  /** 条件IDと同じ。1つの条件につき確定は1回だけです。 */
  id: string;
  termId: string;
  missionId: string;
  userId: string;
  missionTitle: string;
  wbsCode: string;
  origin: 'new' | 'legacy';
  termVersion: number;
  /** 確定時点の条件の写し。 */
  terms: TermTerms;
  points: number;
  submissionId: string;
  submittedAt: string;
  approvedAt: string;
  approvedBy: string;
  /** 計上月。ルールは {@link countedMonthOf} を参照してください。 */
  countedMonth: string;
};
export const correctionKinds = {
  INPUT_ERROR: '入力・集計の誤り',
  DUPLICATE: '重複計上',
  TERMS_MISMATCH: '確定した条件との相違',
} as const;
export type CorrectionKind = keyof typeof correctionKinds;
export type RewardCorrection = {
  id: string;
  ledgerId: string;
  termId: string;
  userId: string;
  /** 確定済みポイントへの増減。元の記録は書き換えません。 */
  deltaPoints: number;
  kind: CorrectionKind;
  reason: string;
  createdBy: string;
  createdAt: string;
  countedMonth: string;
};
export type RewardComment = {
  id: string;
  submissionId: string;
  termId: string;
  userId: string;
  authorId: string;
  text: string;
  createdAt: string;
};
/** 報酬条件が紐づいた工程の目印。これがある工程は削除できず、アーカイブのみ可能です。 */
export type TermAnchor = {
  id: string;
  missionId: string;
  missionTitle: string;
  wbsCode: string;
  createdAt: string;
};
export type PaymentStateHistory = {
  at: string;
  by: string;
  from: 'UNPAID' | 'PAID';
  to: 'UNPAID' | 'PAID';
  reason: string;
};
/** 明細ごとの支払い状態。変更するたびに履歴を足します。 */
export type PaymentState = {
  /** 明細IDと同じ。 */
  id: string;
  statementId: string;
  userId: string;
  status: 'UNPAID' | 'PAID';
  paidAt: string | null;
  memo: string;
  updatedBy: string;
  updatedAt: string;
  history: PaymentStateHistory[];
};
/** 発行する明細に写す1行（確定した報酬、または訂正）。 */
export type StatementLine = {
  /** 'other' は、明細を発行するときに管理者が加える「その他」のポイント（任意）です。 */
  kind: 'reward' | 'correction' | 'other' | 'trial' | 'submission';
  refId: string;
  termId: string;
  missionTitle: string;
  wbsCode: string;
  termVersion: number;
  points: number;
  countedMonth: string;
  /** 対象となった条件の写し（報酬の行のみ）。 */
  terms?: TermTerms;
  /** 「中工程分」として加えた行の対象工程（'other' の行のみ）。 */
  missionId?: string;
  /** 訂正の理由と、訂正した元の記録（訂正の行のみ）。 */
  reason?: string;
  ledgerId?: string;
};

export const termStateLabels: Record<TermState, string> = {
  DRAFT: '下書き',
  PRESENTED: '提示済み',
  SUBMITTED: '確認待ち',
  CONFIRMED: '確定済み',
};

/** 月（'YYYY-MM'）を日本時間で求めます。 */
export const monthOfIso = (iso: string) => format(iso, 'yyyy-MM');

/**
 * 計上月のルールです。
 * 「提出日時（日本時間）の属する月」に計上します。承認が翌月以降に遅れても、
 * 承認日で計上月は動きません（承認日だけで支払時期を延ばせないようにするためです）。
 * ただし新方式の開始月より前に提出されたものは、開始月に計上します。
 * 発行済みの明細がある月に遅れて確定した分は、その月の明細の訂正（再発行）で反映します。
 */
export const countedMonthOf = (submittedAt: string) => {
  const month = monthOfIso(submittedAt);
  return month < termsStartMonth ? termsStartMonth : month;
};
/** 訂正の計上月は、訂正した日（日本時間）の月です。発行済みの月を書き換えません。 */
export const correctionMonthOf = (createdAt: string) => countedMonthOf(createdAt);

export const emptyTerms = (): TermTerms => ({
  duties: '',
  deliverables: '',
  deliverableCount: 0,
  criteria: '',
  points: 0,
  deadline: '',
});

const validDate = (value: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) &&
  new Date(value).toISOString().slice(0, 10) === value;

/** 提出物の数。未入力は0（指定なし）。 */
export function count(value: unknown, label = '提出物数') {
  if (value === undefined || value === null || value === '') return 0;
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0 || value > 1000)
    throw Error(`${label}は0〜1,000の整数で入力してください。`);
  return value;
}
export function validateTerms(value: unknown): TermTerms {
  const t = value as Partial<TermTerms> | null;
  if (!t || typeof t !== 'object') throw Error('報酬条件を入力してください。');
  for (const [label, text] of [
    ['業務内容', t.duties],
    ['提出物・成果物', t.deliverables],
    ['達成条件', t.criteria],
  ] as const)
    if (typeof text !== 'string' || !text.trim() || text.length > 5000)
      throw Error(`${label}は5,000文字以内で入力してください。`);
  if (
    typeof t.points !== 'number' ||
    !Number.isSafeInteger(t.points) ||
    t.points < 1 ||
    t.points > maxTermPoints
  )
    throw Error(`ポイント数は1〜${maxTermPoints.toLocaleString()}の整数で入力してください。`);
  if (typeof t.deadline !== 'string' || !validDate(t.deadline))
    throw Error('提出期限を正しい日付で入力してください。');
  return {
    duties: t.duties!.trim(),
    deliverables: t.deliverables!.trim(),
    deliverableCount: count(t.deliverableCount),
    criteria: t.criteria!.trim(),
    points: t.points,
    deadline: t.deadline,
  };
}
export const sameTerms = (a: TermTerms, b: TermTerms) =>
  a.duties === b.duties &&
  a.deliverables === b.deliverables &&
  a.deliverableCount === b.deliverableCount &&
  a.criteria === b.criteria &&
  a.points === b.points &&
  a.deadline === b.deadline;
export const termsOf = (c: TermContent | AckedContent | TermTerms): TermTerms => ({
  duties: c.duties,
  deliverables: c.deliverables,
  deliverableCount: c.deliverableCount,
  criteria: c.criteria,
  points: c.points,
  deadline: c.deadline,
});

/** 各条件の現在の状況（画面・月次集計の表示用）。 */
export type RewardStatus =
  'DRAFT' | 'AWAITING_ACK' | 'NOT_SUBMITTED' | 'REVISION' | 'AWAITING_REVIEW' | 'CONFIRMED';
export const rewardStatusLabels: Record<RewardStatus, string> = {
  DRAFT: '下書き',
  AWAITING_ACK: '本人の確認待ち',
  NOT_SUBMITTED: '未提出',
  REVISION: '差し戻し',
  AWAITING_REVIEW: '確認待ち',
  CONFIRMED: '確定済み',
};
export function latestSubmission(state: State, termId: string) {
  return state.rewardSubmissions
    .filter((s) => s.termId === termId)
    .sort((a, b) => a.attempt - b.attempt)
    .at(-1);
}
export function rewardStatus(state: State, term: RewardTerm): RewardStatus {
  if (term.state === 'DRAFT') return 'DRAFT';
  if (term.state === 'CONFIRMED') return 'CONFIRMED';
  if (term.state === 'SUBMITTED') return 'AWAITING_REVIEW';
  if (term.proposed) return 'AWAITING_ACK';
  return latestSubmission(state, term.id)?.status === 'REJECTED' ? 'REVISION' : 'NOT_SUBMITTED';
}

/** 初回の条件（#1）。着手の前提になります。 */
export const firstTermId = (missionId: string, userId: string) => `${missionId}_${userId}_1`;
/** 担当者が、その工程の初回の条件を確認済みか。 */
export const startConfirmed = (state: State, missionId: string, userId: string) =>
  !!state.rewardTerms.find((t) => t.id === firstTermId(missionId, userId))?.effective;

/** 明細に載せる、対象月の確定済みポイントと訂正の行。 */
export function statementLines(state: State, userId: string, month: string): StatementLine[] {
  const rewards = state.rewardLedger
    .filter((l) => l.userId === userId && l.countedMonth === month)
    .map<StatementLine>((l) => ({
      kind: 'reward',
      refId: l.id,
      termId: l.termId,
      missionTitle: l.missionTitle,
      wbsCode: l.wbsCode,
      termVersion: l.termVersion,
      points: l.points,
      countedMonth: l.countedMonth,
      terms: l.terms,
    }));
  const corrections = state.rewardCorrections
    .filter((c) => c.userId === userId && c.countedMonth === month)
    .map<StatementLine>((c) => {
      const ledger = state.rewardLedger.find((l) => l.id === c.ledgerId);
      return {
        kind: 'correction',
        refId: c.id,
        termId: c.termId,
        missionTitle: ledger?.missionTitle ?? '',
        wbsCode: ledger?.wbsCode ?? '',
        termVersion: ledger?.termVersion ?? 0,
        points: c.deltaPoints,
        countedMonth: c.countedMonth,
        reason: `${correctionKinds[c.kind]}：${c.reason}`,
        ledgerId: c.ledgerId,
      };
    });
  return [
    ...rewards,
    ...corrections,
    ...trialLines(state, userId, month),
    ...submissionLines(state, userId, month),
  ].sort((a, b) => a.refId.localeCompare(b.refId));
}
export function submissionLines(state: State, userId: string, month: string): StatementLine[] {
  if (state.users.find((u) => u.id === userId)?.role !== 'TEAM') return [];
  const entries = [...initialSubmissions, ...(state.submissions ?? [])];
  return (state.submissionScores ?? [])
    .filter((score) => score.userId === userId)
    .flatMap((score) => {
      const entry = entries.find((x) => x.id === score.id);
      if ((state.submissionVisibility ?? []).some((x) => x.id === score.id && x.excluded)) return [];
      if (!entry || submissionAccountingMonth(entry.date) !== month) return [];
      return [
        {
          kind: 'submission' as const,
          refId: `submission_${entry.id}`,
          termId: '',
          missionTitle: `${entry.kind} ${entry.date} ${entry.title}`,
          wbsCode: '',
          termVersion: 0,
          points: score.points,
          countedMonth: month,
          reason: '報告書の提出週の開始月で計上',
        },
      ];
    });
}
export function trialLines(state: State, userId: string, month: string): StatementLine[] {
  return (state.trialRecords ?? [])
    .filter((t) => t.userId === userId && t.date.startsWith(`${month}-`))
    .map((t) => ({
      kind: 'trial',
      refId: `trial_${t.id}`,
      termId: '',
      missionTitle: `実証 ${t.date}`,
      wbsCode: '',
      termVersion: 0,
      points: trialPointCents(t) / 100,
      countedMonth: month,
      reason: trialDescription(t),
    }));
}
/** LEADERは固定委託料のみの支払いです。明細ではポイントを数えず、「-」で表示します。 */
export const fixedPayRole = (role?: string) => role === 'LEADER';
export const maxOtherPoints = 1000000;
/** 明細に加える「その他」の行。ポイントが0なら加えません。理由（内容）が必須です。 */
export function otherLine(
  statementId: string,
  month: string,
  points: unknown,
  note: unknown,
  /** 中工程の分として加える場合の対象工程（工程名・WBS番号は発行時点の写し）。 */
  mission?: { id: string; title: string; wbsCode: string } | null,
): StatementLine | null {
  const p = points === undefined || points === null || points === '' ? 0 : points;
  if (typeof p !== 'number' || !Number.isSafeInteger(p) || p < 0 || p > maxOtherPoints)
    throw Error(
      `その他のポイントは0〜${maxOtherPoints.toLocaleString()}の整数で入力してください。`,
    );
  const text = String(note ?? '').trim();
  if (text.length > 2000) throw Error('その他の内容は2,000文字以内で入力してください。');
  if (!p) return null;
  if (!mission && !text) throw Error('その他のポイントには、内容（理由）を入力してください。');
  return {
    kind: 'other',
    refId: `other_${statementId}`,
    termId: '',
    missionTitle: mission ? mission.title : 'その他',
    wbsCode: mission ? mission.wbsCode : '',
    termVersion: 0,
    points: p,
    countedMonth: month,
    ...(mission ? { missionId: mission.id } : {}),
    reason: text,
  };
}
export const linePoints = (lines: StatementLine[]) =>
  lines.reduce((n, l) => n + Math.round(l.points * 100), 0) / 100;

/** 確定済みの累計ポイント（確定した報酬＋訂正）。 */
export const confirmedPoints = (state: State, userId: string) =>
  state.rewardLedger.filter((l) => l.userId === userId).reduce((n, l) => n + l.points, 0) +
  state.rewardCorrections.filter((c) => c.userId === userId).reduce((n, c) => n + c.deltaPoints, 0);

/** その月に確定が済んでいない条件（未提出・確認待ち・差し戻し・本人の確認待ち）。 */
export function openRewards(state: State, userId?: string) {
  return state.rewardTerms
    .filter((t) => t.state !== 'CONFIRMED' && (!userId || t.userId === userId))
    .map((term) => ({ term, status: rewardStatus(state, term) }));
}

/** 旧方式（事前提示なし）で着手済みのまま、報酬条件の整理が必要な既存案件。 */
export function legacyCases(state: State) {
  const started = ['IN_PROGRESS', 'REPORT_SUBMITTED', 'REVIEW', 'REVISION', 'COMPLETED'];
  const rows: { missionId: string; userId: string }[] = [];
  for (const m of state.wbsItems)
    if (m.level === 2 && !m.archived && started.includes(m.status))
      for (const userId of m.assigneeIds)
        if (
          !state.rewardTerms.some((t) => t.missionId === m.id && t.userId === userId) &&
          !state.pointAwards.some((a) => a.missionId === m.id && a.userId === userId)
        )
          rows.push({ missionId: m.id, userId });
  return rows;
}
