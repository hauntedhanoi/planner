// Runs Code.gs against fake SpreadsheetApp / CalendarApp. Run: TZ=Asia/Ho_Chi_Minh node tests/appsscript.mock.test.js
const fs = require('fs');
const vm = require('vm');
const assert = require('assert');

function makeSheet(name) {
  const rows = [];
  const sh = {
    name, rows,
    getLastRow: () => rows.length,
    getMaxRows: () => 1000,
    setFrozenRows() {},
    getRange(r, c, nr = 1, nc = 1) {
      return {
        setValues(v) { v.forEach((row, i) => { rows[r - 1 + i] = rows[r - 1 + i] || []; row.forEach((x, j) => { rows[r - 1 + i][c - 1 + j] = x; }); }); return this; },
        setValue(x) { rows[r - 1][c - 1] = x; return this; },
        getValues() { const out = []; for (let i = 0; i < nr; i++) { const row = rows[r - 1 + i] || []; out.push(Array.from({ length: nc }, (_, j) => row[c - 1 + j] === undefined ? '' : row[c - 1 + j])); } return out; },
        setFontWeight() { return this; }, setNumberFormat() { return this; }, setFontSize() { return this; }
      };
    },
    appendRow(r) { rows.push(r.slice()); },
    deleteRow(i) { rows.splice(i - 1, 1); },
    clear() { rows.length = 0; }, setColumnWidth() {}
  };
  return sh;
}
const sheets = {};
const ss = { getSheetByName: (n) => sheets[n] || null, insertSheet: (n) => (sheets[n] = makeSheet(n)), toast() {}, getUrl: () => 'https://docs.google.com/spreadsheets/d/x' };

function makeCal(id, name, color, events) {
  return {
    getId: () => id, getName: () => name, isMyPrimaryCalendar: () => false, getColor: () => color,
    getEvents(a, b) { return events.filter(e => e.start < b && e.end > a).map(wrap); },
    createEvent(title, s, e) { const ev = { title, start: s, end: e, tags: {} }; events.push(ev); return wrap(ev); },
    createAllDayEvent(title, day) { const ev = { title, start: day, end: new Date(day.getTime() + 864e5), allDay: true, tags: {} }; events.push(ev); return wrap(ev); },
    createEventSeries(title, s, e, rule) { const ev = { title, start: s, end: e, tags: {}, series: rule }; events.push(ev); return wrap(ev); },
    _events: events
  };
  function wrap(ev) {
    return {
      getId: () => ev.id || ('ev' + events.indexOf(ev) + '@x'), isAllDayEvent: () => !!ev.allDay, getTitle: () => ev.title, getStartTime: () => ev.start, getEndTime: () => ev.end,
      getAllDayStartDate: () => ev.start, getAllDayEndDate: () => ev.end, getLocation: () => '', getDescription: () => ev.desc || '',
      getTag: (k) => (ev.tags || {})[k] || null, setTag: (k, v) => { (ev.tags = ev.tags || {})[k] = v; },
      removeAllReminders() {}, addPopupReminder() {},
      deleteEvent() { const i = events.indexOf(ev); if (i > -1) events.splice(i, 1); }
    };
  }
}
const now = new Date();
const at = (dd, h, m = 0) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + dd, h, m);
const school = makeCal('s@group', 'School', '#D7DBEF', [{ title: 'School', start: at(1, 7), end: at(1, 12) }]);
const ielts = makeCal('i@group', 'IELTS', '#B2E1F7', [{ title: 'IELTS class', start: at(1, 13), end: at(1, 16) }]);
const classroom = makeCal('classroom123@group.calendar.google.com', 'IELTS 2026', '#000', [{ id: 'aaa@google.com', title: 'Assignment: Speaking 24.11', allDay: true, start: at(-1, 0), end: at(0, 0), desc: 'https://classroom.google.com/c/x' }, { id: 'bbb@google.com', title: 'Assignment: Writing 28.11', allDay: true, start: at(2, 0), end: at(3, 0), desc: 'https://classroom.google.com/c/y' }]);
const holiday = makeCal('vi.vietnamese#holiday@group.v.calendar.google.com', 'Ngày lễ ở Việt Nam', '#0f0', []);
const created = [];

const ctx = {
  SpreadsheetApp: { getActive: () => ss, flush() {}, getUi: () => ({ createMenu: () => ({ addItem() { return this; }, addToUi() {} }) }) },
  CalendarApp: { getDefaultCalendar: () => school, newRecurrence: () => { const r = { addWeeklyRule: () => r, until: (u) => { r.u = u; return r; } }; return r; }, getAllCalendars: () => [school, ielts, classroom, holiday], createCalendar: (n) => { const c = makeCal('new@group', n, '#ccc', []); created.push(c); return c; } },
  Utilities: {
    getUuid: () => Math.random().toString(16).slice(2) + Math.random().toString(16).slice(2) + '-x-y',
    formatDate: (d) => d.toISOString()
  },
  Session: { getScriptTimeZone: () => 'Asia/Ho_Chi_Minh' },
  Logger: { log() {} },
  LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
  ContentService: { MimeType: { JSON: 'json' }, createTextOutput: (s) => ({ body: s, setMimeType() { return this; } }) },
  ScriptApp: { getProjectTriggers: () => [], newTrigger: () => ({ timeBased: () => ({ everyDays: () => ({ atHour: () => ({ create() {} }) }), everyHours: () => ({ create() {} }) }) }), deleteTrigger() {} },
  console
};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(__dirname + '/../apps-script/Scheduler.gs', 'utf8'), ctx);
vm.runInContext(fs.readFileSync(__dirname + '/../apps-script/Code.gs', 'utf8'), ctx);

const token = vm.runInContext('setup()', ctx);
assert(token && token.length === 16, 'token created');
const post = (action, payload, tk = token) => JSON.parse(vm.runInContext('doPost', ctx)({ postData: { contents: JSON.stringify({ token: tk, action, payload }) } }).body);

assert.strictEqual(post('ping', {}, 'wrong').ok, false, 'wrong token rejected');
let r = post('state');
assert(r.ok, r.error);
assert.deepStrictEqual(r.data.categories.map(c => c.name), ['School', 'IELTS'], 'classroom + holiday hidden from categories');
assert.strictEqual(r.data.classroom.length, 2);
const crTasks = r.data.tasks.filter(t => /^cr-/.test(t.id));
assert.strictEqual(crTasks.length, 2, 'classroom assignments became tasks');
assert(crTasks.every(t => t.category === 'IELTS' && t.title.startsWith('IELTS: ')));
assert.strictEqual(ielts._events.filter(e => e.tags && e.tags.classroomId).length, 1, 'only future deadline written to IELTS calendar');
const again = post('state');
assert.strictEqual(again.data.tasks.filter(t => /^cr-/.test(t.id)).length, 2, 'sync does not duplicate tasks');
assert.strictEqual(ielts._events.filter(e => e.tags && e.tags.classroomId).length, 1, 'sync does not duplicate events');
// a task marked done stays done after another sync
post('saveTask', Object.assign({}, crTasks[0], { status: 'done' }));
assert.strictEqual(post('state').data.tasks.find(t => t.id === crTasks[0].id).status, 'done');
assert.strictEqual(r.data.classroom[0].title, 'Speaking 24.11');
assert(!('token' in r.data.settings), 'token never sent back');

r = post('saveTask', { title: 'IELTS homework', category: 'IELTS', due: at(2, 21).toISOString(), estMinutes: 90, priority: 1, status: 'todo' });
assert(r.ok, r.error); assert.strictEqual(r.data.tasks.filter(t => !/^cr-/.test(t.id)).length, 1);
const mine = () => r.data.tasks.filter(t => !/^cr-/.test(t.id));
const id = mine()[0].id;
r = post('saveTask', Object.assign({}, mine()[0], { title: 'IELTS homework v2' }));
assert.strictEqual(mine().length, 1, 'upsert, not duplicate');
assert.strictEqual(mine()[0].title, 'IELTS homework v2');
post('saveTask', { title: 'No category task', due: at(3, 12).toISOString(), estMinutes: 30, priority: 2, status: 'todo' });

r = post('previewPlan');
assert(r.ok, r.error); assert(r.data.blocks.length >= 2, 'blocks planned');
assert.strictEqual(ielts._events.filter(e => e.tags && e.tags.plannerBlock).length, 0, 'preview writes nothing');

r = post('applyPlan');
assert(r.ok, r.error);
const placed = ielts._events.filter(e => e.tags && e.tags.plannerBlock === '1');
assert(placed.length >= 1, 'block written into the IELTS calendar');
assert.strictEqual(created.length, 1, 'fallback Study Plan calendar created for uncategorised task');
const before = ielts._events.length;
r = post('applyPlan');
assert.strictEqual(ielts._events.length, before, 're-plan replaces, never duplicates');
assert(ielts._events.some(e => e.title === 'IELTS class'), 'fixed events untouched');

r = post('saveSchool', { name: 'Test U', status: 'in progress', checklist: [{ label: 'PS', done: true }, { label: 'Refs', done: false }] });
assert(r.ok, r.error); assert.strictEqual(r.data.schools[0].checklist.length, 2);

r = post('deleteTask', { id });
assert.strictEqual(mine().length, 1);
r = post('clearPlan');
assert.strictEqual(ielts._events.filter(e => e.tags && e.tags.plannerBlock).length, 0, 'clear removes our blocks');
assert(ielts._events.some(e => e.title === 'IELTS class'));
r = post('saveSettings', { autoPlan: 'true', token: 'hacked' });
assert.strictEqual(vm.runInContext('readSettings_().token', ctx), token, 'token cannot be changed via API');
r = post('createEvent', { title: 'Study group', calendar: 'IELTS', start: at(3, 19).toISOString(), end: at(3, 20).toISOString(), remind: 15 });
assert(r.ok, r.error); assert(ielts._events.some(e => e.title === 'Study group'), 'event created in chosen calendar');
r = post('createEvent', { title: 'Weekly thing', calendar: 'Nope', start: at(4, 19).toISOString(), end: at(4, 20).toISOString(), repeat: 'weekly', until: at(30, 23).toISOString() });
assert(r.ok, r.error); assert(school._events.some(e => e.title === 'Weekly thing' && e.series), 'unknown calendar falls back to default, weekly series');
assert.strictEqual(post('createEvent', { title: '' }).ok, false, 'missing fields rejected');
assert(r.data.sheetUrl, 'sheet url in state');
assert(sheets.About && sheets.About.rows.length > 10, 'About tab written');
// Sheets turns "08:00" into a Date and "false" into a boolean: settings must still read back as text
const st = sheets.Settings.rows; const di = st.findIndex(r => r[0] === 'dayStart'); st[di][1] = new Date(1899, 11, 30, 8, 0);
const ai = st.findIndex(r => r[0] === 'autoPlan'); st[ai][1] = false;
ctx.Utilities.formatDate = (d, tz, f) => f === 'HH:mm' ? String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0') : d.toISOString();
const rs = vm.runInContext('readSettings_()', ctx);
assert.strictEqual(rs.dayStart, '08:00'); assert.strictEqual(rs.autoPlan, 'false');
r = post('saveTask', { title: 'Plan me', category: 'IELTS', due: at(3, 21).toISOString(), estMinutes: 60, priority: 1, status: 'todo' });
assert(post('previewPlan').data.blocks.length > 0, 'plans with Date-typed settings');
console.log('Apps Script mock tests passed');
