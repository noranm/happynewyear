// 엄마 몰래 전 집어먹기 — 밸런스 설정. 플레이 테스트 조정은 이 파일에서만 하면 된다.
// 거리 단위는 화면 가로 112칸(도트) 기준, 시간은 초.
//
// 핵심: 의심도 관리 + 전 종류 선택 + 먹는 타이밍.
//  - 전을 먹으면 의심도가 오르고, 입을 비우고 기다리면 내려간다. 100이 되면 게임 오버.
//  - 엄마는 불규칙한 간격으로 집중 감시를 한다. 그때 먹고 있거나 입에 전이 있으면 의심도 +30.

export const COUNTDOWN_DURATION = 2.4;

export const WORLD = { WIDTH: 112, MID: 56 } as const;

export const GAME = {
  DURATION: 60,
  /** 끝(성공·게임오버) 연출 시간 */
  END_ANIM: 1.8,
} as const;

// ───────── 의심도 ─────────

export const SUSPICION = {
  MAX: 100,
  /** 전을 먹지 않고 입이 비어 있을 때 초당 감소량 */
  DECAY_PER_SEC: 4,
  /** 입이 빈 뒤 이 시간이 지나야 감소가 시작된다 (먹고 바로 쉬는 반복을 덜 유리하게) */
  DECAY_DELAY: 0.6,
  /** 집중 감시 중 적발 (집중 감시 1회당 최대 한 번) */
  FOCUS_CAUGHT: 30,
  /** 오빠의 고자질 */
  OPPA_TATTLE: 25,
  /** 이 시점(초)부터 게이지와 수치를 숨긴다 (내부 값은 그대로) */
  HIDE_AT: 30,
  /** 게이지 색: 이 값 미만 초록 / 미만 노랑 / 이상 빨강 */
  GREEN_BELOW: 40,
  YELLOW_BELOW: 70,
} as const;

/** 의심도에 따른 엄마의 혼잣말 (후반부 게이지가 숨겨졌을 때의 힌트) */
export const MOM_LINES = {
  /** 이 값 이상이면 '중간' */
  MID: 35,
  /** 이 값 이상이면 '높음' */
  HIGH: 70,
  MID_LINE: '무슨 소리가 나는데?',
  HIGH_LINE: '아까부터 뭔가 수상한데…',
  BUSTED_LINE: '너 전 몰래 먹었지?!',
  /** (과다 섭취 탈락 대사는 JEON_TYPES의 overeatLine) */
  /** 같은 단계에서 다시 말하기까지 최소 간격 */
  COOLDOWN: 8,
  /** 말풍선이 떠 있는 시간 */
  SHOW_TIME: 2.2,
} as const;

// ───────── 전 종류 (바구니 왼쪽 → 오른쪽 순서) ─────────
// eat: 입에 넣은 뒤 씹는 시간(빠름 0.5 · 보통 0.8 · 느림 1.15)
// noise: 'none' 거의 없음 · 'small' 작음 · 'crunch' 바삭바삭 (효과음만 다르고, 의심도는 suspicion 값으로 통합)
// 소리가 클수록 의심도가 많이 오르지만 점수가 높다. 느린 전은 점수 대비 의심도는 좋지만 집중 감시에 걸리기 쉽다.

export type Noise = 'none' | 'small' | 'crunch';
export interface JeonType {
  id: string;
  name: string;
  eat: number;
  noise: Noise;
  score: number;
  suspicion: number;
  /** 이 전이 너무 줄어 들켰을 때 엄마 대사 */
  overeatLine: string;
}

export const JEON_TYPES: readonly JeonType[] = [
  { id: 'hobak', name: '애호박전', eat: 0.5, noise: 'none', score: 10, suspicion: 5, overeatLine: '애호박전이 왜 이렇게 없어?!' },
  { id: 'dongtae', name: '동태전', eat: 0.8, noise: 'none', score: 20, suspicion: 8, overeatLine: '동태전 누가 다 먹었어?!' },
  { id: 'donggeurang', name: '동그랑땡', eat: 1.15, noise: 'small', score: 30, suspicion: 10, overeatLine: '동그랑땡이 왜 이렇게 없어?!' },
  { id: 'kkochi', name: '꼬치전', eat: 1.15, noise: 'small', score: 40, suspicion: 12, overeatLine: '꼬치전이 다 어디 갔어?!' },
  { id: 'kimchi', name: '김치전', eat: 0.8, noise: 'crunch', score: 40, suspicion: 15, overeatLine: '김치전 누가 다 먹었어?!' },
  { id: 'gamja', name: '감자전', eat: 0.5, noise: 'crunch', score: 50, suspicion: 20, overeatLine: '감자전이 벌써 이것뿐이야?!' },
];

// ───────── 아이 · 먹기 ─────────

export const KID = {
  START_X: 56,
  MIN_X: 13,
  MAX_X: 99,
  /** 좌우 이동 속도 (칸/초) */
  SPEED: 54,
  /** 몸을 숙여 전을 입에 넣기까지 (버튼을 누르고 있어야 함) */
  REACH_TIME: 0.3,
  /** 꿀꺽 삼키는 시간 (씹는 시간은 전 종류별 eat) */
  SWALLOW_TIME: 0.18,
  /** 먹기 판정 범위: 아이 중심에서 이 거리 안의 전만 먹을 수 있다 (화면 폭의 약 1/8) */
  REACH_RANGE: 7,
  /** 집중 감시에 걸렸을 때 깜짝 놀라 굳는 시간 */
  STUN: 0.8,
  /** 집중 감시를 피한 뒤 시치미 떼는 모션 길이 (조작하면 바로 풀림) */
  SMUG_TIME: 2.4,
} as const;

/**
 * 완성된 전을 담은 둥근 대나무 소쿠리 하나 (화면 맨 앞).
 * 전은 고정 위치의 개별 객체: 먹으면 그 자리만 비고, 집중 감시 때 엄마가 한 종류를 다시 채운다.
 */
export const BASKET = {
  CX: 56,
  RX: 44,
  RY: 16,
  /** 종류별 무더기 중심 x (JEON_TYPES 순서) */
  GROUP_X: [22, 36, 50, 63, 77, 91],
  GROUP_HALF: 5,
  /** 종류별 최대 적재량 (자리 수). 리필해도 이보다 늘지 않는다 */
  MAX_PER_TYPE: 8,
  /** 시작할 때 종류별 개수 */
  START_PER_TYPE: 8,
} as const;

/** 집중 감시가 시작될 때 함께 일어나는 리필 (별도 이벤트·대기·페널티 없음) */
export const REFILL = {
  /** 집중 감시 1회당 한 종류, 이 범위에서 무작위 개수 (최대 적재량까지만) */
  MIN: 2,
  MAX: 4,
} as const;

/** 갓 나온 전: 리필된 전은 김이 나며, 점수와 의심도가 모두 크다 (이동해서 노릴 이유) */
export const FRESH = {
  SCORE_MULT: 1.5,
  SUSPICION_MULT: 1.3,
} as const;

/** 특정 전 과다 섭취: 먹은 직후 그 종류의 (남은 개수 / 최대 적재량)이 이 값 이하이면 즉시 탈락 */
export const OVEREAT = {
  RATIO: 0.3,
} as const;

// ───────── 엄마 · 집중 감시 ─────────

export const MOM = {
  /** 프라이팬 건너편에 앉은 자리 (시선의 출발점) */
  BASE_X: 52,
} as const;

export const MOM_POSE = {
  FOCUS_RISE: -6,
  ANGRY_RISE: -5,
  REACT_RISE: -3,
  LEAN_RATE: 10,
  GAZE_RATE: 9,
} as const;

/**
 * 집중 감시: 의심도와 상관없이 불규칙한 간격으로 일어난다.
 * 뒤집개 멈춤 → 수상한 표정 → 상체 들기 (여기까지 예고, 판정 없음) → 훑기 → 빤히 보기 (판정)
 */
export const FOCUS = {
  /** 다음 집중 감시까지 간격: 경과 시간에 따라 GAP_EARLY → GAP_LATE 로 완만하게 */
  GAP_EARLY: [4.5, 8.5],
  GAP_LATE: [4.0, 7.5],
  /** 게임 시작 후 첫 감시까지 */
  FIRST: [3.0, 5.0],
  STOP: 0.45,
  SUSPECT: 0.65,
  RISE: 0.4,
  /** 판정 시간 = SWEEP + STARE (1~2초 무작위) */
  SWEEP: 0.6,
  STARE_MIN: 0.4,
  STARE_MAX: 1.4,
  /** 들켰을 때 엄마가 화내는 시간 (그동안 판정 없음) */
  CAUGHT_REACT: 1.3,
} as const;

// ───────── 돌발 이벤트: 오빠의 고자질 ─────────

export const OPPA = {
  /** 한 게임에 이벤트가 일어날 확률 (최대 1회) */
  CHANCE: 0.7,
  /** 등장 시점: 전체 시간의 이 비율 사이 무작위 */
  AT_MIN: 0.2,
  AT_MAX: 0.8,
  /** 화면을 가로질러 지나가는 시간 */
  WALK_TIME: 3.4,
  /** 다음 집중 감시까지 이만큼 여유가 있을 때만 등장 (감시와 겹치지 않게) */
  CLEAR_OF_FOCUS: 4.2,
  /** 고자질할 때 멈춰서 가리키는 시간 */
  POINT_TIME: 0.9,
  /** 엄마가 고자질을 듣고 놀라는 시간 */
  MOM_REACT: 1.0,
  STEP_EVERY: 0.24,
  LINE: '엄마! 얘 전 먹어!',
} as const;

// ───────── 점수 ─────────

/** 칭호 (최종 점수 기준) */
export const TITLES = [
  { min: 0, name: '아기 생쥐' },
  { min: 100, name: '꼬마 전 도둑' },
  { min: 250, name: '날쌘 손가락' },
  { min: 400, name: '눈치 백단' },
  { min: 500, name: '명절 전 도둑 대장' },
  { min: 600, name: '전설의 전 사냥꾼' },
] as const;

// ───────── 소리 ─────────

export const AUDIO = {
  MASTER: 0.8,
  /** 초시계: 남은 시간에 따른 째깍 간격 */
  TICK: { NORMAL: 1.0, SPEEDUP_FROM: 20, LAST10: 0.5, LAST5: 0.25 },
  /** 집중 감시 중 심장 박동 간격 */
  HEARTBEAT_EVERY: 0.8,
  VOLUME: {
    tick: 0.05,
    heartbeat: 0.16,
    sizzle: 0.014,
    bubble: 0.025,
    crunch: 0.12,
    nibble: 0.05,
    swallow: 0.06,
    success: 0.05,
    whistle: 0.035,
    caught: 0.07,
    step: 0.09,
    tattle: 0.045,
  },
} as const;

/** 남은 시간에 따른 째깍 간격 */
export function tickInterval(remaining: number): number {
  const T = AUDIO.TICK;
  if (remaining <= 5) return T.LAST5;
  if (remaining <= 10) return T.LAST10;
  if (remaining <= T.SPEEDUP_FROM) return T.LAST10 + ((remaining - 10) / (T.SPEEDUP_FROM - 10)) * (T.NORMAL - T.LAST10);
  return T.NORMAL;
}

export const VIBRATION = {
  GRAB: [15],
  FOCUS: [30, 40, 30],
  CAUGHT: [220, 60, 120],
  GAME_OVER: [300],
  NEW_BEST: [80, 60, 80, 60, 200],
  SUCCESS: [20, 40, 20],
} as const;

export const MAX_FRAME_DT = 0.05;
export const STATS_KEY = 'hanok.jeon.stats.v2';
