import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import type { ActiveSleepTimer, SleepAction } from '../shared/desktop';
import { Icon } from './icons';
import { Modal } from './panels';
import { getPlayer } from './player';
import './sleep-timer.css';

function preferredMinutes() {
  try {
    const value = Number(localStorage.getItem('shipin-sleep-minutes'));
    if (Number.isInteger(value) && value > 0 && value <= 59999) return value;
  } catch { /* Duration is just a preference. */ }
  return 30;
}

function remaining(deadline: number, now: number) {
  const seconds = Math.max(0, Math.ceil((deadline - now) / 1000));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds % 3600 / 60);
  return (hours ? hours + ':' + String(minutes).padStart(2, '0') : String(minutes)) + ':' + String(seconds % 60).padStart(2, '0');
}

export function SleepTimer({ open, show, close, notify }: {
  open: boolean; show: () => void; close: () => void; notify: (message: string) => void;
}) {
  const desktop = window.desktop;
  const [active, setActive] = useState<ActiveSleepTimer | null>(null);
  const [hours, setHours] = useState(() => String(Math.floor(preferredMinutes() / 60)));
  const [minutes, setMinutes] = useState(() => String(preferredMinutes() % 60));
  const [action, setAction] = useState<SleepAction>('pause');
  const [now, setNow] = useState(Date.now);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!desktop?.sleepTimer) return;
    let alive = true;
    const unsubscribe = desktop.onSleepTimerExpired(async event => {
      setActive(null);
      const player = getPlayer();
      player.pause();
      if (event.action === 'quit') {
        const saved = await player.save();
        if (!saved) notify('曲库保存失败，已暂停播放并保留窗口');
        await desktop.finishSleepQuit(event.id, saved);
      } else notify('睡眠定时已结束，播放已暂停');
    });
    void desktop.sleepTimer().then(value => { if (alive && (!value || value.deadline > Date.now())) setActive(value); })
      .catch(() => { if (alive) notify('无法读取睡眠定时'); });
    return () => { alive = false; unsubscribe(); };
  }, [desktop, notify]);

  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const tick = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(tick);
  }, [active]);

  if (!desktop?.sleepTimer) return null;
  const total = Number(hours) * 60 + Number(minutes);
  const valid = /^\d{0,3}$/.test(hours) && /^\d{0,2}$/.test(minutes) && Number(minutes) < 60 && total > 0;
  const countdown = active ? remaining(active.deadline, now) : '';
  async function apply(cancel: boolean) {
    if (!desktop || busy) return;
    setBusy(true);
    try {
      const timer = await desktop.sleepTimer(cancel ? null : { minutes: total, action });
      setActive(timer);
      if (timer) {
        try { localStorage.setItem('shipin-sleep-minutes', String(total)); } catch { /* The timer is already armed. */ }
        setNow(Date.now());
      }
      close();
      notify(cancel ? '已取消睡眠定时' : total + ' 分钟后' + (action === 'quit' ? '退出拾频' : '暂停播放'));
    } catch { notify('未能更改睡眠定时'); }
    finally { setBusy(false); }
  }
  return <>
    <button className="sleep-button" data-active={!!active} aria-label="睡眠定时" aria-expanded={open}
      aria-haspopup="dialog" title={active ? '睡眠定时 · 剩余 ' + countdown : '睡眠定时'}
      onClick={() => { if (!active) setAction('pause'); show(); }}>
      <Icon name="clock" size={15}/><span>{active ? countdown : '定时'}</span>
    </button>
    {open && createPortal(<Modal title="睡眠定时" onClose={close}>
      {active ? <div className="sleep-settings">
        <div className="sleep-countdown"><small>剩余时间</small><strong role="timer">{countdown}</strong>
          <span>{active.action === 'quit' ? '到期退出拾频' : '到期暂停播放'}</span></div>
        <button className="ordinary" disabled={busy} onClick={() => void apply(true)}>取消定时</button>
      </div> : <form className="sleep-settings" onSubmit={e => { e.preventDefault(); if (valid) void apply(false); }}>
        <div className="sleep-presets" role="group" aria-label="常用时长">
          {[15, 30, 60].map(value => <button type="button" key={value} aria-pressed={total === value}
            onClick={() => { setHours(String(Math.floor(value / 60))); setMinutes(String(value % 60)); }}>{value} 分钟</button>)}
        </div>
        <div className="sleep-fields">
          <label><input type="number" min="0" max="999" step="1" value={hours} onChange={e => setHours(e.target.value)}/>小时</label>
          <label><input type="number" min="0" max="59" step="1" value={minutes} onChange={e => setMinutes(e.target.value)}/>分钟</label>
        </div>
        <fieldset><legend>到期操作</legend>
          <label><input type="radio" name="sleep-action" checked={action === 'pause'} onChange={() => setAction('pause')}/>暂停播放</label>
          <label><input type="radio" name="sleep-action" checked={action === 'quit'} onChange={() => setAction('quit')}/>退出拾频</label>
        </fieldset>
        <button type="submit" className="primary" disabled={busy || !valid}>开始定时</button>
      </form>}
    </Modal>, document.querySelector('.shell') ?? document.body)}
  </>;
}
