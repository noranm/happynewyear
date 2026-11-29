import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { setVibrationEnabled, vibrate } from '../kite/haptics';
import { loadSettings, saveSettings, type KiteSettings } from '../kite/storage';
import SettingsToggles from '../kite/ui/SettingsToggles';
import { jeonAudio } from './audio';
import { COUNTDOWN_DURATION, GAME, JEON_TYPES, OPPA, SUSPICION, VIBRATION } from './constants';
import { createSim, formatClock, isActivePhase, isFocus, resetToIdle, startGame, stepSim, type Cause, type MomState, type OppaPhase, type Phase, type Sim, type SimEvent } from './logic';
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
  score: number;
  suspicion: number;
  gaugeHidden: boolean;
  countdown: number;
  momState: MomState;
  momLine: string;
  stun: number;
  oppa: OppaPhase;
  oppaTattled: boolean;
  momX: number;
  momY: number;
  oppaX: number;
  oppaY: number;
}

const EMPTY_HUD: Hud = {
  timeLeft: GAME.DURATION,
  score: 0,
  suspicion: 0,
  gaugeHidden: false,
  countdown: 3,
  momState: 'cook',
  momLine: '',
  stun: 0,
  oppa: 'wait',
  oppaTattled: false,
  momX: 0.5,
  momY: 0.05,
  oppaX: 0.5,
  oppaY: 0.6,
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

/** 실패 원인 문구 (마지막으로 의심도를 올린 행동) */
function causeText(cause: Cause): string {
  if (!cause) return '엄마의 의심이 가득 찼어요.';
  if (cause.kind === 'focus') return '엄마가 훑어볼 때 오물오물 씹다가 딱 걸렸어요!';
  if (cause.kind === 'oppa') return '오빠의 고자질이 결정타였어요!';
  if (cause.kind === 'overeat') return `${JEON_TYPES[cause.type].name}만 너무 많이 먹어서 바구니가 텅 비어 보였어요!`;
  const t = JEON_TYPES[cause.type];
  return t.noise === 'crunch' ? `${t.name}을 바삭바삭 먹는 소리에 들켰어요!` : `${t.name}을 하나 더 먹으려다 들켰어요!`;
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
  const [popups, setPopups] = useState<{ id: number; x: number; y: number; text: string; kind: 'score' | 'success' | 'penalty' }[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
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
  const toggleSound = useCallback(() => changeSettings({ ...settings, sound: !settings.sound }), [changeSettings, settings]);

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
    jeonAudio.setPlaying(false);
    setPaused(true);
  }, [releaseAllInput]);

  const resume = useCallback(() => {
    simRef.current.paused = false;
    releaseAllInput();
    if (simRef.current.phase === 'play') jeonAudio.setPlaying(true);
    setPaused(false);
  }, [releaseAllInput]);

  const resetTransient = useCallback(() => {
    clearTimers();
    releaseAllInput();
    jeonAudio.setPlaying(false);
    setPaused(false);
    setOutcome(null);
    setPopups([]);
    setNotice(null);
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
      const pop = (text: string, kind: 'score' | 'success' | 'penalty', at?: { x: number; y: number }) => {
        const id = ++popupId.current;
        const pos = at ?? (r ? r.kidFrac(sim) : { x: 0.5, y: 0.8 });
        setPopups((p) => [...p.slice(-4), { id, ...pos, text, kind }]);
        later(() => setPopups((p) => p.filter((q) => q.id !== id)), kind === 'success' ? 1300 : 900);
      };
      switch (ev) {
        case 'countdownTick':
          jeonAudio.play('tick');
          break;
        case 'start':
          jeonAudio.play('start');
          jeonAudio.setPlaying(true);
          break;
        case 'clockTick':
          jeonAudio.play('clock');
          break;
        case 'heartbeat':
          jeonAudio.play('heartbeat');
          break;
        case 'grab': {
          const t = JEON_TYPES[sim.kid.mouthType];
          // 소음은 효과음만 다르다 (의심도는 logic에서 종류별로 처리 — 음소거해도 똑같다)
          jeonAudio.play(t.noise === 'crunch' ? 'crunch' : t.noise === 'small' ? 'chew' : 'nibble');
          vibrate(VIBRATION.GRAB);
          r?.burst(t.noise === 'crunch' ? 'crunch' : 'grab', sim.slots[sim.kid.slot]?.x ?? sim.kid.x);
          break;
        }
        case 'swallow':
          jeonAudio.play('swallow');
          r?.burst('swallow', sim.kid.x);
          if (lastTypeRef.current >= 0) pop(`+${JEON_TYPES[lastTypeRef.current].score}`, 'score');
          break;
        case 'focus':
          jeonAudio.play('focus');
          vibrate(VIBRATION.FOCUS);
          break;
        case 'refill':
          // 엄마가 감시하며 전을 더 얹어 줌 (갓 나온 전)
          jeonAudio.play('refill');
          break;
        case 'focusClear':
          jeonAudio.play('success');
          vibrate(VIBRATION.SUCCESS);
          pop('성공!', 'success');
          break;
        case 'whistle':
          jeonAudio.play('whistle');
          break;
        case 'caught':
          jeonAudio.play('caught');
          vibrate(VIBRATION.CAUGHT);
          r?.burst('caught', sim.kid.x);
          if (!sim.gaugeHidden) pop(`의심 +${SUSPICION.FOCUS_CAUGHT}`, 'penalty');
          break;
        case 'momLine':
          jeonAudio.play('momLine');
          break;
        case 'gaugeHidden':
          jeonAudio.play('hide');
          setNotice('이제 엄마의 눈치를 잘 살피세요!');
          later(() => setNotice(null), 2400);
          break;
        case 'step':
          jeonAudio.play('step');
          break;
        case 'tattle':
          jeonAudio.play('tattle');
          if (!sim.gaugeHidden) pop(`의심 +${SUSPICION.OPPA_TATTLE}`, 'penalty');
          break;
        case 'busted':
          releaseAllInput();
          jeonAudio.play('caught');
          vibrate(VIBRATION.GAME_OVER);
          break;
        case 'end': {
          releaseAllInput();
          jeonAudio.setPlaying(false);
          jeonAudio.play(sim.gameOver ? 'gameover' : 'end');
          const result = applyGame(repo.load(), {
            score: sim.score,
            eaten: sim.eaten,
            byType: [...sim.byType],
            cleared: sim.cleared,
            lastCause: sim.lastCause,
            suspicion: Math.round(sim.suspicion),
          });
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
  /** 삼키기 직전에 입에 있던 전 종류 (점수 팝업용) */
  const lastTypeRef = useRef(-1);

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
      if (sim.kid.mouthType >= 0) lastTypeRef.current = sim.kid.mouthType;
      const events = stepSim(sim, dt, input);
      events.forEach((ev) => handleEventRef.current(ev, sim));
      const r = rendererRef.current;
      r?.draw(sim);

      if (sim.phase !== prevPhase) setPhase(sim.phase);
      if (now - lastHud >= HUD_INTERVAL_MS || sim.phase !== prevPhase) {
        lastHud = now;
        const mom = r?.momHeadFrac(sim) ?? { x: 0.5, y: 0.05 };
        const oppa = r?.oppaFrac(sim) ?? { x: 0.5, y: 0.6 };
        setHud({
          timeLeft: GAME.DURATION - sim.elapsed,
          score: sim.score,
          suspicion: sim.suspicion,
          gaugeHidden: sim.gaugeHidden,
          countdown: Math.max(1, Math.ceil((COUNTDOWN_DURATION - sim.phaseTime) / (COUNTDOWN_DURATION / 3))),
          momState: sim.mom.state,
          momLine: sim.mom.line,
          stun: sim.kid.stun,
          oppa: sim.oppa.phase,
          oppaTattled: sim.oppa.tattled,
          momX: mom.x,
          momY: mom.y,
          oppaX: oppa.x,
          oppaY: oppa.y,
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
  const watching = playing && isFocus(hud.momState);
  const susp = Math.round(hud.suspicion);
  const gaugeColor = susp < SUSPICION.GREEN_BELOW ? 'green' : susp < SUSPICION.YELLOW_BELOW ? 'yellow' : 'red';
  const timeClass = playing && hud.timeLeft <= 5 ? ' is-last5' : playing && hud.timeLeft <= 10 ? ' is-last10' : '';
  const showGauge = phase === 'countdown' || phase === 'play' || phase === 'end';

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
          <span className={`jeon-time__value${timeClass}`}>{formatClock(hud.timeLeft)}</span>
        </div>
        <div className="jeon-count" aria-label={`점수 ${hud.score}점`}>
          <span className="jeon-count__icon" aria-hidden />
          <b key={hud.score}>{hud.score}</b>
          <span className="jeon-count__unit">점</span>
        </div>
        <button type="button" className="px-btn px-btn--icon jeon-mute" aria-label={settings.sound ? '소리 끄기' : '소리 켜기'} aria-pressed={!settings.sound} onClick={toggleSound}>
          {settings.sound ? '♪' : '×'}
        </button>
      </header>

      {/* 의심도 게이지: 초반 30초는 수치까지 보이고, 후반에는 ?로 숨긴다 (값은 그대로) */}
      {showGauge && (
        <div className={`jeon-gauge${hud.gaugeHidden ? ' is-hidden' : ''}`} aria-label={hud.gaugeHidden ? '엄마의 의심도: 알 수 없음' : `엄마의 의심도 ${susp}`}>
          <span className="jeon-gauge__label">엄마의 의심</span>
          <div className="jeon-gauge__track">
            {hud.gaugeHidden ? (
              <span className="jeon-gauge__mystery">? ? ?</span>
            ) : (
              <div className={`jeon-gauge__fill is-${gaugeColor}`} style={{ width: `${susp}%` }} />
            )}
          </div>
          <span className="jeon-gauge__value">{hud.gaugeHidden ? '?' : susp}</span>
        </div>
      )}

      <div className={`kite-stage${watching ? ' is-watching' : ''}`} ref={stageRef}>
        <canvas ref={canvasRef} className="kite-canvas" aria-label="한옥 안방에서 엄마가 기름에 전을 부치고, 아이가 소쿠리 앞에서 몰래 전을 먹는 장면" />
        <div className="jeon-vignette" aria-hidden />

        {notice && (
          <div className="jeon-notice" role="status">
            {notice}
          </div>
        )}

        {(playing || phase === 'end') && hud.momLine && (
          <div className={`jeon-scold${phase === 'end' ? ' is-busted' : ''}`} style={{ left: `${hud.momX * 100}%`, top: `${hud.momY * 100}%` }}>
            {hud.momLine}
          </div>
        )}

        {playing && hud.oppa === 'point' && (
          <div className="jeon-scold jeon-scold--oppa" style={{ left: `${Math.min(80, Math.max(20, hud.oppaX * 100))}%`, top: `${hud.oppaY * 100}%` }}>
            {OPPA.LINE}
          </div>
        )}

        {popups.map((p) => (
          <div key={p.id} className={`jeon-plus jeon-plus--${p.kind}`} style={{ left: `${p.x * 100}%`, top: `${p.y * 100}%` }}>
            {p.text}
          </div>
        ))}

        {phase === 'countdown' && (
          <div className="center-pop" key={hud.countdown}>
            {hud.countdown}
          </div>
        )}
        {phase === 'end' && <div className={`banner${outcome?.cleared ? ' banner--clear' : ''}`}>{outcome?.cleared ? '버텼다! 성공!' : '딱 걸렸다!'}</div>}

        {phase === 'idle' && (
          <div className="overlay">
            <div className="px-card">
              <p className="card-eyebrow">설맞이 한옥마을</p>
              <h2 className="card-title">엄마 몰래 전 집어먹기!</h2>
              <div className="jeon-intro">
                <p>엄마가 기름에 전을 부치고 있어요. 소쿠리 앞에서 몰래 집어먹어 볼까요?</p>
                <p>
                  전을 먹을수록 <b>엄마의 의심</b>이 쌓여요. 입을 비우고 가만히 있으면 조금씩 풀려요.
                </p>
                <p>
                  바삭한 전은 점수가 높지만 <b>소리가 커서</b> 의심도 많이 사요.
                </p>
                <p>
                  엄마가 뒤집개를 멈추고 고개를 들면 <b>얼른 삼키고 가만히!</b> 그때 엄마가 전을 더 얹어 줘요. <b>김 나는 갓 나온 전</b>은 점수가 1.5배지만 의심도 더 사요.
                </p>
                <p>
                  한 가지 전만 먹다가 바구니에서 <b>눈에 띄게 줄면</b> 바로 들켜요. 여러 종류를 골고루!
                </p>
                <p>의심이 100이 되면 끝! {GAME.DURATION}초를 버티면 성공이에요. 30초가 지나면 의심 게이지가 사라져요.</p>
              </div>
              <ul className="jeon-menu">
                {JEON_TYPES.map((t, i) => (
                  <li key={t.id}>
                    <span className={`jeon-chip jeon-chip--${t.id}`} aria-hidden />
                    <span>{t.name}</span>
                    <small>
                      {t.score}점 · 의심 +{t.suspicion}
                      {t.noise === 'crunch' ? ' · 바삭!' : i >= 2 && i <= 3 ? ' · 천천히' : ''}
                    </small>
                  </li>
                ))}
              </ul>
              <p className="jeon-keys">
                ◀ ▶ 꾹 = 이동 · 전 먹기! 꾹 = 먹기 (떼면 고개 들기)
                <br />
                PC: ← → 이동 · 스페이스 먹기 · P 일시정지
              </p>
              {stats.playCount > 0 && (
                <p className="card-stats">
                  최고 {stats.best}점 · {titleFor(stats.best).name}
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
              <p className="card-text">엄마도 잠깐 쉬는 중이에요. 남은 시간과 의심도 함께 멈춰 있어요.</p>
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
              <span className="tap-label">{stunned && playing ? '움찔!' : '전 먹기!'}</span>
              <span className="tap-sub">{playing ? (held.eat ? '냠냠…' : '꾹 누르기') : phase === 'countdown' ? '준비' : ''}</span>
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
  const { score, eaten, byType, cleared, isNewBest, stats, title, next, lastCause } = outcome;
  return (
    <div className="overlay">
      {isNewBest && cleared && (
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
        <h2 className="card-title">{cleared ? '60초 버티기 성공!' : lastCause?.kind === 'overeat' ? `“${JEON_TYPES[lastCause.type].overeatLine}”` : '“너 전 몰래 먹었지?!”'}</h2>
        {!cleared && <p className="jeon-cause">{causeText(lastCause)}</p>}
        {isNewBest && <p className="new-best">최고 점수 갱신!</p>}
        <div className="title-badge">
          <span className="title-badge__label">칭호</span>
          <b>{title.name}</b>
        </div>
        <dl className="result-list">
          <div>
            <dt>최종 점수</dt>
            <dd className="result-big">{score}점</dd>
          </div>
          <div>
            <dt>먹은 전</dt>
            <dd>{eaten}개</dd>
          </div>
        </dl>
        <ul className="jeon-bytype">
          {JEON_TYPES.map((t, i) => (
            <li key={t.id}>
              <span className={`jeon-chip jeon-chip--${t.id}`} aria-hidden />
              {t.name} <b>{byType[i]}</b>
            </li>
          ))}
        </ul>
        <dl className="result-list">
          <div>
            <dt>개인 최고 점수</dt>
            <dd>{stats.best}점</dd>
          </div>
        </dl>
        <p className="next-title">
          {next ? (
            <>
              <b>{next.title.name}</b>까지 {next.remaining}점 더!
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
