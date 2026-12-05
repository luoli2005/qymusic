import { useState, useSyncExternalStore } from 'react';
import { originLabel, time } from '../content';
import { Modal } from '../panels';
import { getPlayer } from './index';
import { validationSummary, type EvidenceEntry, type Finding } from './evidence';

const resultLabel: Record<Finding, string> = {
  pending: '进行中', 'original-complete': '原平台完整播放', local: '本地录音', demo: '内置录音',
  preview: '仅试听', unverified: '未核实', failed: '播放失败', interrupted: '提前结束', simulated: '模拟事件',
};

const eventLabel: Record<EvidenceEntry['event'], string> = {
  request: '开始请求', playing: '开始出声', paused: '暂停', seek: '调整进度', manual: '转到平台页',
  ended: '曲终', failed: '播放失败', interrupted: '切换或停止', preview: '平台试听',
};

function describe(entry: EvidenceEntry) {
  const origin = originLabel[entry.requestedOrigin];
  const actual = entry.actualOrigin ? originLabel[entry.actualOrigin] : '未观察到';
  const duration = entry.mediaSeconds === null ? '—' : time(entry.mediaSeconds);
  const expected = entry.expectedSeconds === null ? '—' : time(entry.expectedSeconds);
  return [origin + ' → ' + actual, entry.evidenceSource === 'qq-engine' && 'QQ 官方引擎', entry.rangeUnconfirmed && '播放范围待核实',
    '媒体 ' + duration + ' / 预期 ' + expected, '观察播放 ' + time(entry.observedSeconds)].filter(Boolean).join(' · ');
}

export function Verification({ onClose }: { onClose: () => void }) {
  const evidence = getPlayer().verification;
  const entries = useSyncExternalStore(evidence.subscribe, evidence.getSnapshot, evidence.getSnapshot);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const summary = validationSummary(entries);

  async function exportReport() {
    if (!window.desktop || saving) return;
    setSaving(true);
    setMessage('');
    try {
      const platform = await window.desktop.systemInfo();
      const snapshot = evidence.getSnapshot();
      const report = {
        schema: 'qymusic.playback-verification.v1',
        exportedAt: new Date().toISOString(),
        platform,
        criteria: {
          originalComplete: '原平台同曲的自然曲终、独立目录时长吻合，且从开头连续观察到完整进度。',
          mixed: '网易云、QQ、网易云依次原平台完整播放；后两首由队列自动触发。',
          accountEntitlement: '应用不读取会员身份，会员曲目及账号权益需用户在官方客户端另行核实。',
        },
        retainedEvents: snapshot.length, validation: validationSummary(snapshot), events: snapshot,
      };
      const saved = await window.desktop.exportReport(JSON.stringify(report, null, 2));
      setMessage(saved ? '播放记录已导出。' : '已取消导出。');
    } catch {
      setMessage('未能导出播放记录，请重新选择保存位置。');
    } finally {
      setSaving(false);
    }
  }

  return <Modal title="播放记录" onClose={onClose} wide>
    <div style={{ display: 'grid', gap: 14, minHeight: 0 }}>
      <p style={{ margin: 0 }}>本次运行最近 100 条事件。原平台验证要求曲目从头播到自然结束，且实际时长与平台目录相符。</p>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 10 }}>
        {([['网易云整曲', summary.netease], ['QQ 整曲', summary.qq], ['网易云 → QQ → 网易云', summary.mixed]] as const).map(([label, met]) =>
          <div key={label} style={{ border: '1px solid currentColor', borderRadius: 10, padding: 10 }}>
            <small>{label}</small><br/><strong>{met ? '已观察到' : '待验证'}</strong>
          </div>)}
      </div>
      {entries.length ? <ol aria-label="最近播放事件" style={{ maxHeight: '42vh', overflowY: 'auto', margin: 0, padding: 0, listStyle: 'none' }}>
        {[...entries].reverse().map(entry => <li key={entry.sequence} style={{ padding: '8px 0', borderBottom: '1px solid color-mix(in srgb, currentColor 14%, transparent)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
            <strong>{entry.title} · {eventLabel[entry.event]}</strong>
            <span>{entry.finding === 'pending' ? new Date(entry.timestamp).toLocaleTimeString() : resultLabel[entry.finding]}</span>
          </div>
          <small>{describe(entry)}</small>{entry.reason && <div><small>{entry.reason}</small></div>}
        </li>)}
      </ol> : <p>还没有播放记录。播放一首歌后，这里会显示来源、进度和曲终结果。</p>}
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <button className="primary" disabled={saving || !window.desktop || !entries.length} onClick={exportReport}>{saving ? '正在导出…' : '导出 JSON'}</button>
        <span role="status">{message}</span>
      </div>
    </div>
  </Modal>;
}
