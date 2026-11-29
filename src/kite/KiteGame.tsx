import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { kiteAudio } from './audio';
import { ALTITUDE, COUNTDOWN_DURATION, MULTI, RECORD, STEP1, VIBRATION, type WindKind } from './constants';
import { setVibrationEnabled, vibrate } from './haptics';
import { createSim, heightMeters, isActivePhase, resetToIdle, startGame, stepSim } from './logic';
import { pouchesForCombo } from './systems/combo';
import { ghostScreenPos, presenceFor, SkyRoom, type Ghost } from './multiplayer';
import { Renderer } from './render';
import { applyGame, type GameOutcome, type KiteStats } from './stats';
import {
  formatMeters,
  loadSettings,
  LocalStorageStatsRepository,
  saveSettings,
  type KiteSettings,
  type KiteStatsRepository,
} from './storage';
import { titleFor } from './titles';
import type { Phase, Sim, SimEvent } from './types';
import FlightHud, { type GhostTag, type Popup } from './ui/FlightHud';
import ResultCard from './ui/ResultCard';
import SettingsToggles from './ui/SettingsToggles';
import './kite.css';

export type KiteGameResult = GameOutcome;

export interface KiteGameProps {
  /** '마을로 돌아가기' 버튼. 상위 한옥마을 프로젝트에서 장면 전환을 연결한다. */
  onReturnToVillage?: () => void;
  /** 한 판이 끝나 기록이 확정될 때 (STEP 1 실패 포함) */
  onGameEnd?: (outcome: GameOutcome) => void;
  /** 누적 기록이 바뀔 때마다 (복주머니 등을 마을 화면과 맞출 때) */
  onStatsChange?: (stats: KiteStats) => void;
  /** 기록 저장 방식. 기본은 localStorage. 서버 저장으로 바꿀 때 교체한다. */
  statsRepository?: KiteStatsRepository;
}

interface Hud {
  timeLeft: number;
  gauge: number;
  /** STEP 1 성공 횟수와 과녁 칸 (표시 위치는 매 프레임 ref로 직접 그린다) */
  hits: number;
  zoneCenter: number;
  zoneWidth: number;
  /** 마지막 판정과 그 번호 (반짝임 다시 재생용) */
  judge: 'hit' | 'miss' | null;
  judgeId: number;
  /** 지금 높이·이번 판 최고 높이 (m) */
  height: number;
  maxHeight: number;
  countdown: number;
  phaseTime: number;
  windStage: 'calm' | 'warning' | 'active';
  windKind: WindKind;
  windTimer: number;
  streak: number;
  combo: number;
  pouches: number;
  ghosts: GhostTag[];
  /** 지금 함께 날고 있는 다른 사람 수 */
  othersFlying: number;
}

const EMPTY_HUD: Hud = {
  timeLeft: STEP1.DURATION,
  gauge: 0,
  hits: 0,
  zoneCenter: 0.62,
  zoneWidth: STEP1.ZONE_WIDTH,
  judge: null,
  judgeId: 0,
  height: 0,
  maxHeight: 0,
  countdown: 3,
  phaseTime: 0,
  windStage: 'calm',
  windKind: 'normal',
  windTimer: 0,
  streak: 0,
  combo: 0,
  pouches: 0,
  ghosts: [],
  othersFlying: 0,
};
const HUD_INTERVAL_MS = 50;
/** PERFECT 때 올라가는 높이 (m, 문구용) */
const boostMeters = Math.round(ALTITUDE.PERFECT_BOOST * RECORD.METERS_PER_ALTITUDE);
const POPUP_MS = 1100;

function toTags(ghosts: readonly Ghost[], myAlt: number): GhostTag[] {
  return ghosts.map((g) => {
    const pos = ghostScreenPos(g, myAlt);
    return { peer: g.peer, slot: g.slot, name: g.name, meters: heightMeters(g.kite.a), x: pos.x, y: pos.y, edge: pos.edge, crashed: g.kite.ph === 'c' };
  });
}

/** 16×16 격자 위의 계단형 원 → 원형 버튼도 도트처럼 보이게 */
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

export default function KiteGame({ onReturnToVillage, onGameEnd, onStatsChange, statsRepository }: KiteGameProps) {
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const simRef = useRef(createSim());
  const rendererRef = useRef<Renderer | null>(null);
  const pointersRef = useRef(new Set<number>());
  const keyHeldRef = useRef(false);
  const pendingTapsRef = useRef(0);
  const repo = useMemo(() => statsRepository ?? new LocalStorageStatsRepository(), [statsRepository]);
  const statsRef = useRef<KiteStats>(repo.load());
  const callbacksRef = useRef({ onGameEnd, onStatsChange });
  callbacksRef.current = { onGameEnd, onStatsChange };
  const timersRef = useRef<number[]>([]);

  const [phase, setPhase] = useState<Phase>('idle');
  const [paused, setPaused] = useState(false);
  const [hud, setHud] = useState<Hud>(EMPTY_HUD);
  const [stats, setStats] = useState<KiteStats>(statsRef.current);
  const [outcome, setOutcome] = useState<GameOutcome | null>(null);
  const [failHits, setFailHits] = useState(0);
  /** STEP 1 표시(커서): React 렌더 없이 매 프레임 위치를 바꾼다 → 타이밍이 부드럽고 정확 */
  const cursorRef = useRef<HTMLDivElement>(null);
  const judgeIdRef = useRef(0);
  const [pressed, setPressed] = useState(false);
  const [tapPulse, setTapPulse] = useState(0);
  const [settings, setSettings] = useState<KiteSettings>(() => loadSettings());
  const [popup, setPopup] = useState<Popup | null>(null);
  const roomRef = useRef<SkyRoom | null>(null);

  const clipPath = useMemo(() => pixelCirclePath(), []);

  // 함께 날리기: 같은 페이지를 연 사람들과 연 상태를 주고받는다 (없으면 혼자 모드)
  useEffect(() => {
    const room = new SkyRoom();
    roomRef.current = room;
    void room.connect();
    return () => {
      room.dispose();
      roomRef.current = null;
    };
  }, []);

  // 설정 반영
  useEffect(() => {
    kiteAudio.setEnabled(settings.sound);
    setVibrationEnabled(settings.vibration);
  }, [settings]);

  const changeSettings = useCallback((next: KiteSettings) => {
    setSettings(next);
    saveSettings(next);
    if (next.sound) kiteAudio.unlock();
  }, []);

  /** 잠시 보였다 사라지는 표시용 타이머. 재시작·언마운트 때 한꺼번에 정리한다. */
  const later = useCallback((fn: () => void, ms: number) => {
    timersRef.current.push(window.setTimeout(fn, ms));
  }, []);
  const clearTimers = useCallback(() => {
    timersRef.current.forEach((id) => window.clearTimeout(id));
    timersRef.current = [];
  }, []);
  useEffect(() => clearTimers, [clearTimers]);

  const releaseAllInput = useCallback(() => {
    pointersRef.current.clear();
    keyHeldRef.current = false;
    pendingTapsRef.current = 0;
    setPressed(false);
  }, []);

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
    setPopup(null);
    setHud((h) => ({ ...EMPTY_HUD, othersFlying: h.othersFlying }));
  }, [clearTimers, releaseAllInput]);

  const start = useCallback(() => {
    kiteAudio.unlock();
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

  /** 한 판 결과를 누적 기록에 반영하고 저장 */
  const commitGame = useCallback(
    (sim: Sim, launched: boolean) => {
      // 다른 탭에서 바뀌었을 수 있으니 저장소에서 새로 읽어 누적한다
      const result = applyGame(repo.load(), {
        launched,
        height: sim.record,
        flightTime: sim.flightTime,
        maxCombo: sim.combo.maxCombo,
        bestStreak: sim.combo.bestStreak,
        comboPouches: sim.combo.pouches,
      });
      statsRef.current = result.stats;
      repo.save(result.stats);
      setStats(result.stats);
      callbacksRef.current.onStatsChange?.(result.stats);
      callbacksRef.current.onGameEnd?.(result);
      return result;
    },
    [repo],
  );

  // ───────── 캔버스 크기 ─────────
  useEffect(() => {
    const stage = stageRef.current;
    const canvas = canvasRef.current;
    if (!stage || !canvas) return;
    const renderer = new Renderer(canvas);
    rendererRef.current = renderer;
    // 개발 서버에서만: 브라우저 콘솔로 상태를 살펴보는 디버그 핸들 (배포 빌드에서는 제거됨)
    if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__kite = { sim: simRef.current, renderer, room: () => roomRef.current };
    const fit = () => renderer.resize(stage.clientWidth, stage.clientHeight);
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(stage);
    return () => ro.disconnect();
  }, []);

  // ───────── 이벤트 → 소리·진동·연출 ─────────
  const popupIdRef = useRef(0);
  const lastOutcomeRef = useRef<GameOutcome | null>(null);
  const handleEvent = useCallback(
    (ev: SimEvent, sim: Sim) => {
      const renderer = rendererRef.current;
      const showPopup = (text: string, tone: Popup['tone']) => {
        const id = ++popupIdRef.current;
        setPopup({ id, text, tone });
        later(() => setPopup((p) => (p?.id === id ? null : p)), POPUP_MS);
      };
      switch (ev) {
        case 'step1Hit':
          judgeIdRef.current += 1;
          kiteAudio.play('good');
          vibrate(VIBRATION.PERFECT);
          break;
        case 'step1Miss':
          judgeIdRef.current += 1;
          kiteAudio.play('miss');
          break;
        case 'step1Success':
          kiteAudio.play('launch');
          vibrate(VIBRATION.LAUNCH);
          break;
        case 'fail':
          setFailHits(sim.timing.hits);
          commitGame(sim, false);
          break;
        case 'windWarning':
          kiteAudio.play('warning');
          break;
        case 'windStart':
          if (sim.windEvent.kind !== 'tailwind') kiteAudio.play('windStart');
          if (sim.windEvent.kind === 'strong' || sim.windEvent.kind === 'gust') vibrate(VIBRATION.STRONG_WIND);
          break;
        case 'good':
          showPopup('GOOD', 'good');
          renderer?.burst(sim.kite.x, sim.kite.y, 'good');
          kiteAudio.play('good');
          break;
        case 'perfect':
          showPopup(`PERFECT! ↑${boostMeters}m`, 'perfect');
          renderer?.burst(sim.kite.x, sim.kite.y, 'perfect');
          kiteAudio.play('perfect');
          vibrate(VIBRATION.PERFECT);
          break;
        case 'combo': {
          const gained = pouchesForCombo(sim.combo.combo);
          showPopup(`PERFECT COMBO ×${sim.combo.combo} ↑${boostMeters}m · 복주머니 +${gained}`, 'combo');
          renderer?.burst(sim.kite.x, sim.kite.y, 'combo');
          renderer?.pouchPop(sim.kite.x, sim.kite.y, gained);
          kiteAudio.play('combo');
          vibrate(VIBRATION.PERFECT);
          break;
        }
        case 'crash': {
          kiteAudio.play('crash');
          vibrate(VIBRATION.CRASH);
          const result = commitGame(sim, true);
          lastOutcomeRef.current = result;
          setOutcome(result);
          break;
        }
        case 'result':
          if (lastOutcomeRef.current?.isNewBest) {
            kiteAudio.play('newBest');
            vibrate(VIBRATION.NEW_BEST);
          }
          break;
      }
    },
    [commitGame, later],
  );
  const handleEventRef = useRef(handleEvent);
  handleEventRef.current = handleEvent;

  // ───────── 게임 루프 (requestAnimationFrame + dt) — 한 번만 등록 ─────────
  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    let lastHud = 0;
    let lastSend = 0;
    let ghosts: Ghost[] = [];

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const sim = simRef.current;
      const dt = (now - last) / 1000;
      last = now;
      const input = {
        pressed: pointersRef.current.size > 0 || keyHeldRef.current,
        taps: pendingTapsRef.current,
      };
      pendingTapsRef.current = 0;
      const prevPhase = sim.phase;
      const events = stepSim(sim, dt, input);
      events.forEach((ev) => handleEventRef.current(ev, sim));

      // 함께 날리기: 내 연 보내기 + 다른 사람 연 받기
      const room = roomRef.current;
      if (room && now - lastSend >= MULTI.SEND_INTERVAL_MS) {
        lastSend = now;
        room.publish(presenceFor(sim.phase, sim.kite, sim.altitude, sim.flightTime));
        ghosts = room.others();
      }
      rendererRef.current?.draw(sim, ghosts);
      if (cursorRef.current) cursorRef.current.style.left = `${sim.timing.cursor * 100}%`;

      if (sim.phase !== prevPhase) setPhase(sim.phase);
      if (now - lastHud >= HUD_INTERVAL_MS || sim.phase !== prevPhase) {
        lastHud = now;
        kiteAudio.setWind(sim.phase === 'step2' ? sim.windStrength : 0.15);
        const myAlt = rendererRef.current?.camera.alt ?? 0;
        setHud({
          timeLeft: sim.phase === 'step1' ? Math.max(0, STEP1.DURATION - sim.phaseTime) : sim.phase === 'countdown' ? STEP1.DURATION : 0,
          gauge: sim.gauge,
          hits: sim.timing.hits,
          zoneCenter: sim.timing.zoneCenter,
          zoneWidth: sim.timing.zoneWidth,
          judge: sim.timing.last,
          judgeId: judgeIdRef.current,
          height: heightMeters(sim.altitude),
          maxHeight: sim.phase === 'step2' ? heightMeters(sim.maxAltitude) : sim.record,
          countdown: Math.max(1, Math.ceil((COUNTDOWN_DURATION - sim.phaseTime) / (COUNTDOWN_DURATION / 3))),
          phaseTime: sim.phaseTime,
          windStage: sim.windEvent.stage,
          windKind: sim.windEvent.kind,
          windTimer: sim.windEvent.timer,
          streak: sim.combo.streak,
          combo: sim.combo.combo,
          pouches: sim.combo.pouches,
          ghosts: sim.phase === 'step2' || sim.phase === 'crash' ? toTags(ghosts, myAlt) : [],
          othersFlying: ghosts.length,
        });
      }
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);

  // ───────── 탭 비활성화·포커스 이탈 시 자동 일시정지 ─────────
  useEffect(() => {
    const onVisibility = () => {
      const hidden = document.visibilityState === 'hidden';
      kiteAudio.setHidden(hidden);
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

  // ───────── 입력 ─────────
  const registerTap = useCallback(() => {
    const sim = simRef.current;
    if (sim.paused) return;
    if (sim.phase === 'step1' || sim.phase === 'step2') {
      pendingTapsRef.current += 1;
      setTapPulse((n) => n + 1);
    }
  }, []);

  const onPointerDown = (e: ReactPointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (simRef.current.paused) return;
    kiteAudio.unlock();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* 캡처 실패해도 up/cancel 이벤트로 정리된다 */
    }
    pointersRef.current.add(e.pointerId);
    setPressed(true);
    registerTap();
  };

  const onPointerEnd = (e: ReactPointerEvent<HTMLButtonElement>) => {
    pointersRef.current.delete(e.pointerId);
    setPressed(pointersRef.current.size > 0 || keyHeldRef.current);
  };

  useEffect(() => {
    const isTapKey = (k: string) => k === ' ' || k === 'ArrowUp' || k === 'Enter';
    const down = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'p' || e.key === 'P') {
        if (simRef.current.paused) resume();
        else pause();
        return;
      }
      if (!isTapKey(e.key)) return;
      const phaseNow = simRef.current.phase;
      if (phaseNow !== 'step1' && phaseNow !== 'step2') return;
      e.preventDefault();
      if (e.repeat) return;
      kiteAudio.unlock();
      keyHeldRef.current = true;
      setPressed(true);
      registerTap();
    };
    const up = (e: KeyboardEvent) => {
      if (!isTapKey(e.key)) return;
      keyHeldRef.current = false;
      setPressed(pointersRef.current.size > 0);
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  }, [pause, resume, registerTap]);

  // ───────── 화면 ─────────
  const playing = phase === 'step1' || phase === 'step2';
  const canPause = isActivePhase(phase);
  const best = stats.bestHeight;
  // 기록 = 이번 판에 오른 최고 높이
  const currentRecord = phase === 'step2' ? hud.maxHeight : phase === 'crash' || phase === 'result' ? outcome?.height ?? 0 : 0;
  const buttonLabel =
    phase === 'step1' ? '지금!' : phase === 'step2' ? '꾹 누르기' : phase === 'countdown' ? '준비' : phase === 'launch' ? '슝!' : '·';
  const buttonSub = phase === 'step1' ? '칸에 들어올 때' : phase === 'step2' ? '떼면 내려가요' : '';
  const showHint = phase === 'step2' && hud.phaseTime < 3.2;

  return (
    <div className="kite-root" onContextMenu={(e) => e.preventDefault()}>
      <header className="kite-hud">
        <button
          type="button"
          className="px-btn px-btn--icon"
          aria-label={paused ? '계속하기' : '일시정지'}
          onClick={() => (paused ? resume() : pause())}
          disabled={!canPause}
        >
          {paused ? '▶' : 'Ⅱ'}
        </button>
        <h1 className="kite-title">연날리기</h1>
        <dl className="kite-scores">
          <div>
            <dt>높이</dt>
            <dd>{formatMeters(currentRecord)}</dd>
          </div>
          <div>
            <dt>최고</dt>
            <dd>{formatMeters(best)}</dd>
          </div>
        </dl>
      </header>

      <div className="kite-stage" ref={stageRef}>
        <canvas ref={canvasRef} className="kite-canvas" aria-label="눈 내리는 한옥마을에서 연을 날리는 장면" />

        {phase === 'step1' && (
          <div className="px-panel step1-panel">
            <div className="step1-row">
              <span className="tag">STEP 1 · 연 띄우기</span>
              <span className="step1-time">{hud.timeLeft.toFixed(1)}초</span>
            </div>
            {/* 타이밍 막대: 표시가 빨간 칸에 들어올 때 누르기 */}
            <div
              key={hud.judgeId}
              className={`timing-bar${hud.judge === 'hit' ? ' is-hit' : hud.judge === 'miss' ? ' is-miss' : ''}`}
              aria-hidden
            >
              <div
                className="timing-bar__zone"
                style={{ left: `${(hud.zoneCenter - hud.zoneWidth / 2) * 100}%`, width: `${hud.zoneWidth * 100}%` }}
              />
              <div className="timing-bar__cursor" ref={cursorRef} />
            </div>
            <div className="step1-row step1-row--small">
              <span className="timing-pips" role="img" aria-label={`${STEP1.TARGET_HITS}번 중 ${hud.hits}번 성공`}>
                {Array.from({ length: STEP1.TARGET_HITS }, (_, i) => (
                  <i key={i} className={i < hud.hits ? 'is-on' : ''} />
                ))}
              </span>
              <span>{hud.judge === 'miss' ? '아깝다! 한 칸 내려가요' : '칸에 들어올 때 누르기'}</span>
            </div>
          </div>
        )}

        {showHint && (
          <div className="px-panel hint-panel">
            <b>STEP 2 · 높이 날리기</b>
            <span>노란 막대를 초록 구간에 맞춰요</span>
          </div>
        )}

        {phase === 'step2' && (
          <>
            <div className="balance-label" aria-hidden>
              균형
            </div>
            <FlightHud
              windStage={hud.windStage}
              windKind={hud.windKind}
              windTimer={hud.windTimer}
              streak={hud.streak}
              combo={hud.combo}
              pouches={hud.pouches}
              showStreak={!showHint}
              popup={popup}
              ghosts={hud.ghosts}
            />
          </>
        )}

        {phase === 'countdown' && (
          <div className="center-pop" key={hud.countdown}>
            {hud.countdown}
          </div>
        )}

        {phase === 'launch' && <div className="banner">연이 떴다!</div>}

        {phase === 'idle' && (
          <div className="overlay">
            <div className="px-card">
              <p className="card-eyebrow">설맞이 한옥마을</p>
              <h2 className="card-title">연날리기</h2>
              <ol className="howto">
                <li>
                  <b>STEP 1</b> 좌우로 오가는 표시가 빨간 칸에 들어올 때 버튼을 눌러요. {STEP1.TARGET_HITS}번 맞히면 연이 떠요. 빗나가면 한 칸 내려가요.
                </li>
                <li>
                  <b>STEP 2</b> 버튼을 누르면 노란 막대가 오르고, 떼면 내려가요. 움직이는 초록 구간에 막대를 맞추면 연이 높이 오르고, 놓치면 떨어져요.
                </li>
                <li>가장 높이 올라간 높이가 기록이 돼요. 오래 맞추면 PERFECT COMBO! 콤보마다 복주머니를 받아요.</li>
              </ol>
              {hud.othersFlying > 0 && <p className="card-stats">지금 {hud.othersFlying}명이 하늘에서 연을 날리고 있어요</p>}
              {stats.playCount > 0 && (
                <p className="card-stats">
                  {titleFor(stats.bestHeight).name} · 복주머니 {stats.pouches}개
                </p>
              )}
              <SettingsToggles settings={settings} onChange={changeSettings} />
              <button type="button" className="px-btn px-btn--primary" onClick={start}>
                시작하기
              </button>
            </div>
          </div>
        )}

        {phase === 'fail' && (
          <div className="overlay">
            <div className="px-card">
              <h2 className="card-title">연이 뜨지 못했어요</h2>
              <p className="card-text">
                {STEP1.TARGET_HITS}번 중 {failHits}번 맞혔어요. 표시가 빨간 칸 안에 들어왔을 때 눌러 보세요!
              </p>
              <div className="card-actions">
                <button type="button" className="px-btn px-btn--primary" onClick={start}>
                  다시 도전하기
                </button>
                <button type="button" className="px-btn" onClick={backToVillage}>
                  마을로 돌아가기
                </button>
              </div>
            </div>
          </div>
        )}

        {phase === 'result' && outcome && <ResultCard outcome={outcome} best={best} onRetry={start} onVillage={backToVillage} />}

        {paused && (
          <div className="overlay">
            <div className="px-card">
              <h2 className="card-title">잠시 멈춤</h2>
              <p className="card-text">기록 시간도 함께 멈춰 있어요.</p>
              <SettingsToggles settings={settings} onChange={changeSettings} />
              <div className="card-actions">
                <button type="button" className="px-btn px-btn--primary" onClick={resume}>
                  계속하기
                </button>
                <button type="button" className="px-btn" onClick={start}>
                  처음부터
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      <footer className="kite-controls">
        <div className={`tap-wrap${pressed ? ' is-pressed' : ''}${playing && !paused ? '' : ' is-idle'}`}>
          <button
            type="button"
            className="tap-btn"
            style={{ clipPath }}
            aria-label="연 조작 버튼"
            onPointerDown={onPointerDown}
            onPointerUp={onPointerEnd}
            onPointerCancel={onPointerEnd}
            onLostPointerCapture={onPointerEnd}
          >
            <span className="tap-face" style={{ clipPath }} key={tapPulse}>
              <span className="tap-label">{buttonLabel}</span>
              {buttonSub && <span className="tap-sub">{buttonSub}</span>}
            </span>
          </button>
        </div>
      </footer>
    </div>
  );
}
