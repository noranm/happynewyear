// 연출 전용 카메라. 연의 고도(sim.altitude, logic.ts)를 부드럽게 따라간다.
// 잘 날리면 하늘로 오르고, 못하면 다시 마을 쪽으로 내려온다.
//
// 고도(화면 높이 단위)별 풍경 — 완벽하게 날리면 대략 이 시간에 도착:
//   0~0.2  마을과 아이              (0~15초)
//   0.2~0.5 기와지붕·나무 위         (15~30초)
//   0.5~1.3 산기슭 마을 전체와 먼 산 (30~60초)
//   1.3~1.95 산봉우리와 구름 바다    (60~90초)
//   1.95~2.6 넓고 푸른 하늘          (90~120초)
//   2.6~   높은 하늘과 햇살          (120초~)

import type { Sim } from './types';

/** 레이어별 패럴랙스 배율: 1이면 카메라와 같은 속도로 아래로 지나간다 */
// 먼 마을·산봉우리는 천천히 내려가 오래 보이고, 가까운 마당·한옥은 빨리 사라진다.
export const PARALLAX = {
  peaks: 0.18,
  farRidge: 0.12,
  nearRidge: 0.3,
  valley: 0.22,
  backVillage: 0.6,
  front: 1,
  driftClouds: 0.9,
  cloudSea: 0.85,
  cirrus: 0.6,
} as const;

/** 카메라가 연의 고도를 따라가는 속도 (클수록 빠름) */
const FOLLOW_RATE = 2.5;

export class Camera {
  alt = 0;

  update(sim: Sim, dt: number) {
    const flying = sim.phase === 'step2' || sim.phase === 'crash' || sim.phase === 'result';
    if (!flying) {
      // 새 판이 시작되면 땅으로 바로 돌아온다
      this.alt = 0;
      return;
    }
    this.alt += (sim.altitude - this.alt) * (1 - Math.exp(-FOLLOW_RATE * dt));
  }
}
