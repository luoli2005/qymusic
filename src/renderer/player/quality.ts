import type { PlayerState } from '../../shared/media';

export const qqQualityLabel = { auto: '自动', '320': '320 kbps', lossless: '无损' } as const;

export function describeQQQuality(state: Pick<PlayerState, 'codec' | 'bitrate' | 'nominalBitrate' | 'rendition' | 'requestedQQQuality'>) {
  const { codec, bitrate, nominalBitrate, rendition, requestedQQQuality } = state;
  const tier = rendition === 'lossless' ? '无损' : nominalBitrate ? Math.round(nominalBitrate / 1000) + ' kbps 档'
    : rendition === '320' ? '320 kbps 档' : '';
  const format = [codec, tier, bitrate && '平均约 ' + Math.round(bitrate / 1000) + ' kbps'].filter(Boolean).join(' · ');
  let verdict = '';
  if (requestedQQQuality && requestedQQQuality !== 'auto') {
    if (rendition === 'lossless') verdict = '已播放无损音源';
    else if (rendition === '320' || nominalBitrate === 320000) {
      verdict = requestedQQQuality === '320' ? '已播放首选档位' : '已回退到 320 kbps';
    } else if ((nominalBitrate && nominalBitrate < 320000) || (requestedQQQuality === 'lossless' && /^(AAC|MP3)\b/i.test(codec ?? ''))) {
      verdict = '已回退，未达到本次首选音质';
    } else if (rendition === 'other') verdict = '本次播放使用其他档位';
    else verdict = '实播档位待核实';
  } else if (!tier) verdict = '实播档位待核实';
  return { format, verdict };
}
