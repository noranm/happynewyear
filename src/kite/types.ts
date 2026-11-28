import type { WindKind } from './constants';

/**
 * 게임 단계.
 * idle → countdown → step1 ─성공→ launch → step2 → crash → result
 *                         └실패→ drop → fail
 * 일시정지는 단계와 별개의 플래그(Sim.paused)로 관리한다.
 */
export type Phase =
  | 'idle'
  | 'countdown'
  | 'step1'
  | 'launch'
  | 'drop'
  | 'fail'
  | 'step2'
  | 'crash'
  | 'result';

export interface Bar {
  /** 아래쪽 끝 위치 (0~1-size) */
  pos: number;
  vel: number;
  size: number;
}

export interface Zone {
  center: number;
  vel: number;
  size: number;
  /** 바람이 데려가려는 지점 */
  goal: number;
  retargetIn: number;
  /** 돌풍 때 구간이 아래위로 흔들리는 만큼 (실제 구간 위치 = center + shake) */
  shake: number;
}

export interface KiteVisual {
  /** 화면 비율 좌표 (0~1) */
  x: number;
  y: number;
  rot: number;
  vy: number;
  spin: number;
}

/** 돌발 바람: 한 번에 하나만 (경고 → 진행 → 잔잔) */
export interface WindState {
  stage: 'calm' | 'warning' | 'active';
  /** 경고 중이거나 진행 중인 바람 (calm이면 'normal') */
  kind: WindKind;
  /** 현재 stage의 남은 시간 */
  timer: number;
  /** 진행 중인 바람의 전체 지속 시간 */
  total: number;
  /** calm 상태에서 다음 뽑기까지 남은 시간 */
  nextIn: number;
  /** 시간 경과에 따른 효과 강도 배율 */
  intensity: number;
  /** 지금까지 일어난 이벤트 수 */
  count: number;
}

export type ComboTier = 'none' | 'good' | 'perfect' | 'combo';

export interface ComboState {
  /** 구간 안에서 연속으로 버틴 시간 */
  streak: number;
  /** PERFECT COMBO 횟수 (연속 10초부터 1) */
  combo: number;
  tier: ComboTier;
  maxCombo: number;
  bestStreak: number;
  /** 이번 판에서 콤보로 받은 복주머니 */
  pouches: number;
}

export interface Sim {
  phase: Phase;
  paused: boolean;
  /** 현재 단계에 머문 시간 */
  phaseTime: number;
  /** 전체 연출용 시계 (일시정지 중엔 멈춤) */
  clock: number;

  taps: number;
  /** STEP 1 상승 게이지 0~1 */
  gauge: number;
  /** 화면에 보이는 연 높이 0~1 (게이지를 부드럽게 따라감) */
  lift: number;

  flightTime: number;
  bar: Bar;
  zone: Zone;
  balance: number;
  /** 현재 겹침 정도 0~1 */
  overlap: number;
  /** 연출용 바람 세기 0~1 (눈발·연줄·흔들림). 방향은 표시하지 않는다. */
  windStrength: number;

  windEvent: WindState;
  combo: ComboState;
  /** 연의 고도 (화면 높이 단위). 잘하면 오르고 못하면 떨어진다. 배경이 따라간다. */
  altitude: number;
  /** 고도 변화 속도 (연출용: 떨어질 때 연이 처진다) */
  climbRate: number;

  kite: KiteVisual;
  /** 확정된 기록 (STEP 2 비행 시간, 0.1초 단위) */
  record: number;
}

export interface FrameInput {
  /** 지금 버튼을 누르고 있는가 */
  pressed: boolean;
  /** 지난 프레임 이후 새로 들어온 터치 수 */
  taps: number;
}

export type SimEvent =
  | 'step1Success'
  | 'step1Fail'
  | 'step2Start'
  | 'crash'
  | 'result'
  | 'fail'
  | 'windWarning'
  | 'windStart'
  | 'windEnd'
  | 'good'
  | 'perfect'
  | 'combo'
  | 'comboBreak';
