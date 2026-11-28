// 비행 시간별 칭호

export interface KiteTitle {
  id: string;
  /** 이 시간(초) 이상이면 획득 */
  minSeconds: number;
  name: string;
}

export const TITLES: readonly KiteTitle[] = [
  { id: 'awkward', minSeconds: 0, name: '연과 아직 어색한 사이' },
  { id: 'sprout', minSeconds: 5, name: '연날리기 새싹' },
  { id: 'kid', minSeconds: 15, name: '동네 연날리기 어린이' },
  { id: 'master', minSeconds: 30, name: '한옥마을 연날리기 고수' },
  { id: 'windTamer', minSeconds: 60, name: '바람을 다스리는 자' },
  { id: 'skyRuler', minSeconds: 120, name: '하늘의 지배자' },
  { id: 'legend', minSeconds: 180, name: '전설의 연날리기 장인' },
];

export function titleFor(seconds: number): KiteTitle {
  let found = TITLES[0];
  for (const t of TITLES) if (seconds >= t.minSeconds) found = t;
  return found;
}

/** 다음 칭호와 남은 시간. 마지막 칭호면 null */
export function nextTitle(seconds: number): { title: KiteTitle; remaining: number } | null {
  const next = TITLES.find((t) => t.minSeconds > seconds);
  if (!next) return null;
  return { title: next, remaining: Math.round((next.minSeconds - seconds) * 10) / 10 };
}
