(function () {
  'use strict';

  /* ---------- connection & data ---------- */
  var CONN_KEY = 'planner.conn', CACHE_KEY = 'planner.cache', COVER_KEY = 'planner.cover', IMG_KEY = 'planner.schoolimg', LOGO_KEY = 'planner.schoollogo';
  var conn = readJSON(CONN_KEY);
  var S = readJSON(CACHE_KEY);
  var tab = (location.hash || '#today').slice(1);
  var ui = { schoolFilter: 'all', showDone: false, openSchool: null, day: null };
  var imgCache, logoCache;

  function readJSON(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } }
  imgCache = readJSON(IMG_KEY) || {};
  logoCache = readJSON(LOGO_KEY) || {};
  function writeJSON(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function isDemo() { return !(conn && conn.url && conn.token); }

  function api(action, payload) {
    if (isDemo()) return new Promise(function (res, rej) { try { res(Demo.call(action, payload)); } catch (e) { rej(e); } });
    return fetch(conn.url, {
      method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, redirect: 'follow',
      body: JSON.stringify({ token: conn.token, action: action, payload: payload || {} })
    }).then(function (r) {
      if (!r.ok) throw new Error('Google trả về lỗi ' + r.status + '. Kiểm tra link Web App trong Cài đặt.');
      return r.json();
    }).then(function (j) { if (!j.ok) throw new Error(j.error); return j.data; });
  }

  function setState(next) { if (!next || !next.tasks) return; S = next; writeJSON(CACHE_KEY, S); render(); }
  // Requests go one at a time, and only the answer to the last one replaces what is on screen,
  // so an older answer can never undo a newer tick. Unsent saves survive closing the app.
  var OUT_KEY = 'planner.outbox', queue = Promise.resolve(), waiting = 0;
  function outbox() { return readJSON(OUT_KEY) || []; }
  function run(action, payload, okMsg) {
    var item = null;
    if ((action === 'saveTask' || action === 'saveSchool') && payload && payload.id) {
      item = { action: action, payload: payload, k: Date.now() + '-' + Math.random() };
      writeJSON(OUT_KEY, outbox().filter(function (o) { return o.action !== action || o.payload.id !== payload.id; }).concat(item));
      writeJSON(CACHE_KEY, S);
    }
    waiting++;
    var done = queue.then(function () { return api(action, payload); }).then(function (data) {
      waiting--;
      if (item) writeJSON(OUT_KEY, outbox().filter(function (o) { return o.k !== item.k; }));
      if (data && data.tasks) { if (!waiting) setState(data); } else renderBanner();
      if (okMsg) toast(okMsg);
      return data;
    }, function (err) { waiting--; renderBanner(err.message || String(err)); throw err; });
    queue = done.catch(function () {});
    return done;
  }
  function resend() { outbox().forEach(function (o) { run(o.action, o.payload).catch(function () {}); }); }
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
  function hours(min) { min = Math.round(min); if (min < 60) return min + ' phút'; var h = Math.floor(min / 60), m = min % 60; return h + 'g' + (m ? pad(m) : ''); }
  function hoursShort(min) { var h = min / 60; return (h >= 10 ? Math.round(h) : Math.round(h * 10) / 10) + 'h'; }
  function countdown(due) {
    if (!due) return { n: '–', unit: 'không hạn', text: 'Không có hạn', cls: 'later', over: false };
    var ms = d(due) - new Date(), over = ms < 0; ms = Math.abs(ms);
    var mins = ms / 60000, hrs = mins / 60, n, unit;
    if (mins < 60) { n = Math.max(1, Math.round(mins)); unit = 'phút'; }
    else if (hrs < 48) { n = Math.round(hrs); unit = 'giờ'; }
    else {
      var a = new Date(), b = d(due);
      n = Math.abs(Math.round((new Date(b.getFullYear(), b.getMonth(), b.getDate()) - new Date(a.getFullYear(), a.getMonth(), a.getDate())) / 864e5)); unit = 'ngày';
    }
    return { n: n, unit: unit + (over ? ' trễ' : ''), text: (over ? 'Trễ ' : 'Còn ') + n + ' ' + unit, cls: Scheduler.urgency({ due: due }, new Date(), S && S.settings), over: over };
  }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

  /* ---------- colour: pastel fill (c1) + deep ink of the same hue (c2) ---------- */
  function hexToHsl(hex) {
    hex = String(hex || '#D0D0D1').replace('#', ''); if (hex.length === 3) hex = hex.replace(/./g, '$&$&');
    var r = parseInt(hex.slice(0, 2), 16) / 255, g = parseInt(hex.slice(2, 4), 16) / 255, b = parseInt(hex.slice(4, 6), 16) / 255;
    var max = Math.max(r, g, b), min = Math.min(r, g, b), h = 0, s = 0, l = (max + min) / 2;
    if (max !== min) {
      var dd = max - min; s = l > .5 ? dd / (2 - max - min) : dd / (max + min);
      h = max === r ? (g - b) / dd + (g < b ? 6 : 0) : max === g ? (b - r) / dd + 2 : (r - g) / dd + 4; h *= 60;
    }
    return [h, s, l];
  }
  function hsl(h, s, l) { return 'hsl(' + Math.round(h) + ' ' + Math.round(s * 100) + '% ' + Math.round(l * 100) + '%)'; }
  function pal(name) {
    var c = (S && S.categories || []).find(function (x) { return x.name === name; });
    var hex = c ? c.color : '#D0D0D1', x = hexToHsl(hex);
    var grey = x[1] < .08;
    return { c1: hex, c2: grey ? '#3D4148' : hsl(x[0], Math.min(.85, x[1] + .35), .3), mid: grey ? '#9A9EA6' : hsl(x[0], Math.min(.9, x[1] + .25), .62) };
  }
  function vars(name) { var p = pal(name); return '--c1:' + p.c1 + ';--c2:' + p.c2 + ';--c3:' + p.mid; }
  function tag(name) { return name ? '<span class="tag" style="' + vars(name) + '">' + esc(name) + '</span>' : ''; }

  /** Generative cover art for the hero: bold shapes in the category's colours. */

  var CHECK_SVG = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.6"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>';

  /* ---------- school logos from Wikipedia (cached on this device) ---------- */
  var LOGO_FILE = /logo|seal|crest|coat|arms|shield|wordmark|emblem|\.svg/i;
  var logoPending = {};
  function schoolImage(s) {
    if (s.image) return s.image;
    var key = String(s.name || '').trim().toLowerCase();
    if (!key) return '';
    // Logos this device already found stay as they are.
    if (imgCache[key] && LOGO_FILE.test(imgCache[key].split('/').pop())) return imgCache[key];
    if (key in logoCache) return logoCache[key];
    if (logoPending[key]) return '';
    logoPending[key] = true;
    var q = encodeURIComponent(s.name.replace(/\(.*?\)/g, '').split('+')[0].trim());
    fetch('https://en.wikipedia.org/w/api.php?action=query&format=json&origin=*&generator=search&gsrlimit=1&gsrsearch=' + q + '&prop=pageimages&piprop=thumbnail&pithumbsize=250&pilicense=any')
      .then(function (r) { return r.json(); })
      .then(function (j) {
        var pages = j && j.query && j.query.pages, url = '';
        if (pages) { var first = pages[Object.keys(pages)[0]]; url = first && first.thumbnail ? first.thumbnail.source : ''; }
        logoCache[key] = LOGO_FILE.test(url.split('/').pop()) ? url : '';
        writeJSON(LOGO_KEY, logoCache);
        if (logoCache[key] && tab === 'schools') render();
      }).catch(function () {});
    return '';
  }

  /* ---------- rendering ---------- */
  var TITLES = { today: 'Hôm nay', deadlines: 'Deadline', schools: 'Hồ sơ', week: 'Tuần này', stats: 'Thống kê' };

  function render() {
    document.getElementById('topDate').textContent = dateLong(new Date());
    document.getElementById('topTitle').textContent = TITLES[tab] || 'Hôm nay';
    document.querySelectorAll('.tab[data-tab]').forEach(function (b) {
      if (b.dataset.tab === tab) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
    renderBanner();
    var view = document.getElementById('view');
    if (!S) { view.innerHTML = '<p class="loading">Đang tải…</p>'; return; }
    view.innerHTML = ({ today: viewToday, deadlines: viewDeadlines, schools: viewSchools, week: viewWeek, stats: viewStats }[tab] || viewToday)();
    renderSide();
  }

  function renderSide() {
    var el = document.getElementById('sideExtra'); if (!el || !S) return;
    var a = (S.stats && S.stats.thisWeek) || {};
    var tot = Object.keys(a).reduce(function (s, k) { return s + a[k]; }, 0);
    el.innerHTML = 'Tuần này ' + hoursShort(tot) + ' trên lịch' + '<div class="daybar">' + stackSpans(a) + '</div>' + (isDemo() ? 'Dữ liệu mẫu' : 'Đã nối Google');
  }
  function stackSpans(o) {
    var tot = Object.keys(o).reduce(function (s, k) { return s + o[k]; }, 0) || 1, x = 0;
    return Object.keys(o).sort(function (p, q) { return o[q] - o[p]; }).map(function (k) {
      var w = o[k] / tot * 100, html = '<span style="' + vars(k) + ';left:' + x + '%;width:' + w + '%"></span>'; x += w; return html;
    }).join('');
  }

  function renderBanner(error) {
    var b = document.getElementById('banner');
    if (error) { b.hidden = false; b.className = 'banner error'; b.innerHTML = '<span>' + esc(error) + '</span><button class="btn small line" data-action="retry">Thử lại</button>'; return; }
    if (isDemo()) { b.hidden = false; b.className = 'banner'; b.innerHTML = '<span>Đang xem dữ liệu mẫu</span><button class="btn small" data-action="open-settings">Nối Google Sheet</button>'; return; }
    b.hidden = true;
  }

  function nextBlockFor(taskId) {
    var blocks = (S.lastPlan && S.lastPlan.blocks) || [], now = new Date();
    return blocks.find(function (b) { return b.taskId === taskId && d(b.end) > now; });
  }

  /* Today */
  function viewToday() {
    var now = new Date();
    var ranked = Scheduler.rank(S.tasks || [], now);
    var top = ranked[0];
    var cover = localStorage.getItem(COVER_KEY);
    var hero;
    if (top) {
      var cd = countdown(top.due), blk = nextBlockFor(top.id), left = Scheduler.remainingMinutes(top);
      hero = '<article class="hero" style="' + vars(top.category) + '">' +
        '<div class="hero-art">' + (cover ? '<img src="' + cover + '" alt="">' : '') + '</div>' +
        '<div class="hero-glass">' +
          (blk ? '<p class="hero-kicker">' + hhmm(blk.start) + ', ' + dateShort(blk.start) + '</p>' : '') +
          '<h2 class="hero-title">' + esc(top.title) + '</h2>' +
          '<div class="hero-meta">' + tag(top.category) + '<span class="' + (cd.over ? 'late' : '') + '">' + esc(cd.text) + '</span></div>' +
          '<div class="hero-actions"><button class="btn" data-action="done" data-id="' + esc(top.id) + '">Xong</button>' +
            (left > 30 ? '<button class="btn soft" data-action="progress" data-id="' + esc(top.id) + '">+30 phút</button>' : '') +
            '<button class="btn soft" data-action="edit-task" data-id="' + esc(top.id) + '">Sửa</button></div>' +
        '</div></article>';
    } else {
      hero = '<article class="hero hero-empty" style="' + vars('') + '"><div class="hero-art">' + (cover ? '<img src="' + cover + '" alt="">' : '') + '</div>' +
        '<div class="hero-glass"><h2 class="hero-title">Hết việc 🎉</h2></div></article>';
    }

    var todays = (S.events || []).filter(function (e) { return !e.allDay && sameDay(e.start, now); });
    var allDay = (S.events || []).filter(function (e) { return e.allDay && sameDay(e.start, now); });
    var agenda = '<section><div class="sec-head"><h3 class="sec-title">Lịch</h3></div>' + daybar(todays, now);
    todays = todays.filter(function (e) { return d(e.end) >= now; });
    if (!todays.length && !allDay.length) agenda += '';
    else {
      agenda += '<ul class="agenda">' + allDay.map(function (e) { return agendaRow(e, 'Cả ngày', ''); }).join('') +
        todays.map(function (e) { return agendaRow(e, hhmm(e.start), d(e.end) < now ? 'past' : (d(e.start) <= now ? 'now' : '')); }).join('') + '</ul>';
    }
    agenda += '</section>';

    var rest = ranked.slice(1, 5);
    var next = rest.length ? '<section><div class="sec-head"><h3 class="sec-title">Tiếp theo</h3><button class="sec-link" data-tab-go="deadlines">Tất cả</button></div><ul class="rows">' + rest.map(taskRow).join('') + '</ul></section>' : '';
    var missing = classroomMissing();
    var cr = missing.length ? '<section><div class="sec-head"><h3 class="sec-title">Classroom</h3></div><ul class="rows">' + missing.slice(0, 3).map(classroomRow).join('') + '</ul></section>' : '';

    return '<div class="cols today-cols"><div class="col">' + hero + glance(now) + agenda + '<div class="wide-only">' + streakSection(now) + '</div></div><div class="col">' + next + cr + '<div class="wide-only">' + appsSection(now) + '</div></div></div>';
  }


  /* ---------- phone: one compact row instead of the full charts ---------- */
  function streakInfo(now) {
    var by = doneByDay(), goal = Math.max(1, +(S.settings && S.settings.dailyGoal) || 3), today = by[dayKey(now)] || 0;
    var cur = 0, x = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    if (!today) x.setDate(x.getDate() - 1);
    while (by[dayKey(x)]) { cur++; x.setDate(x.getDate() - 1); }
    return { by: by, goal: goal, today: today, cur: cur };
  }
  function glance(now) {
    var k = streakInfo(now), all = S.schools || [], sent = all.filter(isSent).length;
    var pct = Math.min(100, Math.round(100 * k.today / k.goal));
    return '<div class="glance narrow-only">' +
      '<button class="glance-card g-streak" data-tab-go="stats"><b>' + k.cur + '</b><span>ngày liên tiếp</span><i class="goal-bar"><span style="width:' + pct + '%"></span></i><small>Hôm nay ' + k.today + '/' + k.goal + '</small></button>' +
      (all.length ? '<button class="glance-card g-apps" data-tab-go="stats"><b>' + sent + '/' + all.length + '</b><span>trường đã nộp</span><i class="goal-bar"><span style="width:' + Math.round(100 * sent / all.length) + '%"></span></i><small>Xem thống kê</small></button>' : '') +
      '</div>';
  }

  /* ---------- stats tab ---------- */
  function viewStats() {
    var now = new Date(), k = streakInfo(now), tasks = S.tasks || [];
    var done = tasks.filter(function (t) { return t.status === 'done' && t.updatedAt; });
    var wk = function (n) { var a = new Date(now.getFullYear(), now.getMonth(), now.getDate()); a.setDate(a.getDate() - ((a.getDay() + 6) % 7) - 7 * n); return a; };
    var inWeek = function (t, n) { var u = d(t.updatedAt); return u >= wk(n) && u < (n ? wk(n - 1) : new Date(8.64e15)); };
    var thisW = done.filter(function (t) { return inWeek(t, 0); }).length, lastW = done.filter(function (t) { return inWeek(t, 1); }).length;
    var dated = done.filter(function (t) { return t.due; }), onTime = dated.filter(function (t) { return d(t.updatedAt) <= d(t.due); }).length;
    var late = tasks.filter(function (t) { return t.status !== 'done' && t.due && d(t.due) < now; }).length;
    var kpi = function (n, label, sub, cls) { return '<div class="kpi ' + (cls || '') + '"><b>' + n + '</b><span>' + label + '</span>' + (sub ? '<small>' + sub + '</small>' : '') + '</div>'; };
    var tiles = '<div class="kpis">' +
      kpi(k.cur, 'ngày liên tiếp', 'mục tiêu ' + k.goal + ' việc/ngày', 'k-green') +
      kpi(thisW, 'việc xong tuần này', 'tuần trước ' + lastW, 'k-blue') +
      kpi(dated.length ? Math.round(100 * onTime / dated.length) + '%' : '–', 'xong đúng hạn', onTime + '/' + dated.length + ' việc', 'k-lilac') +
      kpi(late, 'việc đang trễ', late ? 'xem ở Deadline' : 'không có', late ? 'k-red' : '') + '</div>';

    // finished tasks per week, stacked by category
    var W = 8, cats = {}, weeks = [];
    for (var i = W - 1; i >= 0; i--) {
      var row = {}; done.filter(function (t) { return inWeek(t, i); }).forEach(function (t) { var c = t.category || 'Khác'; row[c] = (row[c] || 0) + 1; cats[c] = (cats[c] || 0) + 1; });
      weeks.push({ at: wk(i), row: row, n: Object.keys(row).reduce(function (s, c) { return s + row[c]; }, 0) });
    }
    var top = Math.max.apply(null, weeks.map(function (w) { return w.n; }).concat([1]));
    var order = Object.keys(cats).sort(function (a, b) { return cats[b] - cats[a]; });
    var bars = '<section><div class="sec-head"><h3 class="sec-title">Việc xong mỗi tuần</h3></div><div class="wbars">' + weeks.map(function (w, i) {
      return '<div class="wbar' + (i === W - 1 ? ' cur' : '') + '"><span class="wbar-n">' + (w.n || '') + '</span><div class="wbar-col" style="height:' + Math.round(100 * w.n / top) + '%">' +
        order.filter(function (c) { return w.row[c]; }).map(function (c) { return '<i style="' + vars(c) + ';flex:' + w.row[c] + '" title="' + esc(c) + ': ' + w.row[c] + '"></i>'; }).join('') +
        '</div><small>' + w.at.getDate() + '/' + (w.at.getMonth() + 1) + '</small></div>';
    }).join('') + '</div><div class="legend">' + order.map(function (c) { return '<span style="' + vars(c) + '"><i></i>' + esc(c) + '</span>'; }).join('') + '</div></section>';

    // open work by category: how much is left
    var open = {}; tasks.filter(function (t) { return t.status !== 'done'; }).forEach(function (t) { var c = t.category || 'Khác'; open[c] = (open[c] || 0) + Scheduler.remainingMinutes(t); });
    var on = Object.keys(open).sort(function (a, b) { return open[b] - open[a]; }), omax = Math.max.apply(null, on.map(function (c) { return open[c]; }).concat([1]));
    var left = on.length ? '<section><div class="sec-head"><h3 class="sec-title">Việc còn lại theo nhóm</h3></div><ul class="hbars">' + on.map(function (c) {
      var n = tasks.filter(function (t) { return t.status !== 'done' && (t.category || 'Khác') === c; }).length;
      return '<li style="' + vars(c) + '"><span>' + esc(c) + '</span><span class="track"><span class="now" style="width:' + (open[c] / omax * 100) + '%"></span></span><span class="h">' + hours(open[c]) + '<small>' + n + ' việc</small></span></li>';
    }).join('') + '</ul></section>' : '';

    return '<div class="stats-view">' + tiles + '<div class="cols"><div class="col">' + streakSection(now) + bars + '</div><div class="col">' + appsSection(now) + left + '</div></div></div>';
  }
  /* ---------- applications overview: stages, regions, deadlines ---------- */
  var REGIONS = [
    { name: 'Mỹ', c1: '#BCD8F5', c2: '#1F4F86' },
    { name: 'Anh', c1: '#DCCFF3', c2: '#4D3592' },
    { name: 'Singapore', c1: '#F8CDBF', c2: '#8A3A1F' },
    { name: 'Hồng Kông', c1: '#C9E7CF', c2: '#2C6A3A' }
  ];
  function regionOf(s) {
    var t = (s.name || '') + ' ' + (s.system || '');
    if (/UCAS|London|King's|Queen Mary|Oxford|Cambridge|Warwick|Edinburgh|Manchester/i.test(t)) return REGIONS[1];
    if (/Singapore|Nanyang|\bNUS\b|\bNTU\b|\bSMU\b/i.test(t)) return REGIONS[2];
    if (/Hong Kong|\bHKU|HKBU|HKUST|CUHK/i.test(t)) return REGIONS[3];
    return REGIONS[0];
  }
  function isSent(s) { return s.status === 'submitted' || s.status === 'decision'; }

  function appsSection(now) {
    var all = S.schools || [];
    if (!all.length) return '';
    var open = all.filter(function (s) { return !isSent(s); });
    return '<section class="apps"><div class="sec-head"><h3 class="sec-title">Hồ sơ</h3><button class="sec-link" data-tab-go="schools">Tất cả</button></div>' +
      stageBars(open) + regionRings(all) + deadlineLine(open, now) + '</section>';
  }

  function stageBars(open) {
    var order = [], seen = {}, tally = {};
    open = open.filter(function (s) { return (s.checklist || []).length >= 3; });
    if (!open.length) return '';
    open.forEach(function (s) {
      (s.checklist || []).forEach(function (it) {
        if (!seen[it.label]) { seen[it.label] = 1; order.push(it.label); tally[it.label] = { done: 0, all: 0 }; }
        tally[it.label].all++; if (it.done) tally[it.label].done++;
      });
    });
    order = order.filter(function (l) { return tally[l].all > 1; }).slice(0, 6);
    if (!order.length) return '';
    var nextIdx = order.findIndex(function (l) { return tally[l].done < tally[l].all; });
    return '<p class="apps-cap">' + open.length + ' trường chưa nộp, đang ở bước nào</p><div class="stages">' + order.map(function (l, i) {
      var t = tally[l], pct = Math.round(100 * t.done / t.all), cls = t.done === t.all ? 'full' : i === nextIdx ? 'next' : '';
      return '<div class="stage ' + cls + '"><div class="stage-tube"><span style="height:' + pct + '%"></span><b>' + t.done + '/' + t.all + '</b></div><small>' + esc(l) + '</small></div>';
    }).join('') + '</div>';
  }

  function ring(a, b, r) {
    var C = 2 * Math.PI * 26, f = b ? C * a / b : 0;
    return '<svg viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="26" fill="none" stroke="' + r.c1 + '" stroke-opacity=".45" stroke-width="8"/>' +
      (a ? '<circle cx="32" cy="32" r="26" fill="none" stroke="' + r.c2 + '" stroke-width="8" stroke-linecap="round" stroke-dasharray="' + f.toFixed(1) + ' ' + C.toFixed(1) + '" transform="rotate(-90 32 32)"/>' : '') + '</svg>';
  }
  function regionRings(all) {
    var sent = all.filter(isSent).length;
    var cells = REGIONS.map(function (r) {
      var mine = all.filter(function (s) { return regionOf(s) === r; });
      if (!mine.length) return '';
      var a = mine.filter(isSent).length;
      return '<div class="ring" style="--rc1:' + r.c1 + ';--rc2:' + r.c2 + '">' + ring(a, mine.length, r) + '<b>' + a + '/' + mine.length + '</b><small>' + r.name + '</small></div>';
    }).join('');
    return '<p class="apps-cap"><b>' + sent + '/' + all.length + '</b> trường đã nộp</p><div class="rings">' + cells + '</div>';
  }

  function deadlineLine(open, now) {
    var items = open.filter(function (s) { return s.deadline && d(s.deadline) >= now; })
      .sort(function (a, b) { return d(a.deadline) - d(b.deadline); });
    if (!items.length) return '';
    // one dot per region per week, so nearby deadlines read as one wave
    var g = [];
    items.forEach(function (s) {
      var at = d(s.deadline), r = regionOf(s);
      var hit = g.find(function (x) { return x.r === r && at - x.from < 7 * 864e5; });
      if (hit) { hit.list.push(s); hit.to = at; } else g.push({ r: r, from: at, to: at, list: [s] });
    });
    var t0 = now.getTime(), t1 = Math.max.apply(null, g.map(function (x) { return x.to.getTime(); })), W = Math.round(Math.min(600, Math.max(340, (document.querySelector('.col:last-child') || document.body).clientWidth || 600))), L = 18, R = W - 18;
    var X = function (t) { return L + (R - L) * (t - t0) / Math.max(1, t1 - t0); };
    var months = '', m = new Date(now.getFullYear(), now.getMonth() + 1, 1);
    while (m.getTime() < t1) {
      var mx = X(m.getTime());
      months += '<line x1="' + mx.toFixed(1) + '" y1="70" x2="' + mx.toFixed(1) + '" y2="78" stroke="#C9CCD1"/><text x="' + (mx + 3).toFixed(1) + '" y="88" class="tl-m">T' + (m.getMonth() + 1) + '</text>';
      m = new Date(m.getFullYear(), m.getMonth() + 1, 1);
    }
    var ROWS = [50, 112, 32, 130], taken = [[], [], [], []];
    var dots = g.map(function (it) {
      var x = (X(it.from.getTime()) + X(it.to.getTime())) / 2, n = it.list.length, r = it.r;
      var dm = function (z) { return z.getDate() + '/' + (z.getMonth() + 1); };
      var when = sameDay(it.from, it.to) ? dm(it.from) : it.from.getDate() + '–' + dm(it.to);
      var label = (n === 1 ? shortName(it.list[0].name) : n + ' trường ' + r.name) + ' · ' + when;
      var w = label.length * 6.4 + 8;
      var x0 = Math.max(0, Math.min(W - w, x - w / 2)), row = 0;
      for (; row < ROWS.length - 1; row++) if (!taken[row].some(function (p) { return x0 < p[1] && x0 + w > p[0]; })) break;
      taken[row].push([x0, x0 + w]);
      var y = ROWS[row], up = y < 74;
      return '<line x1="' + x.toFixed(1) + '" y1="74" x2="' + x.toFixed(1) + '" y2="' + (up ? y + 4 : y - 12) + '" stroke="' + r.c2 + '" stroke-opacity=".3"/>' +
        '<circle cx="' + x.toFixed(1) + '" cy="74" r="' + Math.min(11, 4 + n * 0.6).toFixed(1) + '" fill="' + r.c1 + '" stroke="' + r.c2 + '" stroke-width="1.5"><title>' + esc(it.list.map(function (s) { return s.name; }).join(', ')) + '</title></circle>' +
        '<text x="' + (x0 + w / 2).toFixed(1) + '" y="' + y + '" text-anchor="middle" class="tl-l" fill="' + r.c2 + '">' + esc(label) + '</text>';
    }).join('');
    return '<p class="apps-cap">Các đợt hạn sắp tới</p><svg class="tl" viewBox="0 0 ' + W + ' 138" role="img" aria-label="Dòng thời gian deadline các trường">' +
      '<line x1="' + L + '" y1="74" x2="' + R + '" y2="74" stroke="#D6D8DC" stroke-width="2"/>' + months +
      '<line x1="' + L + '" y1="62" x2="' + L + '" y2="86" stroke="#D1241A" stroke-width="2"/><text x="' + (L + 4) + '" y="98" class="tl-m" fill="#D1241A">nay</text>' + dots + '</svg>';
  }
  function shortName(n) {
    n = String(n || '').replace(/\(.*?\)/g, '').trim();
    var known = { 'University of Hong Kong': 'HKU', 'Hong Kong Baptist University': 'HKBU', 'National University of Singapore': 'NUS', 'Nanyang Technological University': 'NTU', 'Singapore Management University': 'SMU', 'University College London': 'UCL', 'London School of Economics': 'LSE', "King's College London": 'KCL', 'Queen Mary University of London': 'QMUL' };
    return known[n] || n.replace(/^University of /, '').replace(/ University$| College$/, '');
  }

  /* ---------- streak: Anki-style heatmap of finished tasks ---------- */
  function dayKey(x) { x = d(x); return x.getFullYear() + '-' + (x.getMonth() + 1) + '-' + x.getDate(); }
  function doneByDay() {
    var m = {};
    (S.tasks || []).forEach(function (t) { if (t.status === 'done' && t.updatedAt) { var k = dayKey(t.updatedAt); m[k] = (m[k] || 0) + 1; } });
    return m;
  }
  function streakSection(now) {
    var k = streakInfo(now), by = k.by, goal = k.goal, today = k.today, cur = k.cur;
    var WEEKS = 20, start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    start.setDate(start.getDate() - ((start.getDay() + 6) % 7) - 7 * (WEEKS - 1));
    var best = 0, run = 0, cells = '', y = new Date(start), active = 0;
    for (var i = 0; i < WEEKS * 7; i++) {
      var n = by[dayKey(y)] || 0, future = y > now;
      run = n ? run + 1 : 0; best = Math.max(best, run); if (n) active++;
      var lvl = future ? 'f' : !n ? 0 : n >= goal * 2 ? 4 : n >= goal ? 3 : n * 2 >= goal ? 2 : 1;
      cells += '<i class="h' + lvl + (sameDay(y, now) ? ' tdy' : '') + '" title="' + y.getDate() + '/' + (y.getMonth() + 1) + ': ' + n + ' việc"></i>';
      y.setDate(y.getDate() + 1);
    }
    var pct = Math.min(100, Math.round(100 * today / goal));
    return '<section class="streak"><div class="sec-head"><h3 class="sec-title">Chuỗi</h3><button class="sec-link" data-action="open-settings">Mục tiêu ' + goal + ' việc/ngày</button></div>' +
      '<div class="streak-top"><div class="streak-n"><b>' + cur + '</b><span>ngày liên tiếp</span></div>' +
      '<div class="streak-today"><div class="goal-bar"><span style="width:' + pct + '%"></span></div><small>' + (today >= goal ? 'Hôm nay đã đủ ' + today + '/' + goal + ' việc' : today ? 'Hôm nay ' + today + '/' + goal + ' việc' : 'Hôm nay chưa xong việc nào, làm 1 việc để giữ chuỗi') + '</small></div></div>' +
      '<div class="heat" style="grid-template-columns:repeat(' + WEEKS + ',1fr)">' + cells + '</div>' +
      '<div class="heat-foot"><span>Dài nhất ' + best + ' ngày · ' + active + ' ngày có làm</span><span class="heat-key">Ít <i class="h1"></i><i class="h2"></i><i class="h3"></i><i class="h4"></i> Nhiều</span></div></section>';
  }


  function daybar(events, now) {
    var a = 6 * 60, b = 24 * 60, span = b - a;
    var pos = function (t) { var x = d(t); return Math.max(0, Math.min(100, ((x.getHours() * 60 + x.getMinutes()) - a) / span * 100)); };
    var html = '<div class="daybar">' + events.map(function (e) {
      var l = pos(e.start), w = Math.max(.8, pos(e.end) - l);
      return '<span class="' + (e.planned ? 'planned' : '') + '" style="' + vars(e.calendar) + ';left:' + l + '%;width:' + w + '%" title="' + esc(e.title) + '"></span>';
    }).join('');
    var nowMin = now.getHours() * 60 + now.getMinutes();
    if (nowMin >= a) html += '<span class="now-line" style="left:' + pos(now) + '%"></span>';
    return html + '</div><div class="daybar-scale"><span>6h</span><span>12h</span><span>18h</span><span>24h</span></div>';
  }

  function agendaRow(e, time, cls) {
    return '<li class="' + cls + '" style="' + vars(e.calendar) + '"><span class="t">' + esc(time) + '</span><span><span class="dot"></span><b>' + esc(e.title) + '</b>' +
      (e.allDay ? '' : '<small>đến ' + hhmm(e.end) + (e.planned ? ', app xếp' : '') + '</small>') + '</span></li>';
  }

  function badge(due, done) {
    var cd = countdown(due);
    return '<div class="badge' + (cd.over && !done ? ' late' : '') + '"><b>' + esc(cd.n) + '</b><small>' + esc(cd.unit) + '</small></div>';
  }

  function taskRow(t) {
    var done = t.status === 'done';
    return '<li class="row' + (done ? ' done' : '') + '" style="' + vars(t.category) + '">' + badge(t.due, done) +
      '<div class="row-main"><button class="row-open" data-action="edit-task" data-id="' + esc(t.id) + '"><span class="row-title">' + esc(t.title) + '</span></button>' +
      '<div class="row-sub">' + (t.due ? dateShort(t.due) + ', ' + hhmm(t.due) : '') + '</div></div>' +
      '<button class="check" data-action="' + (done ? 'undone' : 'done') + '" data-id="' + esc(t.id) + '" aria-label="' + (done ? 'Mở lại' : 'Đánh dấu xong') + '">' + CHECK_SVG + '</button></li>';
  }

  function classroomMissing() {
    var titles = (S.tasks || []).map(function (t) { return String(t.title).toLowerCase(); });
    return (S.classroom || []).filter(function (c) {
      var k = String(c.title).toLowerCase();
      return !titles.some(function (t) { return t.indexOf(k) > -1 || k.indexOf(t) > -1; });
    });
  }
  function classroomRow(c) {
    return '<li class="row" style="' + vars(guessCategory(c.course)) + '">' + badge(c.due, false) +
      '<div class="row-main"><span class="row-title">' + esc(c.title) + '</span><div class="row-sub">' + esc(c.course) + '</div></div>' +
      '<button class="btn small soft" data-action="add-classroom" data-i="' + (S.classroom || []).indexOf(c) + '">Thêm</button></li>';
  }

  /* Deadlines */
  function viewDeadlines() {
    var now = new Date();
    var groups = [{ key: 'overdue', name: 'Trễ hạn', items: [] }, { key: 'urgent', name: 'Trong 3 ngày', items: [] }, { key: 'soon', name: 'Trong 2 tuần', items: [] }, { key: 'later', name: 'Sau đó', items: [] }];
    var by = {}; groups.forEach(function (g) { by[g.key] = g; });
    var open = Scheduler.rank(S.tasks || [], now);
    open.forEach(function (t) { by[Scheduler.urgency(t, now, S.settings)].items.push(t); });
    var done = (S.tasks || []).filter(function (t) { return t.status === 'done'; });

    // 7-day strip with a coloured mark for every deadline
    var strip = '<div class="week7">', picked = null;
    for (var i = 0; i < 7; i++) {
      var day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i);
      var due = open.filter(function (t) { return t.due && sameDay(t.due, day); });
      var on = ui.day === day.getTime();
      if (on) picked = { day: day, items: due };
      strip += '<button type="button" class="' + (i === 0 ? 'today' : '') + '" data-action="pick-day" data-day="' + day.getTime() + '" aria-pressed="' + on + '"><small>' + WD_SHORT[day.getDay()] + '</small><b>' + day.getDate() + '</b><i>' +
        due.slice(0, 4).map(function (t) { return '<span style="' + vars(t.category) + '"></span>'; }).join('') + '</i></button>';
    }
    strip += '</div>';

    var list = '<section>';
    var any = false;
    // a picked day shows only its own deadlines
    if (picked) {
      any = true;
      list += '<div class="sec-head"><h3 class="sec-title">' + dateShort(picked.day) + '</h3><button class="sec-link" data-action="pick-day" data-day="' + ui.day + '">Xem tất cả</button></div>' +
        (picked.items.length ? '<ul class="rows">' + picked.items.map(taskRow).join('') + '</ul>' : '<p class="empty">Không có deadline ngày này.</p>');
      groups = [];
    }
    groups.forEach(function (g) {
      if (!g.items.length) return; any = true;
      list += '<h3 class="group ' + (g.key === 'overdue' ? 'overdue' : '') + '"><span>' + g.name + '</span><span>' + g.items.length + '</span></h3><ul class="rows">' + g.items.map(taskRow).join('') + '</ul>';
    });
    if (!any) list += '<p class="empty">Hết deadline. Bấm + để thêm.</p>';
    list += '</section>';

    var cm = classroomMissing();
    var cr = cm.length ? '<section><div class="sec-head"><h3 class="sec-title">Từ Classroom</h3></div><ul class="rows">' + cm.map(classroomRow).join('') + '</ul></section>' : '';
    var dn = done.length ? '<section><div class="sec-head"><h3 class="sec-title">Đã xong</h3><button class="sec-link" data-action="toggle-done">' + (ui.showDone ? 'Ẩn' : 'Hiện ' + done.length) + '</button></div>' + (ui.showDone ? '<ul class="rows">' + done.map(taskRow).join('') + '</ul>' : '') + '</section>' : '';
    return strip + '<div class="cols"><div class="col">' + list + '</div><div class="col">' + cr + dn + '</div></div>';
  }

  /* Schools */
  var STATUS = { 'not started': 'Chưa bắt đầu', 'in progress': 'Đang làm', 'submitted': 'Đã nộp', 'decision': 'Có kết quả' };
  var STATUS_CLS = { 'in progress': 'progress', 'submitted': 'submitted', 'decision': 'decision' };
  function viewSchools() {
    var list = (S.schools || []).slice().sort(function (a, b) {
      var af = a.status === 'submitted' || a.status === 'decision', bf = b.status === 'submitted' || b.status === 'decision';
      if (af !== bf) return af ? 1 : -1;
      return (a.deadline ? d(a.deadline).getTime() : Infinity) - (b.deadline ? d(b.deadline).getTime() : Infinity);
    });
    var f = ui.schoolFilter;
    var shown = list.filter(function (s) { return f === 'all' || s.status === f; });
    var count = function (k) { return list.filter(function (s) { return k === 'all' || s.status === k; }).length; };
    var html = '<div class="filters" role="group" aria-label="Lọc trường">' +
      [['all', 'Tất cả'], ['in progress', 'Đang làm'], ['not started', 'Chưa bắt đầu'], ['submitted', 'Đã nộp'], ['decision', 'Có kết quả']].map(function (x) {
        return '<button class="seg" data-action="school-filter" data-f="' + x[0] + '" aria-pressed="' + (f === x[0]) + '">' + x[1] + ' ' + count(x[0]) + '</button>';
      }).join('') + '</div>';
    if (!shown.length) return html + '<p class="empty">Chưa có trường nào ở mục này.</p><button class="btn" data-action="new-school">Thêm trường</button>';

    var cats = (S.categories || []);
    html += '<div class="schools">' + shown.map(function (s, idx) {
      var items = s.checklist || [], doneN = items.filter(function (i) { return i.done; }).length;
      var missing = items.filter(function (i) { return !i.done; }).map(function (i) { return i.label; });
      var finished = s.status === 'submitted' || s.status === 'decision';
      var cd = countdown(s.deadline), open = ui.openSchool === s.id;
      var img = schoolImage(s);
      var tint = cats.length ? vars(cats[(idx + 1) % cats.length].name) : '';
      return '<article class="school">' +
        '<div class="school-img" style="' + tint + '">' + (img ? '<img src="' + esc(img) + '" alt="" loading="lazy">' : '<span class="mono">' + esc(String(s.name).trim().charAt(0)) + '</span>') + '</div>' +
        '<div><h3 class="school-name">' + esc(s.name) + '</h3>' +
          '<div class="school-line"><span class="status ' + (STATUS_CLS[s.status] || '') + '">' + esc(STATUS[s.status] || 'Chưa rõ') + '</span>' +
            (s.deadline && !finished ? '<span class="' + (cd.over ? 'late' : '') + '">' + dateShort(s.deadline) + ', ' + cd.text.toLowerCase() + '</span>' : '') + '</div>' +
          (items.length ? '<div class="bar"><i style="width:' + Math.round(doneN / items.length * 100) + '%"></i></div>' : '') +
          (open ? '<ul class="checklist">' + items.map(function (it, i) {
              return '<li class="' + (it.done ? 'done' : '') + '"><button class="check" data-action="toggle-item" data-id="' + esc(s.id) + '" data-i="' + i + '" aria-label="' + esc(it.label) + '">' + CHECK_SVG + '</button><span>' + esc(it.label) + '</span></li>';
            }).join('') + '</ul>' + (s.notes ? '<p class="help">' + esc(s.notes) + '</p>' : '')
            : '') +
          (finished ? '' : '<div class="school-actions">' + (items.length ? '<button class="btn small soft" data-action="toggle-school" data-id="' + esc(s.id) + '">' + (open ? 'Thu gọn' : doneN + '/' + items.length) + '</button>' : '') +
            '<button class="btn small soft" data-action="edit-school" data-id="' + esc(s.id) + '">Sửa</button>' +
            (s.portal ? '<a class="btn small soft" href="' + esc(s.portal) + '" target="_blank" rel="noopener">Portal</a>' : '') + '</div>') +
        '</div></article>';
    }).join('') + '</div>';
    return html + '<button class="btn line" data-action="new-school">Thêm trường</button>';
  }

  /* Week */
  function viewWeek() {
    var st = S.stats || {}, a = st.thisWeek || {}, b = st.lastWeek || {};
    var names = Object.keys(a).concat(Object.keys(b)).filter(function (n, i, arr) { return arr.indexOf(n) === i; }).sort(function (x, y) { return (a[y] || 0) - (a[x] || 0); });
    var sum = function (o) { return Object.keys(o).reduce(function (s, k) { return s + o[k]; }, 0); };
    var max = Math.max.apply(null, names.map(function (n) { return Math.max(a[n] || 0, b[n] || 0); }).concat([1]));
    var ta = sum(a), tb = sum(b);
    var time = '<section><div class="sec-head"><h3 class="sec-title">Thời gian</h3></div>' +
      '<p class="total">' + hoursShort(ta) + '<small>tuần trước ' + hoursShort(tb) + '</small></p>' +
      '<div class="daybar" style="margin:10px 0 14px">' + stackSpans(a) + '</div>' +
      '<ul class="hbars">' + names.map(function (n) {
        var diff = (a[n] || 0) - (b[n] || 0);
        return '<li style="' + vars(n) + '"><span>' + esc(n) + '</span><span class="track"><span class="now" style="width:' + ((a[n] || 0) / max * 100) + '%"></span><span class="prev" style="width:' + ((b[n] || 0) / max * 100) + '%"></span></span>' +
          '<span class="h">' + hoursShort(a[n] || 0) + '<small>' + (diff === 0 ? 'như cũ' : (diff > 0 ? '+' : '−') + hoursShort(Math.abs(diff))) + '</small></span></li>';
      }).join('') + '</ul></section>';

    var p = S.lastPlan;
    var plan = '<section><div class="sec-head"><h3 class="sec-title">Lịch đề xuất</h3><span class="row-sub">' + (p ? hhmm(p.createdAt) + ' ' + dateShort(p.createdAt) : 'chưa xếp') + '</span></div>';
    if (!p) plan += '<p class="empty">Bấm Xếp lại để xem đề xuất.</p>';
    else {
      var byDay = {};
      p.blocks.filter(function (x) { return d(x.end) > new Date(); }).forEach(function (x) { var k = dateShort(x.start); (byDay[k] = byDay[k] || []).push(x); });
      if (!Object.keys(byDay).length) plan += '<p class="empty">Không có khung nào sắp tới.</p>';
      Object.keys(byDay).forEach(function (k) {
        plan += '<p class="plan-day">' + k + '</p><ul class="agenda">' + byDay[k].map(function (x) {
          return '<li style="' + vars(x.category) + '"><span class="t">' + hhmm(x.start) + '</span><span><span class="dot"></span><b>' + esc(x.title) + '</b><small>đến ' + hhmm(x.end) + '</small></span></li>';
        }).join('') + '</ul>';
      });
      if (p.unplaced && p.unplaced.length) plan += '<div class="warn">Không kịp trước hạn:<ul>' + p.unplaced.map(function (u) { return '<li>' + esc(u.title) + ', thiếu ' + hours(u.missingMinutes) + '</li>'; }).join('') + '</ul></div>';
    }
    plan += '<div class="actions"><button class="btn soft" data-action="preview-plan">Xếp lại</button><button class="btn" data-action="apply-plan">Đưa lên Calendar</button>' +
      (p ? '<button class="btn line" data-action="clear-plan">Gỡ khung đã xếp</button>' : '') + '</div></section>';
    return '<div class="cols"><div class="col">' + plan + '</div><div class="col">' + time + '</div></div>';
  }

  /* ---------- sheets ---------- */
  var sheet = document.getElementById('sheet');
  function openSheet(html) { sheet.innerHTML = '<div class="sheet-inner">' + html + '</div>'; if (!sheet.open) sheet.showModal(); }
  function closeSheet() { if (sheet.open) sheet.close(); }
  sheet.addEventListener('click', function (e) { if (e.target === sheet) closeSheet(); });

  function toLocalInput(v) { if (!v) return { date: '', time: '23:59' }; var x = d(v); return { date: x.getFullYear() + '-' + pad(x.getMonth() + 1) + '-' + pad(x.getDate()), time: hhmm(x) }; }
  function fromLocalInput(date, time) { if (!date) return ''; var p = date.split('-'), t = (time || '23:59').split(':'); return new Date(+p[0], +p[1] - 1, +p[2], +t[0], +t[1]).toISOString(); }
  function catPicks(selected) {
    return (S.categories || []).map(function (c) {
      return '<button type="button" class="cat" style="' + vars(c.name) + '" data-pick="category" data-v="' + esc(c.name) + '" aria-pressed="' + (selected === c.name) + '">' + esc(c.name) + '</button>';
    }).join('');
  }
  function kindSwitch(k) {
    return '<div class="kind" role="group" aria-label="Loại"><button type="button" data-action="kind" data-k="task" aria-pressed="' + (k === 'task') + '">Việc có deadline</button><button type="button" data-action="kind" data-k="event" aria-pressed="' + (k === 'event') + '">Sự kiện trên lịch</button></div>';
  }

  function taskSheet(t) {
    var isNew = !t || !t.id;
    t = t || { title: '', category: '', due: '', estMinutes: 60, doneMinutes: 0, priority: 2, status: 'todo', notes: '', link: '', school: '' };
    var dt = toLocalInput(t.due);
    var ests = [15, 30, 45, 60, 90, 120, 180, 240].map(function (m) { return '<button type="button" data-pick="est" data-v="' + m + '" aria-pressed="' + (+t.estMinutes === m) + '">' + hours(m) + '</button>'; }).join('');
    var pr = [[1, 'Cao'], [2, 'Vừa'], [3, 'Thấp']].map(function (x) { return '<button type="button" data-pick="priority" data-v="' + x[0] + '" aria-pressed="' + (+t.priority === x[0]) + '">' + x[1] + '</button>'; }).join('');
    var schools = '<option value="">Không gắn trường</option>' + (S.schools || []).map(function (s) { return '<option value="' + esc(s.id) + '"' + (t.school === s.id ? ' selected' : '') + '>' + esc(s.name) + '</option>'; }).join('');
    openSheet((isNew ? kindSwitch('task') : '<h2>Sửa việc</h2>') +
      '<form id="taskForm" data-id="' + esc(t.id || '') + '">' +
      '<div class="f"><label for="f-title">Tên việc</label><input id="f-title" class="input title-input" name="title" required value="' + esc(t.title) + '" placeholder="Nộp Writing task 1"></div>' +
      '<div class="f"><span class="lbl">Calendar</span><div class="pick">' + catPicks(t.category) + '</div><input type="hidden" name="category" value="' + esc(t.category) + '"></div>' +
      '<div class="f two"><div><label for="f-date">Hạn</label><input id="f-date" class="input" type="date" name="date" value="' + dt.date + '"></div><div><label for="f-time">Giờ</label><input id="f-time" class="input" type="time" name="time" value="' + dt.time + '"></div></div>' +
      '<div class="f"><span class="lbl">Cần bao lâu</span><div class="pick">' + ests + '</div><input type="hidden" name="estMinutes" value="' + esc(t.estMinutes) + '"></div>' +
      '<div class="f"><span class="lbl">Quan trọng</span><div class="pick">' + pr + '</div><input type="hidden" name="priority" value="' + esc(t.priority) + '"></div>' +
      (!isNew ? '<div class="f"><label for="f-done">Đã làm (phút)</label><input id="f-done" class="input" type="number" min="0" step="5" name="doneMinutes" value="' + esc(t.doneMinutes || 0) + '"></div>' : '') +
      '<div class="f two"><div><label for="f-school">Trường</label><select id="f-school" class="select" name="school">' + schools + '</select></div><div><label for="f-link">Link</label><input id="f-link" class="input" type="url" name="link" value="' + esc(t.link) + '"></div></div>' +
      '<div class="f"><label for="f-notes">Ghi chú</label><textarea id="f-notes" class="textarea" name="notes">' + esc(t.notes) + '</textarea></div>' +
      '<div class="sheet-actions">' + (!isNew ? '<button type="button" class="btn danger" data-action="delete-task" data-id="' + esc(t.id) + '">Xoá</button>' : '') +
        '<div class="right"><button type="button" class="btn soft" data-action="close-sheet">Huỷ</button><button class="btn" type="submit">Lưu việc</button></div></div></form>');
    if (isNew && !t.title) setTimeout(function () { var i = document.getElementById('f-title'); if (i) i.focus(); }, 60);
  }

  function eventSheet() {
    var now = new Date(), start = new Date(now.getTime() + 3600e3); start.setMinutes(0);
    var dt = toLocalInput(start);
    openSheet(kindSwitch('event') + '<form id="eventForm">' +
      '<div class="f"><label for="e-title">Tên sự kiện</label><input id="e-title" class="input title-input" name="title" required placeholder="Học nhóm Lý"></div>' +
      '<div class="f"><span class="lbl">Calendar</span><div class="pick">' + catPicks('') + '</div><input type="hidden" name="category" value=""></div>' +
      '<div class="f"><label for="e-date">Ngày</label><input id="e-date" class="input" type="date" name="date" value="' + dt.date + '" required></div>' +
      '<div class="f two"><div><label for="e-start">Từ</label><input id="e-start" class="input" type="time" name="start" value="' + dt.time + '" required></div>' +
        '<div><label for="e-end">Đến</label><input id="e-end" class="input" type="time" name="end" value="' + pad((start.getHours() + 1) % 24) + ':00" required></div></div>' +
      '<div class="f two"><div><label for="e-repeat">Lặp lại</label><select id="e-repeat" class="select" name="repeat"><option value="">Không</option><option value="weekly">Hằng tuần</option></select></div>' +
        '<div><label for="e-until">Lặp đến</label><input id="e-until" class="input" type="date" name="until"></div></div>' +
      '<div class="f two"><div><label for="e-remind">Nhắc trước (phút)</label><input id="e-remind" class="input" type="number" min="0" step="5" name="remind" value="30"></div>' +
        '<div><label for="e-loc">Địa điểm</label><input id="e-loc" class="input" name="location"></div></div>' +
      '<p class="help">Sự kiện được ghi thẳng lên Google Calendar, vào calendar bạn chọn.</p>' +
      '<div class="sheet-actions"><div class="right"><button type="button" class="btn soft" data-action="close-sheet">Huỷ</button><button class="btn" type="submit">Tạo sự kiện</button></div></div></form>');
  }

  function schoolSheet(s) {
    var isNew = !s;
    s = s || { name: '', system: '', round: '', deadline: '', status: 'not started', portal: '', image: '', checklist: [{ label: 'Personal statement', done: false }, { label: 'Thư giới thiệu', done: false }, { label: 'Bảng điểm', done: false }, { label: 'Điểm thi', done: false }], notes: '' };
    var dt = toLocalInput(s.deadline);
    var st = Object.keys(STATUS).map(function (k) { return '<option value="' + k + '"' + (s.status === k ? ' selected' : '') + '>' + STATUS[k] + '</option>'; }).join('');
    openSheet('<h2>' + (isNew ? 'Thêm trường' : 'Sửa trường') + '</h2><form id="schoolForm" data-id="' + esc(s.id || '') + '">' +
      '<div class="f"><label for="s-name">Tên trường</label><input id="s-name" class="input title-input" name="name" required value="' + esc(s.name) + '"></div>' +
      '<div class="f two"><div><label for="s-system">Nộp qua</label><input id="s-system" class="input" name="system" value="' + esc(s.system) + '" placeholder="Common App"></div><div><label for="s-round">Vòng</label><input id="s-round" class="input" name="round" value="' + esc(s.round) + '" placeholder="RD"></div></div>' +
      '<div class="f two"><div><label for="s-date">Hạn nộp</label><input id="s-date" class="input" type="date" name="date" value="' + dt.date + '"></div><div><label for="s-time">Giờ VN</label><input id="s-time" class="input" type="time" name="time" value="' + dt.time + '"></div></div>' +
      '<div class="f"><label for="s-status">Trạng thái</label><select id="s-status" class="select" name="status">' + st + '</select></div>' +
      '<div class="f"><label for="s-check">Checklist, mỗi dòng một mục, thêm ✓ ở đầu nếu xong</label><textarea id="s-check" class="textarea" name="checklist" rows="5">' + esc((s.checklist || []).map(function (i) { return (i.done ? '✓ ' : '') + i.label; }).join('\n')) + '</textarea></div>' +
      '<div class="f two"><div><label for="s-portal">Link portal</label><input id="s-portal" class="input" type="url" name="portal" value="' + esc(s.portal) + '"></div><div><label for="s-img">Link ảnh (để trống = tự lấy)</label><input id="s-img" class="input" type="url" name="image" value="' + esc(s.image || '') + '"></div></div>' +
      '<div class="f"><label for="s-notes">Ghi chú</label><textarea id="s-notes" class="textarea" name="notes">' + esc(s.notes) + '</textarea></div>' +
      '<div class="sheet-actions">' + (!isNew ? '<button type="button" class="btn danger" data-action="delete-school" data-id="' + esc(s.id) + '">Xoá</button>' : '') +
        '<div class="right"><button type="button" class="btn soft" data-action="close-sheet">Huỷ</button><button class="btn" type="submit">Lưu trường</button></div></div></form>');
  }

  function settingsSheet() {
    var st = (S && S.settings) || {}, cover = localStorage.getItem(COVER_KEY);
    openSheet('<h2>Cài đặt</h2><form id="settingsForm">' +
      '<div class="f"><label for="c-url">Link Web App</label><input id="c-url" class="input" name="url" type="url" value="' + esc(conn && conn.url || '') + '" placeholder="https://script.google.com/macros/s/…/exec"></div>' +
      '<div class="f"><label for="c-token">Mã truy cập</label><input id="c-token" class="input" name="token" autocomplete="off" value="' + esc(conn && conn.token || '') + '" placeholder="Trong sheet Settings, dòng token"></div>' +
      (S && S.sheetUrl ? '<p class="help"><a href="' + esc(S.sheetUrl) + '" target="_blank" rel="noopener">Mở Google Sheet</a></p>' : '') +
      '<div class="f" style="margin-top:14px"><span class="lbl">Ảnh bìa ở mục Làm ngay</span><div class="cover-preview">' + (cover ? '<img src="' + cover + '" alt="">' : '') + '</div>' +
        '<div class="pick"><label class="btn small soft" for="c-cover">Chọn ảnh</label><input id="c-cover" type="file" accept="image/*" hidden>' + (cover ? '<button type="button" class="btn small soft" data-action="clear-cover">Dùng hình màu tự động</button>' : '') + '</div></div>' +
      '<div class="f two"><div><label for="g-ds">Ngày thường từ</label><input id="g-ds" class="input" type="time" name="dayStart" value="' + esc(st.dayStart || '08:00') + '"></div><div><label for="g-de">đến</label><input id="g-de" class="input" type="time" name="dayEnd" value="' + esc(st.dayEnd || '23:00') + '"></div></div>' +
      '<div class="f two"><div><label for="g-ws">Cuối tuần từ</label><input id="g-ws" class="input" type="time" name="weekendStart" value="' + esc(st.weekendStart || '08:30') + '"></div><div><label for="g-we">đến</label><input id="g-we" class="input" type="time" name="weekendEnd" value="' + esc(st.weekendEnd || '22:30') + '"></div></div>' +
      '<div class="f three"><div><label for="g-max">Khung tối đa</label><input id="g-max" class="input" type="number" min="30" step="15" name="maxBlock" value="' + esc(st.maxBlock || 90) + '"></div><div><label for="g-brk">Nghỉ</label><input id="g-brk" class="input" type="number" min="0" step="5" name="breakMinutes" value="' + esc(st.breakMinutes || 15) + '"></div><div><label for="g-day">Mỗi ngày</label><input id="g-day" class="input" type="number" min="60" step="30" name="maxPerDay" value="' + esc(st.maxPerDay || 300) + '"></div></div>' +
      '<p class="help" style="margin-top:-6px">Đơn vị: phút.</p>' +
      '<div class="f"><label for="g-goal">Mục tiêu mỗi ngày (số việc xong để giữ chuỗi)</label><input id="g-goal" class="input" type="number" min="1" max="20" name="dailyGoal" value="' + esc(st.dailyGoal || 3) + '"></div>' +
      '<label class="switch f"><span>Tự xếp lại và ghi lên Calendar<br><span class="help">Mỗi sáng 6:00 và mỗi khi thêm hay sửa việc</span></span><input type="checkbox" name="autoPlan"' + (/^true$/i.test(String(st.autoPlan)) ? ' checked' : '') + '></label>' +
      '<div class="sheet-actions">' + (isDemo() ? '<button type="button" class="btn soft" data-action="reset-demo">Đặt lại dữ liệu mẫu</button>' : '<button type="button" class="btn danger" data-action="disconnect">Ngắt kết nối</button>') +
        '<div class="right"><button type="button" class="btn soft" data-action="close-sheet">Huỷ</button><button class="btn" type="submit">Lưu</button></div></div></form>');
  }

  /* ---------- Claude ---------- */
  function askClaude() {
    var lines = Scheduler.rank(S.tasks || [], new Date()).slice(0, 12).map(function (t) {
      return '- ' + t.title + (t.category ? ' [' + t.category + ']' : '') + (t.due ? ', hạn ' + dateShort(t.due) + ' ' + hhmm(t.due) : '') + ', còn ' + hours(Scheduler.remainingMinutes(t));
    }).join('\n');
    var where = S.sheetUrl ? 'Dữ liệu nằm trong Google Sheet Planner của mình: ' + S.sheetUrl + ' (tab Tasks và Schools, cách ghi cột xem tab About). Dùng Google Sheets connector để đọc và sửa trực tiếp.' : 'Mình chưa nối Google Sheet.';
    var q = 'Xem giúp mình danh sách việc trong app Planner. ' + where + '\n\nViệc đang mở:\n' + lines + '\n\nHãy cho mình biết nên làm gì trước trong 2 ngày tới, việc nào có nguy cơ trễ, và cập nhật trạng thái việc nếu mình nhờ.';
    window.open('https://claude.ai/new?q=' + encodeURIComponent(q), '_blank', 'noopener');
  }

  /* ---------- actions ---------- */
  function findTask(id) { return (S.tasks || []).find(function (t) { return String(t.id) === String(id); }); }
  function findSchool(id) { return (S.schools || []).find(function (t) { return String(t.id) === String(id); }); }
  function copy(o) { return JSON.parse(JSON.stringify(o)); }
  function saveTaskPatch(t, patch, msg) {
    var next = Object.assign(copy(t), patch), i = S.tasks.indexOf(t);
    if (i > -1) { S.tasks[i] = next; render(); }
    return run('saveTask', next, msg);
  }
  function hasCat(n) { return (S.categories || []).some(function (c) { return c.name === n; }); }
  function guessCategory(course) {
    var c = String(course || '').toLowerCase();
    var hit = (S.categories || []).find(function (x) { return c.indexOf(x.name.toLowerCase()) > -1; });
    return hit ? hit.name : '';
  }
  function confirmInline(btn, label) {
    if (btn.dataset.armed === '1') return true;
    btn.dataset.armed = '1'; var old = btn.textContent; btn.textContent = label;
    setTimeout(function () { if (btn.isConnected) { btn.dataset.armed = ''; btn.textContent = old; } }, 3500);
    return false;
  }

  document.addEventListener('click', function (e) {
    var go = e.target.closest('.tab[data-tab]'); if (go) { setTab(go.dataset.tab); return; }
    var go2 = e.target.closest('[data-tab-go]'); if (go2) { setTab(go2.dataset.tabGo); return; }
    var pick = e.target.closest('[data-pick]');
    if (pick) {
      var form = pick.closest('form'), name = { category: 'category', est: 'estMinutes', priority: 'priority' }[pick.dataset.pick];
      var input = form.querySelector('[name="' + name + '"]'), same = input.value === pick.dataset.v && name === 'category';
      input.value = same ? '' : pick.dataset.v;
      pick.parentNode.querySelectorAll('[data-pick]').forEach(function (b) { b.setAttribute('aria-pressed', String(!same && b === pick)); });
      return;
    }
    var a = e.target.closest('[data-action]'); if (!a) return;
    var id = a.dataset.id, t;
    switch (a.dataset.action) {
      case 'new-task': taskSheet(null); break;
      case 'kind': if (a.dataset.k === 'event') eventSheet(); else taskSheet(null); break;
      case 'edit-task': t = findTask(id); if (t) taskSheet(t); break;
      case 'done': t = findTask(id); if (t) saveTaskPatch(t, { status: 'done' }, 'Đã xong'); break;
      case 'undone': t = findTask(id); if (t) saveTaskPatch(t, { status: 'todo' }, 'Đã mở lại'); break;
      case 'progress': t = findTask(id); if (t) saveTaskPatch(t, { doneMinutes: (+t.doneMinutes || 0) + 30 }, 'Đã cộng 30 phút'); break;
      case 'delete-task': if (confirmInline(a, 'Bấm lần nữa để xoá')) { closeSheet(); run('deleteTask', { id: id }, 'Đã xoá việc'); } break;
      case 'close-sheet': closeSheet(); break;
      case 'open-settings': settingsSheet(); break;
      case 'ask-claude': askClaude(); break;
      case 'retry': refresh(); break;
      case 'pick-day': ui.day = ui.day === +a.dataset.day ? null : +a.dataset.day; render(); break;
      case 'toggle-done': ui.showDone = !ui.showDone; render(); break;
      case 'add-classroom':
        var c = (S.classroom || [])[+a.dataset.i];
        if (c) taskSheet({ title: c.title, category: guessCategory(c.course), due: c.due, estMinutes: 45, doneMinutes: 0, priority: 1, status: 'todo', notes: c.course, link: c.link, school: '' });
        break;
      case 'school-filter': ui.schoolFilter = a.dataset.f; render(); break;
      case 'toggle-school': ui.openSchool = ui.openSchool === id ? null : id; render(); break;
      case 'new-school': schoolSheet(null); break;
      case 'edit-school': var s0 = findSchool(id); if (s0) schoolSheet(s0); break;
      case 'delete-school': if (confirmInline(a, 'Bấm lần nữa để xoá')) { closeSheet(); run('deleteSchool', { id: id }, 'Đã xoá trường'); } break;
      case 'toggle-item':
        var s1 = findSchool(id);
        if (s1) { var n = copy(s1); n.checklist[+a.dataset.i].done = !n.checklist[+a.dataset.i].done; S.schools[S.schools.indexOf(s1)] = n; render(); run('saveSchool', n); }
        break;
      case 'task-for-school':
        var s2 = findSchool(id);
        if (s2) taskSheet({ title: s2.name + ': ', category: hasCat('Apps') ? 'Apps' : '', due: s2.deadline, estMinutes: 60, doneMinutes: 0, priority: 1, status: 'todo', notes: '', link: s2.portal, school: s2.id });
        break;
      case 'preview-plan': run('previewPlan').then(function (p) { if (p && p.blocks) { S.lastPlan = p; writeJSON(CACHE_KEY, S); render(); toast('Đã xếp ' + p.blocks.length + ' khung, chưa ghi lên Calendar'); } }); break;
      case 'apply-plan': if (confirmInline(a, 'Bấm lần nữa để ghi')) run('applyPlan', null, 'Đã đưa lên Google Calendar'); break;
      case 'clear-plan': if (confirmInline(a, 'Bấm lần nữa để gỡ')) run('clearPlan', null, 'Đã gỡ các khung do app xếp'); break;
      case 'clear-cover': localStorage.removeItem(COVER_KEY); settingsSheet(); render(); break;
      case 'reset-demo': Demo.reset(); closeSheet(); refresh(); toast('Đã đặt lại dữ liệu mẫu'); break;
      case 'disconnect': if (confirmInline(a, 'Bấm lần nữa để ngắt')) { conn = null; localStorage.removeItem(CONN_KEY); localStorage.removeItem(CACHE_KEY); S = null; closeSheet(); refresh(); } break;
    }
  });

  // cover photo: shrink to ~1200px so it fits in local storage
  document.addEventListener('change', function (e) {
    if (e.target.id !== 'c-cover' || !e.target.files[0]) return;
    var img = new Image(), url = URL.createObjectURL(e.target.files[0]);
    img.onload = function () {
      var scale = Math.min(1, 1200 / Math.max(img.width, img.height)), cv = document.createElement('canvas');
      cv.width = Math.round(img.width * scale); cv.height = Math.round(img.height * scale);
      cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
      try { localStorage.setItem(COVER_KEY, cv.toDataURL('image/jpeg', .82)); toast('Đã đổi ảnh bìa'); } catch (err) { toast('Ảnh quá lớn, hãy chọn ảnh khác'); }
      URL.revokeObjectURL(url); settingsSheet(); render();
    };
    img.src = url;
  });

  document.addEventListener('submit', function (e) {
    e.preventDefault();
    var f = e.target, fd = new FormData(f);
    if (f.id === 'taskForm') {
      var title = String(fd.get('title') || '').trim(); if (!title) { f.querySelector('[name=title]').focus(); return; }
      var task = Object.assign(f.dataset.id ? copy(findTask(f.dataset.id) || {}) : { status: 'todo', doneMinutes: 0 }, {
        id: f.dataset.id || undefined, title: title, category: fd.get('category') || '', due: fromLocalInput(fd.get('date'), fd.get('time')),
        estMinutes: +fd.get('estMinutes') || 60, priority: +fd.get('priority') || 2, school: fd.get('school') || '', link: fd.get('link') || '', notes: fd.get('notes') || ''
      });
      if (fd.has('doneMinutes')) task.doneMinutes = +fd.get('doneMinutes') || 0;
      closeSheet(); run('saveTask', task, 'Đã lưu việc');
    }
    if (f.id === 'eventForm') {
      var et = String(fd.get('title') || '').trim(); if (!et) { f.querySelector('[name=title]').focus(); return; }
      var start = fromLocalInput(fd.get('date'), fd.get('start')), end = fromLocalInput(fd.get('date'), fd.get('end'));
      if (d(end) <= d(start)) { f.querySelector('[name=end]').focus(); toast('Giờ kết thúc phải sau giờ bắt đầu'); return; }
      closeSheet();
      run('createEvent', { title: et, calendar: fd.get('category') || '', start: start, end: end, repeat: fd.get('repeat') || '', until: fd.get('until') ? fromLocalInput(fd.get('until'), '23:59') : '', remind: +fd.get('remind') || 0, location: fd.get('location') || '' }, 'Đã tạo sự kiện trên Google Calendar');
    }
    if (f.id === 'schoolForm') {
      var sname = String(fd.get('name') || '').trim(); if (!sname) { f.querySelector('[name=name]').focus(); return; }
      var lines = String(fd.get('checklist') || '').split('\n').map(function (l) { return l.trim(); }).filter(Boolean);
      var school = Object.assign(f.dataset.id ? copy(findSchool(f.dataset.id) || {}) : {}, {
        id: f.dataset.id || undefined, name: sname, system: fd.get('system') || '', round: fd.get('round') || '', deadline: fromLocalInput(fd.get('date'), fd.get('time')),
        status: fd.get('status'), portal: fd.get('portal') || '', image: fd.get('image') || '', notes: fd.get('notes') || '',
        checklist: lines.map(function (l) { return { label: l.replace(/^✓\s*/, ''), done: /^✓/.test(l) }; })
      });
      closeSheet(); run('saveSchool', school, 'Đã lưu trường');
    }
    if (f.id === 'settingsForm') {
      var url = String(fd.get('url') || '').trim(), token = String(fd.get('token') || '').trim();
      var prefs = { dayStart: fd.get('dayStart'), dayEnd: fd.get('dayEnd'), weekendStart: fd.get('weekendStart'), weekendEnd: fd.get('weekendEnd'), maxBlock: fd.get('maxBlock'), breakMinutes: fd.get('breakMinutes'), maxPerDay: fd.get('maxPerDay'), autoPlan: fd.get('autoPlan') ? 'true' : 'false', dailyGoal: fd.get('dailyGoal') || '3' };
      var changed = url && token && (!conn || conn.url !== url || conn.token !== token);
      if (changed) { conn = { url: url, token: token }; writeJSON(CONN_KEY, conn); localStorage.removeItem(CACHE_KEY); }
      closeSheet(); run('saveSettings', prefs, changed ? 'Đã nối Google Sheet' : 'Đã lưu cài đặt');
    }
  });

  /* ---------- tabs, toast, boot ---------- */
  function setTab(t) { tab = t; history.replaceState(null, '', '#' + t); render(); window.scrollTo({ top: 0 }); }
  var toastTimer;
  function toast(msg) { var el = document.getElementById('toast'); el.textContent = msg; el.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(function () { el.hidden = true; }, 2600); }

  window.addEventListener('hashchange', function () { tab = (location.hash || '#today').slice(1); render(); });
  document.addEventListener('visibilitychange', function () { if (!document.hidden) refresh(); });
  setInterval(function () { if (!document.hidden && !sheet.open) render(); }, 60000);
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(function () {});

  render();
  resend();
  refresh();
})();
