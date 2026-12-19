export type SoundscapeId = 'rain' | 'fireplace' | 'brown' | 'ocean' | 'lofi';

export interface SoundscapeMeta {
  id: SoundscapeId;
  label: string;
  subtitle: string;
}

export const SOUNDSCAPES: SoundscapeMeta[] = [
  { id: 'rain', label: 'Rain on Window', subtitle: 'Soft rainfall & drizzle' },
  { id: 'fireplace', label: 'Cozy Fireplace', subtitle: 'Warm hearth & crackle' },
  { id: 'brown', label: 'Library Silence', subtitle: 'Deep brown noise focus' },
  { id: 'ocean', label: 'Night Ocean', subtitle: 'Slow rolling surf' },
  { id: 'lofi', label: 'Study Pad', subtitle: 'Warm ambient drone' },
];

interface ActiveChannel {
  gain: GainNode;
  cleanup: () => void;
}

class AmbienceEngine {
  private ctx: AudioContext | null = null;
  private channels = new Map<SoundscapeId, ActiveChannel>();
  private volumes: Record<SoundscapeId, number> = {
    rain: 0,
    fireplace: 0,
    brown: 0,
    ocean: 0,
    lofi: 0,
  };

  private ensureContext(): AudioContext {
    if (typeof navigator !== 'undefined') {
      const nav = navigator as unknown as { audioSession?: { type: string } };
      if (nav.audioSession) {
        try {
          nav.audioSession.type = 'playback';
        } catch {
          // ignore
        }
      }
    }
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private createNoiseBuffer(ctx: AudioContext, type: 'pink' | 'brown' | 'white'): AudioBuffer {
    const length = ctx.sampleRate * 4;
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);

    if (type === 'white') {
      for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
      return buffer;
    }

    if (type === 'pink') {
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + white * 0.0555179;
        b1 = 0.99332 * b1 + white * 0.0750759;
        b2 = 0.96900 * b2 + white * 0.1538520;
        b3 = 0.86650 * b3 + white * 0.3104856;
        b4 = 0.55000 * b4 + white * 0.5329522;
        b5 = -0.7616 * b5 - white * 0.0168980;
        data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.06;
        b6 = white * 0.115926;
      }
      return buffer;
    }

    // Brown noise
    let lastOut = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      data[i] = (lastOut + 0.02 * white) / 1.02;
      lastOut = data[i];
      data[i] *= 2.4;
    }
    return buffer;
  }

  private startChannel(id: SoundscapeId): ActiveChannel {
    const ctx = this.ensureContext();
    const masterGain = ctx.createGain();
    masterGain.gain.value = 0;
    masterGain.connect(ctx.destination);

    const stopCallbacks: (() => void)[] = [];

    if (id === 'rain') {
      const src = ctx.createBufferSource();
      src.buffer = this.createNoiseBuffer(ctx, 'pink');
      src.loop = true;
      const bandpass = ctx.createBiquadFilter();
      bandpass.type = 'bandpass';
      bandpass.frequency.value = 1100;
      bandpass.Q.value = 0.45;
      src.connect(bandpass);
      bandpass.connect(masterGain);
      src.start();
      stopCallbacks.push(() => src.stop());
    } else if (id === 'brown') {
      const src = ctx.createBufferSource();
      src.buffer = this.createNoiseBuffer(ctx, 'brown');
      src.loop = true;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 420;
      src.connect(lp);
      lp.connect(masterGain);
      src.start();
      stopCallbacks.push(() => src.stop());
    } else if (id === 'ocean') {
      const src = ctx.createBufferSource();
      src.buffer = this.createNoiseBuffer(ctx, 'brown');
      src.loop = true;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 600;
      const waveGain = ctx.createGain();
      waveGain.gain.value = 0.55;

      const lfo = ctx.createOscillator();
      lfo.frequency.value = 0.12; // ~8s wave cycle
      const lfoDepth = ctx.createGain();
      lfoDepth.gain.value = 0.35;
      lfo.connect(lfoDepth);
      lfoDepth.connect(waveGain.gain);

      src.connect(lp);
      lp.connect(waveGain);
      waveGain.connect(masterGain);
      src.start();
      lfo.start();
      stopCallbacks.push(() => {
        src.stop();
        lfo.stop();
      });
    } else if (id === 'fireplace') {
      // Warm rumble + soft crackle impulses
      const src = ctx.createBufferSource();
      src.buffer = this.createNoiseBuffer(ctx, 'brown');
      src.loop = true;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 260;
      src.connect(lp);
      lp.connect(masterGain);
      src.start();

      const crackleBuf = ctx.createBuffer(1, ctx.sampleRate * 4, ctx.sampleRate);
      const ch = crackleBuf.getChannelData(0);
      for (let i = 0; i < ch.length; i++) {
        ch[i] = Math.random() > 0.9975 ? (Math.random() * 2 - 1) * 0.7 : 0;
      }
      const crackle = ctx.createBufferSource();
      crackle.buffer = crackleBuf;
      crackle.loop = true;
      const hp = ctx.createBiquadFilter();
      hp.type = 'bandpass';
      hp.frequency.value = 2800;
      hp.Q.value = 1.2;
      crackle.connect(hp);
      hp.connect(masterGain);
      crackle.start();
      stopCallbacks.push(() => {
        src.stop();
        crackle.stop();
      });
    } else if (id === 'lofi') {
      // Gentle warm chord pad (Fmaj7: F3, A3, C4, E4)
      const freqs = [174.61, 220.0, 261.63, 329.63];
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 520;
      lp.connect(masterGain);
      const oscs = freqs.map((f, idx) => {
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.value = f;
        osc.detune.value = (idx - 1.5) * 3;
        const g = ctx.createGain();
        g.gain.value = 0.09;
        osc.connect(g);
        g.connect(lp);
        osc.start();
        return osc;
      });
      stopCallbacks.push(() => oscs.forEach((o) => o.stop()));
    }

    return {
      gain: masterGain,
      cleanup: () => {
        stopCallbacks.forEach((fn) => {
          try {
            fn();
          } catch {
            // ignore already stopped
          }
        });
        masterGain.disconnect();
      },
    };
  }

  setVolume(id: SoundscapeId, volume: number): void {
    const clamped = Math.max(0, Math.min(1, volume));
    this.volumes[id] = clamped;

    if (clamped <= 0.01) {
      const ch = this.channels.get(id);
      if (ch && this.ctx) {
        ch.gain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.08);
        setTimeout(() => {
          if (this.volumes[id] <= 0.01) {
            ch.cleanup();
            this.channels.delete(id);
          }
        }, 300);
      }
      return;
    }

    let ch = this.channels.get(id);
    if (!ch) {
      ch = this.startChannel(id);
      this.channels.set(id, ch);
    }
    if (this.ctx) {
      ch.gain.gain.setTargetAtTime(clamped * 0.45, this.ctx.currentTime, 0.08);
    }
  }

  getVolumes(): Record<SoundscapeId, number> {
    return { ...this.volumes };
  }

  stopAll(): void {
    (Object.keys(this.volumes) as SoundscapeId[]).forEach((id) => {
      this.setVolume(id, 0);
    });
  }
}

export const ambience = new AmbienceEngine();
