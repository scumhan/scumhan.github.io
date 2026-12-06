(function () {
  /* ===== 配置 ===== */
  var TOPIC = 'scum5789live7k2p';
  var NTFY = 'https://ntfy.sh/' + TOPIC + '/json?poll=1&since=20m';
  var LOCAL = '/scum-5789/data/live.json';
  var POLL = 45000;

  /* 服务器清单：改 name 就改显示名 */
  var META = [
    { id: 's1', name: '1 服' },
    { id: 's2', name: '2 服' },
    { id: 's3', name: '3 服' },
    { id: 's4', name: '4 服' },
    { id: 's5', name: '5 服' },
    { id: 's6', name: '6 服' },
    { id: 's7', name: '7 服' }
  ];

  var best = null;

  var CSS = ''
    + '.lv-b{display:inline-flex;align-items:center;gap:5px;padding:2px 9px;border-radius:999px;'
    + 'background:rgba(94,234,131,.13);border:1px solid rgba(94,234,131,.34);color:#6ee7a0;'
    + 'font:700 .72em/1.6 ui-monospace,Consolas,monospace;vertical-align:middle;white-space:nowrap}'
    + '.lv-b:before{content:"";width:6px;height:6px;border-radius:50%;background:#4ade80;'
    + 'box-shadow:0 0 6px #4ade80;animation:lvp 1.8s ease-in-out infinite}'
    + '@keyframes lvp{0%,100%{opacity:1}50%{opacity:.3}}'
    + '.lv-b.off{background:rgba(148,163,184,.12);border-color:rgba(148,163,184,.3);color:#94a3b8}'
    + '.lv-b.off:before{background:#94a3b8;box-shadow:none;animation:none}'
    + '.lv-bar{display:grid;grid-template-columns:repeat(auto-fit,minmax(104px,1fr));gap:10px;margin:0 0 24px}'
    + '.lv-cell{display:flex;flex-direction:column;gap:1px;padding:12px 14px;border-radius:12px;'
    + 'background:rgba(94,234,131,.06);border:1px solid rgba(94,234,131,.2)}'
    + '.lv-cell .lv-k{font-size:12px;opacity:.62;letter-spacing:.02em}'
    + '.lv-cell b{font:700 25px/1.25 ui-monospace,Consolas,monospace;color:#6ee7a0}'
    + '.lv-cell .lv-max{font-size:11px;opacity:.42;font-family:ui-monospace,Consolas,monospace}'
    + '.lv-cell.lv-total{background:rgba(94,234,131,.12);border-color:rgba(94,234,131,.4)}'
    + '.lv-cell.lv-total b{font-size:30px}'
    + '.lv-cell.off b{color:#94a3b8}'
    + '.lv-cell.off{border-color:rgba(148,163,184,.25);background:rgba(148,163,184,.06)}';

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
    var map = {}, total = 0;
    (d.servers || []).forEach(function (s) { map[s.id] = s; });
    META.forEach(function (m) {
      var s = map[m.id];
      if (s && s.players > 0) total += s.players;
    });

    document.querySelectorAll('[data-live-players]').forEach(function (el) {
      var s = map['s' + el.getAttribute('data-live-players')];
      el.textContent = s ? (s.players + ' 人') : '—';
      el.classList.toggle('off', !s || !s.online);
    });

    document.querySelectorAll('[data-live-total]').forEach(function (el) {
      el.textContent = total;
    });
    document.querySelectorAll('[data-live-ago]').forEach(function (el) {
      el.textContent = ago(d.t);
    });

    document.querySelectorAll('[data-live-bar]').forEach(function (el) {
      var html = '<div class="lv-cell lv-total"><span class="lv-k">全部在线</span><b>' + total
        + '</b><span class="lv-max">' + ago(d.t) + '</span></div>';
      META.forEach(function (m) {
        var s = map[m.id];
        var off = (!s || !s.online);
        html += '<div class="lv-cell' + (off ? ' off' : '') + '">'
          + '<span class="lv-k">' + m.name + '</span>'
          + '<b>' + (s ? s.players : '—') + '</b>'
          + '<span class="lv-max">/ ' + (s && s.max ? s.max : 128) + '</span></div>';
      });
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

  function boot() { injectCSS(); tick(); }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else { boot(); }
  setInterval(tick, POLL);
})();
