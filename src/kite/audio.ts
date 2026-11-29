// 효과음과 배경 소리를 Web Audio로 직접 합성한다 (외부 음원 파일 없음 → 저작권 걱정 없음).
// 배경: 바람 소리(걸러낸 잡음) + 평조 5음(솔·라·도·레·미)으로 가끔 뜯는 잔잔한 현 소리.
// 브라우저 정책상 첫 터치(사용자 동작) 이후에만 소리가 난다.

export type SoundName =
  | 'tap'
  | 'miss'
  | 'launch'
  | 'good'
  | 'perfect'
  | 'combo'
  | 'warning'
  | 'windStart'
  | 'magpie'
  | 'newBest'
  | 'crash';

const VOLUME = {
  MASTER: 0.8,
  SFX: 0.9,
  WIND_MIN: 0.015,
  WIND_MAX: 0.09,
  PLUCK: 0.045,
} as const;

/** 평조 5음 (G4 A4 C5 D5 E5, 한 옥타브 위 포함) */
const PENTATONIC = [392, 440, 523.25, 587.33, 659.25, 784, 880];

type Ctx = AudioContext;

class KiteAudio {
  private ctx: Ctx | null = null;
  private master!: GainNode;
  private sfx!: GainNode;
  private windGain!: GainNode;
  private windFilter!: BiquadFilterNode;
  private noiseBuffer!: AudioBuffer;
  private musicTimer: number | null = null;
  private enabled = true;

  /** 사용자 동작 안에서 호출해야 한다 (시작 버튼, 첫 터치) */
  unlock() {
    if (!this.enabled) return;
    try {
      if (!this.ctx) this.init();
      if (this.ctx && this.ctx.state === 'suspended') void this.ctx.resume();
    } catch {
      /* Web Audio를 쓸 수 없는 환경: 소리 없이 진행 */
    }
  }

  private init() {
    const AC: typeof AudioContext | undefined =
      window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = VOLUME.MASTER;
    this.master.connect(ctx.destination);
    this.sfx = ctx.createGain();
    this.sfx.gain.value = VOLUME.SFX;
    this.sfx.connect(this.master);

    // 2초짜리 잡음을 반복 재생해 바람 소리로 쓴다
    const len = ctx.sampleRate * 2;
    this.noiseBuffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = this.noiseBuffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      // 갈색 잡음: 부드러운 바람 느낌
      last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02;
      data[i] = last * 3.5;
    }
    const wind = ctx.createBufferSource();
    wind.buffer = this.noiseBuffer;
    wind.loop = true;
    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.frequency.value = 400;
    this.windFilter.Q.value = 0.7;
    this.windGain = ctx.createGain();
    this.windGain.gain.value = VOLUME.WIND_MIN;
    wind.connect(this.windFilter).connect(this.windGain).connect(this.master);
    wind.start();

    this.scheduleMusic();
  }

  setEnabled(on: boolean) {
    this.enabled = on;
    if (!this.ctx) {
      if (on) return; // 다음 사용자 동작 때 unlock
      return;
    }
    const t = this.ctx.currentTime;
    this.master.gain.cancelScheduledValues(t);
    this.master.gain.setTargetAtTime(on ? VOLUME.MASTER : 0, t, 0.05);
    if (on && this.ctx.state === 'suspended') void this.ctx.resume();
  }

  /** 탭이 숨겨지면 소리를 멈추고, 돌아오면 다시 */
  setHidden(hidden: boolean) {
    if (!this.ctx) return;
    if (hidden) void this.ctx.suspend();
    else if (this.enabled) void this.ctx.resume();
  }

  /** 바람 세기 0~1 → 바람 소리 크기·높이 */
  setWind(strength: number) {
    if (!this.ctx || !this.enabled) return;
    const t = this.ctx.currentTime;
    const s = Math.max(0, Math.min(1, strength));
    this.windGain.gain.setTargetAtTime(VOLUME.WIND_MIN + (VOLUME.WIND_MAX - VOLUME.WIND_MIN) * s, t, 0.3);
    this.windFilter.frequency.setTargetAtTime(300 + s * 1100, t, 0.3);
  }

  private scheduleMusic() {
    if (this.musicTimer != null) return; // 중복 타이머 방지
    const tick = () => {
      this.musicTimer = window.setTimeout(tick, 1600 + Math.random() * 1800);
      if (!this.ctx || !this.enabled || this.ctx.state !== 'running') return;
      const n = PENTATONIC[Math.floor(Math.random() * PENTATONIC.length)];
      this.pluck(n, 0);
      if (Math.random() < 0.35) this.pluck(PENTATONIC[Math.floor(Math.random() * 5)], 0.28);
    };
    this.musicTimer = window.setTimeout(tick, 1200);
  }

  /** 가야금처럼 짧게 뜯는 소리 */
  private pluck(freq: number, delay: number) {
    const ctx = this.ctx!;
    const t = ctx.currentTime + delay;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(VOLUME.PLUCK, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.6);
    g.connect(this.master);
    for (const [type, mult, vol] of [['triangle', 1, 1], ['sine', 2.003, 0.3]] as const) {
      const o = ctx.createOscillator();
      const og = ctx.createGain();
      og.gain.value = vol;
      o.type = type;
      o.frequency.setValueAtTime(freq * mult, t);
      // 살짝 꺾어 내리는 농현 느낌
      o.frequency.linearRampToValueAtTime(freq * mult * 0.995, t + 0.6);
      o.connect(og).connect(g);
      o.start(t);
      o.stop(t + 1.7);
    }
  }

  private tone(freq: number, dur: number, type: OscillatorType, vol: number, delay = 0, slideTo?: number) {
    const ctx = this.ctx!;
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.sfx);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  private noise(dur: number, freq: number, vol: number, delay = 0, freqTo?: number) {
    const ctx = this.ctx!;
    const t = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.setValueAtTime(freq, t);
    if (freqTo) f.frequency.exponentialRampToValueAtTime(freqTo, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + dur * 0.3);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(this.sfx);
    src.start(t, Math.random());
    src.stop(t + dur + 0.05);
  }

  play(name: SoundName) {
    if (!this.ctx || !this.enabled || this.ctx.state !== 'running') return;
    switch (name) {
      case 'tap':
        this.tone(620 + Math.random() * 60, 0.06, 'square', 0.035, 0, 480);
        break;
      case 'miss':
        this.tone(220, 0.16, 'square', 0.04, 0, 150);
        break;
      case 'launch':
        this.tone(300, 0.7, 'triangle', 0.08, 0, 1000);
        this.noise(0.9, 500, 0.25, 0, 2200);
        break;
      case 'good':
        this.tone(523.25, 0.12, 'triangle', 0.07);
        this.tone(659.25, 0.16, 'triangle', 0.07, 0.08);
        break;
      case 'perfect':
        [392, 523.25, 659.25, 784].forEach((f, i) => this.tone(f, 0.18, 'triangle', 0.07, i * 0.06));
        break;
      case 'combo':
        [523.25, 659.25, 784, 1046.5].forEach((f, i) => this.tone(f, 0.2, 'square', 0.04, i * 0.05));
        break;
      case 'warning':
        for (let i = 0; i < 3; i++) {
          this.tone(880, 0.1, 'square', 0.04, i * 0.24);
          this.tone(660, 0.1, 'square', 0.04, i * 0.24 + 0.12);
        }
        break;
      case 'windStart':
        this.noise(1.1, 300, 0.35, 0, 1400);
        break;
      case 'magpie':
        // 깍, 깍
        for (let i = 0; i < 2; i++) {
          this.tone(1900, 0.09, 'square', 0.035, i * 0.16, 1250);
          this.noise(0.08, 2500, 0.12, i * 0.16);
        }
        break;
      case 'newBest':
        [523.25, 587.33, 659.25, 784, 880, 1046.5].forEach((f, i) => this.tone(f, 0.3, 'triangle', 0.08, i * 0.09));
        break;
      case 'crash':
        this.tone(620, 0.9, 'triangle', 0.08, 0, 110);
        this.noise(0.5, 200, 0.3, 0.75);
        break;
    }
  }
}

/** 앱 전체에서 하나만 쓰는 오디오 (AudioContext 중복 생성 방지) */
export const kiteAudio = new KiteAudio();
