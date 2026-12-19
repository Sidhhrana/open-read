import type { AudiobookSettings, TtsEngine, TtsWarmth } from '../types';
import { KITTEN_MODELS, resolveVoiceForEngine } from './kittenVoices';
import type { SentenceSpan } from './sentences';

export const KITTEN_SAMPLE_RATE = 24000;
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
 * Encodes a 24kHz mono Float32Array into a standard 16-bit PCM WAV Blob.
 */
export function encodeWavBlob(samples: Float32Array, sampleRate = KITTEN_SAMPLE_RATE): Blob {
  const numSamples = samples.length;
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
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // byte rate
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // bits per sample
  writeAscii(36, 'data');
  view.setUint32(40, numSamples * 2, true);

  let offset = 44;
  for (let i = 0; i < numSamples; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
    offset += 2;
  }

  return new Blob([buffer], { type: 'audio/wav' });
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
  private activeSource: AudioBufferSourceNode | null = null;
  private activePlayResolve: (() => void) | null = null;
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

  onLoadProgress(cb: (ev: LoadProgressEvent) => void): () => void {
    this.progressListeners.add(cb);
    return () => this.progressListeners.delete(cb);
  }

  unlockAudio(): void {
    if (typeof window === 'undefined') return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    if (!this.audioCtx) {
      this.audioCtx = new AudioCtx();
    }
    if (this.audioCtx.state === 'suspended') {
      this.audioCtx.resume().catch(() => {});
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

  playSamples(samples: Float32Array, warmth: TtsWarmth = 'natural'): Promise<void> {
    this.stopPlayback();
    if (samples.length === 0) return Promise.resolve();

    this.unlockAudio();
    const ctx = this.audioCtx;
    if (!ctx) return Promise.resolve();

    const buffer = ctx.createBuffer(1, samples.length, KITTEN_SAMPLE_RATE);
    buffer.getChannelData(0).set(samples);

    const source = ctx.createBufferSource();
    source.buffer = buffer;

    if (warmth === 'deep') {
      source.detune.value = -55;
    } else if (warmth === 'bright') {
      source.detune.value = 45;
    }

    const gain = ctx.createGain();
    gain.gain.value = 1.0;

    if (warmth !== 'natural') {
      const filter = ctx.createBiquadFilter();
      if (warmth === 'deep') {
        filter.type = 'lowshelf';
        filter.frequency.value = 230;
        filter.gain.value = 2.6;
      } else {
        filter.type = 'highshelf';
        filter.frequency.value = 3100;
        filter.gain.value = 2.2;
      }
      source.connect(filter);
      filter.connect(gain);
    } else {
      source.connect(gain);
    }

    gain.connect(ctx.destination);
    this.activeSource = source;

    return new Promise((resolve) => {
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
}

export const kittenClient = new KittenTtsClient();
