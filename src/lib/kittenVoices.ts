import type { TtsEngine } from '../types';

export type VoiceGender = 'female' | 'male';

export interface KittenVoiceMeta {
  key: string;
  name: string;
  gender: VoiceGender;
  style: string;
  description: string;
  dialoguePartner: string;
  miniOnly?: boolean;
}

export const KITTEN_VOICES: KittenVoiceMeta[] = [
  {
    key: 'eleanor',
    name: 'Eleanor',
    gender: 'female',
    style: 'Warm Storyteller',
    description: 'Rich, poised historian narration',
    dialoguePartner: 'vincent',
  },
  {
    key: 'serena',
    name: 'Serena',
    gender: 'female',
    style: 'Gentle & Calm',
    description: 'Soft, meditative audiobook pace',
    dialoguePartner: 'danny',
  },
  {
    key: 'grace',
    name: 'Grace',
    gender: 'female',
    style: 'Soothing & Clear',
    description: 'Warm, articulate non-fiction tone',
    dialoguePartner: 'vincent',
  },
  {
    key: 'iris',
    name: 'Iris',
    gender: 'female',
    style: 'Hushed & Intimate',
    description: 'Close-mic literary guide',
    dialoguePartner: 'otis',
  },
  {
    key: 'martha',
    name: 'Martha',
    gender: 'female',
    style: 'Radio Journalist',
    description: 'Crisp, weathered broadcast warmth',
    dialoguePartner: 'max',
  },
  {
    key: 'edith',
    name: 'Edith',
    gender: 'female',
    style: 'Cozy Classic',
    description: 'Gentle grandmotherly warmth',
    dialoguePartner: 'vincent',
  },
  {
    key: 'diana',
    name: 'Diana',
    gender: 'female',
    style: 'Crisp & Commanding',
    description: 'Sharp dramatic presence (Mini)',
    dialoguePartner: 'otis',
    miniOnly: true,
  },
  {
    key: 'danny',
    name: 'Danny',
    gender: 'male',
    style: 'Warm Conversational',
    description: 'Friendly podcast host delivery',
    dialoguePartner: 'serena',
  },
  {
    key: 'vincent',
    name: 'Vincent',
    gender: 'male',
    style: 'Deep & Thoughtful',
    description: 'Hushed literary narrator',
    dialoguePartner: 'eleanor',
  },
  {
    key: 'otis',
    name: 'Otis',
    gender: 'male',
    style: 'Rich & Resonant',
    description: 'Deep rumbling storyteller',
    dialoguePartner: 'grace',
  },
  {
    key: 'max',
    name: 'Max',
    gender: 'male',
    style: 'Bright & Dynamic',
    description: 'Energetic expressive cadence',
    dialoguePartner: 'martha',
  },
];

export interface KittenModelSpec {
  id: Exclude<TtsEngine, 'device'>;
  label: string;
  badge: string;
  sizeLabel: string;
  repoId: string;
  modelFile: string;
  voicesFile: string;
  vocabFile: string;
  cmuFile: string;
}

export const KITTEN_MODELS: Record<Exclude<TtsEngine, 'device'>, KittenModelSpec> = {
  'kitten-nano': {
    id: 'kitten-nano',
    label: 'KittenTTS 2 Nano',
    badge: '17M · Fast',
    sizeLabel: '~25 MB cached offline',
    repoId: 'KittenML/kitten-tts-2-nano',
    modelFile: 'kitten_tts_2_nano_en.onnx',
    voicesFile: 'voices_en.npz',
    vocabFile: 'vocab.json',
    cmuFile: 'g2p/cmu_misaki_us.json',
  },
  'kitten-mini': {
    id: 'kitten-mini',
    label: 'KittenTTS 2 Mini',
    badge: '82M · Studio',
    sizeLabel: '~54 MB cached offline',
    repoId: 'KittenML/kitten-tts-2-mini',
    modelFile: 'kitten_tts_2_mini_int4.onnx',
    voicesFile: 'voices_en.npz',
    vocabFile: 'vocab.json',
    cmuFile: 'g2p/cmu_misaki_us.json',
  },
};

export function resolveVoiceForEngine(voiceKey: string, engine: TtsEngine): KittenVoiceMeta {
  const found = KITTEN_VOICES.find((v) => v.key === voiceKey);
  if (found && (engine === 'kitten-mini' || !found.miniOnly)) {
    return found;
  }
  return KITTEN_VOICES[0];
}
