// 누적 기록·칭호. 저장 방식은 storage.ts가 담당한다.

import { STATS_KEY } from './constants';

export interface JeonStats {
  best: number;
  playCount: number;
  totalEaten: number;
}

export interface JeonTitle {
  min: number;
  name: string;
}

export const TITLES: readonly JeonTitle[] = [
  { min: 0, name: '아기 생쥐' },
  { min: 10, name: '꼬마 전 도둑' },
  { min: 20, name: '날쌘 손가락' },
  { min: 30, name: '이모 등 뒤의 그림자' },
  { min: 40, name: '명절 전 도둑 대장' },
  { min: 55, name: '전설의 전 사냥꾼' },
];

export function titleFor(count: number): JeonTitle {
  let t = TITLES[0];
  for (const x of TITLES) if (count >= x.min) t = x;
  return t;
}

export interface JeonOutcome {
  eaten: number;
  byType: number[];
  caughtCount: number;
  /** 3번 들켜 끝났는가 */
  gameOver: boolean;
  isNewBest: boolean;
  previousBest: number;
  title: JeonTitle;
  next: { title: JeonTitle; remaining: number } | null;
  stats: JeonStats;
}

export const createStats = (): JeonStats => ({ best: 0, playCount: 0, totalEaten: 0 });

export function sanitizeStats(raw: unknown): JeonStats {
  const r = (raw ?? {}) as Partial<JeonStats>;
  const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0);
  return { best: n(r.best), playCount: n(r.playCount), totalEaten: n(r.totalEaten) };
}

export function applyGame(prev: JeonStats, game: { eaten: number; byType: number[]; caughtCount: number; gameOver: boolean }): JeonOutcome {
  const isNewBest = game.eaten > prev.best;
  const stats: JeonStats = {
    best: Math.max(prev.best, game.eaten),
    playCount: prev.playCount + 1,
    totalEaten: prev.totalEaten + game.eaten,
  };
  const title = titleFor(game.eaten);
  const nextTitle = TITLES.find((t) => t.min > game.eaten) ?? null;
  return {
    ...game,
    isNewBest,
    previousBest: prev.best,
    title,
    next: nextTitle ? { title: nextTitle, remaining: nextTitle.min - game.eaten } : null,
    stats,
  };
}

// ───────── 저장소 ─────────

export interface JeonStatsRepository {
  load(): JeonStats;
  save(stats: JeonStats): void;
}

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

function safeStorage(): StorageLike | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export class LocalStorageJeonRepository implements JeonStatsRepository {
  private memory: JeonStats | null = null;
  constructor(private storage: StorageLike | null = safeStorage()) {}

  load(): JeonStats {
    try {
      const raw = this.storage?.getItem(STATS_KEY);
      if (raw) return (this.memory = sanitizeStats(JSON.parse(raw)));
    } catch {
      /* 손상된 값은 무시 */
    }
    return (this.memory ??= createStats());
  }

  save(stats: JeonStats): void {
    this.memory = stats;
    try {
      this.storage?.setItem(STATS_KEY, JSON.stringify(stats));
    } catch {
      /* 저장이 막혀도 이번 세션 동안은 메모리 값으로 유지 */
    }
  }
}
