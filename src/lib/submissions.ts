import { addDays, differenceInCalendarDays } from 'date-fns';
import { format, jstDate } from './time';

export type Submission = {
  id: string;
  date: string;
  authorNumber: number;
  kind: string;
  title: string;
};
export type SubmissionScore = {
  id: string;
  userId: string;
  points: number;
  updatedBy: string;
  updatedAt: string;
};

// 2026年12月8日に共有された一覧画像から読み取ったファイル名。
const source: [string, number, string, string][] = [
  ['2026-09-28', 1, 'Report', 'MID-ESP4台'],
  ['2026-09-29', 1, 'Report', 'MID-ESP4台'],
  ['2026-10-04', 1, 'Report', 'MID-ESP4台'],
  ['2026-10-19', 1, 'Report', 'MID-ESP4台'],
  ['2026-10-19', 5, 'Report', '簡易実験によるスターとメッシュの比較'],
  ['2026-10-21', 1, 'Report', 'MID-ESP4台'],
  ['2026-10-21', 2, 'Report', '実験報告 E5-1 HT20-HT40'],
  ['2026-10-24', 2, 'Report', 'まとめ報告 E5'],
  ['2026-10-24', 2, 'Report', '実験報告 E5-2 VHT80-HE80'],
  ['2026-10-26', 2, 'Report', '実験報告 E5-3 E6 低い姿勢'],
  ['2026-10-30', 5, 'Report', 'MIDでのスターとメッシュの比較'],
  ['2026-11-02', 2, 'Report', '解析報告 呼吸数と位置推定'],
  ['2026-11-07', 5, 'Report', 'MID-ESP5台メッシュ報告書'],
  ['2026-11-09', 2, 'Report', '実験報告 横になって9マス 距離と部屋の外 E6残り'],
  ['2026-11-10', 4, 'Research', 'データ伝送の手段の検討'],
  ['2026-11-10', 1, 'Appendix', 'ペットカフェヒアリング内容'],
  ['2026-11-16', 2, 'Research', 'ペット実証検証システム案'],
  ['2026-11-16', 4, 'Research', 'CSIを処理する場所と値段の比較'],
  ['2026-11-16', 5, 'Report', 'MID-ESP32メッシュ方式 姿勢＆停止時間テスト'],
  ['2026-11-23', 2, 'Report', '実験報告 ペット実証1件目'],
  ['2026-11-27', 2, 'Report', '実験報告 実証前の修正と確認試験'],
  ['2026-11-27', 3, 'Report', '1122実証解析報告'],
  ['2026-12-03', 1, 'Appendix', 'ESP32識別ID-MAC一覧'],
  ['2026-12-07', 5, 'Report', '留守中のペット異常通知システムの提案'],
  ['2026-12-07', 2, 'Report', '解析報告 RuView実データ検証'],
  ['2026-12-08', 4, 'Research', 'クラウド費用と競合製品'],
  ['2026-12-08', 3, 'Report', '1122-29実証yolo解析報告レジュメ'],
];
export const initialSubmissions: Submission[] = source.map(
  ([date, authorNumber, kind, title], index) => ({
    id: `image-${index + 1}`,
    date,
    authorNumber,
    kind,
    title,
  }),
);
export const submissionAuthors = [
  { number: 1, name: '十河' },
  { number: 2, name: '養父' },
  { number: 3, name: '砂田' },
  { number: 4, name: '池川' },
  { number: 5, name: '濵小路' },
];
/** 火曜から翌月曜までをひとまとまりとする。 */
export function submissionWeekEnd(date: string): string {
  const d = jstDate(date);
  const offset = (7 - (differenceInCalendarDays(d, jstDate('2026-09-28')) % 7)) % 7;
  return format(addDays(d, offset), 'yyyy-MM-dd');
}

/** 週の初日（火曜）の属する月にまとめる。 */
export function submissionAccountingMonth(date: string): string {
  return format(addDays(jstDate(submissionWeekEnd(date)), -6), 'yyyy-MM');
}
