/**
 * Planner — Google Apps Script backend.
 * Lives inside your own Google Sheet (Extensions → Apps Script). Your data never leaves your Google account.
 *
 * Sheets it uses:  Tasks · Schools · Settings
 * Calendar:        reads every calendar you own; writes study blocks only when you press
 *                  "Put on Calendar" in the app (or when you turn on auto-plan).
 *                  Every block it writes is tagged, so it only ever moves or deletes its own blocks.
 */

var TAG = 'plannerBlock';
var TASK_COLS = ['id', 'title', 'category', 'due', 'estMinutes', 'doneMinutes', 'priority', 'status', 'notes', 'link', 'school', 'createdAt', 'updatedAt'];
var SCHOOL_COLS = ['id', 'name', 'system', 'round', 'deadline', 'status', 'portal', 'checklist', 'notes', 'updatedAt', 'image'];
var SKIP_CALENDARS = /holiday|ngày lễ|birthdays|sinh nhật|contacts/i;

/* ---------- one-time setup ---------- */

function setup() {
  var ss = SpreadsheetApp.getActive();
  ensureSheet_(ss, 'Tasks', TASK_COLS);
  ensureSheet_(ss, 'Schools', SCHOOL_COLS);
  ensureSheet_(ss, 'Settings', ['key', 'value']);
  writeAbout_(ss);
  var s = readSettings_();
  if (!s.token) writeSetting_('token', Utilities.getUuid().replace(/-/g, '').slice(0, 16));
  var defaults = {
    dayStart: '08:00', dayEnd: '23:00', weekendStart: '08:30', weekendEnd: '22:30',
    minBlock: 30, maxBlock: 90, maxPerDay: 300, breakMinutes: 15, horizonDays: 7, urgentHours: 72,
    autoPlan: 'false', fallbackCalendar: 'Study Plan', reminderMinutes: 10
  };
  for (var k in defaults) if (s[k] === undefined) writeSetting_(k, defaults[k]);
  SpreadsheetApp.flush();
  Logger.log('Token: ' + readSettings_().token + '  (also visible in the Settings sheet)');
  return readSettings_().token;
}

function onOpen() {
  SpreadsheetApp.getUi().createMenu('Planner')
    .addItem('Plan now and put on Calendar', 'menuApply_')
    .addItem('Remove planned blocks', 'menuClear_')
    .addToUi();
}
function menuApply_() { var r = applyPlan_(); SpreadsheetApp.getActive().toast(r.blocks.length + ' blocks placed, ' + r.unplaced.length + ' tasks do not fit'); }
function menuClear_() { var n = clearPlannerBlocks_(new Date()); SpreadsheetApp.getActive().toast(n + ' blocks removed'); }

/* ---------- web API ---------- */

function doGet() {
  return ContentService.createTextOutput('Planner API is running. Open the planner app to use it.');
}

function doPost(e) {
  var out;
  try {
    var req = JSON.parse(e.postData.contents || '{}');
    var settings = readSettings_();
    if (!settings.token || req.token !== String(settings.token)) throw new Error('Wrong access code. Copy it again from the Settings sheet.');
    out = { ok: true, data: route_(req.action, req.payload || {}) };
  } catch (err) {
    out = { ok: false, error: String(err && err.message || err) };
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

function route_(action, p) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    switch (action) {
      case 'ping': return { pong: true };
      case 'state': syncClassroom_(); ensureHourly_(); return state_();
      case 'syncClassroom': return { added: syncClassroom_() };
      case 'saveTask': upsert_('Tasks', TASK_COLS, p); return afterChange_();
      case 'deleteTask': remove_('Tasks', p.id); return afterChange_();
      case 'saveSchool': upsert_('Schools', SCHOOL_COLS, p); return state_();
      case 'deleteSchool': remove_('Schools', p.id); return state_();
      case 'saveSettings':
        for (var k in p) if (k !== 'token') writeSetting_(k, p[k]);
        syncTrigger_();
        return state_();
      case 'createEvent': createEvent_(p); return state_();
      case 'previewPlan': return serializePlan_(computePlan_());
      case 'applyPlan': applyPlan_(); return state_();
      case 'clearPlan': clearPlannerBlocks_(new Date()); writeSetting_('lastPlan', ''); return state_();
      default: throw new Error('Unknown action: ' + action);
    }
  } finally {
    lock.releaseLock();
  }
}

function afterChange_() {
  if (isOn_(readSettings_().autoPlan)) applyPlan_();
  return state_();
}

/* ---------- state ---------- */

function state_() {
  var now = new Date();
  var settings = readSettings_();
  delete settings.token;
  var cals = readableCalendars_();
  var from = startOfDay_(addDays_(now, -1));
  var to = addDays_(startOfDay_(now), 15);
  var events = [], classroom = [];

  cals.forEach(function (c) {
    var isClassroom = /classroom/.test(c.getId());
    c.getEvents(from, to).forEach(function (ev) {
      var allDay = ev.isAllDayEvent();
      var title = ev.getTitle();
      if (isClassroom) {
        if (allDay && ev.getAllDayStartDate() >= startOfDay_(addDays_(now, -14))) {
          classroom.push({ title: title.replace(/^Assignment:\s*/i, ''), course: c.getName(), due: iso_(endOfDay_(ev.getAllDayStartDate())), link: (ev.getDescription() || '').match(/https?:\/\/\S+/) ? ev.getDescription().match(/https?:\/\/\S+/)[0] : '' });
        }
        return;
      }
      events.push({
        title: title,
        calendar: calName_(c),
        color: c.getColor(),
        start: iso_(allDay ? ev.getAllDayStartDate() : ev.getStartTime()),
        end: iso_(allDay ? ev.getAllDayEndDate() : ev.getEndTime()),
        allDay: allDay,
        planned: ev.getTag(TAG) === '1',
        location: ev.getLocation() || ''
      });
    });
  });
  events.sort(function (a, b) { return a.start < b.start ? -1 : 1; });

  return {
    now: iso_(now),
    sheetUrl: SpreadsheetApp.getActive().getUrl(),
    settings: settings,
    categories: cals.filter(function (c) { return !/classroom/.test(c.getId()); })
      .map(function (c) { return { name: calName_(c), color: c.getColor() }; }),
    tasks: readRows_('Tasks', TASK_COLS),
    schools: readRows_('Schools', SCHOOL_COLS).map(function (s) {
      try { s.checklist = s.checklist ? JSON.parse(s.checklist) : []; } catch (e) { s.checklist = []; }
      return s;
    }),
    events: events,
    classroom: classroom,
    stats: weekStats_(cals, now),
    lastPlan: settings.lastPlan ? safeJson_(settings.lastPlan) : null
  };
}

/** Minutes spent per calendar, this week and last week (Mon–Sun), timed events only. */
function weekStats_(cals, now) {
  var monday = startOfDay_(addDays_(now, -((now.getDay() + 6) % 7)));
  var ranges = { thisWeek: [monday, addDays_(monday, 7)], lastWeek: [addDays_(monday, -7), monday] };
  var out = {};
  Object.keys(ranges).forEach(function (key) {
    var r = ranges[key], m = {};
    cals.forEach(function (c) {
      if (/classroom/.test(c.getId())) return;
      var total = 0;
      c.getEvents(r[0], r[1]).forEach(function (ev) {
        if (ev.isAllDayEvent()) return;
        total += (ev.getEndTime() - ev.getStartTime()) / 60000;
      });
      if (total > 0) m[calName_(c)] = Math.round(total);
    });
    out[key] = m;
  });
  return out;
}

/* ---------- Google Classroom (IELTS) → tasks + IELTS calendar ---------- */

var CLASSROOM_MATCH = /ielts/i;   // which Classroom courses to copy

/**
 * Every assignment from an IELTS Classroom course becomes:
 *   - a task in the Tasks sheet (once, never overwritten, so your ticks stay), and
 *   - an all-day "Hạn: …" event in your IELTS calendar, tagged so it is never duplicated.
 * Returns how many new tasks were added.
 */
function syncClassroom_() {
  var now = new Date(), added = 0;
  var cals = readableCalendars_();
  var target = null;
  cals.forEach(function (c) { if (!target && calName_(c) === 'IELTS') target = c; });
  var tasks = readRows_('Tasks', TASK_COLS);
  var seen = {};
  tasks.forEach(function (t) { if (t.link) seen[String(t.link)] = 1; seen[String(t.id)] = 1; });
  var tagged = {};
  if (target) target.getEvents(addDays_(now, -30), addDays_(now, 120)).forEach(function (ev) { var k = ev.getTag('classroomId'); if (k) tagged[k] = 1; });

  cals.forEach(function (c) {
    if (!/classroom/.test(c.getId()) || !CLASSROOM_MATCH.test(c.getName())) return;
    c.getEvents(addDays_(now, -14), addDays_(now, 120)).forEach(function (ev) {
      if (!ev.isAllDayEvent()) return;
      var title = ev.getTitle().replace(/^Assignment:\s*/i, '').trim();
      var key = 'cr-' + ev.getId().split('@')[0].slice(0, 12);
      var m = (ev.getDescription() || '').match(/https?:\/\/\S+/);
      var link = m ? m[0] : '';
      var day = ev.getAllDayStartDate();
      var due = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 23, 59);
      if (!seen[key] && !(link && seen[link])) {
        upsert_('Tasks', TASK_COLS, { id: key, title: 'IELTS: ' + title, category: 'IELTS', due: iso_(due), estMinutes: 45, doneMinutes: 0, priority: 1, status: 'todo', notes: 'Tự thêm từ ' + c.getName(), link: link, school: '' });
        seen[key] = 1; added++;
      }
      if (target && !tagged[key] && due >= startOfDay_(now)) {
        var e2 = target.createAllDayEvent('Hạn: ' + title, day, { description: (link ? link + '\n' : '') + 'Tự thêm từ Google Classroom (' + c.getName() + ')' });
        e2.setTag('classroomId', key);
        e2.removeAllReminders();
        e2.addPopupReminder(15 * 60); // 9:00 sáng hôm trước ngày hạn
        tagged[key] = 1;
      }
    });
  });
  return added;
}

/** Hourly background sync, so new Classroom work shows up even when the app is closed. */
function hourlySync() { syncClassroom_(); }
function ensureHourly_() {
  var has = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'hourlySync'; });
  if (!has) ScriptApp.newTrigger('hourlySync').timeBased().everyHours(1).create();
}

/* ---------- events you add from the app ---------- */

function createEvent_(p) {
  if (!p.title || !p.start || !p.end) throw new Error('Thiếu tên hoặc giờ của sự kiện.');
  var cal = null;
  readableCalendars_().forEach(function (c) { if (!cal && calName_(c) === p.calendar) cal = c; });
  cal = cal || CalendarApp.getDefaultCalendar();
  var start = new Date(p.start), end = new Date(p.end), opts = { location: p.location || '' };
  var ev;
  if (p.repeat === 'weekly') {
    var rule = CalendarApp.newRecurrence().addWeeklyRule();
    if (p.until) rule = rule.until(new Date(p.until));
    ev = cal.createEventSeries(p.title, start, end, rule, opts);
  } else {
    ev = cal.createEvent(p.title, start, end, opts);
  }
  if (+p.remind > 0) { ev.removeAllReminders(); ev.addPopupReminder(+p.remind); }
  return true;
}

/* ---------- planning ---------- */

function computePlan_() {
  var now = new Date();
  var s = readSettings_();
  var horizon = addDays_(now, (+s.horizonDays || 7) + 1);
  var busy = [];
  readableCalendars_().forEach(function (c) {
    if (/classroom/.test(c.getId())) return;
    c.getEvents(now, horizon).forEach(function (ev) {
      if (ev.isAllDayEvent()) return;
      if (ev.getTag(TAG) === '1') return; // our own blocks get rebuilt
      busy.push({ start: ev.getStartTime(), end: ev.getEndTime() });
    });
  });
  var tasks = readRows_('Tasks', TASK_COLS);
  return Scheduler.plan({ tasks: tasks, busy: busy, now: now, settings: s });
}

function applyPlan_() {
  var now = new Date();
  var s = readSettings_();
  clearPlannerBlocks_(now);
  var plan = computePlan_();
  var byName = {};
  readableCalendars_().forEach(function (c) { byName[calName_(c)] = c; });
  var fallback = byName[s.fallbackCalendar || 'Study Plan'] || CalendarApp.createCalendar(s.fallbackCalendar || 'Study Plan', { timeZone: Session.getScriptTimeZone() });
  var reminder = +s.reminderMinutes || 10;

  plan.blocks.forEach(function (b) {
    var cal = byName[b.category] || fallback;
    var ev = cal.createEvent(b.title, b.start, b.end, { description: 'Planned by your planner app. Edit the task in the app, not here — this block moves when you re-plan.' });
    ev.setTag(TAG, '1');
    ev.setTag('taskId', String(b.taskId));
    ev.removeAllReminders();
    ev.addPopupReminder(reminder);
  });
  writeSetting_('lastPlan', JSON.stringify(serializePlan_(plan)));
  return plan;
}

function clearPlannerBlocks_(from) {
  var n = 0;
  var to = addDays_(from, 60);
  readableCalendars_().forEach(function (c) {
    if (/classroom/.test(c.getId())) return;
    c.getEvents(from, to).forEach(function (ev) {
      if (ev.getTag(TAG) === '1' && ev.getStartTime() >= from) { ev.deleteEvent(); n++; }
    });
  });
  return n;
}

function serializePlan_(plan) {
  return {
    createdAt: iso_(new Date()),
    blocks: plan.blocks.map(function (b) { return { taskId: b.taskId, title: b.title, category: b.category, start: iso_(b.start), end: iso_(b.end) }; }),
    unplaced: plan.unplaced
  };
}

/** Daily auto-plan at 06:00 when autoPlan is on. */
function dailyPlan() {
  if (isOn_(readSettings_().autoPlan)) applyPlan_();
}

function syncTrigger_() {
  var on = isOn_(readSettings_().autoPlan);
  var existing = ScriptApp.getProjectTriggers().filter(function (t) { return t.getHandlerFunction() === 'dailyPlan'; });
  if (on && !existing.length) ScriptApp.newTrigger('dailyPlan').timeBased().everyDays(1).atHour(6).create();
  if (!on) existing.forEach(function (t) { ScriptApp.deleteTrigger(t); });
}

/* ---------- calendars ---------- */

/** Display name: the primary calendar is called by your email, show "Cá nhân" instead. */
function calName_(c) {
  try { if (c.isMyPrimaryCalendar()) return 'Cá nhân'; } catch (e) {}
  return c.getName();
}
function isOn_(v) { return /^true$/i.test(String(v)); }

function readableCalendars_() {
  return CalendarApp.getAllCalendars().filter(function (c) {
    return !SKIP_CALENDARS.test(c.getName()) && !/#holiday@|#contacts@/.test(c.getId());
  });
}

/* ---------- sheet helpers ---------- */

/** A tab that explains the columns, so Claude (or you) can edit the sheet safely by hand. */
function writeAbout_(ss) {
  var sh = ss.getSheetByName('About') || ss.insertSheet('About');
  sh.clear();
  var rows = [
    ['Planner data guide', ''],
    ['', ''],
    ['Tab Tasks', 'One row per task. Keep the header row as is.'],
    ['id', 'Required. Short unique text, e.g. t-001.'],
    ['title', 'What to do.'],
    ['category', 'Exact name of one of your Google Calendars (School, IELTS, Apps, Chinese, Exercise, Fun & Events, CS…). Planned blocks go into that calendar.'],
    ['due', 'Deadline as ISO text with timezone, e.g. 2026-12-01T14:59:00+07:00. Empty = no deadline.'],
    ['estMinutes', 'Total minutes the task needs, e.g. 90.'],
    ['doneMinutes', 'Minutes already done.'],
    ['priority', '1 = high, 2 = normal, 3 = low.'],
    ['status', 'todo or done.'],
    ['notes / link / school', 'Free text, a URL, and the id of a row in Schools.'],
    ['', ''],
    ['Tab Schools', 'One row per university.'],
    ['status', 'not started, in progress, submitted or decision.'],
    ['deadline', 'ISO text with timezone, converted to Vietnam time.'],
    ['checklist', 'JSON list, e.g. [{"label":"Personal statement","done":true},{"label":"Reference","done":false}]'],
    ['image', 'Optional photo URL. Empty = the app finds a photo on Wikipedia.'],
    ['', ''],
    ['Rules', 'Never edit the token row in Settings. Never move or delete calendar events that are not tagged by the planner.']
  ];
  sh.getRange(1, 1, rows.length, 2).setValues(rows);
  sh.getRange(1, 1).setFontWeight('bold').setFontSize(14);
  sh.setColumnWidth(1, 170); sh.setColumnWidth(2, 720);
}


function ensureSheet_(ss, name, cols) {
  var sh = ss.getSheetByName(name) || ss.insertSheet(name);
  if (sh.getLastRow() === 0) {
    sh.getRange(1, 1, 1, cols.length).setValues([cols]).setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  sh.getRange(1, 1, sh.getMaxRows(), cols.length).setNumberFormat('@'); // keep dates as text
  return sh;
}

function readRows_(name, cols) {
  var sh = SpreadsheetApp.getActive().getSheetByName(name);
  if (!sh || sh.getLastRow() < 2) return [];
  var values = sh.getRange(2, 1, sh.getLastRow() - 1, cols.length).getValues();
  return values.filter(function (r) { return r[0] !== '' && r[0] !== null; }).map(function (r) {
    var o = {};
    cols.forEach(function (c, i) { o[c] = r[i] instanceof Date ? iso_(r[i]) : r[i]; });
    return o;
  });
}

function upsert_(name, cols, obj) {
  var sh = SpreadsheetApp.getActive().getSheetByName(name);
  if (!obj.id) obj.id = Utilities.getUuid().slice(0, 8);
  obj.updatedAt = iso_(new Date());
  if (cols.indexOf('createdAt') > -1 && !obj.createdAt) obj.createdAt = obj.updatedAt;
  if (obj.checklist && typeof obj.checklist !== 'string') obj.checklist = JSON.stringify(obj.checklist);
  var row = cols.map(function (c) { return obj[c] === undefined || obj[c] === null ? '' : String(obj[c]); });
  var ids = sh.getLastRow() > 1 ? sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues().map(function (r) { return String(r[0]); }) : [];
  var i = ids.indexOf(String(obj.id));
  if (i > -1) sh.getRange(i + 2, 1, 1, cols.length).setValues([row]);
  else sh.appendRow(row);
  return obj;
}

function remove_(name, id) {
  var sh = SpreadsheetApp.getActive().getSheetByName(name);
  if (sh.getLastRow() < 2) return;
  var ids = sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues().map(function (r) { return String(r[0]); });
  var i = ids.indexOf(String(id));
  if (i > -1) sh.deleteRow(i + 2);
}

function readSettings_() {
  var sh = SpreadsheetApp.getActive().getSheetByName('Settings');
  var o = {};
  if (!sh || sh.getLastRow() < 2) return o;
  sh.getRange(2, 1, sh.getLastRow() - 1, 2).getValues().forEach(function (r) {
    if (r[0] === '') return;
    var v = r[1];
    // Sheets turns "08:00" into a time and "false" into a boolean; give them back as text
    if (v && typeof v === 'object' && typeof v.getHours === 'function') v = Utilities.formatDate(v, Session.getScriptTimeZone(), 'HH:mm');
    else if (typeof v === 'boolean') v = v ? 'true' : 'false';
    o[r[0]] = v;
  });
  return o;
}

function writeSetting_(key, value) {
  var sh = SpreadsheetApp.getActive().getSheetByName('Settings');
  var keys = sh.getLastRow() > 1 ? sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues().map(function (r) { return r[0]; }) : [];
  var i = keys.indexOf(key);
  if (i > -1) sh.getRange(i + 2, 2).setNumberFormat('@').setValue(String(value));
  else { sh.appendRow([key, String(value)]); sh.getRange(sh.getLastRow(), 2).setNumberFormat('@'); }
}

/* ---------- date helpers ---------- */

function iso_(d) { return Utilities.formatDate(d, Session.getScriptTimeZone(), "yyyy-MM-dd'T'HH:mm:ssXXX"); }
function addDays_(d, n) { var x = new Date(d.getTime()); x.setDate(x.getDate() + n); return x; }
function startOfDay_(d) { return new Date(d.getFullYear(), d.getMonth(), d.getDate()); }
function endOfDay_(d) { return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59); }
function safeJson_(s) { try { return JSON.parse(s); } catch (e) { return null; } }
