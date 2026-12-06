(function () {
  /* ===== 可调配置 ===== */
  var TOPIC = 'scum5789live7k2p';
  var NTFY = 'https://ntfy.sh/' + TOPIC + '/json?poll=1&since=20m';
  var LOCAL = '/scum-5789/data/live.json';

  /* 服务器清单：改 name 就改显示名，删掉一行就不采这个服 */
  var META = [
    { id: 's1', name: '1 服' },
    { id: 's2', name: '2 服' },
    { id: 's3', name: '3 服' },
    { id: 's4', name: '4 服' },
    { id: 's5', name: '5 服' },
    { id: 's6', name: '6 服' },
    { id: 's7', name: '7 服' }
  ];

  var CFG_KEY = 'scum_live_cfg_v1';
  var INTERVALS = [[20000, '20 秒'], [45000, '45 秒'], [60000, '1 分钟'], [120000, '2 分钟']];

  var cfg = { hide: [], interval: 45000 };
  try {
    var raw = localStorage.getItem(CFG_KEY);
    if (raw) {
      var o = JSON.parse(raw);
      if (o && typeof o === 'object') {
        if (Array.isArray(o.hide)) cfg.hide = o.hide;
        if (typeof o.interval === 'number') cfg.interval = o.interval;
      }
    }
  } catch (e) {}
  function saveCfg() { try { localStorage.setItem(CFG_KEY, JSON.stringify(cfg)); } catch (e) {} }
  function isOn(id) { return cfg.hide.indexOf(id) < 0; }

  var best = null;
  var timer = null;

  var CSS = ''
    + '.lv-b{display:inline-flex;align-items:center;gap:5px;padding:2px 9px;border-radius:999px;'
    + 'background:rgba(94,234,131,.13);border:1px solid rgba(94,234,131,.34);color:#6ee7a0;'
    + 'font:700 .72em/1.6 ui-monospace,Consolas,monospace;vertical-align:middle;white-space:nowrap}'
    + '.lv-b:before{content:"";width:6px;height:6px;border-radius:50%;background:#4ade80;'
    + 'box-shadow:0 0 6px #4ade80;animation:lvp 1.8s ease-in-out infinite}'
    + '@keyframes lvp{0%,100%{opacity:1}50%{opacity:.3}}'
    + '.lv-b.off{background:rgba(148,163,184,.12);border-color:rgba(148,163,184,.3);color:#94a3b8}'
    + '.lv-b.off:before{background:#94a3b8;box-shadow:none;animation:none}'
    + '.lv-bar{display:flex;flex-wrap:wrap;align-items:center;gap:6px 14px;margin:0 0 22px;'
    + 'padding:13px 18px;border-radius:12px;background:rgba(94,234,131,.06);'
    + 'border:1px solid rgba(94,234,131,.2);font-size:14px;line-height:1.9}'
    + '.lv-bar b{color:#6ee7a0;font-size:1.18em;font-family:ui-monospace,Consolas,monospace}'
    + '.lv-bar .lv-t{margin-left:auto;opacity:.5;font-size:12px}'
    + '.lv-bar .lv-k{opacity:.65;font-size:13px}'
    + '.lv-bar .lv-cell{display:inline-flex;align-items:baseline;gap:5px}'
    + '.lv-fab{position:fixed;right:16px;bottom:16px;z-index:9998;width:40px;height:40px;border-radius:50%;'
    + 'background:rgba(18,20,24,.88);border:1px solid rgba(148,163,184,.3);color:#cbd5e1;font-size:16px;'
    + 'cursor:pointer;display:flex;align-items:center;justify-content:center;padding:0;line-height:1;'
    + 'backdrop-filter:blur(8px);transition:border-color .15s,color .15s}'
    + '.lv-fab:hover{border-color:#6ee7a0;color:#6ee7a0}'
    + '.lv-panel{position:fixed;right:16px;bottom:66px;z-index:9999;width:206px;display:none;'
    + 'background:rgba(15,17,21,.97);border:1px solid rgba(148,163,184,.26);border-radius:14px;'
    + 'padding:14px;color:#e2e8f0;font:13px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;'
    + 'box-shadow:0 14px 36px rgba(0,0,0,.55);backdrop-filter:blur(12px)}'
    + '.lv-panel.on{display:block}'
    + '.lv-panel h5{margin:0 0 10px;font-size:12px;letter-spacing:.06em;color:#94a3b8;font-weight:600}'
    + '.lv-panel .lv-g{display:grid;grid-template-columns:1fr 1fr;gap:4px 8px;margin-bottom:12px}'
    + '.lv-panel label{display:flex;align-items:center;gap:6px;cursor:pointer;padding:3px 0;color:#cbd5e1}'
    + '.lv-panel input[type=checkbox]{accent-color:#4ade80;width:14px;height:14px;margin:0}'
    + '.lv-panel .lv-prow{display:flex;align-items:center;justify-content:space-between;gap:8px;'
    + 'padding-top:10px;border-top:1px solid rgba(148,163,184,.16)}'
    + '.lv-panel select{background:rgba(30,34,40,.9);color:#e2e8f0;border:1px solid rgba(148,163,184,.3);'
    + 'border-radius:8px;padding:4px 6px;font-size:12px;outline:none}';

  function injectCSS() {
    if (document.getElementById('lv-style')) return;
    var s = document.createElement('style');
    s.id = 'lv-style';
    s.textContent = CSS;
    document.head.appendChild(s);
  }

  function ago(t) {
    var d = Math.floor(Date.now() / 1000) - (t || 0);
    if (d < 0) d = 0;
    if (d < 8) return '刚刚更新';
    if (d < 60) return d + ' 秒前更新';
    if (d < 3600) return Math.floor(d / 60) + ' 分钟前更新';
    if (d < 86400) return Math.floor(d / 3600) + ' 小时前更新';
    return '数据已过期';
  }

  function render(d) {
    var map = {};
    (d.servers || []).forEach(function (s) { map[s.id] = s; });

    var total = 0;
    META.forEach(function (m) {
      var s = map[m.id];
      if (s && isOn(m.id)) total += (s.players || 0);
    });

    document.querySelectorAll('[data-live-players]').forEach(function (el) {
      var id = 's' + el.getAttribute('data-live-players');
      var s = map[id];
      el.textContent = s ? (s.players + ' 人') : '—';
      el.classList.toggle('off', !s || !s.online);
      el.style.display = isOn(id) ? '' : 'none';
    });

    document.querySelectorAll('[data-live-total]').forEach(function (el) {
      el.textContent = total;
    });
    document.querySelectorAll('[data-live-ago]').forEach(function (el) {
      el.textContent = ago(d.t);
    });

    document.querySelectorAll('[data-live-bar]').forEach(function (el) {
      var html = '<span class="lv-cell"><span class="lv-k">实时在线</span><b>' + total + '</b><span class="lv-k">人</span></span>';
      META.forEach(function (m) {
        if (!isOn(m.id)) return;
        var s = map[m.id];
        html += '<span class="lv-cell"><span class="lv-k">' + m.name + '</span><b>'
          + (s ? s.players : '—') + '</b></span>';
      });
      html += '<span class="lv-t">' + ago(d.t) + '</span>';
      el.innerHTML = html;
    });
  }

  function take(d) {
    if (!d || !d.servers) return;
    if (best && (d.t || 0) <= (best.t || 0)) return;
    best = d;
    render(d);
  }

  function fetchText(url, ms) {
    var ctl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
    var to = setTimeout(function () { if (ctl) ctl.abort(); }, ms);
    return fetch(url, { cache: 'no-store', signal: ctl ? ctl.signal : undefined })
      .then(function (r) { return r.text(); })
      .then(function (t) { clearTimeout(to); return t; })
      .catch(function () { clearTimeout(to); return ''; });
  }

  function tick() {
    fetchText(LOCAL + '?t=' + Date.now(), 7000).then(function (t) {
      if (!t) return;
      try { take(JSON.parse(t)); } catch (e) {}
    });
    fetchText(NTFY, 4000).then(function (t) {
      if (!t) return;
      var arr = [], lines = t.split('\n');
      for (var i = 0; i < lines.length; i++) {
        var l = lines[i].trim();
        if (!l) continue;
        try {
          var o = JSON.parse(l);
          if (o.event && o.event !== 'message') continue;
          var d = JSON.parse(o.message);
          if (d && d.servers) arr.push(d);
        } catch (e) {}
      }
      arr.sort(function (a, b) { return (a.t || 0) - (b.t || 0); });
      if (arr.length) take(arr[arr.length - 1]);
    });
  }

  function restart() {
    if (timer) clearInterval(timer);
    timer = setInterval(tick, cfg.interval);
  }

  /* ===== 设置面板 ===== */
  function buildPanel() {
    if (document.getElementById('lvFab')) return;

    var fab = document.createElement('button');
    fab.id = 'lvFab';
    fab.className = 'lv-fab';
    fab.type = 'button';
    fab.title = '显示设置';
    fab.setAttribute('aria-label', '显示设置');
    fab.textContent = '⚙';

    var panel = document.createElement('div');
    panel.id = 'lvPanel';
    panel.className = 'lv-panel';

    var h = document.createElement('h5');
    h.textContent = '显示设置';
    panel.appendChild(h);

    var g = document.createElement('div');
    g.className = 'lv-g';
    META.forEach(function (m) {
      var lb = document.createElement('label');
      var cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = isOn(m.id);
      cb.addEventListener('change', function () {
        var i = cfg.hide.indexOf(m.id);
        if (cb.checked && i >= 0) cfg.hide.splice(i, 1);
        if (!cb.checked && i < 0) cfg.hide.push(m.id);
        saveCfg();
        if (best) render(best);
      });
      lb.appendChild(cb);
      lb.appendChild(document.createTextNode(m.name));
      g.appendChild(lb);
    });
    panel.appendChild(g);

    var row = document.createElement('div');
    row.className = 'lv-prow';
    var sp = document.createElement('span');
    sp.textContent = '刷新间隔';
    var sel = document.createElement('select');
    INTERVALS.forEach(function (it) {
      var op = document.createElement('option');
      op.value = String(it[0]);
      op.textContent = it[1];
      if (it[0] === cfg.interval) op.selected = true;
      sel.appendChild(op);
    });
    sel.addEventListener('change', function () {
      cfg.interval = parseInt(sel.value, 10) || 45000;
      saveCfg();
      restart();
    });
    row.appendChild(sp);
    row.appendChild(sel);
    panel.appendChild(row);

    fab.addEventListener('click', function (e) {
      e.stopPropagation();
      panel.classList.toggle('on');
    });
    document.addEventListener('click', function (e) {
      if (!panel.contains(e.target) && e.target !== fab) panel.classList.remove('on');
    });

    document.body.appendChild(panel);
    document.body.appendChild(fab);
  }

  function boot() {
    injectCSS();
    buildPanel();
    tick();
    restart();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else { boot(); }
})();
