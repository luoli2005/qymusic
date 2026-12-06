import { useId, useRef, useState } from 'react';
import { defaultAudioEffects, effectKeys, eqFrequencies, readAudioEffects, replayGainFactor, sameSoundProfile,
  soundPresets, soundProfile, type AudioEffectsSettings, type BalanceMode, type EffectKey, type SoundProfile } from '../shared/audioEffects';
import { Modal, type Player } from './panels';
import './audio-effects.css';

const frequency = (hz: number) => hz >= 1000 ? hz / 1000 + ' kHz' : hz + ' Hz';
const db = (value: number) => (value > 0 ? '+' : '') + Number(value.toFixed(1)) + ' dB';
const names: Record<EffectKey,string> = {highpass:'高通',lowpass:'低通',drive:'饱和',crush:'位深压缩',wow:'磁带抖晃',
  noise:'底噪',width:'立体声宽度',reverb:'混响',punch:'动态压缩'};
const tabs = ['均衡器', '效果链', '响度平衡'] as const;
const slotsKey = 'shipin-sound-presets-v1';
type Slots = [SoundProfile | null, SoundProfile | null];
function storedSlots(): Slots {
  try {
    const values: unknown = JSON.parse(localStorage.getItem(slotsKey) ?? 'null');
    if (Array.isArray(values)) {
      const load = (s: unknown) => s && typeof s === 'object' && 'bands' in s && Array.isArray(s.bands)
        ? soundProfile(readAudioEffects(s)) : null;
      return [load(values[0]),load(values[1])];
    }
  } catch { /* A damaged preset must not affect the current sound. */ }
  return [null,null];
}

export function AudioEffectsPanel({player:p, close}: {player:Player; close:()=>void}) {
  const s = p.audioEffects;
  const [tab, setTab] = useState(0);
  const [slots, setSlots] = useState<Slots>(storedSlots);
  const [notice,setNotice] = useState('');
  const group = useId(), tabBar = useRef<HTMLDivElement>(null);
  const slot = slots.findIndex(v => v && sameSoundProfile(s,v));
  const currentPreset = Object.entries(soundPresets).find(([,v]) => sameSoundProfile(s,v.profile))?.[0] ??
    (slot >= 0 ? 'slot' + slot : 'custom');
  const tags = p.audioEffectTags;
  const factor = replayGainFactor(tags, s.balance);
  const hasAlbum = s.balance === 'album' && Number.isFinite(tags?.albumDb);
  const hasTag = hasAlbum || Number.isFinite(tags?.trackDb);
  const official = p.playbackMethod === 'qq-engine' ? 'QQ 官方引擎' : '平台播放器';
  const route = p.audioEffectRoute === 'official' ? official + '直出 · 此路径不支持音效' :
    p.audioEffectRoute === 'ready' ? '应用内解码 · 音效链已接入' : p.audioEffectRoute === 'idle' ? '播放后显示音频路径' :
    s.enabled || s.balance !== 'off' ? '音源直出 · 音效未接入' : '音源直出';
  function edit(values: Partial<AudioEffectsSettings>) {
    setNotice(''); p.setAudioEffects({...s, ...values});
  }
  function choose(value: string) {
    const profile = value.startsWith('slot') ? slots[Number(value.slice(4))] :
      Object.hasOwn(soundPresets,value) ? soundPresets[value as keyof typeof soundPresets].profile : null;
    if (profile) edit({...profile,enabled:true});
  }
  function saveSlot(index: number) {
    const next: Slots = [...slots]; next[index] = soundProfile(s);
    try { localStorage.setItem(slotsKey,JSON.stringify(next)); setSlots(next); setNotice('已保存到自定义 ' + (index ? 'B' : 'A')); }
    catch { setNotice('保存失败，请检查本机存储空间'); }
  }
  function selectTab(index: number) { setTab(index); setNotice(''); }
  return <Modal wide title="音效" onClose={close}>
    <div className="audio-effects">
      <div className="fx-status" role="status" data-route={p.audioEffectRoute}><i/>{route}</div>
      <div className="fx-head">
        <label className="fx-master"><input type="checkbox" aria-label="均衡与空间" checked={s.enabled}
          onChange={e=>edit({enabled:e.target.checked})}/><span aria-hidden="true"/>均衡与空间</label>
        <select aria-label="音效预设" value={currentPreset} onChange={e=>choose(e.target.value)}>
          <optgroup label="预设">{Object.entries(soundPresets).map(([key,value])=><option key={key} value={key}>{value.name}</option>)}</optgroup>
          <optgroup label="我的预设">{slots.map((v,i)=><option key={i} disabled={!v} value={'slot'+i}>自定义 {i ? 'B' : 'A'}{v ? '' : '（空）'}</option>)}</optgroup>
          {currentPreset==='custom'&&<option value="custom">手动调整</option>}
        </select>
      </div>
      <div ref={tabBar} className="fx-tabs" role="tablist" aria-label="音效设置" onKeyDown={e=>{
        const keys=['ArrowLeft','ArrowRight','Home','End']; if (!keys.includes(e.key)) return;
        e.preventDefault();
        const next=e.key==='Home'?0:e.key==='End'?tabs.length-1:(tab+(e.key==='ArrowLeft'?-1:1)+tabs.length)%tabs.length;
        selectTab(next); tabBar.current?.querySelectorAll<HTMLButtonElement>('button')[next]?.focus();
      }}>{tabs.map((item,i)=><button key={item} role="tab" id={group+'-tab'+i} aria-selected={tab===i} aria-controls={group+'-body'}
        tabIndex={tab===i ? 0 : -1} onClick={()=>selectTab(i)}>{item}</button>)}</div>
      <div id={group+'-body'} role="tabpanel" aria-labelledby={group+'-tab'+tab} className="fx-body">
        {tab===0 && <div className="fx-bank">
          <div className="fx-scale" aria-hidden="true"><span>+12</span><span>0</span><span>−12</span></div>
          {eqFrequencies.map((hz,i)=><label key={hz} className="fx-band">
            <output>{s.bands[i]>0 ? '+' : ''}{s.bands[i]}</output>
            <input aria-label={frequency(hz)+' 增益'} type="range" min={-12} max={12} step={.5} value={s.bands[i]}
              aria-valuetext={db(s.bands[i])} onChange={e=>{
                const bands=s.bands.slice();bands[i]=e.target.valueAsNumber;edit({bands,enabled:true});
              }}/>
            <span>{hz>=1000 ? hz/1000+'k' : hz}</span>
          </label>)}
        </div>}
        {tab===1 && <div className="fx-chain">{effectKeys.map(key=>{
          const cutoff = key==='highpass'||key==='lowpass';
          const value = s[key], display = cutoff ? value ? frequency(value) : '关闭' : value+'%';
          return <div className="fx-effect" key={key}><span>{names[key]}</span>
            {cutoff ? <span className="fx-hz"><input key={value} type="number" aria-label={names[key]+'精确频率'}
              min={0} max={20000} step={1} defaultValue={value} onBlur={e=>{
                const hz=e.target.valueAsNumber;
                if (Number.isFinite(hz) && hz!==value) edit({[key]:hz,enabled:true});
                else e.currentTarget.value=String(value);
              }} onKeyDown={e=>{if(e.key==='Enter') e.currentTarget.blur();}}/> Hz</span> : <output>{display}</output>}
            <input type="range" aria-label={names[key]} data-effect={key} aria-valuetext={display}
              min={0} max={cutoff ? 20000 : key==='width'?200:100} step={cutoff ? 10 : 1} value={value}
              onChange={e=>edit({[key]:e.target.valueAsNumber,enabled:true})}/>
          </div>;
        })}</div>}
        {tab===2 && <div className="fx-balance"><label>ReplayGain
          <select aria-label="响度平衡" value={s.balance} onChange={e=>edit({balance:e.target.value as BalanceMode})}>
            <option value="off">关闭</option><option value="track">按单曲</option><option value="album">按专辑</option>
          </select></label>
          <p>按单曲平衡不同录音的响度。按专辑保留曲目之间的强弱关系，缺少专辑标签时使用单曲标签。</p>
          {p.current && <div className="fx-tag"><span>{p.current.title}</span><strong>
            {s.balance==='off'?'响度平衡已关闭':p.audioEffectRoute==='official'?'平台直出':!hasTag?'未提供响度标签':
              p.audioEffectRoute!=='ready'&&factor!==1?'音源直出 · 未应用增益':
              (hasAlbum?'专辑标签':'单曲标签')+' · '+db(20*Math.log10(factor))}
          </strong></div>}
        </div>}
      </div>
      {tab!==2 && <div className="fx-foot"><span role="status">{notice}</span>
        <button onClick={()=>saveSlot(0)}>保存到 A</button><button onClick={()=>saveSlot(1)}>保存到 B</button>
        <button onClick={()=>edit({...soundProfile(defaultAudioEffects),enabled:s.enabled})}>重置音效</button>
      </div>}
    </div>
  </Modal>;
}
