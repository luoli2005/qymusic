import { useRef } from 'react';
import { spatialDefaults, spatialMaterials, spatialModes, type SpatialLyricsSettings } from '../../shared/spatialLyrics';
import { Icon } from '../icons';
type Numeric = 'spatialX' | 'spatialY' | 'spatialDistance' | 'spatialTilt' | 'spatialCustomLines';
type Patch = Partial<SpatialLyricsSettings>;

export function SpatialSettings({settings, onChange, preview}: {
  settings: SpatialLyricsSettings; onChange: (patch: Patch) => void; preview: (patch: Patch) => void;
}) {
  const dragging = useRef<Numeric | null>(null);
  function slider(id: Numeric, label: string, min: number, max: number, unit = '') {
    function finish(value: number) {
      if (dragging.current !== id) return;
      dragging.current = null;
      onChange({[id]:value}); preview({});
    }
    return <label className="spatial-slider"><span>{label}<output>{settings[id]}{unit}</output></span>
      <input type="range" aria-label={label} min={min} max={max} value={settings[id]}
        onPointerDown={e => { dragging.current = id; e.currentTarget.setPointerCapture(e.pointerId); }}
        onChange={e => {
          const patch = {[id]:e.currentTarget.valueAsNumber};
          if (dragging.current === id) preview(patch);
          else onChange(patch);
        }}
        onPointerUp={e => finish(e.currentTarget.valueAsNumber)} onPointerCancel={e => finish(e.currentTarget.valueAsNumber)}
        onBlur={e => finish(e.currentTarget.valueAsNumber)}/></label>;
  }
  return <details className="spatial-settings" onBlur={e => {
    if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) e.currentTarget.open = false;
  }} onKeyDown={e => {
    if (e.key === 'Escape') { e.currentTarget.open = false; e.currentTarget.querySelector('summary')?.focus(); }
  }}>
    <summary><Icon name="settings" size={15}/>空间设置</summary>
    <div className="spatial-options">
      <fieldset><legend>显示行数</legend><div className="spatial-choices">
        {(Object.keys(spatialModes) as (keyof typeof spatialModes)[]).map(id =>
          <button key={id} aria-pressed={settings.spatialLineMode === id} onClick={() => onChange({spatialLineMode:id})}>{spatialModes[id]}</button>)}
      </div></fieldset>
      {settings.spatialLineMode === 'custom' && slider('spatialCustomLines','自定义行数',1,7,' 行')}
      <fieldset><legend>材质</legend><div className="spatial-choices">
        {(Object.keys(spatialMaterials) as (keyof typeof spatialMaterials)[]).map(id =>
          <button key={id} aria-pressed={settings.spatialMaterial === id} onClick={() => onChange({spatialMaterial:id})}>
            <i className="spatial-swatch" data-material={id}/>{spatialMaterials[id]}</button>)}
      </div></fieldset>
      <div className="spatial-sliders">
        {slider('spatialX','水平位置',-100,100,'%')}{slider('spatialY','垂直位置',-100,100,'%')}
        {slider('spatialDistance','远近',0,100,'%')}{slider('spatialTilt','倾角',-32,32,'°')}
      </div>
      <button className="spatial-reset" onClick={() => { preview({}); onChange({...spatialDefaults}); }}>恢复空间默认</button>
    </div>
  </details>;
}
