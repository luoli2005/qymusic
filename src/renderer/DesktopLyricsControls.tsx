import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { DesktopLyricsOptions } from '../shared/desktop';
import { Icon } from './icons';
import { Modal } from './panels';
import './desktop-lyrics-controls.css';

export function DesktopLyricsSettingsButton({show}: {show: () => void}) {
  return <button className="lyric-window-settings" title="桌面歌词设置" aria-label="桌面歌词设置" onClick={show}>
    <Icon name="settings" size={15}/>
  </button>;
}

export function DesktopLyricsControls({open, toggle, close}: {open: boolean; toggle: () => void; close: () => void}) {
  const [options, setOptions] = useState<DesktopLyricsOptions>();
  const [error, setError] = useState('');
  const serial = useRef(0);
  useEffect(() => {
    const sequence = ++serial.current;
    void window.desktop?.desktopLyricsOptions().then(value => {
      if (sequence === serial.current) setOptions(value);
    }).catch(() => setError('读取桌面歌词设置失败。'));
    return () => { ++serial.current; };
  }, []);

  async function change(patch: Partial<DesktopLyricsOptions>) {
    const desktop = window.desktop;
    if (!desktop || !options) return;
    const sequence = ++serial.current;
    setOptions(previous => previous && {...previous, ...patch});
    setError('');
    try {
      const saved = await desktop.desktopLyricsOptions(patch);
      if (sequence === serial.current) setOptions(saved);
    } catch {
      if (sequence !== serial.current) return;
      setError('桌面歌词设置未能保存。');
      const saved = await desktop.desktopLyricsOptions().catch(() => undefined);
      if (sequence === serial.current) setOptions(saved);
    }
  }

  return <Modal title="桌面歌词设置" onClose={close}>
    <div className="lyric-window-options">
      <button className="textbutton" aria-pressed={open} onClick={toggle}>{open ? '关闭歌词浮窗' : '打开歌词浮窗'}</button>
      {options && <>
        <label className="lyric-opacity">
          <span>窗口不透明度</span><output>{options.opacity}%</output>
          <input aria-label="窗口不透明度" type="range" min={20} max={100} step={1} value={options.opacity}
            style={{'--lyric-fill': (options.opacity - 20) * 1.25 + '%'} as CSSProperties}
            aria-valuetext={options.opacity + '%'} onChange={e => void change({opacity: Number(e.target.value)})}/>
        </label>
        <label className="lyric-click-through">
          <input type="checkbox" checked={options.clickThrough} onChange={e => void change({clickThrough: e.target.checked})}/>
          点击穿透
        </label>
        <p>开启后可点击浮窗下方的应用。在此取消勾选，即可重新拖动或操作歌词浮窗。</p>
      </>}
      {error && <p role="alert">{error}</p>}
    </div>
  </Modal>;
}
