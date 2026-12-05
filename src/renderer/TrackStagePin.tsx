import { Icon } from './icons';
import './track-stage-pin.css';

export function TrackStagePin({ pinned, toggle }: { pinned: boolean; toggle: () => void }) {
  return <button className="track-stage-pin" aria-pressed={pinned} onClick={toggle}
    aria-label={pinned ? '取消本曲舞台固定' : '固定舞台到本曲'}
    title={pinned ? '取消固定，跟随全局舞台设置' : '当前跟随全局。固定后，舞台和效果调节仅用于这首歌'}>
    <Icon name={pinned ? 'check' : 'add'} size={14}/>
    {pinned ? '本曲已固定' : '固定到本曲'}
  </button>;
}
