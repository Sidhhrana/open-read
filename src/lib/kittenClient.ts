import type { AudiobookSettings, TtsEngine, TtsWarmth } from '../types';
import { KITTEN_MODELS, resolveVoiceForEngine } from './kittenVoices';
import type { SentenceSpan } from './sentences';

export const KITTEN_SAMPLE_RATE = 24000;
export const OUTPUT_SAMPLE_RATE = 48000;
const CACHE_NAME = 'open-read-kittentts-v2';

export interface LoadProgressEvent {
  modelId: Exclude<TtsEngine, 'device'>;
  stage: string;
  progress: number; // 0..1
}

export interface SynthRequest {
  modelId: Exclude<TtsEngine, 'device'>;
  text: string;
  voiceKey: string;
  speed: number;
  blendVoiceKey?: string;
  blendAlpha?: number;
}

export interface DeliveryParams {
  speed: number;
  blendVoiceKey?: string;
  blendAlpha: number;
  pauseMs: number;
}

export function computeSentenceDelivery(
  sentence: Pick<SentenceSpan, 'text' | 'isDialogue' | 'punctuation'>,
  settings: AudiobookSettings
): DeliveryParams {
  const voice = resolveVoiceForEngine(settings.voiceKey, settings.engine);
  const baseRate = Math.max(0.7, Math.min(1.8, settings.rate || 1.0));

  if (settings.modulation === 'neutral') {
    return {
      speed: baseRate,
      blendAlpha: 0,
      pauseMs: 150,
    };
  }

  const isCalm = settings.modulation === 'calm';
  let speed = isCalm ? baseRate * 0.94 : baseRate;
  let pauseMs = isCalm ? 300 : 210;

  if (sentence.punctuation === '?') {
    speed *= 0.96;
    pauseMs = isCalm ? 340 : 260;
  } else if (sentence.punctuation === '!') {
    speed *= isCalm ? 1.01 : 1.05;
    pauseMs = isCalm ? 320 : 250;
  } else if (sentence.punctuation === '…') {
    speed *= 0.93;
    pauseMs = isCalm ? 420 : 330;
  } else if (sentence.text.length > 155) {
    speed *= 0.97;
  }

  const useDialogueShift = settings.dialogueShift && sentence.isDialogue;
  return {
    speed: Math.max(0.7, Math.min(1.85, Number(speed.toFixed(3)))),
    blendVoiceKey: useDialogueShift ? voice.dialoguePartner : undefined,
    blendAlpha: useDialogueShift ? (isCalm ? 0.2 : 0.28) : 0,
    pauseMs,
  };
}

/**
 * Checks which KittenTTS 2 models are already cached offline in CacheStorage.
 */
export async function getCachedKittenModels(): Promise<Record<'kitten-nano' | 'kitten-mini', boolean>> {
  const result = { 'kitten-nano': false, 'kitten-mini': false };
  if (typeof caches === 'undefined') return result;
  try {
    const cache = await caches.open(CACHE_NAME);
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    for (const id of ['kitten-nano', 'kitten-mini'] as const) {
      const spec = KITTEN_MODELS[id];
      const proxyUrl = origin ? `${origin}/hf/${spec.repoId}/resolve/main/${spec.modelFile}` : '';
      const directUrl = `https://huggingface.co/${spec.repoId}/resolve/main/${spec.modelFile}`;
      const match =
        (proxyUrl ? await cache.match(proxyUrl) : undefined) || (await cache.match(directUrl));
      result[id] = Boolean(match);
    }
  } catch {
    // ignore
  }
  return result;
}

/**
 * Upsamples 24kHz PCM to universal 48kHz with linear interpolation for hardware/WebKit compatibility.
 */
export function upsampleTo48k(samples: Float32Array): Float32Array {
  if (samples.length === 0) return samples;
  const out = new Float32Array(samples.length * 2);
  const last = samples.length - 1;
  for (let i = 0; i < samples.length; i++) {
    const cur = samples[i];
    const next = i < last ? samples[i + 1] : cur;
    out[i * 2] = cur;
    out[i * 2 + 1] = 0.5 * (cur + next);
  }
  return out;
}

/**
 * Encodes mono Float32Array PCM into a standard 16-bit PCM WAV Blob (upsampling 24kHz -> 48kHz).
 */
export function encodeWavBlob(samples: Float32Array, sampleRate = KITTEN_SAMPLE_RATE): Blob {
  const pcm = sampleRate === KITTEN_SAMPLE_RATE ? upsampleTo48k(samples) : samples;
  const outRate = sampleRate === KITTEN_SAMPLE_RATE ? OUTPUT_SAMPLE_RATE : sampleRate;
  const numSamples = pcm.length;
  const buffer = new ArrayBuffer(44 + numSamples * 2);
  const view = new DataView(buffer);

  const writeAscii = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + numSamples * 2, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, outRate, true);
  view.setUint32(28, outRate * 2, true); // byte rate
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // bits per sample
  writeAscii(36, 'data');
  view.setUint32(40, numSamples * 2, true);

  let offset = 44;
  for (let i = 0; i < numSamples; i++) {
    const clamped = Math.max(-1, Math.min(1, pcm[i]));
    view.setInt16(offset, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
    offset += 2;
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

interface BiquadCoeffs {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
}

function makeShelfCoeffs(
  type: 'lowshelf' | 'highshelf',
  freqHz: number,
  gainDb: number,
  sampleRate = KITTEN_SAMPLE_RATE
): BiquadCoeffs {
  const A = Math.pow(10, gainDb / 40);
  const w0 = (2 * Math.PI * freqHz) / sampleRate;
  const cosW0 = Math.cos(w0);
  const sinW0 = Math.sin(w0);
  const alpha = (sinW0 / 2) * Math.SQRT2;
  const twoSqrtAAlpha = 2 * Math.sqrt(A) * alpha;

  let b0: number;
  let b1: number;
  let b2: number;
  let a0: number;
  let a1: number;
  let a2: number;

  if (type === 'lowshelf') {
    b0 = A * (A + 1 - (A - 1) * cosW0 + twoSqrtAAlpha);
    b1 = 2 * A * (A - 1 - (A + 1) * cosW0);
    b2 = A * (A + 1 - (A - 1) * cosW0 - twoSqrtAAlpha);
    a0 = A + 1 + (A - 1) * cosW0 + twoSqrtAAlpha;
    a1 = -2 * (A - 1 + (A + 1) * cosW0);
    a2 = A + 1 + (A - 1) * cosW0 - twoSqrtAAlpha;
  } else {
    b0 = A * (A + 1 + (A - 1) * cosW0 + twoSqrtAAlpha);
    b1 = -2 * A * (A - 1 + (A + 1) * cosW0);
    b2 = A * (A + 1 + (A - 1) * cosW0 - twoSqrtAAlpha);
    a0 = A + 1 - (A - 1) * cosW0 + twoSqrtAAlpha;
    a1 = 2 * (A - 1 - (A + 1) * cosW0);
    a2 = A + 1 - (A - 1) * cosW0 - twoSqrtAAlpha;
  }

  return {
    b0: b0 / a0,
    b1: b1 / a0,
    b2: b2 / a0,
    a1: a1 / a0,
    a2: a2 / a0,
  };
}

/**
 * Applies optional warmth EQ and gentle loudness normalization so speech stays crisp and audible.
 */
export function processSpeechSamples(
  samples: Float32Array,
  warmth: TtsWarmth = 'natural'
): Float32Array {
  const n = samples.length;
  if (n === 0) return samples;

  const out = new Float32Array(n);
  if (warmth === 'deep' || warmth === 'bright') {
    const c =
      warmth === 'deep'
        ? makeShelfCoeffs('lowshelf', 230, 3.2)
        : makeShelfCoeffs('highshelf', 3000, 2.8);
    let z1 = 0;
    let z2 = 0;
    for (let i = 0; i < n; i++) {
      const x = Number.isFinite(samples[i]) ? samples[i] : 0;
      const y = c.b0 * x + z1;
      z1 = c.b1 * x - c.a1 * y + z2;
      z2 = c.b2 * x - c.a2 * y;
      out[i] = y;
    }
  } else {
    for (let i = 0; i < n; i++) {
      out[i] = Number.isFinite(samples[i]) ? samples[i] : 0;
    }
  }

  let peak = 0;
  let sumSq = 0;
  for (let i = 0; i < n; i++) {
    const v = out[i];
    const abs = v < 0 ? -v : v;
    if (abs > peak) peak = abs;
    sumSq += v * v;
  }
  if (peak <= 1e-6) return out;

  const rms = Math.sqrt(sumSq / n);
  const rmsTargetGain = rms > 1e-4 ? Math.min(1.65, 0.24 / rms) : 1;
  const maxSafeGain = 0.94 / peak;
  const gain = Math.min(rmsTargetGain, maxSafeGain);
  if (Math.abs(gain - 1) > 0.03) {
    for (let i = 0; i < n; i++) {
      const scaled = out[i] * gain;
      out[i] = scaled > 0.98 ? 0.98 : scaled < -0.98 ? -0.98 : scaled;
    }
  }

  return out;
}

function setIosPlaybackAudioSession(): void {
  if (typeof navigator === 'undefined') return;
  const nav = navigator as unknown as { audioSession?: { type: string } };
  if (nav.audioSession) {
    try {
      nav.audioSession.type = 'playback';
    } catch {
      // ignore unsupported assignment
    }
  }
}

class KittenTtsClient {
  private worker: Worker | null = null;
  private nextId = 1;
  private pending = new Map<
    number,
    { resolve: (val: unknown) => void; reject: (err: Error) => void }
  >();
  private progressListeners = new Set<(ev: LoadProgressEvent) => void>();
  private audioCtx: AudioContext | null = null;
  private audioEl: HTMLAudioElement | null = null;
  private audioElUnlocked = false;
  private silentUnlockUrl: string | null = null;
  private activeBlobUrl: string | null = null;
  private activeSource: AudioBufferSourceNode | null = null;
  private activePlayResolve: (() => void) | null = null;
  private playToken = 0;
  private synthCache = new Map<string, Promise<Float32Array>>();

  private getWorker(): Worker {
    if (!this.worker) {
      this.worker = new Worker(new URL('./kittenWorker.ts', import.meta.url), {
        type: 'module',
      });
      this.worker.onmessage = (ev: MessageEvent) => {
        const msg = ev.data;
        if (!msg) return;
        if (msg.type === 'load_progress') {
          this.progressListeners.forEach((cb) =>
            cb({ modelId: msg.modelId, stage: msg.stage, progress: msg.progress })
          );
          return;
        }
        const entry = this.pending.get(msg.id);
        if (!entry) return;
        this.pending.delete(msg.id);
        if (msg.type === 'error') {
          entry.reject(new Error(msg.error || 'KittenTTS error'));
        } else if (msg.type === 'synth_result') {
          entry.resolve(msg.audio);
        } else {
          entry.resolve(undefined);
        }
      };
      this.worker.onerror = (err) => {
        const error = new Error(err.message || 'KittenTTS worker crashed');
        this.pending.forEach((p) => p.reject(error));
        this.pending.clear();
      };
    }
    return this.worker;
  }

  private ensureAudioElement(): HTMLAudioElement | null {
    if (typeof Audio === 'undefined') return null;
    if (!this.audioEl) {
      const el = new Audio();
      el.preload = 'auto';
      el.setAttribute('playsinline', '');
      el.setAttribute('webkit-playsinline', '');
      el.setAttribute('data-openread-audio', 'true');
      el.style.display = 'none';
      el.muted = false;
      el.volume = 1;
      if (typeof document !== 'undefined' && document.body) {
        document.body.appendChild(el);
      }
      this.audioEl = el;
    }
    return this.audioEl;
  }

  private revokeActiveBlobUrl(): void {
    if (this.activeBlobUrl) {
      URL.revokeObjectURL(this.activeBlobUrl);
      this.activeBlobUrl = null;
    }
  }

  onLoadProgress(cb: (ev: LoadProgressEvent) => void): () => void {
    this.progressListeners.add(cb);
    return () => this.progressListeners.delete(cb);
  }

  /**
   * Unlocks media playback synchronously inside a user tap/click so audio continues
   * across long async model downloads and plays through iOS Silent Mode via MediaPlayback.
   */
  unlockAudio(): void {
    if (typeof window === 'undefined') return;
    setIosPlaybackAudioSession();

    const audio = this.ensureAudioElement();
    if (audio && !this.activePlayResolve) {
      try {
        if (!this.silentUnlockUrl) {
          // 100ms silent valid 48kHz RIFF WAV looped during async download/synth to keep iOS MediaPlayback alive
          const silentBlob = encodeWavBlob(new Float32Array(2400), KITTEN_SAMPLE_RATE);
          this.silentUnlockUrl = URL.createObjectURL(silentBlob);
        }
        audio.setAttribute('data-playback-status', 'unlocking');
        audio.loop = true;
        audio.muted = false;
        audio.volume = 1;
        audio.playbackRate = 1;
        audio.defaultPlaybackRate = 1;
        audio.src = this.silentUnlockUrl;
        audio.load();
        const p = audio.play();
        if (p && typeof p.then === 'function') {
          p.then(() => {
            this.audioElUnlocked = true;
          }).catch(() => {});
        } else {
          this.audioElUnlocked = true;
        }
      } catch {
        // Fallback handled below
      }
    }

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    if (!this.audioCtx) {
      this.audioCtx = new AudioCtx();
    }
    try {
      if (this.audioCtx.state === 'suspended') {
        this.audioCtx.resume().catch(() => {});
      }
      // Play a 1-sample silent buffer synchronously to keep Safari's Web Audio unlocked
      const buf = this.audioCtx.createBuffer(1, 1, this.audioCtx.sampleRate || 24000);
      const src = this.audioCtx.createBufferSource();
      src.buffer = buf;
      src.connect(this.audioCtx.destination);
      src.start(0);
    } catch {
      // ignore
    }
  }

  async preload(modelId: Exclude<TtsEngine, 'device'>): Promise<void> {
    const worker = this.getWorker();
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve: () => resolve(), reject });
      worker.postMessage({ type: 'preload', id, modelId });
    });
  }

  private cacheKey(req: SynthRequest): string {
    return `${req.modelId}|${req.voiceKey}|${req.speed}|${req.blendVoiceKey || ''}|${req.blendAlpha || 0}|${req.text}`;
  }

  synthesize(req: SynthRequest): Promise<Float32Array> {
    const key = this.cacheKey(req);
    const existing = this.synthCache.get(key);
    if (existing) return existing;

    // Keep prefetch cache bounded
    if (this.synthCache.size > 18) {
      const firstKey = this.synthCache.keys().next().value;
      if (firstKey) this.synthCache.delete(firstKey);
    }

    const worker = this.getWorker();
    const id = this.nextId++;
    const promise = new Promise<Float32Array>((resolve, reject) => {
      this.pending.set(id, {
        resolve: (val) => resolve(val as Float32Array),
        reject,
      });
      worker.postMessage({ type: 'synth', id, ...req });
    }).catch((err) => {
      this.synthCache.delete(key);
      throw err;
    });

    this.synthCache.set(key, promise);
    return promise;
  }

  prefetch(req: SynthRequest): void {
    this.synthesize(req).catch(() => {});
  }

  clearPrefetchCache(): void {
    this.synthCache.clear();
  }

  stopPlayback(): void {
    this.playToken += 1;

    if (this.audioEl) {
      try {
        this.audioEl.onended = null;
        this.audioEl.onerror = null;
        this.audioEl.loop = false;
        this.audioEl.pause();
        this.audioEl.setAttribute('data-playback-status', 'paused');
      } catch {
        // ignore
      }
    }
    this.revokeActiveBlobUrl();

    if (this.activeSource) {
      try {
        this.activeSource.onended = null;
        this.activeSource.stop();
        this.activeSource.disconnect();
      } catch {
        // ignore
      }
      this.activeSource = null;
    }

    if (this.activePlayResolve) {
      const done = this.activePlayResolve;
      this.activePlayResolve = null;
      done();
    }
  }

  private async playViaAudioElement(samples: Float32Array, token: number): Promise<boolean> {
    const audio = this.ensureAudioElement();
    if (!audio) return false;

    const wavBlob = encodeWavBlob(samples, KITTEN_SAMPLE_RATE);
    const blobUrl = URL.createObjectURL(wavBlob);
    const prevUrl = this.activeBlobUrl;
    this.activeBlobUrl = blobUrl;

    return new Promise<boolean>((resolve) => {
      if (this.playToken !== token) {
        if (prevUrl) URL.revokeObjectURL(prevUrl);
        if (this.activeBlobUrl === blobUrl) this.revokeActiveBlobUrl();
        resolve(true);
        return;
      }

      let settled = false;
      const finish = (ok: boolean) => {
        if (settled) return;
        settled = true;
        audio.onended = null;
        audio.onerror = null;
        if (this.activePlayResolve === stopDone) {
          this.activePlayResolve = null;
        }
        if (this.activeBlobUrl === blobUrl) {
          this.revokeActiveBlobUrl();
        }
        resolve(ok);
      };

      const stopDone = () => finish(true);
      this.activePlayResolve = stopDone;

      audio.onended = () => {
        audio.setAttribute('data-playback-status', 'ended-wav');
        finish(true);
      };
      audio.onerror = () => finish(false);
      audio.loop = false;
      audio.muted = false;
      audio.volume = 1;
      audio.playbackRate = 1;
      audio.defaultPlaybackRate = 1;
      audio.src = blobUrl;
      audio.setAttribute('data-playback-status', 'playing-wav');
      audio.setAttribute('data-wav-bytes', String(wavBlob.size));
      audio.load();
      if (prevUrl) URL.revokeObjectURL(prevUrl);

      const playPromise = audio.play();
      if (playPromise && typeof playPromise.then === 'function') {
        playPromise
          .then(() => {
            this.audioElUnlocked = true;
          })
          .catch(() => {
            if (this.playToken !== token) {
              finish(true);
            } else {
              finish(false);
            }
          });
      }
    });
  }

  private async playViaAudioContext(samples: Float32Array, token: number): Promise<void> {
    if (typeof window === 'undefined' || this.playToken !== token) return;
    setIosPlaybackAudioSession();

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) {
      throw new Error('Audio output is unavailable in this browser');
    }
    if (!this.audioCtx) {
      this.audioCtx = new AudioCtx();
    }
    const ctx = this.audioCtx;
    if (ctx.state !== 'running') {
      await ctx.resume();
    }
    if (ctx.state !== 'running') {
      throw new Error('Browser blocked audio playback — tap Play again');
    }
    if (this.playToken !== token) return;

    const buffer = ctx.createBuffer(1, samples.length, KITTEN_SAMPLE_RATE);
    buffer.getChannelData(0).set(samples);

    const source = ctx.createBufferSource();
    source.buffer = buffer;

    const gain = ctx.createGain();
    gain.gain.value = 1.0;
    source.connect(gain);
    gain.connect(ctx.destination);
    this.activeSource = source;
    this.audioEl?.setAttribute('data-playback-status', 'fallback-webaudio');

    return new Promise<void>((resolve) => {
      this.activePlayResolve = resolve;
      source.onended = () => {
        if (this.activeSource === source) {
          this.activeSource = null;
        }
        if (this.activePlayResolve === resolve) {
          this.activePlayResolve = null;
        }
        resolve();
      };
      source.start();
    });
  }

  async playSamples(samples: Float32Array, warmth: TtsWarmth = 'natural'): Promise<void> {
    this.stopPlayback();
    if (samples.length === 0) return;

    const token = this.playToken;
    const processed = processSpeechSamples(samples, warmth);

    setIosPlaybackAudioSession();
    // Primary path: HTMLAudioElement plays WAV blobs via MediaPlayback (audibly even on iPhone Silent Mode)
    const playedWithElement = await this.playViaAudioElement(processed, token);
    if (playedWithElement || this.playToken !== token) return;

    // Fallback path: Web Audio API (with explicit awaited resume)
    await this.playViaAudioContext(processed, token);
  }
}

export const kittenClient = new KittenTtsClient();
