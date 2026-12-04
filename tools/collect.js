// 小地图在线数据采集：连公共 MQTT，数 45 秒心跳，写 data/presence.json
// 由 GitHub Actions 每 15 分钟跑一次（见 .github/workflows/presence.yml）
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const WS = 'wss://broker.emqx.io:8084/mqtt';
const TOPIC = 'smm2/presence/v1';
const WINDOW_MS = 45000;
const DATA_DIR = path.join(__dirname, '..', 'data');
const FILE = path.join(DATA_DIR, 'presence.json');
const IDS_FILE = path.join(DATA_DIR, 'presence-ids.json');
const KEEP_DAYS = 8;
const MAX_IDS = 5000;

/* ---------- MQTT 最小实现 ---------- */
function lenBytes(n) {
  const out = [];
  do { let b = n % 128; n = Math.floor(n / 128); if (n > 0) b |= 0x80; out.push(b); } while (n > 0);
  return Buffer.from(out);
}
function str(s) {
  const b = Buffer.from(s, 'utf8');
  return Buffer.concat([Buffer.from([b.length >> 8, b.length & 0xff]), b]);
}
function connectPkt(cid) {
  const vh = Buffer.concat([str('MQTT'), Buffer.from([4, 0x02, 0x00, 0x3c])]);
  const body = Buffer.concat([vh, str(cid)]);
  return Buffer.concat([Buffer.from([0x10]), lenBytes(body.length), body]);
}
function subPkt(pid, topic) {
  const body = Buffer.concat([Buffer.from([pid >> 8, pid & 0xff]), str(topic), Buffer.from([0])]);
  return Buffer.concat([Buffer.from([0x82]), lenBytes(body.length), body]);
}
function readVarint(b, i) {
  let mult = 1, val = 0, byte;
  do { byte = b[i++]; val += (byte & 127) * mult; mult *= 128; } while (byte & 128);
  return [val, i];
}

function sample() {
  return new Promise((resolve) => {
    const ids = new Set();
    let buf = Buffer.alloc(0);
    let opened = false;
    const ws = new WebSocket(WS, ['mqtt']);
    ws.binaryType = 'arraybuffer';

    ws.addEventListener('open', () => {
      opened = true;
      ws.send(connectPkt('smmstats' + crypto.randomBytes(4).toString('hex')));
      setTimeout(() => { try { ws.send(subPkt(1, TOPIC)); } catch (e) {} }, 700);
    });

    ws.addEventListener('message', (ev) => {
      buf = Buffer.concat([buf, Buffer.from(ev.data)]);
      while (buf.length > 1) {
        const type = buf[0] >> 4;
        const [len, i] = readVarint(buf, 1);
        if (buf.length < i + len) break;
        const body = buf.slice(i, i + len);
        buf = buf.slice(i + len);
        if (type !== 3) continue;
        const tl = (body[0] << 8) | body[1];
        const topic = body.slice(2, 2 + tl).toString('utf8');
        if (topic !== TOPIC) continue;
        try {
          const m = JSON.parse(body.slice(2 + tl).toString('utf8'));
          if (m && typeof m.id === 'string' && /^[a-z0-9]{4,24}$/i.test(m.id)) ids.add(m.id);
        } catch (e) {}
      }
    });

    ws.addEventListener('error', (e) => console.error('[warn] ws error', e.message || e.type));

    setTimeout(() => {
      try { ws.close(); } catch (e) {}
      if (!opened) { console.error('[fail] 没连上 broker'); resolve(null); return; }
      resolve([...ids]);
    }, WINDOW_MS);
  });
}

/* ---------- 北京时间 ---------- */
function bj(d) {
  return new Date(d.getTime() + 8 * 3600 * 1000);
}
function dayKey(d) {
  const t = bj(d);
  return t.toISOString().slice(0, 10);
}
function hourOf(d) {
  return bj(d).getUTCHours();
}

function readJson(f, fallback) {
  try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return fallback; }
}

(async () => {
  const ids = await sample();

  // 连不上 broker 时别装作没事：给 workflow 一条 warning，并在数据里留个 staleAt，
  // 站点那边看到超过 2 小时没更新会标灰提示「采样可能中断」
  if (!ids) {
    const stale = readJson(FILE, null);
    if (stale && typeof stale === 'object') {
      stale.staleAt = new Date().toISOString();
      fs.mkdirSync(DATA_DIR, { recursive: true });
      fs.writeFileSync(FILE, JSON.stringify(stale, null, 0) + '\n', 'utf8');
    }
    console.log('::warning::采集失败：连不上 broker，本轮在线数没有更新');
    process.exit(0);
  }

  const now = ids.length;
  const nowDate = new Date();
  const key = dayKey(nowDate);
  const h = hourOf(nowDate);

  const store = readJson(FILE, { v: 1, updated: '', now: 0, devices: 0, days: {} });
  const idStore = readJson(IDS_FILE, { v: 1, ids: [] });

  // 设备去重（存 sha1 前 12 位，不存原始 id）
  const known = new Set(idStore.ids || []);
  // n 是累计总数：ids 列表超过上限后只留最新一批，总数靠 n 记住，不会因为裁剪而倒退
  const baseTotal = Math.max(Number(idStore.n) || 0, known.size);
  let added = 0;
  for (const id of ids) {
    const fp = crypto.createHash('sha1').update(id).digest('hex').slice(0, 12);
    if (!known.has(fp)) { known.add(fp); added++; }
  }
  const devices = Math.max(baseTotal + added, known.size);

  store.v = 1;
  store.updated = nowDate.toISOString();
  store.now = now;
  store.devices = devices;
  store.days = store.days || {};
  const day = store.days[key] || { peak: 0, hours: new Array(24).fill(0) };
  if (!Array.isArray(day.hours) || day.hours.length !== 24) day.hours = new Array(24).fill(0);
  day.hours[h] = Math.max(day.hours[h] || 0, now);
  day.peak = Math.max(day.peak || 0, now);
  store.days[key] = day;

  // 只留最近 KEEP_DAYS 天
  const keys = Object.keys(store.days).sort();
  while (keys.length > KEEP_DAYS) delete store.days[keys.shift()];

  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify(store, null, 0) + '\n', 'utf8');

  // ids 列表按上限裁剪，只留最新的一批；总数已经记在 n 里，devices 不会卡死
  let outIds = [...known];
  if (outIds.length > MAX_IDS) {
    outIds = outIds.slice(-MAX_IDS);
    console.log('::warning::设备指纹超过 %d 条，只保留最新一批（累计总数仍按 n 计）', MAX_IDS);
  }
  fs.writeFileSync(IDS_FILE, JSON.stringify({ v: 1, n: devices, ids: outIds }), 'utf8');

  console.log('[ok] now=%d devices=%d(+%d) day=%s hour=%d peak=%d', now, devices, added, key, h, day.peak);
  process.exit(0);
})();
