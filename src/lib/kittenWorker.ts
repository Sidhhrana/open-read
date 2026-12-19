import * as ort from 'onnxruntime-web/wasm';
import { KITTEN_MODELS } from './kittenVoices';
import { parseVoicesNpz, type VoiceMatrix } from './kittenNpz';
import { phonemizeToTokenChunks } from './kittenG2p';
import type { TtsEngine } from '../types';

type KittenModelId = Exclude<TtsEngine, 'device'>;

interface WorkerScope {
  location: Location;
  onmessage: ((ev: MessageEvent) => void) | null;
  postMessage: (msg: unknown, transfer?: Transferable[]) => void;
}

const workerSelf = self as unknown as WorkerScope;

const CACHE_NAME = 'open-read-kittentts-v2';
const SAMPLE_RATE = 24000;
const INTER_CHUNK_GAP_SAMPLES = Math.round(0.12 * SAMPLE_RATE);

let activeModelId: KittenModelId | null = null;
let session: ort.InferenceSession | null = null;
let voices: Record<string, VoiceMatrix> | null = null;
let vocab: Record<string, number> | null = null;
let cmu: Record<string, string> | null = null;
let loadingPromise: Promise<void> | null = null;

function hfProxyUrl(repoId: string, file: string): string {
  return new URL(`/hf/${repoId}/resolve/main/${file}`, workerSelf.location.href).toString();
}

function hfDirectUrl(repoId: string, file: string): string {
  return `https://huggingface.co/${repoId}/resolve/main/${file}`;
}

async function fetchResponseWithFallback(
  proxyUrl: string,
  directUrl: string,
  label: string
): Promise<{ res: Response; cacheKey: string }> {
  let proxyErr: unknown = null;
  try {
    const res = await fetch(proxyUrl, { credentials: 'same-origin' });
    const ct = res.headers.get('content-type') || '';
    if (res.ok && !ct.includes('text/html')) {
      return { res, cacheKey: proxyUrl };
    }
  } catch (err) {
    proxyErr = err;
  }

  try {
    const res = await fetch(directUrl, { mode: 'cors' });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return { res, cacheKey: directUrl };
  } catch (directErr) {
    const reason =
      directErr instanceof Error
        ? directErr.message
        : proxyErr instanceof Error
          ? proxyErr.message
          : 'Network error';
    throw new Error(`Failed to fetch ${label} (${reason})`);
  }
}

async function fetchCachedBytes(
  repoId: string,
  file: string,
  label: string,
  onProgress: (ratio: number) => void
): Promise<ArrayBuffer> {
  const proxyUrl = hfProxyUrl(repoId, file);
  const directUrl = hfDirectUrl(repoId, file);

  const cache = typeof caches !== 'undefined' ? await caches.open(CACHE_NAME).catch(() => null) : null;
  if (cache) {
    try {
      const hit = (await cache.match(proxyUrl)) || (await cache.match(directUrl));
      if (hit) {
        onProgress(1);
        return await hit.arrayBuffer();
      }
    } catch {
      // Cache read failed (e.g. restricted private storage); proceed with network fetch
    }
  }

  const { res, cacheKey } = await fetchResponseWithFallback(proxyUrl, directUrl, label);

  const total = Number(res.headers.get('content-length')) || 0;
  let bytes: Uint8Array;

  if (!res.body || typeof res.body.getReader !== 'function' || total <= 0) {
    const buf = await res.arrayBuffer();
    bytes = new Uint8Array(buf);
  } else {
    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let received = 0;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        chunks.push(value);
        received += value.byteLength;
        onProgress(Math.min(0.99, received / total));
      }
    }

    bytes = new Uint8Array(received);
    let offset = 0;
    for (const ch of chunks) {
      bytes.set(ch, offset);
      offset += ch.byteLength;
    }
  }

  if (cache) {
    try {
      await cache.put(
        cacheKey,
        new Response(new Uint8Array(bytes), {
          headers: { 'Content-Type': 'application/octet-stream' },
        })
      );
    } catch {
      // Ignore cache quota failures on constrained mobile devices
    }
  }

  onProgress(1);
  return bytes.buffer as ArrayBuffer;
}

async function ensureModelLoaded(modelId: KittenModelId): Promise<void> {
  if (activeModelId === modelId && session && voices && vocab && cmu) return;
  if (loadingPromise && activeModelId === modelId) return loadingPromise;

  activeModelId = modelId;
  const spec = KITTEN_MODELS[modelId];

  loadingPromise = (async () => {
    try {
      if (session) {
        await session.release().catch(() => {});
        session = null;
      }

      ort.env.wasm.numThreads = 1;

      const postProgress = (stage: string, pct: number) => {
        workerSelf.postMessage({ type: 'load_progress', modelId, stage, progress: pct });
      };

      postProgress('Loading phoneme table…', 0.04);
      const vocabBuf = await fetchCachedBytes(spec.repoId, spec.vocabFile, 'vocab', () => {});
      vocab = JSON.parse(new TextDecoder().decode(vocabBuf)) as Record<string, number>;

      postProgress('Downloading voice archive…', 0.08);
      const voicesBuf = await fetchCachedBytes(spec.repoId, spec.voicesFile, 'voices', (r) =>
        postProgress('Downloading voice archive…', 0.08 + r * 0.14)
      );
      voices = await parseVoicesNpz(voicesBuf);

      postProgress('Downloading pronunciation dictionary…', 0.22);
      const cmuBuf = await fetchCachedBytes(spec.repoId, spec.cmuFile, 'pronunciation lexicon', (r) =>
        postProgress('Downloading pronunciation dictionary…', 0.22 + r * 0.12)
      );
      cmu = JSON.parse(new TextDecoder().decode(cmuBuf)) as Record<string, string>;

      postProgress(`Downloading ${spec.label}…`, 0.34);
      const modelBuf = await fetchCachedBytes(spec.repoId, spec.modelFile, spec.label, (r) =>
        postProgress(`Downloading ${spec.label}…`, 0.34 + r * 0.6)
      );

      postProgress(`Initializing ${spec.label}…`, 0.96);
      session = await ort.InferenceSession.create(new Uint8Array(modelBuf), {
        executionProviders: ['wasm'],
      });
      postProgress(`${spec.label} ready`, 1);
    } catch (err) {
      activeModelId = null;
      session = null;
      throw err;
    } finally {
      loadingPromise = null;
    }
  })();

  return loadingPromise;
}

function selectStyleRow(
  primary: VoiceMatrix,
  tokenCount: number,
  blend?: VoiceMatrix | null,
  blendAlpha = 0
): Float32Array {
  const cols = primary.cols;
  const rowA = Math.min(Math.max(0, tokenCount - 1), primary.rows - 1);
  const offA = rowA * cols;
  const out = new Float32Array(cols);

  if (blend && blendAlpha > 0) {
    const rowB = Math.min(Math.max(0, tokenCount - 1), blend.rows - 1);
    const offB = rowB * cols;
    const inv = 1 - blendAlpha;
    for (let i = 0; i < cols; i++) {
      out[i] = primary.data[offA + i] * inv + blend.data[offB + i] * blendAlpha;
    }
    return out;
  }

  out.set(primary.data.subarray(offA, offA + cols));
  return out;
}

function trimAndFadeChunk(
  rawWav: Float32Array,
  durations: BigInt64Array | Int32Array | Float32Array,
  keepStart: boolean
): Float32Array {
  let totalDur = 0;
  for (let i = 0; i < durations.length; i++) {
    totalDur += Number(durations[i]);
  }
  const spf = Math.max(1, Math.round(rawWav.length / Math.max(1, totalDur)));
  const firstDur = durations.length > 0 ? Number(durations[0]) : 0;
  const lastDur = durations.length > 0 ? Number(durations[durations.length - 1]) : 0;

  const lead = keepStart ? 0 : Math.max(0, firstDur - 1) * spf;
  const trail = Math.max(0, lastDur - 1) * spf;
  const endIdx = trail > 0 ? Math.max(lead + spf, rawWav.length - trail) : rawWav.length;
  const slice =
    lead + spf < rawWav.length && endIdx > lead ? rawWav.subarray(lead, endIdx) : rawWav;

  const out = new Float32Array(slice.length);
  for (let i = 0; i < slice.length; i++) {
    const v = slice[i];
    out[i] = v > 1 ? 1 : v < -1 ? -1 : v;
  }

  const fade = Math.min(120, Math.floor(out.length / 8));
  if (fade > 0) {
    for (let i = 0; i < fade; i++) {
      const g = i / fade;
      out[i] *= g;
      out[out.length - 1 - i] *= g;
    }
  }
  return out;
}

async function synthesizeSpeech(req: {
  modelId: KittenModelId;
  text: string;
  voiceKey: string;
  speed: number;
  blendVoiceKey?: string;
  blendAlpha?: number;
}): Promise<Float32Array> {
  await ensureModelLoaded(req.modelId);
  if (!session || !voices || !vocab || !cmu) {
    throw new Error('KittenTTS 2 session failed to initialize');
  }

  const tokenChunks = await phonemizeToTokenChunks(req.text, vocab, cmu);
  if (tokenChunks.length === 0) return new Float32Array(0);

  const primaryVoice = voices[req.voiceKey] || voices['eleanor'] || Object.values(voices)[0];
  if (!primaryVoice) throw new Error(`Voice '${req.voiceKey}' not found in voice pack`);

  const blendVoice =
    req.blendVoiceKey && voices[req.blendVoiceKey] ? voices[req.blendVoiceKey] : null;
  const alpha = blendVoice ? Math.max(0, Math.min(0.45, req.blendAlpha || 0)) : 0;

  const renderedChunks: Float32Array[] = [];
  for (let i = 0; i < tokenChunks.length; i++) {
    const tokens = tokenChunks[i];
    const styleArr = selectStyleRow(primaryVoice, tokens.length, blendVoice, alpha);
    const inputIds = new ort.Tensor(
      'int64',
      BigInt64Array.from(tokens.map((t) => BigInt(t))),
      [1, tokens.length]
    );
    const style = new ort.Tensor('float32', styleArr, [1, primaryVoice.cols]);
    const speed = new ort.Tensor('float32', new Float32Array([req.speed]), [1]);

    const outputs = await session.run({ input_ids: inputIds, style, speed });
    const wavData = outputs.waveform.data as Float32Array;
    const durData = outputs.durations.data as BigInt64Array | Int32Array | Float32Array;
    const cleaned = trimAndFadeChunk(wavData, durData, i === 0);
    if (cleaned.length > 0) renderedChunks.push(cleaned);
  }

  if (renderedChunks.length === 0) return new Float32Array(0);
  if (renderedChunks.length === 1) return renderedChunks[0];

  const totalSamples =
    renderedChunks.reduce((sum, c) => sum + c.length, 0) +
    INTER_CHUNK_GAP_SAMPLES * (renderedChunks.length - 1);
  const combined = new Float32Array(totalSamples);
  let pos = 0;
  for (let i = 0; i < renderedChunks.length; i++) {
    combined.set(renderedChunks[i], pos);
    pos += renderedChunks[i].length;
    if (i < renderedChunks.length - 1) pos += INTER_CHUNK_GAP_SAMPLES;
  }
  return combined;
}

let queueTail: Promise<void> = Promise.resolve();

workerSelf.onmessage = (ev: MessageEvent) => {
  const msg = ev.data;
  if (!msg || typeof msg.id !== 'number') return;

  if (msg.type === 'preload') {
    queueTail = queueTail
      .then(() => ensureModelLoaded(msg.modelId))
      .then(() => {
        workerSelf.postMessage({ type: 'ok', id: msg.id });
      })
      .catch((err) => {
        workerSelf.postMessage({
          type: 'error',
          id: msg.id,
          error: err instanceof Error ? err.message : String(err),
        });
      });
    return;
  }

  if (msg.type === 'synth') {
    queueTail = queueTail
      .then(() => synthesizeSpeech(msg))
      .then((audio) => {
        workerSelf.postMessage({ type: 'synth_result', id: msg.id, audio }, [audio.buffer]);
      })
      .catch((err) => {
        workerSelf.postMessage({
          type: 'error',
          id: msg.id,
          error: err instanceof Error ? err.message : String(err),
        });
      });
  }
};
