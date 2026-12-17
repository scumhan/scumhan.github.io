/* 小地图在线数据：/assets/presence.js
 * 主数据：ECS 常驻采样器每分钟写 OSS stats/presence.json（口径与客户端心跳完全一致）
 * 兜底：GitHub Actions 快照 /data/presence.json，主源连续失败时自动切换
 * 实时：直连公共 MQTT 订阅心跳主题，40 秒后以实时数为准
 * 用法：页面上放 [data-live="now|peak|devices|updated|alive"]，曲线容器 id="liveSpark"
 * 第二百二十批：在线数 = 小地图 + MOD 管理器之和（MGR 也发同一个心跳主题，天然相加）；
 *   另加「今日活跃」。
 * 第二百二十七批：今日活跃改由 ECS 采样器订阅 smm4 当天签到板去重后写进同一份 JSON，
 *   网页不再自己订阅签到板（少一条订阅、少一堆 retained 消息，活跃数也不再被浏览器挡住）。
 */
(function () {
  'use strict';
  var HOST = 'scumhan.github.io';
  var DATA = 'https://hanlaomo-dl.oss-cn-hangzhou.aliyuncs.com/stats/presence.json';
  var DATA_BAK = location.hostname === HOST ? '/data/presence.json' : 'https://' + HOST + '/data/presence.json';
  var srcIdx = 0;
  function curSrc() { return srcIdx === 0 ? DATA : DATA_BAK; }
  var WS = 'wss://broker.emqx.io:8084/mqtt';
  var TOPIC = 'smm2/presence/v1';
  var TTL = 95000;      // 心跳 30 秒一次，95 秒没声算离线
  var READY = 40000;    // 连上 40 秒后才敢用实时数（覆盖一个完整心跳周期）
  var RELOAD = 300000;  // 5 分钟静默重拉一次 JSON，页面挂久了峰值和曲线也不会僵住
  var STALE = 120;      // 超过 120 分钟没更新就当采样断了，标灰提示

  function setAll(key, val) {
    var n = document.querySelectorAll('[data-live="' + key + '"]');
    for (var i = 0; i < n.length; i++) n[i].textContent = val;
  }

  /* ---------- 曲线 ---------- */
  function draw(days) {
    var box = document.getElementById('liveSpark');
    if (!box) return;
    var keys = Object.keys(days || {}).sort().slice(-7);
    if (!keys.length) {
      box.innerHTML = '<text x="150" y="50" text-anchor="middle" class="spark-empty">还没有采样数据</text>';
      return;
    }
    if (keys.length === 1) {
      var v1 = (days[keys[0]] && days[keys[0]].peak) || 0;
      var y1 = 56;
      box.innerHTML = '<line x1="14" y1="' + y1 + '" x2="286" y2="' + y1 + '" class="spark-flat"/>' +
        '<circle cx="150" cy="' + y1 + '" r="3.4" class="spark-dot"/>' +
        '<text x="150" y="' + (y1 - 10) + '" text-anchor="middle" class="spark-val">' + v1 + '</text>' +
        '<text x="150" y="86" text-anchor="middle" class="spark-day">今天开始记录，明天出曲线</text>';
      return;
    }
    var vals = keys.map(function (k) { return (days[k] && days[k].peak) || 0; });
    var max = Math.max.apply(null, vals.concat([1]));
    var W = 300, H = 92, PX = 10, PT = 16, PB = 20;
    var step = (W - PX * 2) / (keys.length - 1);
    var pts = vals.map(function (v, i) {
      var x = PX + step * i;
      var y = H - PB - (v / max) * (H - PB - PT);
      return [x, y, v, keys[i]];
    });
    var line = pts.map(function (p) { return p[0].toFixed(1) + ',' + p[1].toFixed(1); }).join(' ');
    var area = line + ' ' + (W - PX) + ',' + (H - PB) + ' ' + PX + ',' + (H - PB);
    var marks = pts.map(function (p, i) {
      var anc = i === 0 ? 'start' : (i === pts.length - 1 ? 'end' : 'middle');
      return '<circle cx="' + p[0].toFixed(1) + '" cy="' + p[1].toFixed(1) + '" r="2.6" class="spark-dot"/>' +
        '<text x="' + p[0].toFixed(1) + '" y="' + (p[1] - 9).toFixed(1) + '" text-anchor="' + anc + '" class="spark-val">' + p[2] + '</text>' +
        '<text x="' + p[0].toFixed(1) + '" y="' + (H - 4) + '" text-anchor="' + anc + '" class="spark-day">' + p[3].slice(5).replace('-', '/') + '</text>';
    }).join('');
    box.innerHTML = '<polygon points="' + area + '" class="spark-area"/>' +
      '<polyline points="' + line + '" class="spark-line"/>' + marks;
    /* 首次绘制时播放描线动画，之后刷新不再重播 */
    if (!box.getAttribute('data-drawn')) {
      box.setAttribute('data-drawn', '1');
      box.classList.add('drawing');
      setTimeout(function(){ box.classList.remove('drawing'); }, 2200);
    }
  }

  function apply(d) {
    if (!d) return;
    var keys = Object.keys(d.days || {}).sort();
    var today = keys[keys.length - 1];
    setAll('now', d.now || 0);
    setAll('peak', today && d.days[today] ? d.days[today].peak : 0);
    setAll('devices', d.devices || 0);
    setAll('alive', d.alive === undefined || d.alive === null ? '—' : d.alive);
    draw(d.days);
    window.__smmBase = d.now || 0;
    lastUpdated = d.updated || '';
    stamp();
  }

  /* ---------- 数据新鲜度 ---------- */
  var lastUpdated = '';

  // 页面上 [data-live="updated"] 那个位置显示「数据更新于 X 分钟前」，
  // 超过 STALE 分钟就标灰——采集挂了也能一眼看出来
  function stamp() {
    var els = document.querySelectorAll('[data-live="updated"]');
    if (!els.length || !lastUpdated) return;
    var t = Date.parse(lastUpdated);
    if (!t) return;
    var mins = Math.round((Date.now() - t) / 60000);
    var txt;
    if (mins < 1) txt = '数据刚刚更新';
    else if (mins < STALE) txt = '数据更新于 ' + mins + ' 分钟前';
    else txt = '数据 ' + Math.round(mins / 60) + ' 小时前更新，采样可能中断';
    var stale = mins >= STALE;
    for (var i = 0; i < els.length; i++) {
      els[i].textContent = txt;
      if (els[i].classList) els[i].classList.toggle('stale', stale);
    }
  }

  var loadTries = 0;
  function load(retry) {
    var n = retry || 0;
    var ctrl = null, timer = null;
    try {
      if (typeof AbortController === 'function') {
        ctrl = new AbortController();
        timer = setTimeout(function () { ctrl.abort(); }, 15000);
      }
      fetch(curSrc(), { cache: 'no-store', signal: ctrl ? ctrl.signal : undefined })
        .then(function (r) {
          if (!r.ok) throw new Error('http ' + r.status);
          return r.json();
        })
        .then(function (d) { if (timer) clearTimeout(timer); loadTries = 0; apply(d); })
        .catch(function () {
          if (timer) clearTimeout(timer);
          /* 主源（OSS）连续失败就切到 GitHub 快照兜底，只切一次 */
          if (srcIdx === 0 && n >= 1) {
            srcIdx = 1;
            setTimeout(function () { load(0); }, 1200);
            return;
          }
          if (n < 4) setTimeout(function () { load(n + 1); }, 2000 + n * 2500);
        });
    } catch (e) {
      if (timer) clearTimeout(timer);
      if (n < 4) setTimeout(function () { load(n + 1); }, 4000);
    }
  }

  /* 同源快照兜底：只补曲线，不写数字。
     数字一律等主源（OSS）或它的备份源给，免得 GitHub 快照的旧数字把页面带偏 */
  function loadLocalFallback() {
    try {
      fetch('data/presence.json', { cache: 'no-store' })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (d) {
          if (!d || !d.days) return;
          var box = document.getElementById('liveSpark');
          if (!box || box.getAttribute('data-drawn')) return;
          draw(d.days);
        })
        .catch(function () {});
    } catch (e) {}
  }
  setTimeout(loadLocalFallback, 1500);
  load();
  setInterval(function () { load(0); }, RELOAD);
  setInterval(stamp, 60000);

  /* ---------- 实时心跳 ---------- */
  var seen = {};
  var liveReady = false;
  var t0 = Date.now();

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

  function count() {
    var now = Date.now(), n = 0;
    for (var k in seen) {
      if (now - seen[k] > TTL) delete seen[k];
      else n++;
    }
    return n;
  }

  function push() {
    var n = count();
    if (liveReady) setAll('now', n);
    var dot = document.getElementById('liveDot');
    if (dot) dot.className = n > 0 ? 'live-dot on' : 'live-dot';
  }

  var liveWs = null;

  function connect() {
    var ws;
    try { ws = new WebSocket(WS, ['mqtt']); } catch (e) { return; }
    liveWs = ws;
    ws.binaryType = 'arraybuffer';
    var buf = new Uint8Array(0);
    var ping = null;

    ws.onopen = function () {
      ws.send(connectPkt('smmweb' + Math.random().toString(16).slice(2, 8)));
      setTimeout(function () { try { ws.send(subPkt(1, TOPIC)); } catch (e) {} }, 700);
      setTimeout(function () { liveReady = true; push(); }, READY);
      ping = setInterval(function () {
        try { ws.send(new Uint8Array([0xc0, 0x00])); } catch (e) {}
      }, 45000);
    };

    ws.onmessage = function (ev) {
      var chunk = new Uint8Array(ev.data);
      var merged = new Uint8Array(buf.length + chunk.length);
      merged.set(buf, 0); merged.set(chunk, buf.length);
      buf = merged;
      while (buf.length > 1) {
        var type = buf[0] >> 4;
        var r = varint(buf, 1);
        var len = r[0], i = r[1];
        if (buf.length < i + len) break;
        var body = buf.subarray(i, i + len);
        buf = buf.subarray(i + len);
        if (type !== 3) continue;
        var tl = (body[0] << 8) | body[1];
        var topic = new TextDecoder().decode(body.subarray(2, 2 + tl));
        if (topic !== TOPIC) continue;
        try {
          var m = JSON.parse(new TextDecoder().decode(body.subarray(2 + tl)));
          if (m && typeof m.id === 'string' && /^[a-z0-9]{4,24}$/i.test(m.id)) {
            seen[m.id] = Date.now();
          }
        } catch (e) {}
      }
      push();
    };

    ws.onclose = function () {
      if (ping) clearInterval(ping);
      if (liveWs === ws) liveWs = null;
      setTimeout(connect, 15000);
    };
    ws.onerror = function () {};
  }

  if (document.visibilityState !== 'hidden') connect();
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible' && Date.now() - t0 > 120000) t0 = Date.now();
  });
  setInterval(push, 5000);
})();
