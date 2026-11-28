// Run: TZ=Asia/Ho_Chi_Minh node tests/scheduler.test.js
const assert = require('assert');
const S = require('../scheduler.js');

function weekBusy(mondayISO) {
  const m = new Date(mondayISO);
  const d = (n, h1, h2) => {
    const day = new Date(m.getFullYear(), m.getMonth(), m.getDate() + n);
    const at = (h) => { const [H, M] = h.split(':').map(Number); return new Date(day.getFullYear(), day.getMonth(), day.getDate(), H, M); };
    return { start: at(h1), end: at(h2) };
  };
  const out = [];
  for (let w = -7; w <= 7; w += 7) {
    for (let i = 0; i < 5; i++) out.push(d(w + i, '07:00', '12:00'));
    out.push(d(w + 2, '13:00', '16:00'), d(w + 4, '13:00', '16:00'));
    [0, 1, 3].forEach(i => out.push(d(w + i, '13:00', '16:00')));
    out.push(d(w + 5, '08:00', '10:30'), d(w + 0, '16:00', '18:00'));
    out.push(d(w + 2, '19:30', '21:30'), d(w + 5, '14:00', '16:00'));
    out.push(d(w + 6, '13:00', '17:00'), d(w + 6, '17:30', '19:30'));
  }
  return out;
}

const now = new Date(2026, 10, 27, 21, 30); // Fri 27 Nov 21:30
const busy = weekBusy('2026-11-23T00:00:00');
const tasks = [
  { id: 'ielts', title: 'IELTS missing', due: new Date(2026, 10, 26, 23, 59), estMinutes: 90, priority: 1 },
  { id: 'uc', title: 'UC submit', due: new Date(2026, 11, 1, 14, 59), estMinutes: 150, priority: 1 },
  { id: 'ly', title: 'Lý phần bài 5-6', due: new Date(2026, 11, 1, 7, 0), estMinutes: 120, priority: 2 },
  { id: 'hku', title: 'HKU refs', due: new Date(2026, 11, 3, 12, 0), estMinutes: 20, priority: 1 },
  { id: 'done', title: 'done task', due: new Date(2026, 11, 2), estMinutes: 60, status: 'done' },
  { id: 'big', title: 'Too big', due: new Date(2026, 10, 28, 12, 0), estMinutes: 900, priority: 3 },
];

const r = S.plan({ tasks, busy, now, settings: {} });
const fmt = (d) => d.toLocaleString('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit' });
r.blocks.forEach(b => console.log(fmt(b.start), '-', fmt(b.end), b.title));
console.log('unplaced', r.unplaced);

// 1. no block overlaps a busy event or another block
for (const b of r.blocks) {
  for (const x of busy) assert(!(b.start < x.end && b.end > x.start), 'overlaps busy: ' + b.title + ' ' + fmt(b.start));
}
for (let i = 1; i < r.blocks.length; i++) assert(r.blocks[i].start >= r.blocks[i - 1].end, 'blocks overlap');
// 2. nothing starts before now, nothing for done tasks
assert(r.blocks.every(b => b.start >= now));
assert(!r.blocks.some(b => b.taskId === 'done'));
// 3. tasks with deadlines are finished before the deadline
for (const t of tasks.filter(t => t.status !== 'done' && t.id !== 'ielts' && t.id !== 'big')) {
  const bs = r.blocks.filter(b => b.taskId === t.id);
  const total = bs.reduce((s, b) => s + (b.end - b.start) / 60000, 0);
  assert.strictEqual(total, t.estMinutes, t.id + ' fully planned');
  assert(bs.every(b => b.end <= t.due), t.id + ' before due');
}
// 4. overdue goes first
assert.strictEqual(r.blocks[0].taskId, 'ielts');
// 5. impossible task is reported
assert(r.unplaced.find(u => u.taskId === 'big' && u.missingMinutes > 0));
// 6. block lengths respect limits
assert(r.blocks.every(b => (b.end - b.start) / 60000 <= 120 && (b.end - b.start) / 60000 >= 20));
// 6b. no day gets more than maxPerDay planned minutes
const perDay = {}; r.blocks.forEach(b => { const k = b.start.toDateString(); perDay[k] = (perDay[k] || 0) + (b.end - b.start) / 60000; });
assert(Object.values(perDay).every(m => m <= 300));
// 6c. far deadline only gets a share of this week
const far = S.plan({ tasks: [{ id: 'far', title: 'far', due: new Date(2026, 11, 31), estMinutes: 600 }], busy, now, settings: {} });
const farMin = far.blocks.reduce((s, b) => s + (b.end - b.start) / 60000, 0);
assert(farMin > 0 && farMin < 200, 'far share ' + farMin); assert.strictEqual(far.unplaced.length, 0);
// 7. rank: overdue first, then nearest deadline
const ranked = S.rank(tasks, now).map(t => t.id);
assert.deepStrictEqual(ranked.slice(0, 2), ['ielts', 'big']);
assert.strictEqual(S.urgency(tasks[5], now), 'urgent');
assert.strictEqual(S.urgency(tasks[1], now), 'soon');
assert.strictEqual(S.urgency(tasks[0], now), 'overdue');

// randomized: 200 calendars, never overlap, never past deadline
for (let k = 0; k < 200; k++) {
  const rb = [];
  for (let i = 0; i < 25; i++) {
    const s = new Date(now.getTime() + Math.random() * 7 * 864e5);
    rb.push({ start: s, end: new Date(s.getTime() + (30 + Math.random() * 180) * 60000) });
  }
  const rt = [];
  for (let i = 0; i < 8; i++) rt.push({ id: 't' + i, title: 't' + i, due: new Date(now.getTime() + Math.random() * 8 * 864e5), estMinutes: 15 + Math.floor(Math.random() * 200), priority: 1 + (i % 3) });
  const rr = S.plan({ tasks: rt, busy: rb, now, settings: {} });
  for (const b of rr.blocks) {
    for (const x of rb) assert(!(b.start < x.end && b.end > x.start), 'random overlap');
    const t = rt.find(t => t.id === b.taskId);
    assert(b.end <= t.due, 'random past due');
  }
  for (let i = 1; i < rr.blocks.length; i++) assert(rr.blocks[i].start >= rr.blocks[i - 1].end, 'random block overlap');
  for (const t of rt) {
    const placed = rr.blocks.filter(b => b.taskId === t.id).reduce((s, b) => s + (b.end - b.start) / 60000, 0);
    const miss = (rr.unplaced.find(u => u.taskId === t.id) || { missingMinutes: 0 }).missingMinutes;
    const target = rr.targets[t.id];
    assert(placed + miss <= target + 4, 'accounting ' + t.id);
    if (t.due <= new Date(now.getTime() + 6 * 864e5)) assert(placed + miss >= Math.ceil(t.estMinutes / 5) * 5, 'accounting full ' + t.id);
  }
}
// a 50-minute task is not cut into 45 + 5 when a 50-minute gap exists later
{
  const n0 = new Date(2026, 10, 28, 12, 0);
  const b0 = [{ start: new Date(2026, 10, 28, 14, 0), end: new Date(2026, 10, 28, 16, 0) }];
  const r0 = S.plan({ tasks: [{ id: 'w', title: 'w', due: new Date(2026, 10, 29, 23, 0), estMinutes: 50 }], busy: b0, now: n0, settings: { breakMinutes: 15 } });
  assert.strictEqual(r0.blocks.filter(b => b.taskId === 'w').length, 1, 'kept whole: ' + r0.blocks.map(b => fmt(b.start)).join(','));
}
console.log('all scheduler tests passed');
