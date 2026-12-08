import { validateClaim, validateRoute, type TravelClaim, type TravelTemplate } from './travel';
import { validateTrial, type TrialRecord } from './trials';
import { initialSubmissions, type Submission, type SubmissionScore } from './submissions';
import {
  validPaymentDate,
  preparePayment,
  type PaymentStatement,
  type PaymentRevision,
} from './payment';
import { extraAwardId, validMonth, weekMaxPoints, weeklyAwardId } from './points';
import {
  correctionKinds,
  correctionMonthOf,
  fixedPayRole,
  count,
  countedMonthOf,
  firstTermId,
  maxTermsPerPair,
  otherLine,
  sameTerms,
  startConfirmed,
  statementLines,
  trialLines,
  termsOf,
  termsStartDate,
  termsStartMonth,
  usesTerms,
  validateTerms,
  type CorrectionKind,
  type PaymentState,
  type RewardComment,
  type RewardCorrection,
  type RewardLedger,
  type RewardSubmission,
  type RewardTerm,
  type TermAnchor,
  type TermContent,
  type TermHistory,
  type TermState,
} from './rewards';
import { addDays, startOfWeek } from 'date-fns';
import { format, jstDate } from './time';
export type Status =
  | 'LOCKED'
  | 'OPEN'
  | 'ASSIGNED'
  | 'IN_PROGRESS'
  | 'REPORT_SUBMITTED'
  | 'REVIEW'
  | 'REVISION'
  | 'COMPLETED'
  | 'ON_HOLD';
export type AvailabilityStatus = 'AVAILABLE' | 'MAYBE' | 'UNAVAILABLE';
export type Profile = {
  id: string;
  name: string;
  role: 'TEAM' | 'LEADER' | 'OWNER' | 'ADMIN';
  active: boolean;
  userNumber?: number | null;
};
export function compareUsers(a: Profile, b: Profile) {
  return (
    (a.userNumber ?? Number.MAX_SAFE_INTEGER) - (b.userNumber ?? Number.MAX_SAFE_INTEGER) ||
    a.name.localeCompare(b.name, 'ja') ||
    a.id.localeCompare(b.id)
  );
}
export const canManage = (user: Pick<Profile, 'role'>) =>
  user.role === 'OWNER' || user.role === 'ADMIN';
export const isParticipant = (user: Profile) => user.role !== 'ADMIN';
export type Project = { id: string; name: string; startDate: string; endDate: string };
export type WbsItem = {
  id: string;
  projectId: string;
  parentId: string | null;
  wbsCode: string;
  level: 1 | 2;
  title: string;
  description: string;
  pointValue: number;
  status: Status;
  deadline: string;
  startDate?: string;
  assigneeIds: string[];
  primaryId: string | null;
  dependencyIds: string[];
  autoUnlock: boolean;
  order: number;
  completedAt: string | null;
  approvedBy: string | null;
  finalPoints: Record<string, number>;
  /** アーカイブした工程。報酬条件が紐づく工程は削除せず、アーカイブして一覧から隠します。 */
  archived?: boolean;
};
export type Mission = WbsItem;
export type TaskAssignment = {
  id: string;
  missionId: string;
  userId: string;
  isPrimary: boolean;
  assignedAt: string;
};
export type TaskDependency = { id: string; missionId: string; dependsOnId: string };
export type Attachment = { name: string; url: string; path: string };
export type CompletionReport = {
  id: string;
  missionId: string;
  workSummary: string;
  result: string;
  wentWell: string;
  didNotGoWell: string;
  findings: string;
  remainingIssues: string;
  handoverNotes: string;
  workHours: number;
  githubUrl: string;
  externalUrl: string;
  attachments: Attachment[];
  contributionShares: Record<string, number>;
  status: 'DRAFT' | 'SUBMITTED' | 'REVISION' | 'APPROVED';
  submittedAt: string | null;
  updatedAt: string;
  updatedBy: string;
  version: number;
  reviewComment: string;
};
export type PointAward = {
  id: string;
  missionId: string;
  userId: string;
  points: number;
  awardedAt: string;
  /** 付与した人。週次の点数では、最後に点数を付けた人です。 */
  approvedBy: string;
  /** 週次の点数（LEADER等が成果物を見て付けたもの）は 'weekly'。以前の中工程の点数は未設定です。 */
  source?: 'weekly' | 'extra';
  /** 週次の点数：週の開始日（月曜日）。この日の属する月に数えます。 */
  weekStart?: string;
  /** その他加算：対象月の1日。この日の属する月に数えます。 */
  countedOn?: string;
  note?: string;
};
export type RewardPrivate = {
  id: string;
  missionId: string;
  totalAmount: number;
  allocations: Record<string, number>;
  approvedAt: string | null;
  approvedBy: string | null;
  paymentStatus: 'DRAFT' | 'APPROVED' | 'PAID';
};
export type WeeklyReport = {
  id: string;
  userId: string;
  weekStart: string;
  wentWell: string;
  challenges: string;
  nextWeek: string;
  needHelp: string;
  mostTimeSpent: string;
  status: 'DRAFT' | 'SUBMITTED';
  updatedAt: string;
};
export type Availability = {
  id: string;
  userId: string;
  date: string;
  hour: number;
  status: AvailabilityStatus;
};
export type ActivityLog = { id: string; userId: string; action: string; createdAt: string };
export type State = {
  submissions: Submission[];
  submissionScores: SubmissionScore[];
  submissionVisibility: { id: string; excluded: boolean; updatedBy: string; updatedAt: string }[];
  trialRecords: TrialRecord[];
  users: Profile[];
  projects: Project[];
  wbsItems: WbsItem[];
  taskDependencies: TaskDependency[];
  taskAssignments: TaskAssignment[];
  completionReports: CompletionReport[];
  weeklyReports: WeeklyReport[];
  availability: Availability[];
  pointAwards: PointAward[];
  rewardPrivate: RewardPrivate[];
  paymentStatements: PaymentStatement[];
  paymentRevisions: PaymentRevision[];
  rewardTerms: RewardTerm[];
  termAnchors: TermAnchor[];
  rewardSubmissions: RewardSubmission[];
  rewardLedger: RewardLedger[];
  rewardCorrections: RewardCorrection[];
  rewardComments: RewardComment[];
  paymentStates: PaymentState[];
  aiFeeSettings: { id: string; monthlyFee: number }[];
  travelClaims: TravelClaim[];
  travelDeclarations: { id: string; userId: string; month: string; status: 'NONE' | 'CANCELLED' }[];
  travelTemplates: TravelTemplate[];
  activityLogs: ActivityLog[];
};
export type Action = {
  type:
    | 'submissionAdd'
    | 'submissionScore'
    | 'submissionVisibility'
    | 'trialSave'
    | 'trialDelete'
    | 'schedule'
    | 'assignment'
    | 'mission'
    | 'phase'
    | 'wbsStructure'
    | 'start'
    | 'completion'
    | 'review'
    | 'report'
    | 'availability'
    | 'paid'
    | 'aiFeeSetting'
    | 'weeklyAward'
    | 'extraAward'
    | 'termSave'
    | 'termAck'
    | 'rewardSubmit'
    | 'rewardDecide'
    | 'rewardComment'
    | 'rewardCorrect'
    | 'paymentState'
    | 'userNumber'
    | 'payment'
    | 'travelDeclaration'
    | 'travelClaim'
    | 'travelReview'
    | 'travelTemplate';
  payload: Record<string, unknown>;
};
export const statusLabels: Record<Status, string> = {
  LOCKED: 'ロック中',
  OPEN: '未担当',
  ASSIGNED: '担当決定',
  IN_PROGRESS: '対応中',
  REPORT_SUBMITTED: '終了報告済',
  REVIEW: 'レビュー中',
  REVISION: '修正依頼',
  COMPLETED: '完了',
  ON_HOLD: '保留',
};
export const phases = [
  'PoC設計・実験準備',
  'CSI取得基盤',
  '人による基礎センシング検証',
  '位置推定・空間センシング',
  '微小動作・呼吸センシング',
  'ペット実証',
  '個体ベースライン・異常差分',
  'アプリ・最終PoC統合',
];
export const uid = () => crypto.randomUUID();
export const yen = (n: number) => `¥${n.toLocaleString('ja-JP')}`;
export const weekOf = (date = new Date()) =>
  format(startOfWeek(jstDate(date), { weekStartsOn: 1 }), 'yyyy-MM-dd');
export const inWeek = (date: string | null, week = weekOf()) =>
  !!date &&
  format(date, 'yyyy-MM-dd') >= week &&
  format(date, 'yyyy-MM-dd') < format(addDays(jstDate(week), 7), 'yyyy-MM-dd');
export const emptyState = (): State => ({
  submissions: [],
  submissionScores: [],
  submissionVisibility: [],
  trialRecords: [],
  users: [],
  projects: [],
  wbsItems: [],
  taskDependencies: [],
  taskAssignments: [],
  completionReports: [],
  weeklyReports: [],
  availability: [],
  pointAwards: [],
  rewardPrivate: [],
  paymentStatements: [],
  paymentRevisions: [],
  rewardTerms: [],
  termAnchors: [],
  rewardSubmissions: [],
  rewardLedger: [],
  rewardCorrections: [],
  rewardComments: [],
  paymentStates: [],
  aiFeeSettings: [],
  travelClaims: [],
  travelDeclarations: [],
  travelTemplates: [],
  activityLogs: [],
});
export const missionsOf = (s: State) => s.wbsItems.filter((m) => m.level === 2 && !m.archived);
export const canUnlock = (m: WbsItem, all: WbsItem[]) =>
  m.dependencyIds.every((id) => all.some((x) => x.id === id && x.status === 'COMPLETED'));
export const effectiveStatus = (m: WbsItem, all: WbsItem[]): Status => {
  if (m.level !== 2 || m.status === 'COMPLETED') return m.status;
  if (!canUnlock(m, all)) return 'LOCKED';
  return m.status === 'LOCKED' && m.autoUnlock
    ? m.assigneeIds.length
      ? 'ASSIGNED'
      : 'OPEN'
    : m.status;
};
export const phaseName = (s: State, m: WbsItem) =>
  s.wbsItems.find((p) => p.id === m.parentId)?.title ?? '—';
/** 累計ポイント＝旧方式の記録（週次・その他加算・中工程）＋新方式で確定した報酬と訂正。 */
export const earnedPoints = (s: State, id: string) =>
  s.pointAwards.filter((a) => a.userId === id).reduce((n, a) => n + a.points, 0) +
  s.rewardLedger.filter((l) => l.userId === id).reduce((n, l) => n + l.points, 0) +
  s.rewardCorrections.filter((c) => c.userId === id).reduce((n, c) => n + c.deltaPoints, 0);
export function integer(value: unknown, label: string, min = 0) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min || value > 100000000)
    throw Error(`${label}は${min}以上の整数で入力してください。`);
}
export function validateAllocation(
  values: Record<string, number>,
  users: string[],
  total: number,
  label: string,
) {
  if (
    !users.length ||
    users.length > 6 ||
    Object.keys(values).length !== users.length ||
    Object.keys(values).some((id) => !users.includes(id))
  )
    throw Error(`${label}は全担当者について入力してください。`);
  Object.values(values).forEach((v) => integer(v, label));
  if (Object.values(values).reduce((a, b) => a + b, 0) !== total)
    throw Error(`${label}の合計を${total}にしてください。`);
}
export function distribute(total: number, users: string[], shares?: Record<string, number>) {
  const exact = users.map((id, i) => ({
    id,
    i,
    n: (total * (shares?.[id] ?? 100 / users.length)) / 100,
  }));
  const values = Object.fromEntries(exact.map((x) => [x.id, Math.floor(x.n)]));
  let left = total - Object.values(values).reduce((a, b) => a + b, 0);
  for (const x of [...exact].sort((a, b) => (b.n % 1) - (a.n % 1) || a.i - b.i))
    if (left-- > 0) values[x.id]++;
  return values;
}
export function safeUrl(url: string) {
  return !url || /^https?:\/\/[^\s]+$/.test(url);
}
export function validateStartDate(startDate: string | undefined, deadline: string) {
  if (!startDate) return;
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(startDate) ||
    !Number.isFinite(Date.parse(startDate)) ||
    new Date(startDate).toISOString().slice(0, 10) !== startDate
  )
    throw Error('開始日を正しい日付で入力してください。');
  if (deadline && startDate > deadline) throw Error('開始日は期限以前の日付にしてください。');
}
export function transition(state: State, action: Action, actor: Profile): State {
  if (!actor.active) throw Error('このアカウントは無効です。');
  const s = structuredClone(state),
    p = action.payload,
    now = new Date().toISOString();
  const owner = () => {
    if (!canManage(actor)) throw Error('Owner権限が必要です。');
  };
  const mission = () => {
    const m = s.wbsItems.find((x) => x.id === p.missionId && x.level === 2);
    if (!m) throw Error('中工程が見つかりません。');
    return m;
  };
  const assigned = (m: WbsItem) => {
    if (!isParticipant(actor) || !m.assigneeIds.includes(actor.id))
      throw Error('担当者のみ操作できます。');
  };
  // 報酬条件を作成済みの担当者は、WBSの編集で外せません（担当者・点数は条件に固定されます）。
  // Firestoreルールも、その担当者の最初の条件（#1）の有無で同じ判定をします。
  const keepsTermHolders = (missionId: string, ids: string[]) => {
    if (s.rewardTerms.some((t) => t.missionId === missionId && !ids.includes(t.userId)))
      throw Error('報酬条件を作成済みの担当者は外せません。');
  };
  switch (action.type) {
    case 'submissionAdd': {
      if (actor.role !== 'ADMIN') throw Error('提出物はADMINが登録できます。');
      const date = String(p.date ?? '');
      const authorNumber = Number(p.authorNumber);
      const kind = String(p.kind ?? '');
      const title = String(p.title ?? '').trim();
      if (
        !validPaymentDate(date) ||
        ![1, 2, 3, 4, 5].includes(authorNumber) ||
        !['Report', 'Research', 'Appendix'].includes(kind) ||
        !title ||
        title.length > 500
      )
        throw Error('提出日・担当者・種類・タイトルを確認してください。');
      s.submissions.push({ id: uid(), date, authorNumber, kind, title });
      break;
    }
    case 'submissionVisibility': {
      if (actor.role !== 'ADMIN') throw Error('提出物の除外はADMINが操作できます。');
      const id = String(p.id ?? '');
      const prior = s.submissionVisibility.find((x) => x.id === id);
      if (![...initialSubmissions, ...s.submissions].some((x) => x.id === id) || typeof p.excluded !== 'boolean')
        throw Error('提出物を確認してください。');
      if (prior && prior.updatedBy !== actor.id) throw Error('他の管理者が設定した除外は変更できません。');
      s.submissionVisibility = [...s.submissionVisibility.filter((x) => x.id !== id), { id, excluded: p.excluded, updatedBy: actor.id, updatedAt: now }];
      break;
    }
    case 'submissionScore': {
      if (actor.role !== 'ADMIN') throw Error('ポイントはADMINが入力できます。');
      const id = String(p.id ?? '');
      const userId = String(p.userId ?? '');
      const points = Number(p.points);
      const priorScore = s.submissionScores.find((x) => x.id === id);
      if (priorScore && priorScore.updatedBy !== actor.id)
        throw Error('他の管理者が入力したポイントは変更できません。');
      const submission = [...initialSubmissions, ...s.submissions].find((x) => x.id === id);
      const participant = s.users.find((u) => u.id === userId && isParticipant(u));
      const matches = s.users.filter(
        (u) => isParticipant(u) && u.userNumber === submission?.authorNumber,
      );
      if (
        !submission ||
        !participant ||
        (priorScore
          ? priorScore.userId !== userId
          : matches.length !== 1 || matches[0].id !== userId)
      )
        throw Error('提出物と担当者のユーザー番号を確認してください。');
      if (!id || !Number.isSafeInteger(points) || points < 0 || points > 1000000)
        throw Error('担当者とポイント（0以上の整数）を確認してください。');
      s.submissionScores = [
        ...s.submissionScores.filter((x) => x.id !== id),
        { id, userId, points, updatedBy: actor.id, updatedAt: now },
      ];
      break;
    }
    case 'trialDelete': {
      if (actor.role !== 'ADMIN') throw Error('実証記録の削除にはADMIN権限が必要です。');
      const record = s.trialRecords.find((x) => x.id === String(p.id ?? ''));
      if (!record || record.createdBy !== actor.id)
        throw Error('自分が登録した実証記録のみ削除できます。');
      s.trialRecords = s.trialRecords.filter((x) => x.id !== record.id);
      break;
    }
    case 'trialSave': {
      if (actor.role !== 'ADMIN') throw Error('実証記録はADMINが入力します。');
      const raw = p.item as TrialRecord;
      const existing = s.trialRecords.find((x) => x.id === raw.id);
      if (existing && existing.createdBy !== actor.id)
        throw Error('他の人が入力した実証記録は変更できません。');
      const item = { ...raw, createdBy: actor.id, createdAt: existing?.createdAt ?? now };
      if (!s.users.some((u) => u.id === item.userId && isParticipant(u)))
        throw Error('参加者を選択してください。');
      validateTrial(item);
      s.trialRecords = [...s.trialRecords.filter((x) => x.id !== item.id), item];
      break;
    }
    case 'travelDeclaration': {
      const month = String(p.month ?? '');
      if (!isParticipant(actor) || !validPaymentDate(`${month}-01`))
        throw Error('対象月を確認してください。');
      if (!['NONE', 'CANCELLED'].includes(String(p.status))) throw Error('申告状態が不正です。');
      if (
        p.status === 'NONE' &&
        s.travelClaims.some((c) => c.userId === actor.id && c.date.startsWith(`${month}-`))
      )
        throw Error('この月には交通費の記録があります。下書きも確認してください。');
      const id = `${actor.id}_${month}`;
      s.travelDeclarations = [
        ...s.travelDeclarations.filter((d) => d.id !== id),
        { id, userId: actor.id, month, status: p.status as 'NONE' | 'CANCELLED' },
      ];
      break;
    }
    case 'travelClaim': {
      const item = p.item as TravelClaim;
      if (!isParticipant(actor) || item.userId !== actor.id)
        throw Error('自分の交通費のみ保存できます。');
      validateClaim(item);
      if (
        !['DRAFT', 'SUBMITTED'].includes(item.status) ||
        item.reviewedAt !== undefined ||
        item.reviewedBy !== undefined
      )
        throw Error('申請者は承認状態を設定できません。');
      if (s.travelClaims.find((c) => c.id === item.id)?.status === 'APPROVED')
        throw Error('承認済みの交通費は変更できません。');
      const declaration = s.travelDeclarations.find(
        (d) => d.userId === actor.id && d.month === item.date.slice(0, 7),
      );
      if (declaration) declaration.status = 'CANCELLED';
      s.travelClaims = [...s.travelClaims.filter((c) => c.id !== item.id), item];
      break;
    }
    case 'travelReview': {
      if (actor.role !== 'ADMIN') throw Error('交通費の承認にはADMIN権限が必要です。');
      const claim = s.travelClaims.find((c) => c.id === p.id);
      if (!claim || claim.status !== 'SUBMITTED') throw Error('承認待ちの交通費のみ審査できます。');
      if (!['APPROVED', 'REJECTED'].includes(String(p.status)))
        throw Error('承認か不承認を選択してください。');
      claim.status = p.status as 'APPROVED' | 'REJECTED';
      claim.reviewedBy = actor.id;
      claim.reviewedAt = now;
      break;
    }
    case 'travelTemplate': {
      const item = p.item as TravelTemplate;
      if (!isParticipant(actor) || item.userId !== actor.id)
        throw Error('自分の経路のみ保存できます。');
      validateRoute(item);
      if (
        typeof item.name !== 'string' ||
        !item.name.trim() ||
        item.name.length > 100 ||
        item.id !== `${actor.id}_${item.name}` ||
        item.name.includes('/')
      )
        throw Error('経路名は / を含まない100文字以内で入力してください。');
      s.travelTemplates = [...s.travelTemplates.filter((c) => c.id !== item.id), item];
      break;
    }
    case 'userNumber': {
      owner();
      const person = s.users.find((u) => u.id === p.userId);
      if (!person) throw Error('対象メンバーがいません。');
      const number = p.userNumber;
      if (
        number !== null &&
        (typeof number !== 'number' || !Number.isInteger(number) || number < 1 || number > 999999)
      )
        throw Error('ユーザー番号は1〜999999の整数で入力してください。');
      person.userNumber = number as number | null;
      break;
    }
    case 'aiFeeSetting': {
      owner();
      const item = p.item as { id: string; monthlyFee: number };
      integer(item.monthlyFee, '月額AI利用料');
      if (!s.users.some((u) => u.id === item.id && isParticipant(u)))
        throw Error('対象者が見つかりません。');
      s.aiFeeSettings = [
        ...s.aiFeeSettings.filter((x) => x.id !== item.id),
        { id: item.id, monthlyFee: item.monthlyFee },
      ];
      break;
    }
    case 'weeklyAward': {
      if (actor.role !== 'LEADER' && !canManage(actor))
        throw Error('LEADERまたは管理者のみ点数を付けられます。');
      const userId = String(p.userId ?? ''),
        weekStart = String(p.weekStart ?? ''),
        note = String(p.note ?? '').trim();
      const person = s.users.find((u) => u.id === userId && isParticipant(u) && u.active);
      if (!person) throw Error('対象者が見つかりません。');
      if (userId === actor.id) throw Error('自分自身には点数を付けられません。');
      if (
        !validPaymentDate(weekStart) ||
        weekOf(new Date(`${weekStart}T12:00:00+09:00`)) !== weekStart
      )
        throw Error('週の開始日（月曜日）を確認してください。');
      if (weekStart >= termsStartDate)
        throw Error(`${termsStartMonth}以降は報酬条件方式のため、週ごとの採点は使用できません。`);
      integer(p.points, '点数');
      if ((p.points as number) > weekMaxPoints)
        throw Error(`週の点数は${weekMaxPoints}点満点です。`);
      if (note.length > 2000) throw Error('コメントは2,000文字以内で入力してください。');
      const id = weeklyAwardId(userId, weekStart);
      const old = s.pointAwards.find((a) => a.id === id);
      const award = {
        id,
        missionId: '',
        userId,
        points: p.points as number,
        awardedAt: old?.awardedAt ?? now,
        approvedBy: actor.id,
        source: 'weekly' as const,
        weekStart,
        note,
      };
      s.pointAwards = [...s.pointAwards.filter((a) => a.id !== id), award];
      break;
    }
    case 'extraAward': {
      owner();
      const userId = String(p.userId ?? ''),
        month = String(p.month ?? ''),
        note = String(p.note ?? '').trim();
      if (!validMonth(month)) throw Error('対象月を確認してください。');
      if (usesTerms(month))
        throw Error(`${termsStartMonth}以降は報酬条件方式のため、その他加算は使用できません。`);
      if (!s.users.some((u) => u.id === userId && isParticipant(u) && u.active))
        throw Error('対象者が見つかりません。');
      integer(p.points, '点数');
      if ((p.points as number) > 1000000) throw Error('点数は1,000,000以下で入力してください。');
      if (note.length > 2000) throw Error('コメントは2,000文字以内で入力してください。');
      const id = extraAwardId(userId, month);
      const old = s.pointAwards.find((a) => a.id === id);
      s.pointAwards = [
        ...s.pointAwards.filter((a) => a.id !== id),
        {
          id,
          missionId: '',
          userId,
          points: p.points as number,
          awardedAt: old?.awardedAt ?? now,
          approvedBy: actor.id,
          source: 'extra' as const,
          countedOn: `${month}-01`,
          note,
        },
      ];
      break;
    }
    case 'payment': {
      owner();
      const item = p.item as PaymentStatement;
      const person = s.users.find((u) => u.id === item.userId && isParticipant(u));
      if (!person) throw Error('対象者が見つかりません。');
      const previous = s.paymentStatements.find((x) => x.id === item.id);
      const month = String(item.periodStart ?? '').slice(0, 7);
      // 「中工程分」として加える場合は、対象の中工程（発行時点の工程名・WBS番号を写す）。
      const otherMissionId = String((item as Record<string, unknown>).otherMissionId ?? '');
      const found = otherMissionId
        ? s.wbsItems.find((x) => x.id === otherMissionId && x.level === 2)
        : undefined;
      if (otherMissionId && !found) throw Error('対象の中工程が見つかりません。');
      const otherMission = found
        ? { id: found.id, title: found.title, wbsCode: found.wbsCode }
        : null;
      // 旧方式で発行済みの明細は、新方式の開始月以降でも理由付きで再発行（訂正）できます。
      const legacyReissue = !!previous && previous.method !== 'terms';
      const termsMonth = usesTerms(month) && !legacyReissue;
      if (
        (termsMonth || (legacyReissue && item.periodEnd >= termsStartDate)) &&
        previous &&
        !String(item.changeReason ?? '').trim()
      )
        throw Error('発行済みの明細を訂正する理由を入力してください。');
      const saved = preparePayment(
        item,
        s.pointAwards,
        person.role,
        actor.id,
        now,
        (previous?.revision ?? 0) + 1,
        termsMonth && fixedPayRole(person.role)
          ? trialLines(s, item.userId, month)
          : termsMonth
            ? [
                ...statementLines(s, item.userId, month),
                ...((o) => (o ? [o] : []))(
                  otherLine(
                    item.id,
                    month,
                    (item as Record<string, unknown>).otherPoints,
                    (item as Record<string, unknown>).otherNote,
                    otherMission,
                  ),
                ),
              ]
            : undefined,
        legacyReissue,
      );
      const withoutId = ({ id: _id, ...data }: PaymentStatement) => data;
      s.paymentRevisions.push({
        id: `${saved.id}_v${saved.revision}`,
        statementId: saved.id,
        before: previous ? withoutId(previous) : null,
        after: withoutId(saved),
      });
      s.paymentStatements = [...s.paymentStatements.filter((x) => x.id !== item.id), saved];
      break;
    }
    case 'termSave': {
      owner();
      const op = String(p.operation);
      const notSelf = (userId: string) => {
        if (userId === actor.id)
          throw Error('自分自身の報酬条件は操作できません。他の管理者が行ってください。');
      };
      const assignable = (m: WbsItem | undefined, userId: string) => {
        if (
          !m ||
          m.level !== 2 ||
          !m.assigneeIds.includes(userId) ||
          !s.users.some((u) => u.id === userId && u.active && isParticipant(u))
        )
          throw Error('この工程の担当者に決まっているメンバーを選んでください。');
      };
      if (op === 'create') {
        const m = mission();
        if (m.archived) throw Error('アーカイブした工程には条件を作成できません。');
        const userId = String(p.userId ?? '');
        notSelf(userId);
        assignable(m, userId);
        const origin = p.origin === 'legacy' ? 'legacy' : 'new';
        const legacyNote = String(p.legacyNote ?? '').trim();
        const started = ['IN_PROGRESS', 'REPORT_SUBMITTED', 'REVIEW', 'REVISION', 'COMPLETED'];
        if (origin === 'legacy') {
          if (!legacyNote || legacyNote.length > 2000)
            throw Error('既存案件の経緯を2,000文字以内で入力してください。');
          if (s.pointAwards.some((a) => a.missionId === m.id && a.userId === userId))
            throw Error('この工程は旧方式でポイントを付与済みです。新方式では計上しません。');
        } else if (started.includes(m.status) || legacyNote)
          throw Error('着手済みの工程は、既存案件として整理してください。');
        const same = s.rewardTerms.filter((t) => t.missionId === m.id && t.userId === userId);
        if (same.length >= maxTermsPerPair)
          throw Error(`同じ工程・担当者の条件は${maxTermsPerPair}件までです。`);
        if (!s.termAnchors.some((a) => a.missionId === m.id))
          s.termAnchors.push({
            id: m.id,
            missionId: m.id,
            missionTitle: m.title,
            wbsCode: m.wbsCode,
            createdAt: now,
          });
        s.rewardTerms.push({
          id: `${m.id}_${userId}_${same.length + 1}`,
          missionId: m.id,
          userId,
          missionTitle: m.title,
          wbsCode: m.wbsCode,
          origin,
          legacyNote: origin === 'legacy' ? legacyNote : '',
          draft: validateTerms(p.content),
          version: 0,
          proposed: null,
          effective: null,
          state: 'DRAFT',
          attempts: 0,
          createdBy: actor.id,
          createdAt: now,
          history: [],
        });
        break;
      }
      const t = s.rewardTerms.find((x) => x.id === p.id);
      if (!t) throw Error('報酬条件が見つかりません。');
      notSelf(t.userId);
      const push = (
        kind: TermHistory['kind'],
        reason: string,
        before: TermContent | null,
        after: TermContent | null,
        stateBefore: TermState,
      ) =>
        t.history.push({
          kind,
          at: now,
          by: actor.id,
          reason,
          stateBefore,
          stateAfter: t.state,
          before,
          after,
        });
      if (op === 'draft') {
        if (t.state !== 'DRAFT')
          throw Error('提示後の条件は、変更理由を添えて「条件を変更」から更新してください。');
        t.draft = validateTerms(p.content);
        break;
      }
      if (op === 'present') {
        if (t.state !== 'DRAFT' || !t.draft) throw Error('提示できるのは下書きの条件のみです。');
        assignable(
          s.wbsItems.find((x) => x.id === t.missionId),
          t.userId,
        );
        if (
          t.origin === 'legacy' &&
          s.pointAwards.some((a) => a.missionId === t.missionId && a.userId === t.userId)
        )
          throw Error('この工程は旧方式でポイントを付与済みです。新方式では計上しません。');
        const content: TermContent = {
          ...validateTerms(t.draft),
          version: 1,
          presentedBy: actor.id,
          presentedAt: now,
          reason: '',
        };
        const before = t.state;
        t.proposed = content;
        t.version = 1;
        t.draft = null;
        t.state = 'PRESENTED';
        push('present', '', null, content, before);
        break;
      }
      if (op === 'change') {
        if (t.state === 'SUBMITTED')
          throw Error('提出済みです。先に承認または差し戻してから条件を変更してください。');
        if (t.state === 'CONFIRMED')
          throw Error('確定済みの報酬は条件を変更できません。訂正を記録してください。');
        if (t.state !== 'PRESENTED') throw Error('下書きは直接編集してください。');
        const reason = String(p.reason ?? '').trim();
        if (!reason || reason.length > 1000)
          throw Error('変更理由を1,000文字以内で入力してください。');
        const content = validateTerms(p.content);
        const latest = t.proposed ?? t.effective;
        if (latest && sameTerms(termsOf(latest), content)) throw Error('変更内容がありません。');
        const next: TermContent = {
          ...content,
          version: t.version + 1,
          presentedBy: actor.id,
          presentedAt: now,
          reason,
        };
        const before = t.state;
        t.version = next.version;
        t.proposed = next;
        // 担当者が再確認するまで、現在有効な条件（effective）は変えません。
        push('change', reason, latest ?? null, next, before);
        break;
      }
      throw Error('操作が不正です。');
    }
    case 'termAck': {
      const t = s.rewardTerms.find((x) => x.id === p.id);
      if (!t) throw Error('報酬条件が見つかりません。');
      if (!isParticipant(actor) || t.userId !== actor.id)
        throw Error('担当者本人のみ確認できます。');
      if (t.state !== 'PRESENTED' || !t.proposed) throw Error('確認待ちの条件がありません。');
      const proposed = t.proposed;
      t.effective = { ...proposed, ackedBy: actor.id, ackedAt: now };
      t.proposed = null;
      t.history.push({
        kind: 'ack',
        at: now,
        by: actor.id,
        reason: '',
        stateBefore: t.state,
        stateAfter: t.state,
        before: proposed,
        after: t.effective,
      });
      break;
    }
    case 'rewardSubmit': {
      const t = s.rewardTerms.find((x) => x.id === p.termId);
      if (!t) throw Error('報酬条件が見つかりません。');
      if (!isParticipant(actor) || t.userId !== actor.id)
        throw Error('担当者本人のみ提出できます。');
      if (t.state !== 'PRESENTED' || !t.effective)
        throw Error('提出できる状態ではありません。条件の確認が済んでいるか確認してください。');
      if (t.proposed)
        throw Error('条件が変更されています。新しい条件を確認してから提出してください。');
      const workSummary = String(p.workSummary ?? '').trim(),
        note = String(p.note ?? '').trim();
      if (!workSummary || workSummary.length > 5000)
        throw Error('作業内容を5,000文字以内で入力してください。');
      if (note.length > 2000) throw Error('補足事項は2,000文字以内で入力してください。');
      const links = (Array.isArray(p.links) ? p.links : []).map((x) => String(x).trim());
      if (
        links.length > 10 ||
        links.some((x) => !x || x.length > 2000 || !/^https?:\/\/[^\s]+$/.test(x))
      )
        throw Error('成果物・保存先のリンクは、httpまたはhttpsで10件まで入力してください。');
      const reportIds = [...new Set((Array.isArray(p.reportIds) ? p.reportIds : []).map(String))];
      if (
        reportIds.length > 12 ||
        reportIds.some((id) => !s.weeklyReports.some((r) => r.id === id && r.userId === actor.id))
      )
        throw Error('関連する週報は、自分の週報から12件まで選んでください。');
      const attempt = t.attempts + 1;
      const submission: RewardSubmission = {
        id: `${t.id}_s${attempt}`,
        termId: t.id,
        missionId: t.missionId,
        userId: actor.id,
        termVersion: t.effective.version,
        attempt,
        workSummary,
        deliverableCount: count(p.deliverableCount),
        links,
        reportIds,
        note,
        submittedAt: now,
        status: 'SUBMITTED',
        decidedBy: null,
        decidedAt: null,
        decisionReason: '',
      };
      const before = t.state;
      t.state = 'SUBMITTED';
      t.attempts = attempt;
      t.history.push({
        kind: 'submit',
        at: now,
        by: actor.id,
        reason: '',
        stateBefore: before,
        stateAfter: t.state,
        before: t.effective,
        after: t.effective,
      });
      s.rewardSubmissions.push(submission);
      break;
    }
    case 'rewardDecide': {
      owner();
      if ('points' in p || 'amount' in p || 'amounts' in p)
        throw Error('承認時にポイントは変更できません。事前に提示した条件のポイントが確定します。');
      const sub = s.rewardSubmissions.find((x) => x.id === p.submissionId);
      if (!sub || sub.status !== 'SUBMITTED') throw Error('確認待ちの提出がありません。');
      if (sub.userId === actor.id)
        throw Error('自分の報酬は承認できません。他の管理者が行ってください。');
      const t = s.rewardTerms.find((x) => x.id === sub.termId);
      if (!t || t.state !== 'SUBMITTED' || t.attempts !== sub.attempt || !t.effective)
        throw Error('この提出はすでに処理されています。');
      const reason = String(p.reason ?? '').trim();
      if (reason.length > 2000) throw Error('理由は2,000文字以内で入力してください。');
      const before = t.state;
      if (p.decision === 'reject') {
        if (!reason) throw Error('差し戻しの理由を入力してください。');
        sub.status = 'REJECTED';
        sub.decidedBy = actor.id;
        sub.decidedAt = now;
        sub.decisionReason = reason;
        t.state = 'PRESENTED';
        t.history.push({
          kind: 'reject',
          at: now,
          by: actor.id,
          reason,
          stateBefore: before,
          stateAfter: t.state,
          before: t.effective,
          after: t.effective,
        });
        break;
      }
      if (p.decision !== 'approve') throw Error('承認か差し戻しを選択してください。');
      if (s.rewardLedger.some((l) => l.id === t.id || l.termId === t.id))
        throw Error('この条件のポイントはすでに確定しています。');
      if (sub.termVersion !== t.effective.version)
        throw Error('提出時と条件の版が一致しません。確認し直してください。');
      sub.status = 'APPROVED';
      sub.decidedBy = actor.id;
      sub.decidedAt = now;
      sub.decisionReason = reason;
      t.state = 'CONFIRMED';
      s.rewardLedger.push({
        id: t.id,
        termId: t.id,
        missionId: t.missionId,
        userId: t.userId,
        missionTitle: t.missionTitle,
        wbsCode: t.wbsCode,
        origin: t.origin,
        termVersion: t.effective.version,
        terms: termsOf(t.effective),
        points: t.effective.points,
        submissionId: sub.id,
        submittedAt: sub.submittedAt,
        approvedAt: now,
        approvedBy: actor.id,
        countedMonth: countedMonthOf(sub.submittedAt),
      });
      t.history.push({
        kind: 'approve',
        at: now,
        by: actor.id,
        reason,
        stateBefore: before,
        stateAfter: t.state,
        before: t.effective,
        after: t.effective,
      });
      break;
    }
    case 'rewardComment': {
      if (actor.role !== 'LEADER' && !canManage(actor))
        throw Error('LEADERまたは管理者のみコメントできます。');
      const sub = s.rewardSubmissions.find((x) => x.id === p.submissionId);
      if (!sub) throw Error('提出が見つかりません。');
      if (sub.userId === actor.id) throw Error('自分の提出にはコメントできません。');
      const text = String(p.text ?? '').trim();
      if (!text || text.length > 2000) throw Error('コメントを2,000文字以内で入力してください。');
      s.rewardComments.push({
        id: `${actor.id}_${uid()}`,
        submissionId: sub.id,
        termId: sub.termId,
        userId: sub.userId,
        authorId: actor.id,
        text,
        createdAt: now,
      });
      break;
    }
    case 'rewardCorrect': {
      owner();
      const ledger = s.rewardLedger.find((l) => l.id === p.ledgerId);
      if (!ledger) throw Error('訂正する確定済み報酬が見つかりません。');
      if (ledger.userId === actor.id)
        throw Error('自分の報酬は訂正できません。他の管理者が行ってください。');
      const kind = String(p.kind) as CorrectionKind;
      if (!(kind in correctionKinds)) throw Error('訂正の種類を選択してください。');
      const reason = String(p.reason ?? '').trim();
      if (!reason || reason.length > 2000)
        throw Error('訂正の理由を2,000文字以内で入力してください。');
      const delta = p.deltaPoints;
      if (
        typeof delta !== 'number' ||
        !Number.isSafeInteger(delta) ||
        delta === 0 ||
        Math.abs(delta) > 1000000
      )
        throw Error('訂正するポイントは0以外の整数で入力してください。');
      const done = s.rewardCorrections.filter((c) => c.ledgerId === ledger.id);
      if (ledger.points + done.reduce((n, c) => n + c.deltaPoints, 0) + delta < 0)
        throw Error('訂正後のポイントが0未満になります。');
      s.rewardCorrections.push({
        id: `${ledger.id}_c${done.length + 1}`,
        ledgerId: ledger.id,
        termId: ledger.termId,
        userId: ledger.userId,
        deltaPoints: delta,
        kind,
        reason,
        createdBy: actor.id,
        createdAt: now,
        countedMonth: correctionMonthOf(now),
      });
      break;
    }
    case 'paymentState': {
      owner();
      const statement = s.paymentStatements.find((x) => x.id === p.statementId);
      if (!statement?.calculation) throw Error('発行済みの明細がありません。');
      if (statement.userId === actor.id)
        throw Error('自分の明細の支払い状態は変更できません。他の管理者が行ってください。');
      const to = String(p.status);
      if (to !== 'PAID' && to !== 'UNPAID') throw Error('支払い状態が不正です。');
      const old = s.paymentStates.find((x) => x.id === statement.id);
      const from = old?.status ?? 'UNPAID';
      if (from === to) throw Error('すでにその状態です。');
      const reason = String(p.reason ?? '').trim();
      const memo = String(p.memo ?? '').trim();
      if (reason.length > 1000 || memo.length > 1000)
        throw Error('理由・メモは1,000文字以内で入力してください。');
      if (to === 'UNPAID' && !reason) throw Error('支払済みを取り消す理由を入力してください。');
      s.paymentStates = [
        ...s.paymentStates.filter((x) => x.id !== statement.id),
        {
          id: statement.id,
          statementId: statement.id,
          userId: statement.userId,
          status: to,
          paidAt: to === 'PAID' ? now : null,
          memo,
          updatedBy: actor.id,
          updatedAt: now,
          history: [...(old?.history ?? []), { at: now, by: actor.id, from, to, reason }],
        },
      ];
      break;
    }
    case 'schedule': {
      const m = mission();
      if (!canManage(actor)) assigned(m);
      const startDate = String(p.startDate ?? '');
      validateStartDate(startDate, m.deadline);
      m.startDate = startDate;
      break;
    }
    case 'assignment': {
      const m = mission();
      if (['REPORT_SUBMITTED', 'REVIEW', 'COMPLETED'].includes(m.status))
        throw Error('提出済み・レビュー中・完了済みの担当者は変更できません。');
      const ids = p.assigneeIds as string[];
      const primaryId = p.primaryId as string | null;
      if (
        !Array.isArray(ids) ||
        ids.length > 6 ||
        new Set(ids).size !== ids.length ||
        ids.some((id) => !s.users.some((u) => u.id === id && u.active && isParticipant(u)))
      )
        throw Error('担当者は有効なメンバーから最大6人まで選んでください。');
      if (ids.length ? !primaryId || !ids.includes(primaryId) : primaryId !== null)
        throw Error('主担当を1人指定してください。');
      keepsTermHolders(m.id, ids);
      m.assigneeIds = ids;
      m.primaryId = primaryId;
      if (['OPEN', 'ASSIGNED'].includes(m.status)) m.status = ids.length ? 'ASSIGNED' : 'OPEN';
      s.taskAssignments = s.taskAssignments.filter((a) => a.missionId !== m.id);
      ids.forEach((userId) =>
        s.taskAssignments.push({
          id: `${m.id}_${userId}`,
          missionId: m.id,
          userId,
          isPrimary: userId === primaryId,
          assignedAt: now,
        }),
      );
      break;
    }
    case 'wbsStructure': {
      const existing = s.wbsItems.find((x) => x.id === p.id);
      if (p.operation === 'delete') {
        if (!existing) throw Error('工程が見つかりません。');
        const removed = new Set([existing.id]);
        for (let depth = 0; depth < 2; depth++)
          s.wbsItems.forEach((x) => {
            if (x.parentId && removed.has(x.parentId)) removed.add(x.id);
          });
        if (s.termAnchors.some((a) => removed.has(a.missionId)))
          throw Error('報酬条件が紐づく工程は削除できません。アーカイブしてください。');
        s.wbsItems = s.wbsItems
          .filter((x) => !removed.has(x.id))
          .map((x) => ({ ...x, dependencyIds: x.dependencyIds.filter((id) => !removed.has(id)) }));
        s.taskAssignments = s.taskAssignments.filter((x) => !removed.has(x.missionId));
        s.taskDependencies = s.taskDependencies.filter(
          (x) => !removed.has(x.missionId) && !removed.has(x.dependsOnId),
        );
        // Keep approved awards, reports, and private payment history intact.
        break;
      }
      if (p.operation === 'archive') {
        if (!existing) throw Error('工程が見つかりません。');
        const archived = new Set([existing.id]);
        for (let depth = 0; depth < 2; depth++)
          s.wbsItems.forEach((x) => {
            if (x.parentId && archived.has(x.parentId)) archived.add(x.id);
          });
        s.wbsItems.forEach((x) => {
          if (archived.has(x.id)) x.archived = true;
        });
        // 報酬条件・提出・確定済みのポイント・明細は、そのまま残します。
        break;
      }
      if (!['create', 'update'].includes(String(p.operation))) throw Error('操作が不正です。');
      if (p.operation === 'update' && !existing) throw Error('工程が見つかりません。');
      if (p.operation === 'create' && existing) throw Error('工程がすでに存在します。');
      const level = existing?.level ?? Number(p.level);
      if (![1, 2].includes(level)) throw Error('工程の種類を確認してください。');
      const title = String(p.title ?? '').trim();
      const description = String(p.description ?? '');
      const deadline = String(p.deadline ?? '');
      const startDate = String(p.startDate ?? '');
      if (!title || title.length > 20000 || description.length > 20000)
        throw Error('工程名・説明は20,000文字以内で入力してください。');
      if (deadline && !validPaymentDate(deadline)) throw Error('期限を確認してください。');
      validateStartDate(startDate, deadline);
      const pointValue = level === 2 ? Number(p.pointValue) : 0;
      integer(pointValue, 'ポイント', level === 2 ? 1 : 0);
      if (existing) {
        Object.assign(existing, { title, description, deadline, startDate, pointValue });
      } else {
        const parent = s.wbsItems.find((x) => x.id === p.parentId);
        if (level > 1 && (!parent || parent.level !== level - 1))
          throw Error('親工程を選択してください。');
        const parentId = level === 1 ? null : parent!.id;
        const siblings = s.wbsItems.filter((x) => x.level === level && x.parentId === parentId);
        const index =
          Math.max(0, ...siblings.map((x) => Number(x.wbsCode.split('.').at(-1)) || 0)) + 1;
        const wbsCode = level === 1 ? String(index) : `${parent!.wbsCode}.${index}`;
        const order = level === 1 ? index * 1000 : parent!.order + index;
        const id = String(p.id ?? '');
        if (!id || id.includes('/')) throw Error('工程IDが不正です。');
        s.wbsItems.push({
          id,
          projectId: 'wifi-poc',
          parentId,
          level: level as 1 | 2,
          wbsCode,
          order,
          title,
          description,
          deadline,
          startDate,
          pointValue,
          status: 'OPEN',
          autoUnlock: true,
          assigneeIds: [],
          primaryId: null,
          dependencyIds: [],
          completedAt: null,
          approvedBy: null,
          finalPoints: {},
        });
      }
      break;
    }
    case 'phase': {
      const item = s.wbsItems.find((x) => x.id === p.id && x.level === 1);
      if (!item || !String(p.title ?? '').trim()) throw Error('大工程名を確認してください。');
      item.title = String(p.title).trim();
      break;
    }
    case 'mission': {
      const m = p.item as WbsItem,
        old = s.wbsItems.find((x) => x.id === m.id);
      validateStartDate(m.startDate, m.deadline);
      const isOwner = canManage(actor);
      const isTeamEdit = !isOwner && old;

      if (isTeamEdit) {
        // TEAMメンバーによる編集：ステータス、期限、担当者、前提のみ変更可能
        if (!old.assigneeIds.includes(actor.id)) throw Error('担当者のみ編集できます。');
        if (old.status === 'COMPLETED') throw Error('完了済みの工程は編集できません。');

        // ステータスの検証（TEAMはCOMPLETEDには変更不可）
        if (
          m.status === 'COMPLETED' ||
          !['ASSIGNED', 'IN_PROGRESS', 'REPORT_SUBMITTED', 'REVISION', 'ON_HOLD'].includes(m.status)
        )
          throw Error('ステータスが不正です。');
        // 着手には、担当者本人の報酬条件の確認が必要です。
        if (
          m.status === 'IN_PROGRESS' &&
          old.status !== 'IN_PROGRESS' &&
          !startConfirmed(s, old.id, actor.id)
        )
          throw Error(
            '報酬条件を確認してから着手してください。（工程の最初の条件の確認が必要です）',
          );

        // 期限の検証
        if (m.deadline && !/^\d{4}-\d{2}-\d{2}$/.test(m.deadline))
          throw Error('期限を入力してください。');

        // 担当者の検証
        if (
          m.assigneeIds.length > 6 ||
          new Set(m.assigneeIds).size !== m.assigneeIds.length ||
          m.assigneeIds.some(
            (id) => !s.users.some((u) => u.id === id && u.active && isParticipant(u)),
          )
        )
          throw Error('担当者は有効なメンバーから最大6人まで選んでください。');
        if (
          m.assigneeIds.length
            ? !m.primaryId || !m.assigneeIds.includes(m.primaryId)
            : m.primaryId !== null
        )
          throw Error('主担当を1人指定してください。');

        keepsTermHolders(old.id, m.assigneeIds);

        // 前提の検証
        if (
          m.dependencyIds.length > 6 ||
          new Set(m.dependencyIds).size !== m.dependencyIds.length ||
          m.dependencyIds.some(
            (id) => !s.wbsItems.some((d) => d.id === id && d.level === 2 && d.order < m.order),
          )
        )
          throw Error('前提は先行する中工程から最大6件まで指定してください。');

        // 変更可能なフィールドのみ更新
        old.status = m.status;
        old.deadline = m.deadline;
        old.startDate = m.startDate ?? '';
        old.assigneeIds = m.assigneeIds;
        old.primaryId = m.primaryId;
        old.dependencyIds = m.dependencyIds;

        // 担当者の同期
        s.taskAssignments = s.taskAssignments.filter((a) => a.missionId !== m.id);
        m.assigneeIds.forEach((userId) =>
          s.taskAssignments.push({
            id: `${m.id}_${userId}`,
            missionId: m.id,
            userId,
            isPrimary: userId === m.primaryId,
            assignedAt: now,
          }),
        );

        // 前提の同期
        s.taskDependencies = s.taskDependencies.filter((d) => d.missionId !== m.id);
        m.dependencyIds.forEach((dependsOnId) =>
          s.taskDependencies.push({ id: `${m.id}_${dependsOnId}`, missionId: m.id, dependsOnId }),
        );
      } else {
        // Ownerによる編集：全フィールド変更可能
        owner();
        if (old && !['OPEN', 'LOCKED', 'ASSIGNED', 'ON_HOLD'].includes(old.status))
          throw Error('対応開始後の担当・条件は変更できません。');
        if (
          !m.title.trim() ||
          m.level !== 2 ||
          !/^\d+\.\d+$/.test(m.wbsCode) ||
          !s.wbsItems.some((x) => x.id === m.parentId && x.level === 1)
        )
          throw Error('大工程・WBS番号・タイトルを確認してください。');
        if (old && (old.wbsCode !== m.wbsCode || old.order !== m.order))
          throw Error('作成済みのWBS番号は変更できません。');
        if (old) keepsTermHolders(old.id, m.assigneeIds);
        if (s.wbsItems.some((x) => x.id !== m.id && x.wbsCode === m.wbsCode))
          throw Error('WBS番号が重複しています。');
        if (m.deadline && !/^\d{4}-\d{2}-\d{2}$/.test(m.deadline))
          throw Error('期限を入力してください。');
        integer(m.pointValue, '総ポイント', 1);
        integer(p.totalAmount, '内部総報酬');
        if (
          m.assigneeIds.length > 6 ||
          new Set(m.assigneeIds).size !== m.assigneeIds.length ||
          m.assigneeIds.some(
            (id) => !s.users.some((u) => u.id === id && u.active && isParticipant(u)),
          )
        )
          throw Error('担当者は有効なメンバーから最大6人まで選んでください。');
        if (
          m.assigneeIds.length
            ? !m.primaryId || !m.assigneeIds.includes(m.primaryId)
            : m.primaryId !== null
        )
          throw Error('主担当を1人指定してください。');
        if (
          m.dependencyIds.length > 6 ||
          new Set(m.dependencyIds).size !== m.dependencyIds.length ||
          m.dependencyIds.some(
            (id) => !s.wbsItems.some((d) => d.id === id && d.level === 2 && d.order < m.order),
          )
        )
          throw Error('前提は先行する中工程から最大6件まで指定してください。');
        m.status = !canUnlock(m, s.wbsItems)
          ? 'LOCKED'
          : m.status === 'ON_HOLD'
            ? 'ON_HOLD'
            : m.assigneeIds.length
              ? 'ASSIGNED'
              : 'OPEN';
        m.finalPoints = {};
        m.completedAt = null;
        m.approvedBy = null;
        s.wbsItems = old ? s.wbsItems.map((x) => (x.id === m.id ? m : x)) : [...s.wbsItems, m];
        s.taskAssignments = s.taskAssignments.filter((a) => a.missionId !== m.id);
        m.assigneeIds.forEach((userId) =>
          s.taskAssignments.push({
            id: `${m.id}_${userId}`,
            missionId: m.id,
            userId,
            isPrimary: userId === m.primaryId,
            assignedAt: now,
          }),
        );
        s.taskDependencies = s.taskDependencies.filter((d) => d.missionId !== m.id);
        m.dependencyIds.forEach((dependsOnId) =>
          s.taskDependencies.push({ id: `${m.id}_${dependsOnId}`, missionId: m.id, dependsOnId }),
        );
        s.rewardPrivate = s.rewardPrivate.filter((r) => r.id !== m.id);
        s.rewardPrivate.push({
          id: m.id,
          missionId: m.id,
          totalAmount: p.totalAmount as number,
          allocations: {},
          approvedAt: null,
          approvedBy: null,
          paymentStatus: 'DRAFT',
        });
      }
      break;
    }
    case 'start': {
      const m = mission();
      assigned(m);
      if (!startConfirmed(s, m.id, actor.id))
        throw Error('報酬条件を確認してから着手してください。（工程の最初の条件の確認が必要です）');
      if (effectiveStatus(m, s.wbsItems) !== 'ASSIGNED')
        throw Error('開始できる状態ではありません。');
      m.status = 'IN_PROGRESS';
      break;
    }
    case 'completion': {
      const m = mission();
      assigned(m);
      if (!['IN_PROGRESS', 'REVISION'].includes(m.status) || !canUnlock(m, s.wbsItems))
        throw Error('終了報告を編集できる状態ではありません。');
      const r = p.report as CompletionReport,
        old = s.completionReports.find((r) => r.missionId === m.id);
      if ((old?.version ?? 0) !== Number(p.baseVersion ?? 0))
        throw Error('共同担当者が更新しました。最新の報告を開き直してください。');
      if (
        !safeUrl(r.githubUrl) ||
        !safeUrl(r.externalUrl) ||
        r.attachments.some((a) => !safeUrl(a.url) || (!a.url && !a.path))
      )
        throw Error('成果物URLはhttpまたはhttpsで入力してください。');
      if (!Number.isFinite(r.workHours) || r.workHours < 0)
        throw Error('実作業時間を確認してください。');
      if (r.status === 'SUBMITTED') {
        if (!r.workSummary.trim() || !r.result.trim()) throw Error('実施内容と結果は必須です。');
        if (m.assigneeIds.length === 1) r.contributionShares = { [m.assigneeIds[0]]: 100 };
        validateAllocation(r.contributionShares, m.assigneeIds, 100, '貢献割合');
      } else if (r.status !== 'DRAFT') throw Error('終了報告の状態が不正です。');
      const saved = {
        ...r,
        id: m.id,
        missionId: m.id,
        version: (old?.version ?? 0) + 1,
        updatedAt: now,
        updatedBy: actor.id,
        submittedAt: r.status === 'SUBMITTED' ? now : null,
        reviewComment: old?.reviewComment ?? '',
      };
      s.completionReports = [...s.completionReports.filter((x) => x.id !== m.id), saved];
      if (r.status === 'SUBMITTED') m.status = 'REPORT_SUBMITTED';
      break;
    }
    case 'review': {
      owner();
      const m = mission(),
        r = s.completionReports.find((x) => x.missionId === m.id);
      if (!['REPORT_SUBMITTED', 'REVIEW'].includes(m.status) || !r || r.status !== 'SUBMITTED')
        throw Error('承認対象の終了報告がありません。');
      if (p.decision === 'begin') {
        m.status = 'REVIEW';
        break;
      }
      if (p.decision === 'revise') {
        if (!String(p.comment ?? '').trim()) throw Error('修正内容を入力してください。');
        r.status = 'REVISION';
        r.reviewComment = String(p.comment);
        r.version++;
        r.updatedAt = now;
        r.updatedBy = actor.id;
        m.status = 'REVISION';
        break;
      }
      if (p.decision !== 'approve') throw Error('承認情報が不正です。');
      // 工程の完了確認のみです。ポイントは「報酬条件」の提出・承認で確定します（ここでは付与しません）。
      m.status = 'COMPLETED';
      m.completedAt = now;
      m.approvedBy = actor.id;
      m.finalPoints = {};
      r.status = 'APPROVED';
      r.version++;
      r.updatedAt = now;
      r.updatedBy = actor.id;
      r.reviewComment = String(p.comment ?? '');
      break;
    }
    case 'report': {
      if (!isParticipant(actor)) throw Error('管理専用Adminは週報の提出対象ではありません。');
      const r = p.report as WeeklyReport;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(r.weekStart) || weekOf(jstDate(r.weekStart)) !== r.weekStart)
        throw Error('週の開始日は月曜日です。');
      if (
        r.status === 'SUBMITTED' &&
        (!r.wentWell.trim() || !r.challenges.trim() || !r.nextWeek.trim())
      )
        throw Error('必須の3項目を入力してください。');
      const saved = { ...r, id: `${actor.id}_${r.weekStart}`, userId: actor.id, updatedAt: now };
      s.weeklyReports = [...s.weeklyReports.filter((x) => x.id !== saved.id), saved];
      break;
    }
    case 'availability': {
      if (actor.role === 'ADMIN') throw Error('ADMINのMID.予定は閲覧専用です。');
      const userId = String(p.userId ?? actor.id);
      if (userId !== actor.id) owner();
      if (!s.users.some((u) => u.id === userId && isParticipant(u)))
        throw Error('対象メンバーがいません。');
      for (const c of p.cells as {
        date: string;
        hour: number;
        status: AvailabilityStatus | null;
      }[]) {
        if (
          c.date < '2026-09-01' ||
          c.date > '2027-03-31' ||
          !Number.isInteger(c.hour) ||
          c.hour < 9 ||
          c.hour > 23 ||
          (c.status !== null && !['AVAILABLE', 'MAYBE', 'UNAVAILABLE'].includes(c.status))
        )
          throw Error('予定の対象期間・時間を確認してください。');
        const id = `${userId}_${c.date}_${c.hour}`;
        s.availability = s.availability.filter((x) => x.id !== id);
        if (c.status) s.availability.push({ id, userId, ...c, status: c.status });
      }
      break;
    }
    case 'paid': {
      owner();
      const r = s.rewardPrivate.find((x) => x.id === p.id);
      if (!r || r.paymentStatus !== 'APPROVED') throw Error('未払いの承認済み報酬がありません。');
      r.paymentStatus = 'PAID';
      break;
    }
  }
  s.activityLogs.unshift({
    id: uid(),
    userId: actor.id,
    action: {
      submissionAdd: '提出物を登録',
      submissionScore: '提出物のポイントを保存',
      submissionVisibility: '提出物の集計対象を変更',
      trialSave: '実証記録を保存',
      trialDelete: '実証記録を削除',
      schedule: '開始日を更新',
      assignment: '担当者を変更',
      mission: '中工程を保存',
      phase: '大工程名を更新',
      wbsStructure: '工程を作成・編集・削除・アーカイブ',
      start: '中工程を開始',
      completion: '終了報告を保存',
      review: '終了報告をレビュー',
      report: '週報を保存',
      availability: 'MID.予定を更新',
      paid: '支払済みを記録',
      payment: '支払明細を保存',
      aiFeeSetting: '月額AI利用料を設定',
      weeklyAward: '週次の点数を保存',
      extraAward: 'その他加算を保存',
      termSave: '報酬条件を保存',
      termAck: '報酬条件を確認',
      rewardSubmit: '成果を提出',
      rewardDecide: '成果を承認・差し戻し',
      rewardComment: '確認コメントを記録',
      rewardCorrect: '確定済み報酬を訂正',
      paymentState: '支払い状態を変更',
      userNumber: 'ユーザー番号を設定',
      travelClaim: '交通費申請を保存',
      travelReview: '交通費申請を審査',
      travelDeclaration: '交通費なしの申告を更新',
      travelTemplate: '交通費の経路を保存',
    }[action.type],
    createdAt: now,
  });
  return s;
}
