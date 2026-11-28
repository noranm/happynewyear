// 효과음을 Web Audio로 직접 합성한다 (외부 음원 없음). 배경은 지글지글 전 부치는 소리.

export type JeonSound = 'tick' | 'start' | 'grab' | 'swallow' | 'glance' | 'focus' | 'caught' | 'end' | 'gameover' | 'newBest';

class JeonAudio {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private noiseBuffer!: AudioBuffer;
  private sizzle!: GainNode;
  private enabled = true;
  private crackleTimer: number | null = null;

  unlock() {
    if (!this.enabled) return;
    try {
      if (!this.ctx) this.init();
      if (this.ctx && this.ctx.state === 'suspended') void this.ctx.resume();
    } catch {
      /* Web Audio 미지원: 소리 없이 진행 */
    }
  }

  private init() {
    const AC: typeof AudioContext | undefined =
      window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = 0.8;
    this.master.connect(ctx.destination);

    const len = ctx.sampleRate * 2;
    this.noiseBuffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noiseBuffer.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;

    // 지글지글: 높은 대역 잡음을 잔잔하게
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 3200;
    this.sizzle = ctx.createGain();
    this.sizzle.gain.value = 0.018;
    src.connect(hp).connect(this.sizzle).connect(this.master);
    src.start();

    // 기름 튀는 톡톡 소리
    const crackle = () => {
      this.crackleTimer = window.setTimeout(crackle, 90 + Math.random() * 420);
      if (!this.ctx || !this.enabled || this.ctx.state !== 'running') return;
      this.noise(0.03, 4000 + Math.random() * 3000, 0.05 + Math.random() * 0.05);
    };
    if (this.crackleTimer == null) crackle();
  }

  setEnabled(on: boolean) {
    this.enabled = on;
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.master.gain.cancelScheduledValues(t);
    this.master.gain.setTargetAtTime(on ? 0.8 : 0, t, 0.05);
    if (on && this.ctx.state === 'suspended') void this.ctx.resume();
  }

  setHidden(hidden: boolean) {
    if (!this.ctx) return;
    if (hidden) void this.ctx.suspend();
    else if (this.enabled) void this.ctx.resume();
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
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  private noise(dur: number, freq: number, vol: number, delay = 0) {
    const ctx = this.ctx!;
    const t = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(this.master);
    src.start(t, Math.random());
    src.stop(t + dur + 0.05);
  }

  play(name: JeonSound) {
    if (!this.ctx || !this.enabled || this.ctx.state !== 'running') return;
    switch (name) {
      case 'tick':
        this.tone(660, 0.08, 'square', 0.04);
        break;
      case 'start':
        this.tone(880, 0.18, 'square', 0.045);
        break;
      case 'grab':
        // 앙: 입에 쏙
        this.tone(320, 0.07, 'square', 0.05, 0, 200);
        this.tone(380, 0.07, 'square', 0.035, 0.12, 240);
        break;
      case 'swallow':
        // 꿀꺽 + 반짝
        this.tone(260, 0.12, 'triangle', 0.07, 0, 140);
        this.tone(784, 0.1, 'triangle', 0.045, 0.1);
        break;
      case 'glance':
        // 아주 작은 옷 스치는 소리 (고개 돌리는 예고)
        this.noise(0.12, 1200, 0.07);
        break;
      case 'focus':
        // 뒤집개 멈춤 + 흠…? 올라가는 낮은 음
        this.tone(1568, 0.04, 'square', 0.03);
        this.tone(220, 0.45, 'triangle', 0.09, 0.15, 320);
        break;
      case 'caught':
        this.tone(440, 0.12, 'square', 0.07);
        this.tone(330, 0.16, 'square', 0.07, 0.13);
        this.tone(220, 0.3, 'sawtooth', 0.05, 0.3, 160);
        break;
      case 'gameover':
        [392, 349.23, 293.66, 220].forEach((f, i) => this.tone(f, 0.28, 'square', 0.05, i * 0.16));
        break;
      case 'end':
        [784, 659.25, 523.25].forEach((f, i) => this.tone(f, 0.22, 'triangle', 0.08, i * 0.12));
        break;
      case 'newBest':
        [523.25, 587.33, 659.25, 784, 880, 1046.5].forEach((f, i) => this.tone(f, 0.3, 'triangle', 0.08, i * 0.09));
        break;
    }
  }
}

export const jeonAudio = new JeonAudio();
