/*
 * Scheduler — shared by the web app (demo / preview) and Apps Script (real planning).
 * Pure functions: no DOM, no Google APIs. Times are Date objects or ISO strings.
 *
 * Rule of thumb:
 *   - Fixed events (school, IELTS class, tennis...) are never moved. They are "busy".
 *   - Tasks get placed into free time, earliest deadline first, higher priority wins ties.
 *   - Overdue tasks go first. Anything that cannot fit before its deadline is reported.
 */
var Scheduler = (function () {
  var MIN = 60 * 1000;

  function toDate(v) { return v instanceof Date ? new Date(v.getTime()) : new Date(v); }
  function hm(str) { var p = String(str).split(':'); return (+p[0]) * 60 + (+(p[1] || 0)); }
  function atMinutes(day, minutes) {
    var d = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 0, 0, 0, 0);
    return new Date(d.getTime() + minutes * MIN);
  }
  function roundUp(date, step) {
    var ms = step * MIN;
    return new Date(Math.ceil(date.getTime() / ms) * ms);
  }

  var DEFAULTS = {
    horizonDays: 7,
    dayStart: '08:00',        // earliest a study block may start
    dayEnd: '23:00',          // latest a study block may end
    weekendStart: '08:30',
    weekendEnd: '22:30',
    minBlock: 30,             // minutes
    maxBlock: 90,             // minutes
    maxPerDay: 300,           // planned study minutes per day, on top of fixed events
    breakMinutes: 15,         // gap kept after every fixed event and every block
    urgentHours: 72           // due within this many hours = urgent
  };

  function withDefaults(s) {
    var out = {};
    for (var k in DEFAULTS) out[k] = DEFAULTS[k];
    for (var j in (s || {})) if (s[j] !== undefined && s[j] !== '' && s[j] !== null) out[j] = s[j];
    out.minBlock = +out.minBlock; out.maxBlock = +out.maxBlock;
    out.breakMinutes = +out.breakMinutes; out.horizonDays = +out.horizonDays;
    out.urgentHours = +out.urgentHours; out.maxPerDay = +out.maxPerDay;
    return out;
  }

  function remainingMinutes(t) {
    var est = +t.estMinutes || 60;
    var done = +t.doneMinutes || 0;
    return Math.max(0, est - done);
  }

  function isOpen(t) { return t.status !== 'done' && remainingMinutes(t) > 0; }

  /** Pressure = how much of the time left this task needs. >1 means it cannot fit anymore. */
  function pressure(t, now) {
    now = toDate(now || new Date());
    if (!t.due) return 0;
    var hoursLeft = (toDate(t.due) - now) / 36e5;
    var need = remainingMinutes(t) / 60;
    if (hoursLeft <= 0) return 99 + (-hoursLeft) / 1000; // overdue
    return need / hoursLeft;
  }

  /**
   * Slack = hours you can still wait before you must start, assuming only about a third
   * of the remaining clock time is actually free to work. Less slack = do it sooner.
   */
  function slackHours(t, now) {
    if (!t.due) return Infinity;
    var hoursLeft = (toDate(t.due) - now) / 36e5;
    return hoursLeft - 3 * remainingMinutes(t) / 60;
  }

  /** Order used for "what should I do now". */
  function rank(tasks, now) {
    now = toDate(now || new Date());
    return tasks.filter(isOpen).slice().sort(function (a, b) {
      var ao = a.due && toDate(a.due) < now, bo = b.due && toDate(b.due) < now;
      if (ao !== bo) return ao ? -1 : 1;
      if (ao && bo) return toDate(a.due) - toDate(b.due);
      var as = slackHours(a, now), bs = slackHours(b, now);
      var pa = +a.priority || 2, pb = +b.priority || 2;
      // close calls (within 12h of slack) go to the more important task
      if (Math.abs(as - bs) < 12 && pa !== pb) return pa - pb;
      if (as !== bs) return as - bs;
      return pa - pb;
    });
  }

  function urgency(t, now, settings) {
    settings = withDefaults(settings);
    now = toDate(now || new Date());
    if (!t.due) return 'later';
    var due = toDate(t.due);
    if (due < now) return 'overdue';
    // urgent = due before the end of the 3rd day from today (calendar days, matches "3 ngày nữa")
    var days = Math.max(1, Math.round(settings.urgentHours / 24));
    var urgentEnd = new Date(now.getFullYear(), now.getMonth(), now.getDate() + days + 1);
    if (due < urgentEnd) return 'urgent';
    if ((due - now) / 36e5 <= 24 * 14) return 'soon';
    return 'later';
  }

  /** Free intervals between now and the horizon, after removing busy events (+break). */
  function freeIntervals(busy, now, settings) {
    settings = withDefaults(settings);
    now = roundUp(toDate(now), 15);
    var out = [];
    var brk = settings.breakMinutes * MIN;
    var blocks = (busy || []).map(function (b) {
      return { s: toDate(b.start).getTime() - (b.noBuffer ? 0 : brk), e: toDate(b.end).getTime() + (b.noBuffer ? 0 : brk) };
    }).sort(function (a, b) { return a.s - b.s; });

    for (var i = 0; i < settings.horizonDays; i++) {
      var day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i);
      var weekend = day.getDay() === 0 || day.getDay() === 6;
      var ws = atMinutes(day, hm(weekend ? settings.weekendStart : settings.dayStart)).getTime();
      var we = atMinutes(day, hm(weekend ? settings.weekendEnd : settings.dayEnd)).getTime();
      var cursor = Math.max(ws, now.getTime());
      if (cursor >= we) continue;
      for (var j = 0; j < blocks.length; j++) {
        var b = blocks[j];
        if (b.e <= cursor || b.s >= we) continue;
        if (b.s > cursor) out.push({ start: new Date(cursor), end: new Date(Math.min(b.s, we)) });
        cursor = Math.max(cursor, b.e);
        if (cursor >= we) break;
      }
      if (cursor < we) out.push({ start: new Date(cursor), end: new Date(we) });
    }
    return out.filter(function (f) { return f.end - f.start >= 15 * MIN; });
  }

  /**
   * plan({tasks, busy, now, settings}) -> {blocks, unplaced, free}
   * blocks: [{taskId, title, category, start, end}]
   * unplaced: [{taskId, title, missingMinutes, due}]
   */
  function plan(opts) {
    var settings = withDefaults(opts.settings);
    var now = toDate(opts.now || new Date());
    var free = freeIntervals(opts.busy, now, settings);
    var horizonEnd = free.length ? free[free.length - 1].end : now;

    var order = opts.tasks.filter(isOpen).slice().sort(function (a, b) {
      var ad = a.due ? toDate(a.due).getTime() : Infinity;
      var bd = b.due ? toDate(b.due).getTime() : Infinity;
      if (ad !== bd) return ad - bd;
      return (+a.priority || 2) - (+b.priority || 2);
    });

    var blocks = [], unplaced = [], targets = {};
    var brk = settings.breakMinutes * MIN;
    var usedPerDay = {};
    function dayKey(dt) { return dt.getFullYear() + '-' + dt.getMonth() + '-' + dt.getDate(); }

    order.forEach(function (t) {
      var left = Math.ceil(remainingMinutes(t) / 5) * 5;
      var due = t.due ? toDate(t.due) : null;
      var overdue = due && due <= now;
      // overdue tasks: just get done ASAP inside the horizon
      var limit = (!due || overdue) ? horizonEnd : due;
      var partial = false;
      // a deadline far beyond this week only gets its fair share of this week
      if (due && due > horizonEnd) {
        var share = left * settings.horizonDays / Math.max(settings.horizonDays, (due - now) / 864e5);
        left = Math.min(left, Math.max(settings.minBlock, Math.ceil(share / 15) * 15));
        partial = true;
      }
      targets[t.id] = left;

      // pass 0: a task that fits in one block waits for a gap big enough to hold all of it;
      // pass 1: whatever is still left may be split across smaller gaps
      for (var pass = 0; pass < 2 && left > 0; pass++)
      for (var i = 0; i < free.length && left > 0; i++) {
        var f = free[i];
        if (f.start >= limit) break;
        if (pass === 0 && left <= settings.maxBlock) {
          var gap = (Math.min(f.end.getTime(), limit.getTime()) - f.start.getTime()) / MIN;
          if (Math.min(gap, settings.maxPerDay - (usedPerDay[dayKey(f.start)] || 0)) < left) continue;
        }
        var key = dayKey(f.start);
        var dayRoom = settings.maxPerDay - (usedPerDay[key] || 0);
        var end = Math.min(f.end.getTime(), limit.getTime());
        var room = Math.min((end - f.start.getTime()) / MIN, dayRoom);
        var minNeeded = Math.min(settings.minBlock, left);
        if (room < minNeeded) continue;
        var len = Math.min(left, settings.maxBlock, room);
        var tail = left - len;
        if (tail > 0 && tail < settings.minBlock) {
          if (room >= left && left <= settings.maxBlock + settings.minBlock) len = Math.min(left, room); // finish it in one go
          else if (len - (settings.minBlock - tail) >= settings.minBlock) len -= (settings.minBlock - tail); // leave a usable tail
        }
        len = Math.floor(len / 5) * 5;
        if (len < minNeeded) continue;
        var s = new Date(f.start.getTime());
        var e = new Date(s.getTime() + len * MIN);
        blocks.push({ taskId: t.id, title: t.title, category: t.category || '', start: s, end: e });
        usedPerDay[key] = (usedPerDay[key] || 0) + len;
        left -= len;
        // shrink this interval; keep a break after the block
        f.start = new Date(e.getTime() + brk);
        if (f.end - f.start < 15 * MIN) { free.splice(i, 1); i--; }
        else i--; // try same interval again for the same task if still needed
      }
      if (left > 0 && !partial) unplaced.push({ taskId: t.id, title: t.title, missingMinutes: left, due: t.due || null });
    });

    blocks.sort(function (a, b) { return a.start - b.start; });
    return { blocks: blocks, unplaced: unplaced, free: free, targets: targets };
  }

  return {
    DEFAULTS: DEFAULTS,
    withDefaults: withDefaults,
    remainingMinutes: remainingMinutes,
    pressure: pressure,
    rank: rank,
    urgency: urgency,
    freeIntervals: freeIntervals,
    plan: plan
  };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = Scheduler;
