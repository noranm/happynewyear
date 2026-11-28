// 누적 기록과 보상 계산 (순수 함수). 저장 방식은 storage.ts의 저장소가 담당한다.

import { REWARDS } from './constants';
import { nextTitle, titleFor, TITLES, type KiteTitle } from './titles';

/** 한옥마을 본 프로젝트와 공유할 연날리기 기록 */
export interface KiteStats {
  version: 1;
  bestRecord: number;
  /** 누적 비행 시간(초) */
  totalFlightTime: number;
  /** 총 플레이 횟수 (STEP 1 실패 포함) */
  playCount: number;
  bestCombo: number;
  /** 가장 길게 구간 안에서 버틴 시간 */
  bestStreak: number;
  /** 획득한 칭호 id */
  unlockedTitles: string[];
  /** 복주머니 재화 (상점·다른 미니게임과 연동 예정) */
  pouches: number;
}

export function createStats(): KiteStats {
  return {
    version: 1,
    bestRecord: 0,
    totalFlightTime: 0,
    playCount: 0,
    bestCombo: 0,
    bestStreak: 0,
    unlockedTitles: [],
    pouches: 0,
  };
}

/** 한 판의 결과 */
export interface GameSummary {
  /** STEP 1을 통과했는가 (false면 비행 기록 없음) */
  launched: boolean;
  record: number;
  maxCombo: number;
  bestStreak: number;
  /** 이번 판에 PERFECT COMBO로 받은 복주머니 */
  comboPouches: number;
}

export interface GameOutcome {
  stats: KiteStats;
  record: number;
  isNewBest: boolean;
  title: KiteTitle;
  /** 이번 판에 처음 얻은 칭호인가 */
  isNewTitle: boolean;
  next: { title: KiteTitle; remaining: number } | null;
  maxCombo: number;
  comboPouches: number;
  pouchesEarned: number;
}

/** 이번 판 복주머니 = 콤보로 받은 것 + 최고 기록 보너스 */
export function pouchesFor(summary: GameSummary, isNewBest: boolean): number {
  if (!summary.launched) return 0;
  return summary.comboPouches + (isNewBest ? REWARDS.POUCH_NEW_BEST : 0);
}

/** 이전 기록 + 이번 판 → 새 기록 (원본은 바꾸지 않음) */
export function applyGame(prev: KiteStats, summary: GameSummary): GameOutcome {
  const record = summary.launched ? summary.record : 0;
  const isNewBest = summary.launched && record > prev.bestRecord;
  const title = titleFor(record);
  const isNewTitle = summary.launched && !prev.unlockedTitles.includes(title.id);
  const pouchesEarned = pouchesFor(summary, isNewBest);

  const unlocked = new Set(prev.unlockedTitles);
  if (summary.launched) for (const t of TITLES) if (record >= t.minSeconds) unlocked.add(t.id);

  const stats: KiteStats = {
    ...prev,
    bestRecord: Math.max(prev.bestRecord, record),
    totalFlightTime: Math.round((prev.totalFlightTime + record) * 10) / 10,
    playCount: prev.playCount + 1,
    bestCombo: Math.max(prev.bestCombo, summary.maxCombo),
    bestStreak: Math.max(prev.bestStreak, Math.floor(summary.bestStreak * 10) / 10),
    unlockedTitles: TITLES.filter((t) => unlocked.has(t.id)).map((t) => t.id),
    pouches: prev.pouches + pouchesEarned,
  };
  return {
    stats,
    record,
    isNewBest,
    title,
    isNewTitle,
    next: nextTitle(record),
    maxCombo: summary.maxCombo,
    comboPouches: summary.launched ? summary.comboPouches : 0,
    pouchesEarned,
  };
}

/** 저장된 값이 깨졌거나 예전 형식이어도 안전하게 읽는다 (예전 magpieCount 같은 필드는 버린다) */
export function sanitizeStats(raw: unknown): KiteStats {
  const base = createStats();
  if (!raw || typeof raw !== 'object') return base;
  const r = raw as Record<string, unknown>;
  const num = (k: keyof KiteStats) => {
    const v = Number(r[k]);
    return Number.isFinite(v) && v >= 0 ? v : 0;
  };
  return {
    version: 1,
    bestRecord: num('bestRecord'),
    totalFlightTime: num('totalFlightTime'),
    playCount: Math.floor(num('playCount')),
    bestCombo: Math.floor(num('bestCombo')),
    bestStreak: num('bestStreak'),
    unlockedTitles: Array.isArray(r.unlockedTitles) ? r.unlockedTitles.filter((x): x is string => typeof x === 'string') : [],
    pouches: Math.floor(num('pouches')),
  };
}
