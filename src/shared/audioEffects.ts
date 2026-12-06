export const eqFrequencies = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000] as const;
export type BalanceMode = 'off' | 'track' | 'album';
export type ReplayTags = {trackDb?: number; trackPeak?: number; albumDb?: number; albumPeak?: number};
export interface AudioEffectsSettings {
  enabled: boolean;
  bands: number[];
  balance: BalanceMode;
  highpass: number;
  lowpass: number;
  reverb: number;
  drive: number;
  crush: number;
  wow: number;
  noise: number;
  width: number;
  punch: number;
}
export const effectKeys = ['highpass', 'lowpass', 'reverb', 'drive', 'crush', 'wow', 'noise', 'width', 'punch'] as const;
export type EffectKey = typeof effectKeys[number];
export type SoundProfile = Pick<AudioEffectsSettings, 'bands' | EffectKey>;
const flat: SoundProfile = {
  bands: eqFrequencies.map(() => 0), highpass: 0, lowpass: 0, reverb: 0,
  drive: 0, crush: 0, wow: 0, noise: 0, width: 100, punch: 0,
};
export const defaultAudioEffects: AudioEffectsSettings = {...flat, enabled: false, balance: 'off'};

function bounded(value: unknown, fallback: number, min: number, max: number) {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback;
}
function cutoff(value: unknown) {
  const hz = Math.round(bounded(value, 0, 0, 20000));
  return hz === 0 ? 0 : Math.max(20, hz);
}
export function readAudioEffects(value: unknown): AudioEffectsSettings {
  const o = (value && typeof value === 'object' ? value : {}) as Partial<AudioEffectsSettings>;
  const bands = Array.isArray(o.bands) ? o.bands : [];
  const percent = (key: EffectKey) => Math.round(bounded(o[key], flat[key], 0, key === 'width' ? 200 : 100));
  return {
    enabled: o.enabled === true,
    balance: o.balance === 'track' || o.balance === 'album' ? o.balance : 'off',
    bands: eqFrequencies.map((_, i) => Math.round(bounded(bands[i], 0, -12, 12) * 2) / 2),
    highpass: cutoff(o.highpass), lowpass: cutoff(o.lowpass), reverb: percent('reverb'),
    drive: percent('drive'), crush: percent('crush'), wow: percent('wow'), noise: percent('noise'),
    width: percent('width'), punch: percent('punch'),
  };
}

export function replayGainFactor(tags: ReplayTags | undefined | null, mode: BalanceMode): number {
  if (!tags || mode === 'off') return 1;
  const album = mode === 'album' && Number.isFinite(tags.albumDb);
  const db = bounded(album ? tags.albumDb : tags.trackDb, 0, -60, 60);
  const peak = album ? tags.albumPeak ?? tags.trackPeak : tags.trackPeak;
  const gain = 10 ** (db / 20);
  return db > 0 && typeof peak === 'number' && Number.isFinite(peak) && peak > 0 ? Math.min(gain, 1 / peak) : gain;
}

export const soundPresets = {
  flat:  {name:'平直', profile:flat},
  vocal: {name:'人声', profile:{...flat, bands:[-2,-1,-1,0,2,3,3,2,0,-1], highpass:75, reverb:5, punch:16}},
  bass:  {name:'低音', profile:{...flat, bands:[4,5,3,1,0,-1,0,0,1,1], drive:5, punch:18}},
  radio: {name:'收音机', profile:{...flat, bands:[-8,-6,-3,1,3,4,2,-2,-6,-9], highpass:360, lowpass:3900, drive:24, crush:19, noise:8, width:18, punch:35}},
  lofi:  {name:'磁带', profile:{...flat, bands:[-3,-2,0,2,2,1,0,-2,-5,-8], highpass:70, lowpass:6700, drive:18, crush:28, wow:26, noise:12, width:78, reverb:9}},
  hall:  {name:'厅堂', profile:{...flat, bands:[0,1,0,-1,0,0,1,2,1,0], lowpass:15500, width:125, reverb:38}},
} satisfies Record<string, {name:string; profile:SoundProfile}>;

export function sameSoundProfile(a: SoundProfile, b: SoundProfile) {
  return eqFrequencies.every((_, i) => a.bands[i] === b.bands[i]) && effectKeys.every(key => a[key] === b[key]);
}

export function soundProfile(value: AudioEffectsSettings): SoundProfile {
  const {enabled: _enabled, balance: _balance, ...profile} = readAudioEffects(value);
  return profile;
}
