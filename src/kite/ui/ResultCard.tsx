import { useMemo } from 'react';
import type { GameOutcome } from '../stats';
import { formatMeters, formatSeconds } from '../storage';

interface Props {
  outcome: GameOutcome;
  best: number;
  onRetry: () => void;
  onVillage: () => void;
}

const CONFETTI_COLORS = ['#c8574f', '#f2d27a', '#5d7bb0', '#9fd0a3', '#f6f1e7'];

/** 최고 기록 갱신 축하: 도트 색종이 */
function Confetti() {
  const pieces = useMemo(
    () =>
      Array.from({ length: 28 }, (_, i) => ({
        left: `${(i * 37) % 100}%`,
        delay: `${((i * 53) % 900) / 1000}s`,
        duration: `${1.6 + ((i * 29) % 10) / 10}s`,
        color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
        size: i % 3 === 0 ? 8 : 6,
      })),
    [],
  );
  return (
    <div className="confetti" aria-hidden>
      {pieces.map((p, i) => (
        <span
          key={i}
          style={{ left: p.left, animationDelay: p.delay, animationDuration: p.duration, background: p.color, width: p.size, height: p.size }}
        />
      ))}
    </div>
  );
}

export default function ResultCard({ outcome, best, onRetry, onVillage }: Props) {
  const { height, flightTime, isNewBest, title, isNewTitle, next, maxCombo, pouchesEarned, comboPouches } = outcome;
  return (
    <div className="overlay">
      {isNewBest && <Confetti />}
      <div className={`px-card result-card${isNewBest ? ' is-best' : ''}`}>
        <h2 className="card-title">연날리기 종료!</h2>
        {isNewBest && <p className="new-best">최고 기록 갱신!</p>}

        <div className="title-badge">
          <span className="title-badge__label">{isNewTitle ? '새 칭호 획득' : '칭호'}</span>
          <b>{title.name}</b>
        </div>

        <dl className="result-list">
          <div>
            <dt>최고 높이</dt>
            <dd className="result-big">{formatMeters(height)}</dd>
          </div>
          <div>
            <dt>내 최고 기록</dt>
            <dd>{formatMeters(best)}</dd>
          </div>
          <div>
            <dt>비행 시간</dt>
            <dd>{formatSeconds(flightTime)}</dd>
          </div>
          <div>
            <dt>최대 콤보</dt>
            <dd>{maxCombo > 0 ? `×${maxCombo}` : '-'}</dd>
          </div>
          <div>
            <dt>복주머니</dt>
            <dd>
              +{pouchesEarned}
              {isNewBest && comboPouches < pouchesEarned && <small> (신기록 보너스 포함)</small>}
            </dd>
          </div>
        </dl>

        <p className="next-title">
          {next ? (
            <>
              <b>{next.title.name}</b>까지 {next.remaining}m 더!
            </>
          ) : (
            '가장 높은 칭호를 얻었어요!'
          )}
        </p>

        <div className="card-actions">
          <button type="button" className="px-btn px-btn--primary" onClick={onRetry}>
            다시 도전하기
          </button>
          <button type="button" className="px-btn" onClick={onVillage}>
            마을로 돌아가기
          </button>
        </div>
      </div>
    </div>
  );
}
