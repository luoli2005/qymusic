'use strict';

// Use a wall-clock deadline so time asleep counts. The active timer belongs to
// this app process and survives a renderer reload, but never a fresh launch.
function createSleepTimer({ notify, quit, now = Date.now, schedule = setTimeout, unschedule = clearTimeout }) {
  let active = null;
  let alarm;
  let pendingQuit = null;
  let sequence = 0;

  function check() {
    unschedule(alarm);
    if (!active) return;
    const left = active.deadline - now();
    if (left > 0) {
      alarm = schedule(check, Math.min(left, 60000));
      return;
    }
    const { action, id } = active;
    active = null;
    if (action === 'quit') {
      pendingQuit = id;
      // A crashed or sleeping renderer cannot acknowledge a graceful save.
      alarm = schedule(() => finishQuit(id, true), 3000);
    }
    notify({ action, id });
  }

  function finishQuit(id, saved) {
    if (pendingQuit === null || pendingQuit !== id) return;
    pendingQuit = null;
    unschedule(alarm);
    if (saved === true) quit();
  }

  function configure(input) {
    if (input === undefined) return active;
    if (pendingQuit !== null) throw new Error('拾频正在退出');
    if (input === null) {
      active = null;
      unschedule(alarm);
      return null;
    }
    if (!Number.isInteger(input.minutes) || input.minutes < 1 || input.minutes > 59999 ||
        !['pause', 'quit'].includes(input.action)) throw new Error('请选择有效的时长和到期操作');
    active = { id: ++sequence, deadline: now() + input.minutes * 60000, minutes: input.minutes, action: input.action };
    check();
    return active;
  }

  return { configure, finishQuit, onResume: () => { if (active) check(); },
    close: () => { active = null; pendingQuit = null; unschedule(alarm); } };
}

module.exports = { createSleepTimer };
