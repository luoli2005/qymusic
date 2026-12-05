const test = require('node:test');
const assert = require('node:assert/strict');
const { createSleepTimer } = require('./sleep-timer.cjs');

function fixture() {
  let now = 1000, alarmId = 0, quits = 0;
  const alarms = new Map(), events = [];
  const timer = createSleepTimer({ now: () => now,
    schedule: (fn, ms) => { const id = ++alarmId; alarms.set(id, { fn, at: now + ms }); return id; },
    unschedule: id => alarms.delete(id), notify: event => events.push(event), quit: () => quits++ });
  return { timer, events, quits: () => quits, jump: ms => { now += ms; }, deliver() {
    for (const [id, alarm] of [...alarms]) if (alarm.at <= now) { alarms.delete(id); alarm.fn(); }
  } };
}

test('a single wall-clock deadline survives reads and fires exactly once immediately after waking', () => {
  const f = fixture();
  const first = f.timer.configure({ action: 'pause', minutes: 1 });
  f.jump(20000);
  assert.deepEqual(f.timer.configure(), first);
  f.timer.onResume();
  assert.equal(f.timer.configure().deadline, 61000);
  f.jump(3600000);
  f.timer.onResume();
  f.deliver();
  f.timer.onResume();
  assert.equal(f.timer.configure(), null);
  assert.deepEqual(f.events, [{ action: 'pause', id: first.id }]);
  assert.equal(f.quits(), 0);
});

test('rearming replaces the previous deadline and cancellation also survives wake', () => {
  const f = fixture();
  const prior = f.timer.configure({ action: 'quit', minutes: 1 });
  f.jump(30000);
  const next = f.timer.configure({ action: 'pause', minutes: 2 });
  assert.notEqual(prior.id, next.id);
  f.jump(30000); f.deliver();
  assert.deepEqual(f.events, []);
  assert.equal(f.timer.configure(null), null);
  f.jump(120000); f.timer.onResume(); f.deliver();
  assert.deepEqual(f.events, []);
  assert.equal(f.quits(), 0);
});

test('only an explicitly armed quit exits, after saving or a renderer timeout', () => {
  for (const outcome of ['ack', 'save-failure', 'missing-renderer']) {
    const f = fixture();
    const { id } = f.timer.configure({ action: 'quit', minutes: 1 });
    f.timer.finishQuit(id, true);
    f.jump(60000); f.deliver();
    assert.equal(f.quits(), 0);
    assert.deepEqual(f.events, [{ action: 'quit', id }]);
    f.timer.finishQuit(id - 1, true);
    if (outcome !== 'missing-renderer') f.timer.finishQuit(id, outcome === 'ack');
    f.jump(3000); f.deliver(); f.timer.finishQuit(id, true);
    assert.equal(f.quits(), outcome === 'save-failure' ? 0 : 1);
  }
});

test('invalid durations cannot replace an existing timer and a new app session starts disarmed', () => {
  const f = fixture();
  const input = { action: 'pause', minutes: 59999 };
  const last = f.timer.configure(input);
  for (const change of [{ minutes: 0 }, { minutes: -1 }, { minutes: 1.5 }, { minutes: 60000 }, { action: 'bad' }]) {
    assert.throws(() => f.timer.configure({ ...input, ...change }));
    assert.deepEqual(f.timer.configure(), last);
  }
  f.timer.close();
  f.jump(59999 * 60000); f.deliver(); f.timer.onResume();
  assert.deepEqual(f.events, []);
  assert.equal(fixture().timer.configure(), null);
});
