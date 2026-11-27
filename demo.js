/*
 * Demo backend: same actions as the Apps Script API, stored in this browser only.
 * Used until you connect your Google Sheet in Settings. Sample data is generic.
 */
var Demo = (function () {
  var KEY = 'planner.demo.v2';
  var CATS = [
    { name: 'School', color: '#D7DBEF' }, { name: 'IELTS', color: '#B2E1F7' },
    { name: 'Apps', color: '#DDBDE6' }, { name: 'Chinese', color: '#FBECBE' },
    { name: 'Exercise', color: '#B6D9C7' }, { name: 'Fun & Events', color: '#FCCBBD' },
    { name: 'CS', color: '#D0D0D1' }
  ];
  var colorOf = {}; CATS.forEach(function (c) { colorOf[c.name] = c.color; });

  function iso(d) { return new Date(d).toISOString(); }
  function day(offset, h, m) { var n = new Date(); return new Date(n.getFullYear(), n.getMonth(), n.getDate() + offset, h, m || 0); }
  function uid() { return Math.random().toString(36).slice(2, 10); }

  /** A sample school week, repeated over three weeks around today. */
  function weekEvents() {
    var out = [];
    var now = new Date();
    var monday = -((now.getDay() + 6) % 7);
    for (var w = -7; w <= 14; w += 7) {
      for (var i = 0; i < 5; i++) out.push(ev('Ở trường', 'School', monday + w + i, 7, 0, 12, 0));
      [2, 4].forEach(function (i) { out.push(ev('Ở trường (chiều)', 'School', monday + w + i, 13, 0, 16, 0)); });
      [0, 1, 3].forEach(function (i) { out.push(ev('Lớp IELTS', 'IELTS', monday + w + i, 13, 0, 16, 0)); });
      out.push(ev('Lớp IELTS', 'IELTS', monday + w + 5, 8, 0, 10, 30));
      out.push(ev('Tennis', 'Exercise', monday + w, 16, 0, 18, 0));
      out.push(ev('Tiếng Trung', 'Chinese', monday + w + 2, 19, 30, 21, 30));
      out.push(ev('Tiếng Trung', 'Chinese', monday + w + 5, 14, 0, 16, 0));
      out.push(ev('Văn phòng tư vấn', 'Apps', monday + w + 6, 13, 0, 17, 0));
      out.push(ev('Học code', 'CS', monday + w + 6, 17, 30, 19, 30));
    }
    out.push(ev('Đi chơi với bạn', 'Fun & Events', 1, 10, 0, 12, 0));
    return out;
  }
  function ev(title, cal, d, h1, m1, h2, m2) {
    return { title: title, calendar: cal, color: colorOf[cal], start: iso(day(d, h1, m1)), end: iso(day(d, h2, m2)), allDay: false, planned: false, location: '' };
  }

  function seed() {
    return {
      settings: Scheduler.withDefaults({ autoPlan: 'false' }),
      tasks: [
        { id: uid(), title: 'Writing task 1 practice', category: 'IELTS', due: iso(day(-1, 23, 59)), estMinutes: 50, doneMinutes: 0, priority: 1, status: 'todo', notes: '', link: '' },
        { id: uid(), title: 'Speaking: ghi âm 2 câu trả lời', category: 'IELTS', due: iso(day(-1, 23, 59)), estMinutes: 30, doneMinutes: 0, priority: 1, status: 'todo', notes: '', link: '' },
        { id: uid(), title: 'Đọc lại và nộp application', category: 'Apps', due: iso(day(3, 14, 59)), estMinutes: 150, doneMinutes: 0, priority: 1, status: 'todo', notes: 'Kiểm tra điểm thi, hoạt động, ngành trước khi submit.', link: '' },
        { id: uid(), title: 'Vật lí: phần của mình trong slide nhóm', category: 'School', due: iso(day(4, 7, 0)), estMinutes: 120, doneMinutes: 30, priority: 2, status: 'todo', notes: '', link: '' },
        { id: uid(), title: 'Nhắc thầy gửi thư giới thiệu', category: 'Apps', due: iso(day(5, 12, 0)), estMinutes: 15, doneMinutes: 0, priority: 1, status: 'todo', notes: '', link: '' },
        { id: uid(), title: 'Bài tập tiếng Trung tuần này', category: 'Chinese', due: iso(day(5, 19, 30)), estMinutes: 60, doneMinutes: 0, priority: 2, status: 'todo', notes: '', link: '' },
        { id: uid(), title: 'Viết luận phụ cho trường RD', category: 'Apps', due: iso(day(34, 23, 59)), estMinutes: 360, doneMinutes: 60, priority: 2, status: 'todo', notes: '', link: '' }
      ],
      schools: [
        { id: uid(), name: 'University of Toronto', system: 'Common App', round: 'RD', deadline: iso(day(34, 23, 59)), status: 'in progress', portal: '', checklist: [{ label: 'Personal statement', done: true }, { label: 'Supplement essay', done: false }, { label: 'Thư giới thiệu', done: true }, { label: 'Điểm SAT', done: true }, { label: 'Bảng điểm', done: false }], notes: '' },
        { id: uid(), name: 'National University of Singapore', system: 'Nộp trực tiếp', round: 'Rolling', deadline: iso(day(5, 12, 0)), status: 'submitted', portal: '', checklist: [{ label: 'Personal statement', done: true }, { label: 'Referee', done: false }, { label: 'Bảng điểm', done: true }], notes: '' },
        { id: uid(), name: 'University of Melbourne', system: 'UCAS', round: 'Equal consideration', deadline: iso(day(47, 18, 0)), status: 'not started', portal: '', checklist: [{ label: 'Personal statement', done: false }, { label: 'Reference', done: false }], notes: '' }
      ],
      lastPlan: null
    };
  }

  function load() {
    try { var s = JSON.parse(localStorage.getItem(KEY)); if (s && s.tasks) return s; } catch (e) {}
    var fresh = seed(); save(fresh); return fresh;
  }
  function save(s) { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) {} }

  function stats(events) {
    var now = new Date();
    var monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7));
    var next = new Date(monday.getTime() + 7 * 864e5), prev = new Date(monday.getTime() - 7 * 864e5);
    var a = {}, b = {};
    events.forEach(function (e) {
      if (e.allDay) return;
      var s = new Date(e.start), m = (new Date(e.end) - s) / 60000;
      if (s >= monday && s < next) a[e.calendar] = (a[e.calendar] || 0) + m;
      else if (s >= prev && s < monday) b[e.calendar] = (b[e.calendar] || 0) + m;
    });
    return { thisWeek: a, lastWeek: b };
  }

  function planned(s) {
    if (!s.applied || !s.lastPlan) return [];
    return s.lastPlan.blocks.filter(function (b) { return new Date(b.end) > new Date(); }).map(function (b) {
      return { title: b.title, calendar: b.category || 'Apps', color: colorOf[b.category] || '#D0D0D1', start: b.start, end: b.end, allDay: false, planned: true, location: '' };
    });
  }

  function state() {
    var s = load();
    var events = weekEvents().concat(planned(s), s.extraEvents || []).sort(function (a, b) { return a.start < b.start ? -1 : 1; });
    return {
      now: iso(new Date()), demo: true, settings: s.settings, categories: CATS,
      tasks: s.tasks, schools: s.schools, events: events,
      classroom: [{ title: 'Writing task 1 practice', course: 'Lớp IELTS', due: iso(day(-1, 23, 59)), link: '' }],
      stats: stats(events), lastPlan: s.lastPlan
    };
  }

  function makePlan(s) {
    var busy = weekEvents().concat(s.extraEvents || []).map(function (e) { return { start: e.start, end: e.end }; });
    var p = Scheduler.plan({ tasks: s.tasks, busy: busy, now: new Date(), settings: s.settings });
    return {
      createdAt: iso(new Date()),
      blocks: p.blocks.map(function (b) { return { taskId: b.taskId, title: b.title, category: b.category, start: iso(b.start), end: iso(b.end) }; }),
      unplaced: p.unplaced
    };
  }

  function upsert(list, obj) {
    if (!obj.id) obj.id = uid();
    var i = list.findIndex(function (x) { return x.id === obj.id; });
    if (i > -1) list[i] = obj; else list.push(obj);
  }

  function call(action, p) {
    var s = load();
    p = p || {};
    switch (action) {
      case 'ping': return { pong: true };
      case 'state': break;
      case 'saveTask': upsert(s.tasks, p); if (String(s.settings.autoPlan) === 'true') { s.lastPlan = makePlan(s); s.applied = true; } break;
      case 'deleteTask': s.tasks = s.tasks.filter(function (t) { return t.id !== p.id; }); break;
      case 'saveSchool': upsert(s.schools, p); break;
      case 'deleteSchool': s.schools = s.schools.filter(function (t) { return t.id !== p.id; }); break;
      case 'saveSettings': for (var k in p) s.settings[k] = p[k]; break;
      case 'createEvent':
        s.extraEvents = s.extraEvents || [];
        s.extraEvents.push({ title: p.title, calendar: p.calendar || 'Fun & Events', color: colorOf[p.calendar] || '#FCCBBD', start: p.start, end: p.end, allDay: false, planned: false, location: p.location || '' });
        break;
      case 'previewPlan': var pv = makePlan(s); s.lastPlan = pv; s.applied = false; save(s); return pv;
      case 'applyPlan': s.lastPlan = makePlan(s); s.applied = true; break;
      case 'clearPlan': s.lastPlan = null; s.applied = false; break;
      default: throw new Error('Unknown action ' + action);
    }
    save(s);
    return state();
  }

  function reset() { localStorage.removeItem(KEY); }

  return { call: call, reset: reset };
})();
