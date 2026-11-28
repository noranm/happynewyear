import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { setVibrationEnabled, vibrate } from '../kite/haptics';
import { loadSettings, saveSettings, type KiteSettings } from '../kite/storage';
import SettingsToggles from '../kite/ui/SettingsToggles';
import { jeonAudio } from './audio';
import { COUNTDOWN_DURATION, GAME, JEON_TYPES, RESULT_ORDER, VIBRATION } from './constants';
import { createSim, formatClock, isActivePhase, isFocus, resetToIdle, startGame, stepSim, type MomState, type Phase, type Sim, type SimEvent } from './logic';
import { Renderer } from './render';
import { applyGame, LocalStorageJeonRepository, titleFor, type JeonOutcome, type JeonStats, type JeonStatsRepository } from './stats';
// 도트 UI 공용 스타일(버튼·카드·HUD)은 연날리기 스타일시트를 함께 쓴다
import '../kite/kite.css';
import './jeon.css';

export interface JeonGameProps {
  /** '마을로 돌아가기' 버튼 */
  onReturnToVillage?: () => void;
  /** 한 판이 끝나 기록이 확정될 때 */
  onGameEnd?: (outcome: JeonOutcome) => void;
  /** 기록 저장 방식. 기본은 localStorage */
  statsRepository?: JeonStatsRepository;
}

interface Hud {
  timeLeft: number;
  eaten: number;
  warnings: number;
  countdown: number;
  momState: MomState;
  scold: string;
  stun: number;
  kidX: number;
  kidY: number;
  momX: number;
  momY: number;
}

const EMPTY_HUD: Hud = {
  timeLeft: GAME.DURATION,
  eaten: 0,
  warnings: 0,
  countdown: 3,
  momState: 'cook',
  scold: '',
  stun: 0,
  kidX: 0.5,
  kidY: 0.8,
  momX: 0.5,
  momY: 0.05,
};
const HUD_INTERVAL_MS = 50;

function pixelCirclePath(n = 16): string {
  const r = n / 2;
  const right: string[] = [];
  const left: string[] = [];
  for (let y = 0; y < n; y++) {
    const dy = y + 0.5 - r;
    const hw = Math.round(Math.sqrt(Math.max(0, r * r - dy * dy)));
    const pct = (v: number) => `${((v / n) * 100).toFixed(2)}%`;
    right.push(`${pct(r + hw)} ${pct(y)}`, `${pct(r + hw)} ${pct(y + 1)}`);
    left.unshift(`${pct(r - hw)} ${pct(y + 1)}`, `${pct(r - hw)} ${pct(y)}`);
  }
  return `polygon(${[...right, ...left].join(',')})`;
}

type HoldKey = 'eat' | 'left' | 'right';

export default function JeonGame({ onReturnToVillage, onGameEnd, statsRepository }: JeonGameProps) {
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const simRef = useRef(createSim());
  const rendererRef = useRef<Renderer | null>(null);
  // 버튼별로 누르고 있는 포인터 + 키보드
  const pointersRef = useRef<Record<HoldKey, Set<number>>>({ eat: new Set(), left: new Set(), right: new Set() });
  const keysRef = useRef<Record<HoldKey, boolean>>({ eat: false, left: false, right: false });
  const repo = useMemo(() => statsRepository ?? new LocalStorageJeonRepository(), [statsRepository]);
  const [stats, setStats] = useState<JeonStats>(() => repo.load());
  const onGameEndRef = useRef(onGameEnd);
  onGameEndRef.current = onGameEnd;
  const timersRef = useRef<number[]>([]);

  const [phase, setPhase] = useState<Phase>('idle');
  const [paused, setPaused] = useState(false);
  const [hud, setHud] = useState<Hud>(EMPTY_HUD);
  const [outcome, setOutcome] = useState<JeonOutcome | null>(null);
  const [held, setHeld] = useState<Record<HoldKey, boolean>>({ eat: false, left: false, right: false });
  const [popups, setPopups] = useState<{ id: number; x: number; y: number }[]>([]);
  const [settings, setSettings] = useState<KiteSettings>(() => loadSettings());
  const clipPath = useMemo(() => pixelCirclePath(), []);

  useEffect(() => {
    jeonAudio.setEnabled(settings.sound);
    setVibrationEnabled(settings.vibration);
  }, [settings]);

  const changeSettings = useCallback((next: KiteSettings) => {
    setSettings(next);
    saveSettings(next);
    if (next.sound) jeonAudio.unlock();
  }, []);

  const later = useCallback((fn: () => void, ms: number) => {
    timersRef.current.push(window.setTimeout(fn, ms));
  }, []);
  const clearTimers = useCallback(() => {
    timersRef.current.forEach((id) => window.clearTimeout(id));
    timersRef.current = [];
  }, []);
  useEffect(() => clearTimers, [clearTimers]);

  const isHeld = (key: HoldKey) => pointersRef.current[key].size > 0 || keysRef.current[key];
  const syncHeld = useCallback(() => {
    setHeld({ eat: isHeld('eat'), left: isHeld('left'), right: isHeld('right') });
  }, []);

  /** 일시정지·재시작·종료 때 눌린 입력을 모두 푼다 */
  const releaseAllInput = useCallback(() => {
    (['eat', 'left', 'right'] as HoldKey[]).forEach((k) => {
      pointersRef.current[k].clear();
      keysRef.current[k] = false;
    });
    syncHeld();
  }, [syncHeld]);

  const pause = useCallback(() => {
    const sim = simRef.current;
    if (!isActivePhase(sim.phase) || sim.paused) return;
    sim.paused = true;
    releaseAllInput();
    setPaused(true);
  }, [releaseAllInput]);

  const resume = useCallback(() => {
    simRef.current.paused = false;
    releaseAllInput();
    setPaused(false);
  }, [releaseAllInput]);

  const resetTransient = useCallback(() => {
    clearTimers();
    releaseAllInput();
    setPaused(false);
    setOutcome(null);
    setPopups([]);
    setHud(EMPTY_HUD);
  }, [clearTimers, releaseAllInput]);

  const start = useCallback(() => {
    jeonAudio.unlock();
    startGame(simRef.current);
    resetTransient();
    setPhase('countdown');
  }, [resetTransient]);

  const backToVillage = useCallback(() => {
    resetToIdle(simRef.current);
    resetTransient();
    setPhase('idle');
    onReturnToVillage?.();
  }, [onReturnToVillage, resetTransient]);

  // ───────── 캔버스 ─────────
  useEffect(() => {
    const stage = stageRef.current;
    const canvas = canvasRef.current;
    if (!stage || !canvas) return;
    const renderer = new Renderer(canvas);
    rendererRef.current = renderer;
    if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__jeon = { sim: simRef.current, renderer };
    const fit = () => renderer.resize(stage.clientWidth, stage.clientHeight);
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(stage);
    return () => ro.disconnect();
  }, []);

  // ───────── 이벤트 → 소리·진동·연출 ─────────
  const popupId = useRef(0);
  const handleEvent = useCallback(
    (ev: SimEvent, sim: Sim) => {
      const r = rendererRef.current;
      switch (ev) {
        case 'countdownTick':
          jeonAudio.play('tick');
          break;
        case 'start':
          jeonAudio.play('start');
          break;
        case 'grab':
          jeonAudio.play('grab');
          vibrate(VIBRATION.GRAB);
          r?.burst('grab', sim.slots[sim.kid.slot]?.x ?? sim.kid.x);
          break;
        case 'swallow': {
          jeonAudio.play('swallow');
          r?.burst('swallow', sim.kid.x);
          const id = ++popupId.current;
          const pos = r ? r.kidFrac(sim) : { x: 0.5, y: 0.8 };
          setPopups((p) => [...p.slice(-4), { id, ...pos }]);
          later(() => setPopups((p) => p.filter((q) => q.id !== id)), 800);
          break;
        }
        case 'glance':
          jeonAudio.play('glance');
          break;
        case 'look':
          break;
        case 'focus':
          jeonAudio.play('focus');
          vibrate(VIBRATION.FOCUS);
          break;
        case 'caught':
          jeonAudio.play('caught');
          vibrate(VIBRATION.CAUGHT);
          r?.burst('caught', sim.kid.x);
          break;
        case 'refill':
          r?.burst('refill', sim.slots[sim.imo.refillSlot]?.x ?? 64);
          break;
        case 'end': {
          releaseAllInput();
          jeonAudio.play(sim.gameOver ? 'gameover' : 'end');
          if (sim.gameOver) vibrate(VIBRATION.GAME_OVER);
          const result = applyGame(repo.load(), { eaten: sim.eaten, byType: [...sim.byType], caughtCount: sim.caughtCount, gameOver: sim.gameOver });
          repo.save(result.stats);
          setStats(result.stats);
          setOutcome(result);
          onGameEndRef.current?.(result);
          break;
        }
        case 'result':
          setOutcome((o) => {
            if (o?.isNewBest) {
              jeonAudio.play('newBest');
              vibrate(VIBRATION.NEW_BEST);
            }
            return o;
          });
          break;
      }
    },
    [repo, later, releaseAllInput],
  );
  const handleEventRef = useRef(handleEvent);
  handleEventRef.current = handleEvent;

  // ───────── 게임 루프 (requestAnimationFrame + delta time) ─────────
  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    let lastHud = 0;
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const sim = simRef.current;
      const dt = (now - last) / 1000;
      last = now;
      const input = { eat: isHeld('eat'), dir: (isHeld('right') ? 1 : 0) - (isHeld('left') ? 1 : 0) };
      const prevPhase = sim.phase;
      const events = stepSim(sim, dt, input);
      events.forEach((ev) => handleEventRef.current(ev, sim));
      const r = rendererRef.current;
      r?.draw(sim);

      if (sim.phase !== prevPhase) setPhase(sim.phase);
      if (now - lastHud >= HUD_INTERVAL_MS || sim.phase !== prevPhase) {
        lastHud = now;
        const kid = r?.kidFrac(sim) ?? { x: 0.5, y: 0.8 };
        const mom = r?.momHeadFrac(sim) ?? { x: 0.5, y: 0.05 };
        setHud({
          timeLeft: GAME.DURATION - sim.elapsed,
          eaten: sim.eaten,
          warnings: sim.caughtCount,
          countdown: Math.max(1, Math.ceil((COUNTDOWN_DURATION - sim.phaseTime) / (COUNTDOWN_DURATION / 3))),
          momState: sim.mom.state,
          scold: sim.mom.scold,
          stun: sim.kid.stun,
          kidX: kid.x,
          kidY: kid.y,
          momX: mom.x,
          momY: mom.y,
        });
      }
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);

  // ───────── 탭 비활성화 시 자동 일시정지 ─────────
  useEffect(() => {
    const onVisibility = () => {
      const hidden = document.visibilityState === 'hidden';
      jeonAudio.setHidden(hidden);
      if (hidden) pause();
    };
    const onBlur = () => pause();
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('blur', onBlur);
    window.addEventListener('pagehide', onBlur);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('pagehide', onBlur);
    };
  }, [pause]);

  // ───────── 입력: 세 버튼 모두 '누르고 있는 동안' ─────────
  const onHoldDown = (key: HoldKey) => (e: ReactPointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    jeonAudio.unlock();
    if (simRef.current.paused) return;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* up/cancel 이벤트로 정리된다 */
    }
    pointersRef.current[key].add(e.pointerId);
    syncHeld();
  };
  const onHoldEnd = (key: HoldKey) => (e: ReactPointerEvent<HTMLButtonElement>) => {
    pointersRef.current[key].delete(e.pointerId);
    syncHeld();
  };
  const holdProps = (key: HoldKey) => ({
    onPointerDown: onHoldDown(key),
    onPointerUp: onHoldEnd(key),
    onPointerCancel: onHoldEnd(key),
    onLostPointerCapture: onHoldEnd(key),
  });

  useEffect(() => {
    const keyOf = (k: string): HoldKey | null =>
      k === ' ' || k === 'ArrowDown' || k === 's' || k === 'S'
        ? 'eat'
        : k === 'ArrowLeft' || k === 'a' || k === 'A'
          ? 'left'
          : k === 'ArrowRight' || k === 'd' || k === 'D'
            ? 'right'
            : null;
    const down = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'p' || e.key === 'P') {
        if (simRef.current.paused) resume();
        else pause();
        return;
      }
      const key = keyOf(e.key);
      if (!key) return;
      const ph = simRef.current.phase;
      if (ph !== 'play' && ph !== 'countdown') return;
      e.preventDefault();
      if (e.repeat || simRef.current.paused) return;
      jeonAudio.unlock();
      keysRef.current[key] = true;
      syncHeld();
    };
    const up = (e: KeyboardEvent) => {
      const key = keyOf(e.key);
      if (!key) return;
      keysRef.current[key] = false;
      syncHeld();
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  }, [pause, resume, syncHeld]);

  // ───────── 화면 ─────────
  const playing = phase === 'play';
  const canPause = isActivePhase(phase);
  const controlsLive = playing && !paused;
  const stunned = hud.stun > 0;
  const focusOn = playing && isFocus(hud.momState) && hud.momState !== 'focusStop';

  return (
    <div className="kite-root jeon-root" onContextMenu={(e) => e.preventDefault()}>
      <header className="kite-hud jeon-hud">
        <button
          type="button"
          className="px-btn px-btn--icon"
          aria-label={paused ? '계속하기' : '일시정지'}
          onClick={() => (paused ? resume() : pause())}
          disabled={!canPause}
        >
          {paused ? '▶' : 'Ⅱ'}
        </button>
        <div className="jeon-time" aria-label="남은 시간">
          <span className="jeon-time__label">남은 시간</span>
          <span className={`jeon-time__value${playing && hud.timeLeft <= 10 ? ' is-low' : ''}`}>{formatClock(hud.timeLeft)}</span>
        </div>
        <div className="jeon-count" aria-label={`먹은 전 ${hud.eaten}개`}>
          <span className="jeon-count__icon" aria-hidden />
          <b key={hud.eaten}>{hud.eaten}</b>
          <span className="jeon-count__unit">개</span>
        </div>
        <div className="jeon-warn" aria-label={`경고 ${hud.warnings}/${GAME.MAX_WARNINGS}`}>
          <span>경고</span>
          <div className="jeon-warn__icons">
            {Array.from({ length: GAME.MAX_WARNINGS }, (_, i) => (
              <i key={i} className={i < hud.warnings ? 'is-on' : ''} />
            ))}
          </div>
        </div>
      </header>

      <div className="kite-stage" ref={stageRef}>
        <canvas ref={canvasRef} className="kite-canvas" aria-label="한옥 안방에서 엄마와 이모가 전을 부치고, 아이가 이모 등 뒤에 숨어 있는 장면" />

        {focusOn && (
          <div className="jeon-status jeon-status--alert" role="status">
            집중 감시! 고개 들고 가만히!
          </div>
        )}

        {(playing || phase === 'end') && hud.momState === 'angry' && hud.scold && (
          <div className="jeon-scold" style={{ left: `${hud.momX * 100}%`, top: `${hud.momY * 100}%` }}>
            {hud.scold}
          </div>
        )}

        {popups.map((p) => (
          <div key={p.id} className="jeon-plus" style={{ left: `${p.x * 100}%`, top: `${p.y * 100}%` }}>
            +1
          </div>
        ))}

        {phase === 'countdown' && (
          <div className="center-pop" key={hud.countdown}>
            {hud.countdown}
          </div>
        )}
        {phase === 'end' && <div className="banner">{outcome?.gameOver ? '세 번이나 들켰다!' : '그만! 상 차리자~'}</div>}

        {phase === 'idle' && (
          <div className="overlay">
            <div className="px-card">
              <p className="card-eyebrow">설맞이 한옥마을</p>
              <h2 className="card-title">엄마 몰래 전 집어먹기!</h2>
              <div className="jeon-intro">
                <p>엄마와 이모가 전을 부치고 있어요!</p>
                <p>통통한 이모 뒤에 숨어 엄마 몰래 전을 먹어보세요.</p>
                <p>
                  엄마가 돌아보기 전에 <b>얼른 삼켜야</b> 해요!
                </p>
                <p>
                  엄마가 집중적으로 감시할 때는 <b>고개를 들고 가만히</b> 있으세요.
                </p>
                <p>{GAME.DURATION}초 동안 얼마나 많은 전을 먹을 수 있을까요?</p>
              </div>
              <p className="jeon-keys">
                ◀ ▶ 꾹 = 이동 · 전 먹기! 꾹 = 먹기 (떼면 고개 들기)
                <br />
                PC: ← → 이동 · 스페이스 먹기 · P 일시정지 · 3번 들키면 끝
              </p>
              {stats.playCount > 0 && (
                <p className="card-stats">
                  최고 {stats.best}개 · {titleFor(stats.best).name}
                </p>
              )}
              <SettingsToggles settings={settings} onChange={changeSettings} />
              <div className="card-actions">
                <button type="button" className="px-btn px-btn--primary" onClick={start}>
                  게임 시작
                </button>
                <button type="button" className="px-btn" onClick={backToVillage}>
                  마을로 돌아가기
                </button>
              </div>
            </div>
          </div>
        )}

        {phase === 'result' && outcome && <JeonResult outcome={outcome} onRetry={start} onVillage={backToVillage} />}

        {paused && (
          <div className="overlay">
            <div className="px-card">
              <h2 className="card-title">잠시 멈춤</h2>
              <p className="card-text">엄마도 잠깐 쉬는 중이에요. 남은 시간도 함께 멈춰 있어요.</p>
              <SettingsToggles settings={settings} onChange={changeSettings} />
              <div className="card-actions">
                <button type="button" className="px-btn px-btn--primary" onClick={resume}>
                  계속하기
                </button>
                <button type="button" className="px-btn" onClick={start}>
                  처음부터
                </button>
                <button type="button" className="px-btn" onClick={backToVillage}>
                  마을로 돌아가기
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      <footer className={`kite-controls jeon-controls${controlsLive ? '' : ' is-idle'}`}>
        <button type="button" className={`px-btn jeon-move${held.left ? ' is-held' : ''}`} aria-label="왼쪽으로 이동 (누르고 있기)" {...holdProps('left')}>
          ◀
        </button>
        <div className={`tap-wrap jeon-eat-wrap${held.eat ? ' is-pressed' : ''}${controlsLive && !stunned ? '' : ' is-idle'}`}>
          <button type="button" className="tap-btn" style={{ clipPath }} aria-label="전 먹기 (누르고 있기)" {...holdProps('eat')}>
            <span className="tap-face" style={{ clipPath }}>
              <span className="tap-label">{stunned && playing ? '들켰다!' : '전 먹기!'}</span>
              <span className="tap-sub">{playing ? (stunned ? '움찔…' : held.eat ? '냠냠…' : '꾹 누르기') : phase === 'countdown' ? '준비' : ''}</span>
            </span>
          </button>
        </div>
        <button type="button" className={`px-btn jeon-move${held.right ? ' is-held' : ''}`} aria-label="오른쪽으로 이동 (누르고 있기)" {...holdProps('right')}>
          ▶
        </button>
      </footer>
    </div>
  );
}

function JeonResult({ outcome, onRetry, onVillage }: { outcome: JeonOutcome; onRetry: () => void; onVillage: () => void }) {
  const { eaten, byType, caughtCount, isNewBest, stats, title, next, gameOver } = outcome;
  return (
    <div className="overlay">
      {isNewBest && (
        <div className="confetti" aria-hidden>
          {Array.from({ length: 24 }, (_, i) => (
            <span
              key={i}
              style={{
                left: `${(i * 37) % 100}%`,
                animationDelay: `${((i * 53) % 900) / 1000}s`,
                animationDuration: `${1.6 + ((i * 29) % 10) / 10}s`,
                background: ['#c8574f', '#f2d27a', '#c98a3c', '#78a37f', '#f6f1e7'][i % 5],
                width: i % 3 === 0 ? 8 : 6,
                height: i % 3 === 0 ? 8 : 6,
              }}
            />
          ))}
        </div>
      )}
      <div className={`px-card result-card${isNewBest ? ' is-best' : ''}`}>
        <h2 className="card-title">{gameOver ? '엄마한테 딱 걸렸다!' : '전 집어먹기 끝!'}</h2>
        {isNewBest && <p className="new-best">최고 기록 갱신!</p>}
        <div className="title-badge">
          <span className="title-badge__label">칭호</span>
          <b>{title.name}</b>
        </div>
        <dl className="result-list">
          <div>
            <dt>먹은 전</dt>
            <dd className="result-big">{eaten}개</dd>
          </div>
        </dl>
        <ul className="jeon-bytype">
          {RESULT_ORDER.map((i) => (
            <li key={JEON_TYPES[i].id}>
              <span className={`jeon-chip jeon-chip--${JEON_TYPES[i].id}`} aria-hidden />
              {JEON_TYPES[i].name} <b>{byType[i]}</b>
            </li>
          ))}
        </ul>
        <dl className="result-list">
          <div>
            <dt>엄마에게 들킨 횟수</dt>
            <dd>{caughtCount}번</dd>
          </div>
          <div>
            <dt>개인 최고 기록</dt>
            <dd>{stats.best}개</dd>
          </div>
        </dl>
        <p className="next-title">
          {next ? (
            <>
              <b>{next.title.name}</b>까지 {next.remaining}개 더!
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
            한옥마을로 돌아가기
          </button>
        </div>
      </div>
    </div>
  );
}
