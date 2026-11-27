(function () {
  'use strict';

  /* ---------- connection & data ---------- */
  var CONN_KEY = 'planner.conn', CACHE_KEY = 'planner.cache';
  var conn = readJSON(CONN_KEY);
  var S = readJSON(CACHE_KEY);
  var tab = (location.hash || '#today').slice(1);
  var ui = { schoolFilter: 'all', showDone: false, openSchool: null, busy: false };

  function readJSON(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } }
  function writeJSON(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function isDemo() { return !(conn && conn.url && conn.token); }

  function api(action, payload) {
    if (isDemo()) {
      return new Promise(function (res, rej) { try { res(Demo.call(action, payload)); } catch (e) { rej(e); } });
    }
    return fetch(conn.url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ token: conn.token, action: action, payload: payload || {} }),
      redirect: 'follow'
    }).then(function (r) {
      if (!r.ok) throw new Error('Google trả về lỗi ' + r.status + '. Kiểm tra lại link Web App trong Cài đặt.');
      return r.json();
    }).then(function (j) {
      if (!j.ok) throw new Error(j.error);
      return j.data;
    });
  }

  function setState(next) {
    if (!next || !next.tasks) return;
    S = next;
    writeJSON(CACHE_KEY, S);
    render();
  }

  function run(action, payload, okMsg) {
    ui.busy = true; renderBanner();
    return api(action, payload).then(function (data) {
      ui.busy = false;
      if (data && data.tasks) setState(data); else renderBanner();
      if (okMsg) toast(okMsg);
      return data;
    }).catch(function (err) {
      ui.busy = false;
      renderBanner(err.message || String(err));
      throw err;
    });
  }

  function refresh() { return run('state').catch(function () {}); }

  /* ---------- formatting ---------- */
  var WD = ['Chủ Nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
  var WD_SHORT = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
  function d(v) { return v instanceof Date ? v : new Date(v); }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function hhmm(v) { var x = d(v); return pad(x.getHours()) + ':' + pad(x.getMinutes()); }
  function dateLong(v) { var x = d(v); return WD[x.getDay()] + ', ' + x.getDate() + ' tháng ' + (x.getMonth() + 1); }
  function dateShort(v) { var x = d(v); return WD_SHORT[x.getDay()] + ' ' + x.getDate() + '/' + (x.getMonth() + 1); }
  function sameDay(a, b) { a = d(a); b = d(b); return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate(); }
  function hours(min) {
    min = Math.round(min);
    if (min < 60) return min + ' phút';
    var h = Math.floor(min / 60), m = min % 60;
    return h + ' giờ' + (m ? ' ' + m : '');
  }
  function hoursShort(min) { var h = min / 60; return (h >= 10 ? Math.round(h) : Math.round(h * 10) / 10) + 'h'; }
  /** Returns {n, unit, text, cls} */
  function countdown(due) {
    if (!due) return { n: '–', unit: 'không hạn', text: 'Không có hạn', cls: 'later' };
    var ms = d(due) - new Date();
    var over = ms < 0; ms = Math.abs(ms);
    var mins = ms / 60000, hrs = mins / 60, days = hrs / 24;
    var n, unit;
    if (mins < 60) { n = Math.max(1, Math.round(mins)); unit = 'phút'; }
    else if (hrs < 48) { n = Math.round(hrs); unit = 'giờ'; }
    else {
      // count calendar days so "3 ngày nữa" always means "on the 3rd day from today"
      var a = new Date(), b = d(due);
      var a0 = new Date(a.getFullYear(), a.getMonth(), a.getDate()), b0 = new Date(b.getFullYear(), b.getMonth(), b.getDate());
      n = Math.abs(Math.round((b0 - a0) / 864e5)); unit = 'ngày';
    }
    var cls = Scheduler.urgency({ due: due }, new Date(), S && S.settings);
    return { n: n, unit: over ? unit + ' trễ' : unit + ' nữa', text: over ? 'Trễ ' + n + ' ' + unit : 'Còn ' + n + ' ' + unit, cls: cls };
  }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

  function catColor(name) {
    var c = (S && S.categories || []).find(function (x) { return x.name === name; });
    return c ? c.color : '#D0D0D1';
  }
  function chip(name) { return name ? '<span class="chip" style="--chip:' + esc(catColor(name)) + '">' + esc(name) + '</span>' : ''; }

  var CHECK_SVG = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.4"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>';

  /* ---------- rendering ---------- */
  var TITLES = { today: 'Hôm nay', deadlines: 'Deadline', schools: 'Hồ sơ', week: 'Tuần này' };

  function render() {
    document.getElementById('topDate').textContent = dateLong(new Date());
    document.getElementById('topTitle').textContent = TITLES[tab] || 'Hôm nay';
    document.querySelectorAll('.tab[data-tab]').forEach(function (b) {
      if (b.dataset.tab === tab) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
    renderField();
    renderBanner();
    var view = document.getElementById('view');
    if (!S) { view.innerHTML = '<p class="loading">Đang tải…</p>'; return; }
    view.innerHTML = ({ today: viewToday, deadlines: viewDeadlines, schools: viewSchools, week: viewWeek }[tab] || viewToday)();
  }

  function renderField() {
    var el = document.getElementById('field');
    var cats = (S && S.categories) || [];
    var week = (S && S.stats && S.stats.thisWeek) || {};
    var parts = Object.keys(week).map(function (k) { return { c: catColor(k), v: week[k] }; }).filter(function (p) { return p.v > 0; });
    if (!parts.length) parts = cats.map(function (c) { return { c: c.color, v: 1 }; });
    parts.sort(function (a, b) { return b.v - a.v; });
    el.innerHTML = parts.map(function (p) { return '<span style="flex:' + p.v + ';background:' + p.c + '"></span>'; }).join('');
  }

  function renderBanner(error) {
    var b = document.getElementById('banner');
    if (error) {
      b.hidden = false; b.className = 'banner error';
      b.innerHTML = '<span>' + esc(error) + '</span><button class="btn small ghost" data-action="retry">Thử lại</button>';
      return;
    }
    if (isDemo()) {
      b.hidden = false; b.className = 'banner';
      b.innerHTML = '<span>Đang dùng dữ liệu mẫu. Kết nối Google Sheet để thấy lịch thật.</span><button class="btn small" data-action="open-settings">Kết nối</button>';
      return;
    }
    b.hidden = true;
  }

  function openTasks() { return (S.tasks || []).filter(function (t) { return t.status !== 'done'; }); }
  function nextBlockFor(taskId) {
    var blocks = (S.lastPlan && S.lastPlan.blocks) || [];
    var now = new Date();
    return blocks.find(function (b) { return b.taskId === taskId && d(b.end) > now; });
  }

  /* Today */
  function viewToday() {
    var ranked = Scheduler.rank(S.tasks || [], new Date());
    var now = new Date();
    var top = ranked[0];
    var html = '';

    if (top) {
      var cd = countdown(top.due);
      var blk = nextBlockFor(top.id);
      var left = Scheduler.remainingMinutes(top);
      html += '<article class="panel now">' +
        '<p class="now-kicker">' + (blk ? 'Khung đã xếp: ' + dateShort(blk.start) + ', ' + hhmm(blk.start) + '–' + hhmm(blk.end) : 'Làm việc này trước') + '</p>' +
        '<h2 class="now-title">' + esc(top.title) + '</h2>' +
        '<div class="now-meta">' + chip(top.category) +
          '<span class="due ' + cd.cls + '">' + esc(cd.text) + '</span>' +
          '<span>Còn khoảng ' + hours(left) + '</span></div>' +
        '<div class="now-actions">' +
          '<button class="btn" data-action="done" data-id="' + esc(top.id) + '">Xong</button>' +
          (left > 30 ? '<button class="btn ghost" data-action="progress" data-id="' + esc(top.id) + '">Đã làm 30 phút</button>' : '') +
          '<button class="btn ghost" data-action="edit-task" data-id="' + esc(top.id) + '">Sửa</button>' +
        '</div></article>';
    } else {
      html += '<article class="panel now now-empty"><p class="now-kicker">Không còn việc nào mở</p><h2 class="now-title">Thêm deadline mới bằng nút + bên dưới.</h2></article>';
    }

    var todays = (S.events || []).filter(function (e) { return !e.allDay && sameDay(e.start, now); });
    var allDay = (S.events || []).filter(function (e) { return e.allDay && sameDay(e.start, now); });
    html += '<section class="panel"><div class="panel-head"><h3 class="panel-title">Lịch hôm nay</h3><p class="panel-note">' + todays.length + ' mục</p></div>';
    if (!todays.length && !allDay.length) html += '<p class="empty">Hôm nay không có lịch cố định.</p>';
    else {
      html += '<ul class="agenda">';
      allDay.forEach(function (e) { html += agendaRow(e, 'Cả ngày', ''); });
      todays.forEach(function (e) {
        var st = d(e.end) < now ? 'past' : (d(e.start) <= now ? 'current' : '');
        html += agendaRow(e, hhmm(e.start), st);
      });
      html += '</ul>';
    }
    html += '</section>';

    var rest = ranked.slice(1, 5);
    if (rest.length) {
      html += '<section class="panel"><div class="panel-head"><h3 class="panel-title">Tiếp theo</h3><button class="btn small ghost" data-tab-go="deadlines">Xem tất cả</button></div><ul class="rows">' +
        rest.map(taskRow).join('') + '</ul></section>';
    }

    var missing = classroomMissing();
    if (missing.length) {
      html += '<section class="panel"><div class="panel-head"><h3 class="panel-title">Classroom có ' + missing.length + ' bài chưa có trong danh sách</h3></div>' +
        '<ul class="rows">' + missing.slice(0, 3).map(classroomRow).join('') + '</ul></section>';
    }
    return html;
  }

  function agendaRow(e, time, cls) {
    return '<li class="' + (e.planned ? 'planned ' : '') + cls + '" style="--c:' + esc(e.color || catColor(e.calendar)) + '">' +
      '<span class="t">' + esc(time) + '</span><span class="bar"></span>' +
      '<span class="what"><b>' + esc(e.title) + '</b><small>' + esc(e.calendar) + (e.allDay ? '' : ', đến ' + hhmm(e.end)) + (e.planned ? ', do app xếp' : '') + '</small></span></li>';
  }

  function taskRow(t) {
    var cd = countdown(t.due);
    var done = t.status === 'done';
    var left = Scheduler.remainingMinutes(t);
    return '<li class="row' + (done ? ' done' : '') + '">' +
      '<div class="row-count ' + (cd.cls === 'overdue' && !done ? 'overdue' : '') + '">' + esc(cd.n) + '<small>' + esc(cd.unit) + '</small></div>' +
      '<div class="row-main"><button class="row-open" data-action="edit-task" data-id="' + esc(t.id) + '"><span class="row-title">' + esc(t.title) + '</span></button>' +
        '<div class="row-sub">' + chip(t.category) + (t.due ? '<span>' + dateShort(t.due) + ', ' + hhmm(t.due) + '</span>' : '') + (!done ? '<span>' + hours(left) + '</span>' : '') + '</div></div>' +
      '<button class="check" data-action="' + (done ? 'undone' : 'done') + '" data-id="' + esc(t.id) + '" aria-label="' + (done ? 'Mở lại' : 'Đánh dấu xong') + '">' + CHECK_SVG + '</button></li>';
  }

  function classroomMissing() {
    var titles = (S.tasks || []).map(function (t) { return String(t.title).toLowerCase(); });
    return (S.classroom || []).filter(function (c) {
      var k = String(c.title).toLowerCase();
      return !titles.some(function (t) { return t.indexOf(k) > -1 || k.indexOf(t) > -1; });
    });
  }
  function classroomRow(c, i) {
    var cd = countdown(c.due);
    return '<li class="row"><div class="row-count ' + (cd.cls === 'overdue' ? 'overdue' : '') + '">' + esc(cd.n) + '<small>' + esc(cd.unit) + '</small></div>' +
      '<div class="row-main"><span class="row-title">' + esc(c.title) + '</span><div class="row-sub"><span>' + esc(c.course) + '</span></div></div>' +
      '<button class="btn small" data-action="add-classroom" data-i="' + (S.classroom || []).indexOf(c) + '">Thêm</button></li>';
  }

  /* Deadlines */
  function viewDeadlines() {
    var now = new Date();
    var groups = [
      { key: 'overdue', name: 'Trễ hạn', items: [] },
      { key: 'urgent', name: 'Trong 3 ngày', items: [] },
      { key: 'soon', name: 'Trong 2 tuần', items: [] },
      { key: 'later', name: 'Sau đó', items: [] }
    ];
    var by = {}; groups.forEach(function (g) { by[g.key] = g; });
    Scheduler.rank(S.tasks || [], now).forEach(function (t) { by[Scheduler.urgency(t, now, S.settings)].items.push(t); });
    var done = (S.tasks || []).filter(function (t) { return t.status === 'done'; });

    var html = '<section class="panel">';
    var any = false;
    groups.forEach(function (g) {
      if (!g.items.length) return;
      any = true;
      var mins = g.items.reduce(function (s, t) { return s + Scheduler.remainingMinutes(t); }, 0);
      html += '<h3 class="group-title ' + (g.key === 'overdue' ? 'overdue' : '') + '"><span>' + g.name + '</span><span>' + hours(mins) + '</span></h3>' +
        '<ul class="rows">' + g.items.map(taskRow).join('') + '</ul>';
    });
    if (!any) html += '<p class="empty">Không còn deadline nào. Bấm + để thêm.</p>';
    html += '</section>';

    var cm = classroomMissing();
    if (cm.length) html += '<section class="panel"><div class="panel-head"><h3 class="panel-title">Từ Google Classroom</h3><p class="panel-note">chưa có trong danh sách</p></div><ul class="rows">' + cm.map(classroomRow).join('') + '</ul></section>';

    if (done.length) {
      html += '<section class="panel"><div class="panel-head"><h3 class="panel-title">Đã xong (' + done.length + ')</h3><button class="btn small ghost" data-action="toggle-done">' + (ui.showDone ? 'Ẩn' : 'Hiện') + '</button></div>' +
        (ui.showDone ? '<ul class="rows">' + done.map(taskRow).join('') + '</ul>' : '') + '</section>';
    }
    return html;
  }

  /* Schools */
  var STATUS = { 'not started': 'Chưa bắt đầu', 'in progress': 'Đang làm', 'submitted': 'Đã nộp', 'decision': 'Có kết quả' };
  function viewSchools() {
    var list = (S.schools || []).slice().sort(function (a, b) {
      var ad = a.deadline ? d(a.deadline).getTime() : Infinity, bd = b.deadline ? d(b.deadline).getTime() : Infinity;
      var af = a.status === 'submitted' || a.status === 'decision', bf = b.status === 'submitted' || b.status === 'decision';
      if (af !== bf) return af ? 1 : -1;
      return ad - bd;
    });
    var f = ui.schoolFilter;
    var shown = list.filter(function (s) { return f === 'all' || s.status === f; });
    var count = function (k) { return list.filter(function (s) { return k === 'all' || s.status === k; }).length; };

    var html = '<div class="school-filter" role="group" aria-label="Lọc trường">' +
      [['all', 'Tất cả'], ['in progress', 'Đang làm'], ['not started', 'Chưa bắt đầu'], ['submitted', 'Đã nộp'], ['decision', 'Có kết quả']].map(function (x) {
        return '<button class="seg" data-action="school-filter" data-f="' + x[0] + '" aria-pressed="' + (f === x[0]) + '">' + x[1] + ' ' + count(x[0]) + '</button>';
      }).join('') + '</div>';

    if (!shown.length) html += '<section class="panel"><p class="empty">Chưa có trường nào ở mục này.</p><button class="btn" data-action="new-school">Thêm trường</button></section>';
    shown.forEach(function (s) {
      var items = s.checklist || [];
      var doneN = items.filter(function (i) { return i.done; }).length;
      var pct = items.length ? Math.round(doneN / items.length * 100) : 0;
      var missing = items.filter(function (i) { return !i.done; }).map(function (i) { return i.label; });
      var cd = countdown(s.deadline);
      var open = ui.openSchool === s.id;
      html += '<article class="panel school">' +
        '<div class="school-top"><div><h3 class="school-name">' + esc(s.name) + '</h3>' +
        '<p class="school-sub">' + esc([s.system, s.round].filter(Boolean).join(', ')) + (s.deadline ? '<br><span class="due ' + (s.status === 'submitted' || s.status === 'decision' ? '' : cd.cls) + '">' + dateShort(s.deadline) + ', ' + hhmm(s.deadline) + (s.status === 'submitted' || s.status === 'decision' ? '' : '. ' + cd.text) + '</span>' : '') + '</p></div>' +
        '<span class="status ' + (s.status === 'submitted' ? 'submitted' : s.status === 'decision' ? 'decision' : '') + '">' + esc(STATUS[s.status] || s.status || 'Chưa rõ') + '</span></div>';
      if (items.length) {
        html += '<div class="progress"><i style="width:' + pct + '%"></i></div>' +
          '<div class="progress-label"><span>' + doneN + '/' + items.length + ' mục</span><span>' + (missing.length ? 'Còn thiếu ' + missing.length : 'Đủ hồ sơ') + '</span></div>';
      }
      if (open) {
        html += '<ul class="checklist">' + items.map(function (it, i) {
          return '<li class="' + (it.done ? 'done' : '') + '"><button class="check" data-action="toggle-item" data-id="' + esc(s.id) + '" data-i="' + i + '" aria-label="Đánh dấu ' + esc(it.label) + '">' + CHECK_SVG + '</button><span>' + esc(it.label) + '</span></li>';
        }).join('') + '</ul>' + (s.notes ? '<p class="help">' + esc(s.notes) + '</p>' : '');
      } else if (missing.length) {
        html += '<p class="help">Thiếu: ' + esc(missing.slice(0, 3).join(', ')) + (missing.length > 3 ? ' và ' + (missing.length - 3) + ' mục khác' : '') + '</p>';
      }
      html += '<div class="school-actions">' +
        '<button class="btn small ghost" data-action="toggle-school" data-id="' + esc(s.id) + '">' + (open ? 'Thu gọn' : 'Checklist') + '</button>' +
        '<button class="btn small ghost" data-action="edit-school" data-id="' + esc(s.id) + '">Sửa</button>' +
        '<button class="btn small ghost" data-action="task-for-school" data-id="' + esc(s.id) + '">Thêm việc</button>' +
        (s.portal ? '<a class="btn small ghost" href="' + esc(s.portal) + '" target="_blank" rel="noopener">Mở portal</a>' : '') +
        '</div></article>';
    });
    if (shown.length) html += '<button class="btn ghost" data-action="new-school">Thêm trường</button>';
    return html;
  }

  /* Week */
  function viewWeek() {
    var st = S.stats || {}, a = st.thisWeek || {}, b = st.lastWeek || {};
    var names = Object.keys(a).concat(Object.keys(b)).filter(function (n, i, arr) { return arr.indexOf(n) === i; });
    names.sort(function (x, y) { return (a[y] || 0) - (a[x] || 0); });
    var total = function (o) { return Object.keys(o).reduce(function (s, k) { return s + o[k]; }, 0); };
    var ta = total(a), tb = total(b);
    var stack = function (o) { return '<div class="stack">' + names.map(function (n) { return o[n] ? '<span style="flex:' + o[n] + ';background:' + esc(catColor(n)) + '" title="' + esc(n) + '"></span>' : ''; }).join('') + '</div>'; };

    var html = '<section class="panel"><div class="panel-head"><h3 class="panel-title">Thời gian đã lên lịch</h3><p class="panel-note">từ Google Calendar</p></div>' +
      stack(a) + '<div class="stack-label"><span>Tuần này</span><span>' + hoursShort(ta) + '</span></div>' +
      stack(b) + '<div class="stack-label"><span>Tuần trước</span><span>' + hoursShort(tb) + '</span></div>' +
      '<ul class="legend">' + names.map(function (n) {
        var diff = (a[n] || 0) - (b[n] || 0);
        return '<li style="--c:' + esc(catColor(n)) + '"><i></i><span>' + esc(n) + '</span><span class="h">' + hoursShort(a[n] || 0) + '</span><span class="d">' + (diff === 0 ? 'như cũ' : (diff > 0 ? '+' : '−') + hoursShort(Math.abs(diff))) + '</span></li>';
      }).join('') + '</ul></section>';

    var p = S.lastPlan;
    html += '<section class="panel"><div class="panel-head"><h3 class="panel-title">Lịch làm việc đề xuất</h3><p class="panel-note">' + (p ? 'cập nhật ' + hhmm(p.createdAt) + ' ' + dateShort(p.createdAt) : 'chưa xếp') + '</p></div>';
    if (!p) html += '<p class="empty">App sẽ xếp các việc còn mở vào giờ trống, tránh lịch cố định. Lịch chỉ được ghi lên Google Calendar khi bạn bấm "Đưa lên Calendar".</p>';
    else {
      var byDay = {};
      p.blocks.filter(function (x) { return d(x.end) > new Date(); }).forEach(function (x) { var k = dateShort(x.start); (byDay[k] = byDay[k] || []).push(x); });
      var keys = Object.keys(byDay);
      if (!keys.length) html += '<p class="empty">Không có khung nào sắp tới.</p>';
      keys.forEach(function (k) {
        html += '<p class="plan-day">' + k + '</p><ul class="agenda">' + byDay[k].map(function (x) {
          return '<li class="planned" style="--c:' + esc(catColor(x.category)) + '"><span class="t">' + hhmm(x.start) + '</span><span class="bar"></span><span class="what"><b>' + esc(x.title) + '</b><small>' + esc(x.category || 'Study Plan') + ', đến ' + hhmm(x.end) + '</small></span></li>';
        }).join('') + '</ul>';
      });
      if (p.unplaced && p.unplaced.length) {
        html += '<div class="warn">Không đủ giờ trống trước hạn cho:<ul>' + p.unplaced.map(function (u) {
          return '<li>' + esc(u.title) + ': thiếu ' + hours(u.missingMinutes) + '</li>';
        }).join('') + '</ul>Hãy bỏ bớt việc, xin lùi hạn, hoặc nới giờ làm trong Cài đặt.</div>';
      }
    }
    html += '<div class="plan-actions"><button class="btn ghost" data-action="preview-plan">Xếp lại</button>' +
      '<button class="btn" data-action="apply-plan">Đưa lên Calendar</button>' +
      (p ? '<button class="btn ghost" data-action="clear-plan">Gỡ các khung đã xếp</button>' : '') + '</div></section>';
    return html;
  }

  /* ---------- sheets ---------- */
  var sheet = document.getElementById('sheet');
  function openSheet(html) {
    sheet.innerHTML = '<div class="sheet-inner">' + html + '</div>';
    if (!sheet.open) sheet.showModal();
  }
  function closeSheet() { if (sheet.open) sheet.close(); }
  sheet.addEventListener('click', function (e) { if (e.target === sheet) closeSheet(); });

  function toLocalInput(v) {
    if (!v) return { date: '', time: '23:59' };
    var x = d(v);
    return { date: x.getFullYear() + '-' + pad(x.getMonth() + 1) + '-' + pad(x.getDate()), time: hhmm(x) };
  }
  function fromLocalInput(date, time) {
    if (!date) return '';
    var p = date.split('-'), t = (time || '23:59').split(':');
    return new Date(+p[0], +p[1] - 1, +p[2], +t[0], +t[1]).toISOString();
  }

  function taskSheet(t) {
    var isNew = !t;
    t = t || { title: '', category: '', due: '', estMinutes: 60, doneMinutes: 0, priority: 2, status: 'todo', notes: '', link: '', school: '' };
    var dt = toLocalInput(t.due);
    var cats = (S.categories || []).map(function (c) {
      return '<button type="button" class="cat" style="--chip:' + esc(c.color) + '" data-pick="category" data-v="' + esc(c.name) + '" aria-pressed="' + (t.category === c.name) + '">' + esc(c.name) + '</button>';
    }).join('');
    var ests = [15, 30, 45, 60, 90, 120, 180, 240].map(function (m) {
      return '<button type="button" data-pick="est" data-v="' + m + '" aria-pressed="' + (+t.estMinutes === m) + '">' + hours(m) + '</button>';
    }).join('');
    var pr = [[1, 'Cao'], [2, 'Vừa'], [3, 'Thấp']].map(function (x) {
      return '<button type="button" data-pick="priority" data-v="' + x[0] + '" aria-pressed="' + (+t.priority === x[0]) + '">' + x[1] + '</button>';
    }).join('');
    var schools = '<option value="">Không gắn trường</option>' + (S.schools || []).map(function (s) {
      return '<option value="' + esc(s.id) + '"' + (t.school === s.id ? ' selected' : '') + '>' + esc(s.name) + '</option>';
    }).join('');

    openSheet('<form id="taskForm" data-id="' + esc(t.id || '') + '">' +
      '<h2>' + (isNew ? 'Việc mới' : 'Sửa việc') + '</h2>' +
      '<div class="field-row"><label for="f-title">Tên việc</label><input id="f-title" class="input title-input" name="title" required value="' + esc(t.title) + '" placeholder="Ví dụ: Nộp bài Writing task 1"></div>' +
      '<div class="field-row"><span class="lbl">Thuộc calendar</span><div class="pick">' + cats + '</div><input type="hidden" name="category" value="' + esc(t.category) + '"></div>' +
      '<div class="field-row two"><div><label for="f-date">Hạn chót</label><input id="f-date" class="input" type="date" name="date" value="' + dt.date + '"></div>' +
        '<div><label for="f-time">Giờ</label><input id="f-time" class="input" type="time" name="time" value="' + dt.time + '"></div></div>' +
      '<div class="field-row"><span class="lbl">Ước tính cần bao lâu</span><div class="pick">' + ests + '</div><input type="hidden" name="estMinutes" value="' + esc(t.estMinutes) + '"></div>' +
      '<div class="field-row"><span class="lbl">Độ quan trọng</span><div class="pick">' + pr + '</div><input type="hidden" name="priority" value="' + esc(t.priority) + '"></div>' +
      (!isNew ? '<div class="field-row"><label for="f-done">Đã làm được (phút)</label><input id="f-done" class="input" type="number" min="0" step="5" name="doneMinutes" value="' + esc(t.doneMinutes || 0) + '"></div>' : '') +
      '<div class="field-row"><label for="f-school">Trường liên quan</label><select id="f-school" class="select" name="school">' + schools + '</select></div>' +
      '<div class="field-row"><label for="f-link">Link</label><input id="f-link" class="input" type="url" name="link" value="' + esc(t.link) + '" placeholder="Google Docs, Classroom, portal…"></div>' +
      '<div class="field-row"><label for="f-notes">Ghi chú</label><textarea id="f-notes" class="textarea" name="notes">' + esc(t.notes) + '</textarea></div>' +
      '<div class="sheet-actions">' + (!isNew ? '<button type="button" class="btn danger" data-action="delete-task" data-id="' + esc(t.id) + '">Xoá</button>' : '') +
        '<div class="right"><button type="button" class="btn ghost" data-action="close-sheet">Huỷ</button><button class="btn" type="submit">Lưu việc</button></div></div>' +
      '</form>');
    if (isNew) setTimeout(function () { var i = document.getElementById('f-title'); if (i) i.focus(); }, 60);
  }

  function schoolSheet(s) {
    var isNew = !s;
    s = s || { name: '', system: '', round: '', deadline: '', status: 'not started', portal: '', checklist: [{ label: 'Personal statement', done: false }, { label: 'Thư giới thiệu', done: false }, { label: 'Bảng điểm', done: false }, { label: 'Điểm thi', done: false }], notes: '' };
    var dt = toLocalInput(s.deadline);
    var st = Object.keys(STATUS).map(function (k) { return '<option value="' + k + '"' + (s.status === k ? ' selected' : '') + '>' + STATUS[k] + '</option>'; }).join('');
    openSheet('<form id="schoolForm" data-id="' + esc(s.id || '') + '">' +
      '<h2>' + (isNew ? 'Thêm trường' : 'Sửa trường') + '</h2>' +
      '<div class="field-row"><label for="s-name">Tên trường</label><input id="s-name" class="input title-input" name="name" required value="' + esc(s.name) + '"></div>' +
      '<div class="field-row two"><div><label for="s-system">Hệ thống nộp</label><input id="s-system" class="input" name="system" value="' + esc(s.system) + '" placeholder="Common App, UCAS…"></div>' +
        '<div><label for="s-round">Vòng</label><input id="s-round" class="input" name="round" value="' + esc(s.round) + '" placeholder="RD, ED1, Rolling…"></div></div>' +
      '<div class="field-row two"><div><label for="s-date">Hạn nộp</label><input id="s-date" class="input" type="date" name="date" value="' + dt.date + '"></div>' +
        '<div><label for="s-time">Giờ (giờ VN)</label><input id="s-time" class="input" type="time" name="time" value="' + dt.time + '"></div></div>' +
      '<div class="field-row"><label for="s-status">Trạng thái</label><select id="s-status" class="select" name="status">' + st + '</select></div>' +
      '<div class="field-row"><label for="s-check">Checklist, mỗi dòng một mục (thêm dấu ✓ ở đầu nếu đã xong)</label><textarea id="s-check" class="textarea" name="checklist" rows="6">' +
        esc((s.checklist || []).map(function (i) { return (i.done ? '✓ ' : '') + i.label; }).join('\n')) + '</textarea></div>' +
      '<div class="field-row"><label for="s-portal">Link portal</label><input id="s-portal" class="input" type="url" name="portal" value="' + esc(s.portal) + '"></div>' +
      '<div class="field-row"><label for="s-notes">Ghi chú</label><textarea id="s-notes" class="textarea" name="notes">' + esc(s.notes) + '</textarea></div>' +
      '<div class="sheet-actions">' + (!isNew ? '<button type="button" class="btn danger" data-action="delete-school" data-id="' + esc(s.id) + '">Xoá</button>' : '') +
        '<div class="right"><button type="button" class="btn ghost" data-action="close-sheet">Huỷ</button><button class="btn" type="submit">Lưu trường</button></div></div>' +
      '</form>');
  }

  function settingsSheet() {
    var st = (S && S.settings) || {};
    openSheet('<form id="settingsForm"><h2>Cài đặt</h2>' +
      '<div class="field-row"><label for="c-url">Link Web App (Apps Script)</label><input id="c-url" class="input" name="url" type="url" value="' + esc(conn && conn.url || '') + '" placeholder="https://script.google.com/macros/s/…/exec"></div>' +
      '<div class="field-row"><label for="c-token">Mã truy cập</label><input id="c-token" class="input" name="token" autocomplete="off" value="' + esc(conn && conn.token || '') + '" placeholder="Lấy trong sheet Settings, dòng token"></div>' +
      '<p class="help">Link và mã chỉ lưu trên máy này. Xem cách lấy trong README của repo.</p>' +
      '<div class="field-row two" style="margin-top:18px"><div><label for="g-ds">Ngày thường, bắt đầu</label><input id="g-ds" class="input" type="time" name="dayStart" value="' + esc(st.dayStart || '08:00') + '"></div>' +
        '<div><label for="g-de">Kết thúc</label><input id="g-de" class="input" type="time" name="dayEnd" value="' + esc(st.dayEnd || '23:00') + '"></div></div>' +
      '<div class="field-row two"><div><label for="g-ws">Cuối tuần, bắt đầu</label><input id="g-ws" class="input" type="time" name="weekendStart" value="' + esc(st.weekendStart || '08:30') + '"></div>' +
        '<div><label for="g-we">Kết thúc</label><input id="g-we" class="input" type="time" name="weekendEnd" value="' + esc(st.weekendEnd || '22:30') + '"></div></div>' +
      '<div class="field-row two"><div><label for="g-max">Một khung dài tối đa (phút)</label><input id="g-max" class="input" type="number" min="30" step="15" name="maxBlock" value="' + esc(st.maxBlock || 90) + '"></div>' +
        '<div><label for="g-brk">Nghỉ giữa các khung (phút)</label><input id="g-brk" class="input" type="number" min="0" step="5" name="breakMinutes" value="' + esc(st.breakMinutes || 15) + '"></div></div>' +
      '<div class="field-row"><label for="g-day">Tự học tối đa mỗi ngày (phút)</label><input id="g-day" class="input" type="number" min="60" step="30" name="maxPerDay" value="' + esc(st.maxPerDay || 300) + '"></div>' +
      '<label class="switch field-row"><span>Tự xếp lại và ghi lên Calendar<br><span class="help">Mỗi sáng 6:00 và mỗi khi bạn thêm hay sửa việc.</span></span>' +
        '<input type="checkbox" name="autoPlan"' + (String(st.autoPlan) === 'true' ? ' checked' : '') + '></label>' +
      '<div class="sheet-actions">' + (isDemo() ? '<button type="button" class="btn ghost" data-action="reset-demo">Đặt lại dữ liệu mẫu</button>' : '<button type="button" class="btn danger" data-action="disconnect">Ngắt kết nối</button>') +
        '<div class="right"><button type="button" class="btn ghost" data-action="close-sheet">Huỷ</button><button class="btn" type="submit">Lưu cài đặt</button></div></div></form>');
  }

  /* ---------- actions ---------- */
  function findTask(id) { return (S.tasks || []).find(function (t) { return String(t.id) === String(id); }); }
  function findSchool(id) { return (S.schools || []).find(function (t) { return String(t.id) === String(id); }); }
  function copy(o) { return JSON.parse(JSON.stringify(o)); }

  function saveTaskPatch(t, patch, msg) {
    var next = Object.assign(copy(t), patch);
    var i = S.tasks.indexOf(t); if (i > -1) { S.tasks[i] = next; render(); } // optimistic
    return run('saveTask', next, msg);
  }

  document.addEventListener('click', function (e) {
    var go = e.target.closest('[data-tab]');
    if (go && go.classList.contains('tab')) { setTab(go.dataset.tab); return; }
    var go2 = e.target.closest('[data-tab-go]');
    if (go2) { setTab(go2.dataset.tabGo); return; }

    var pick = e.target.closest('[data-pick]');
    if (pick) {
      var form = pick.closest('form');
      var name = { category: 'category', est: 'estMinutes', priority: 'priority' }[pick.dataset.pick];
      var input = form.querySelector('[name="' + name + '"]');
      var same = input.value === pick.dataset.v && name === 'category';
      input.value = same ? '' : pick.dataset.v;
      pick.parentNode.querySelectorAll('[data-pick]').forEach(function (b) { b.setAttribute('aria-pressed', String(!same && b === pick)); });
      return;
    }

    var a = e.target.closest('[data-action]');
    if (!a) return;
    var id = a.dataset.id, t;
    switch (a.dataset.action) {
      case 'new-task': taskSheet(null); break;
      case 'edit-task': t = findTask(id); if (t) taskSheet(t); break;
      case 'done': t = findTask(id); if (t) saveTaskPatch(t, { status: 'done' }, 'Đã đánh dấu xong'); break;
      case 'undone': t = findTask(id); if (t) saveTaskPatch(t, { status: 'todo' }, 'Đã mở lại'); break;
      case 'progress': t = findTask(id); if (t) saveTaskPatch(t, { doneMinutes: (+t.doneMinutes || 0) + 30 }, 'Đã cộng 30 phút'); break;
      case 'delete-task':
        if (confirmInline(a, 'Bấm lần nữa để xoá')) { closeSheet(); run('deleteTask', { id: id }, 'Đã xoá việc'); }
        break;
      case 'close-sheet': closeSheet(); break;
      case 'open-settings': settingsSheet(); break;
      case 'retry': refresh(); break;
      case 'toggle-done': ui.showDone = !ui.showDone; render(); break;
      case 'add-classroom':
        var c = (S.classroom || [])[+a.dataset.i];
        if (c) taskSheet({ title: c.title, category: guessCategory(c.course), due: c.due, estMinutes: 45, doneMinutes: 0, priority: 1, status: 'todo', notes: c.course, link: c.link, school: '' });
        break;
      case 'school-filter': ui.schoolFilter = a.dataset.f; render(); break;
      case 'toggle-school': ui.openSchool = ui.openSchool === id ? null : id; render(); break;
      case 'new-school': schoolSheet(null); break;
      case 'edit-school': var s0 = findSchool(id); if (s0) schoolSheet(s0); break;
      case 'delete-school':
        if (confirmInline(a, 'Bấm lần nữa để xoá')) { closeSheet(); run('deleteSchool', { id: id }, 'Đã xoá trường'); }
        break;
      case 'toggle-item':
        var s1 = findSchool(id);
        if (s1) { var n = copy(s1); n.checklist[+a.dataset.i].done = !n.checklist[+a.dataset.i].done; var k = S.schools.indexOf(s1); S.schools[k] = n; render(); run('saveSchool', n); }
        break;
      case 'task-for-school':
        var s2 = findSchool(id);
        if (s2) taskSheet({ title: s2.name + ': ', category: hasCat('Apps') ? 'Apps' : '', due: s2.deadline, estMinutes: 60, doneMinutes: 0, priority: 1, status: 'todo', notes: '', link: s2.portal, school: s2.id });
        break;
      case 'preview-plan': run('previewPlan').then(function (p) { if (p && p.blocks) { S.lastPlan = p; writeJSON(CACHE_KEY, S); render(); toast('Đã xếp ' + p.blocks.length + ' khung. Chưa ghi lên Calendar.'); } }); break;
      case 'apply-plan':
        if (confirmInline(a, 'Bấm lần nữa để ghi lên Calendar')) run('applyPlan', null, 'Đã đưa lên Google Calendar');
        break;
      case 'clear-plan':
        if (confirmInline(a, 'Bấm lần nữa để gỡ')) run('clearPlan', null, 'Đã gỡ các khung do app xếp');
        break;
      case 'reset-demo': Demo.reset(); closeSheet(); refresh(); toast('Đã đặt lại dữ liệu mẫu'); break;
      case 'disconnect':
        if (confirmInline(a, 'Bấm lần nữa để ngắt')) { conn = null; localStorage.removeItem(CONN_KEY); localStorage.removeItem(CACHE_KEY); S = null; closeSheet(); refresh(); }
        break;
    }
  });

  function hasCat(n) { return (S.categories || []).some(function (c) { return c.name === n; }); }
  function guessCategory(course) {
    var c = String(course || '').toLowerCase();
    var cats = S.categories || [];
    var hit = cats.find(function (x) { return c.indexOf(x.name.toLowerCase()) > -1; });
    return hit ? hit.name : '';
  }

  /** Two-tap confirm without browser dialogs. */
  function confirmInline(btn, label) {
    if (btn.dataset.armed === '1') return true;
    btn.dataset.armed = '1';
    var old = btn.textContent;
    btn.textContent = label;
    setTimeout(function () { if (btn.isConnected) { btn.dataset.armed = ''; btn.textContent = old; } }, 3500);
    return false;
  }

  document.addEventListener('submit', function (e) {
    e.preventDefault();
    var f = e.target, fd = new FormData(f);
    if (f.id === 'taskForm') {
      var title = String(fd.get('title') || '').trim();
      if (!title) { f.querySelector('[name=title]').focus(); return; }
      var base = f.dataset.id ? copy(findTask(f.dataset.id) || {}) : { status: 'todo', doneMinutes: 0 };
      var task = Object.assign(base, {
        id: f.dataset.id || undefined,
        title: title,
        category: fd.get('category') || '',
        due: fromLocalInput(fd.get('date'), fd.get('time')),
        estMinutes: +fd.get('estMinutes') || 60,
        priority: +fd.get('priority') || 2,
        school: fd.get('school') || '',
        link: fd.get('link') || '',
        notes: fd.get('notes') || ''
      });
      if (fd.has('doneMinutes')) task.doneMinutes = +fd.get('doneMinutes') || 0;
      closeSheet();
      run('saveTask', task, 'Đã lưu việc');
    }
    if (f.id === 'schoolForm') {
      var sname = String(fd.get('name') || '').trim();
      if (!sname) { f.querySelector('[name=name]').focus(); return; }
      var lines = String(fd.get('checklist') || '').split('\n').map(function (l) { return l.trim(); }).filter(Boolean);
      var school = Object.assign(f.dataset.id ? copy(findSchool(f.dataset.id) || {}) : {}, {
        id: f.dataset.id || undefined,
        name: sname, system: fd.get('system') || '', round: fd.get('round') || '',
        deadline: fromLocalInput(fd.get('date'), fd.get('time')),
        status: fd.get('status'), portal: fd.get('portal') || '', notes: fd.get('notes') || '',
        checklist: lines.map(function (l) { var done = /^✓/.test(l); return { label: l.replace(/^✓\s*/, ''), done: done }; })
      });
      closeSheet();
      run('saveSchool', school, 'Đã lưu trường');
    }
    if (f.id === 'settingsForm') {
      var url = String(fd.get('url') || '').trim(), token = String(fd.get('token') || '').trim();
      var prefs = {
        dayStart: fd.get('dayStart'), dayEnd: fd.get('dayEnd'), weekendStart: fd.get('weekendStart'), weekendEnd: fd.get('weekendEnd'),
        maxBlock: fd.get('maxBlock'), breakMinutes: fd.get('breakMinutes'), maxPerDay: fd.get('maxPerDay'), autoPlan: fd.get('autoPlan') ? 'true' : 'false'
      };
      var changedConn = url && token && (!conn || conn.url !== url || conn.token !== token);
      if (changedConn) {
        conn = { url: url, token: token };
        writeJSON(CONN_KEY, conn);
        localStorage.removeItem(CACHE_KEY);
      }
      closeSheet();
      run('saveSettings', prefs, changedConn ? 'Đã kết nối Google Sheet' : 'Đã lưu cài đặt');
    }
  });

  /* ---------- tabs, toast, boot ---------- */
  function setTab(t) {
    tab = t; history.replaceState(null, '', '#' + t);
    render(); window.scrollTo({ top: 0 });
  }
  var toastTimer;
  function toast(msg) {
    var el = document.getElementById('toast');
    el.textContent = msg; el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.hidden = true; }, 2600);
  }

  window.addEventListener('hashchange', function () { tab = (location.hash || '#today').slice(1); render(); });
  document.addEventListener('visibilitychange', function () { if (!document.hidden) refresh(); });
  setInterval(function () { if (!document.hidden && !sheet.open) render(); }, 60000); // keep countdowns fresh

  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(function () {});

  render();
  refresh();
})();
