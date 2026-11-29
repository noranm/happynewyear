import { WIND, type WindKind } from '../constants';

export interface Popup {
  id: number;
  text: string;
  tone: 'good' | 'perfect' | 'combo';
}

/** 다른 사람 연 옆 이름표 (화면 비율 좌표) */
export interface GhostTag {
  peer: string;
  slot: number;
  name: string;
  /** 지금 높이 (m) */
  meters: number;
  x: number;
  y: number;
  edge: 'top' | 'bottom' | null;
  crashed: boolean;
}

interface Props {
  windStage: 'calm' | 'warning' | 'active';
  windKind: WindKind;
  windTimer: number;
  streak: number;
  combo: number;
  pouches: number;
  showStreak: boolean;
  popup: Popup | null;
  ghosts: readonly GhostTag[];
}

const cfg = (k: WindKind) => (k === 'normal' ? null : WIND.KINDS[k]);

/** STEP 2 진행 중 화면 위 정보: 바람 경고, 연속 유지·콤보·복주머니, PERFECT 문구, 함께 나는 사람 이름표 */
export default function FlightHud({ windStage, windKind, windTimer, streak, combo, pouches, showStreak, popup, ghosts }: Props) {
  const wind = cfg(windKind);
  return (
    <>
      {ghosts.map((g) => (
        <div
          key={g.peer}
          className={`ghost-tag ghost-tag--${g.slot}${g.crashed ? ' is-crashed' : ''}`}
          style={{ left: `${g.x * 100}%`, top: `${g.y * 100}%` }}
          aria-hidden
        >
          <span className="ghost-tag__name">{g.name}</span>
          <span className="ghost-tag__time">
            {g.edge === 'top' ? '▲ ' : g.edge === 'bottom' ? '▼ ' : ''}
            {g.meters}m
          </span>
        </div>
      ))}

      {windStage === 'warning' && wind && (
        <div className="wind-chip wind-chip--warn" role="status">
          <span className="wind-chip__mark" aria-hidden>
            !
          </span>
          <b>{wind.label} 주의</b>
          <span>{wind.hint}</span>
          <span className="wind-chip__time">{Math.max(0, windTimer).toFixed(1)}</span>
        </div>
      )}
      {windStage === 'active' && wind && (
        <div className={`wind-chip wind-chip--${windKind}`} role="status">
          <b>{wind.label}</b>
          <span>{wind.hint}</span>
        </div>
      )}

      {showStreak && (streak >= 1 || pouches > 0) && (
        <div className="streak-meter" aria-live="off">
          {streak >= 1 && <span>연속 {streak.toFixed(1)}초</span>}
          {combo > 0 && <b>콤보 ×{combo}</b>}
          {pouches > 0 && <span className="streak-meter__pouch">복주머니 {pouches}</span>}
        </div>
      )}

      {popup && (
        <div key={popup.id} className={`combo-pop combo-pop--${popup.tone}`} aria-live="polite">
          {popup.text}
        </div>
      )}
    </>
  );
}
