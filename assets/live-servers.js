(function () {
  'use strict';

  /* ===== 配置 ===== */
  var NTFY = 'https://ntfy.sh/scum5789live7k2p/json?poll=1&since=20m';
  var LOCAL = '/scum-5789/data/live.json';
  var WS = 'wss://broker.emqx.io:8084/mqtt';
  var MTOPIC = 'scum5789/live/v1';
  var POLL = 45000;
  var STALE = 600;   /* 超过 10 分钟没有新数据就清空，避免一直挂旧人数 */

  /* 服务器清单：改 name 就改显示名 */
  var META = [
    { id: 's1', name: '1 服' },
    { id: 's2', name: '2 服' },
    { id: 's3', name: '3 服' },
    { id: 's4', name: '4 服' },
    { id: 's5', name: '5 服' }
  ];

  var best = null;
  var mqttOk = false;

  var CSS = ''
    + '.lv-b{display:inline-flex;align-items:center;gap:5px;padding:2px 9px;border-radius:999px;'
    + 'background:rgba(94,234,131,.13);border:1px solid rgba(94,234,131,.34);color:#6ee7a0;'
    + 'font:700 .72em/1.6 ui-monospace,Consolas,monospace;vertical-align:middle;white-space:nowrap}'
    + '.lv-b:before{content:"";width:6px;height:6px;border-radius:50%;background:#4ade80;'
    + 'box-shadow:0 0 6px #4ade80;animation:lvp 1.8s ease-in-out infinite}'
    + '@keyframes lvp{0%,100%{opacity:1}50%{opacity:.3}}'
    + '.lv-b.off{background:rgba(148,163,184,.12);border-color:rgba(148,163,184,.3);color:#94a3b8}'
    + '.lv-b.off:before{background:#94a3b8;box-shadow:none;animation:none}';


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
      var ok = !!(s && s.online && s.players >= 0);
      var next = ok ? (s.players + ' 人') : '—';
      var prev = el.textContent;
      if (prev && prev !== next && prev !== '—' && ok) {
        el.classList.remove('pop');
        void el.offsetWidth;
        el.classList.add('pop');
      }
      el.textContent = next;
      el.classList.toggle('off', !ok);
    });

    document.querySelectorAll('[data-live-total]').forEach(function (el) {
      el.textContent = total;
    });

    document.querySelectorAll('[data-live-ago]').forEach(function (el) {
      el.textContent = ago(d.t);
    });
  }

  function take(d) {
    if (!d || !d.servers) return;
    if (best && (d.t || 0) <= (best.t || 0)) return;
    best = d;
    render(d);
  }

  function clearView() {
    document.querySelectorAll('[data-live-players]').forEach(function (el) {
      el.textContent = '—';
      el.classList.add('off');
    });
    document.querySelectorAll('[data-live-total]').forEach(function (el) {
      el.textContent = '—';
    });
  }

  function checkStale() {
    if (!best) return;
    var age = Math.floor(Date.now() / 1000) - (best.t || 0);
    if (age > STALE) {
      best = null;
      clearView();
    }
  }

  /* ===== MQTT over WebSocket（公共 broker，免费、无条数限制） ===== */
  var mbuf = new Uint8Array(0);

  function lenBytes(n) {
    var out = [];
    do { var b = n % 128; n = Math.floor(n / 128); if (n > 0) b |= 0x80; out.push(b); } while (n > 0);
    return new Uint8Array(out);
  }
  function encStr(s) {
    var b = new TextEncoder().encode(s);
    var out = new Uint8Array(2 + b.length);
    out[0] = b.length >> 8; out[1] = b.length & 0xff; out.set(b, 2);
    return out;
  }
  function cat(arrs) {
    var len = 0, i;
    for (i = 0; i < arrs.length; i++) len += arrs[i].length;
    var out = new Uint8Array(len), off = 0;
    for (i = 0; i < arrs.length; i++) { out.set(arrs[i], off); off += arrs[i].length; }
    return out;
  }
  function pkt(head, body) { return cat([new Uint8Array([head]), lenBytes(body.length), body]); }
  function connectPkt(cid) {
    return pkt(0x10, cat([encStr('MQTT'), new Uint8Array([4, 0x02, 0x00, 0x3c]), encStr(cid)]));
  }
  function subPkt(pid, topic) {
    return pkt(0x82, cat([new Uint8Array([pid >> 8, pid & 0xff]), encStr(topic), new Uint8Array([0])]));
  }
  function varint(b, i) {
    var mult = 1, val = 0, byte;
    do { byte = b[i++]; val += (byte & 127) * mult; mult *= 128; } while (byte & 128);
    return [val, i];
  }

  function onFrame(data) {
    var chunk = new Uint8Array(data);
    var merged = new Uint8Array(mbuf.length + chunk.length);
    merged.set(mbuf, 0); merged.set(chunk, mbuf.length);
    mbuf = merged;

    while (mbuf.length > 1) {
      var type = mbuf[0] >> 4;
      var r = varint(mbuf, 1);
      var len = r[0], i = r[1];
      if (mbuf.length < i + len) break;
      var body = mbuf.subarray(i, i + len);
      mbuf = mbuf.subarray(i + len);
      if (type !== 3) continue;
      var tl = (body[0] << 8) | body[1];
      var topic = new TextDecoder().decode(body.subarray(2, 2 + tl));
      if (topic !== MTOPIC) continue;
      try {
        var d = JSON.parse(new TextDecoder().decode(body.subarray(2 + tl)));
        if (d && d.servers) {
          mqttOk = true;
          take(d);
        }
      } catch (e) {}
    }
  }

  function connect() {
    var ws;
    try { ws = new WebSocket(WS, ['mqtt']); } catch (e) { return; }
    ws.binaryType = 'arraybuffer';
    var ping = null;

    ws.onopen = function () {
      ws.send(connectPkt('lw' + Math.random().toString(16).slice(2, 10)));
      setTimeout(function () { try { ws.send(subPkt(1, MTOPIC)); } catch (e) {} }, 600);
      ping = setInterval(function () {
        try { ws.send(new Uint8Array([0xc0, 0x00])); } catch (e) {}
      }, 45000);
    };

    ws.onmessage = function (ev) { onFrame(ev.data); };

    ws.onclose = function () {
      mqttOk = false;
      if (ping) clearInterval(ping);
      setTimeout(connect, 15000);
    };
    ws.onerror = function () {};
  }

  /* ===== HTTP 兜底（MQTT 还没拿到数据时才用） ===== */
  function fetchText(url, ms) {
    var ctl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
    var to = setTimeout(function () { if (ctl) ctl.abort(); }, ms);
    return fetch(url, { cache: 'no-store', signal: ctl ? ctl.signal : undefined })
      .then(function (r) { return r.text(); })
      .then(function (t) { clearTimeout(to); return t; })
      .catch(function () { clearTimeout(to); return ''; });
  }

  function pollHttp() {
    if (mqttOk) return;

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

  function boot() {
    injectCSS();
    connect();
    pollHttp();
    setInterval(pollHttp, POLL);
    setInterval(checkStale, 60000);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else { boot(); }
})();
