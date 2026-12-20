'use strict';
/*
 * AquaSense backend (backend/server.js)
 *  - Polls Blynk IoT every 5 seconds and keeps the latest readings.
 *  - Builds notification history and daily usage records (GMT+5:30).
 *  - Pushes settings changes to Blynk virtual pins.
 *  - Serves the frontend and a JSON API. The Blynk token stays on the server.
 */
require('dotenv').config();
const express = require('express');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 3000;
const TOKEN = process.env.BLYNK_AUTH_TOKEN;
const BLYNK_API = 'https://blynk.cloud/external/api';
const TZ = 'Asia/Kolkata';          // GMT+5:30
const POLL_MS = 5000;
const SAVE_MS = 10000;

if (!TOKEN || TOKEN.startsWith('YOUR_')) {
  console.error('Set BLYNK_AUTH_TOKEN in backend/.env before starting.');
  process.exit(1);
}

// ---------- Files ----------
const DATA_DIR = path.join(__dirname, 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });
const FILE = {
  settings: path.join(DATA_DIR, 'settings.json'),
  notifications: path.join(DATA_DIR, 'notifications.json'),
  history: path.join(DATA_DIR, 'history.json'),
};
const readJSON = (file, fallback) => {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
};
const writeJSON = (file, data) => fs.writeFileSync(file, JSON.stringify(data, null, 2));

// ---------- Default settings ----------
const DEFAULT_SETTINGS = {
  tankName: 'My Water Tank',
  tankHeightCm: 20,
  tankCapacityL: 1,
  highThr: 80,
  lowThr: 20,
  enOverflow: true,
  enRefill: true,
  enMedium: true,
  enOffline: true,
  enDaily: true,
  enMonthly: true,
  dailyReportTime: '21:00',
  monthlyReportDay: 1,
  theme: 'light',
  custom: {
    overflow: { title: 'Water Overflow Warning', message: 'Water level has exceeded {threshold}%. Check the tank.' },
    refill:   { title: 'Refill Required',        message: 'Water level is below {threshold}%. Please arrange a refill.' },
    medium:   { title: 'Medium Water Level',     message: 'Your tank is currently at {threshold}%.' },
    offline:  { title: 'Device Offline',         message: 'Your monitoring device has disconnected.' },
  },
};

let settings = { ...DEFAULT_SETTINGS, ...readJSON(FILE.settings, {}) };
settings.custom = { ...DEFAULT_SETTINGS.custom, ...(settings.custom || {}) };

// ---------- Runtime state ----------
let notifications = readJSON(FILE.notifications, []);
let history = readJSON(FILE.history, {});   // { 'YYYY-MM-DD': { usedL, startPct, endPct, refills } }
const live = {
  online: null, level: null, volumeL: null, status: 'UNKNOWN',
  todayL: 0, monthL: 0, avgL: 0, capacityL: null, heightCm: null,
  deviceStatus: null, sensorOk: null, lastSync: null, error: null,
};
const levelSeries = [];                     // last ~10 minutes, for the chart
const flags = { high: false, low: false, medium: false };
let lastLevel = null, lastOnline = null;
let lastDailySent = '', lastMonthlySent = '';
const dirty = { notifications: false, history: false };

// ---------- Date helpers (GMT+5:30) ----------
const dateKey = (daysAgo = 0) =>
  new Date(Date.now() - daysAgo * 86400000).toLocaleDateString('en-CA', { timeZone: TZ });
const hhmm = () =>
  new Date().toLocaleTimeString('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit' });

// ---------- Blynk REST helper ----------
async function blynk(endpoint, params = {}) {
  const qs = new URLSearchParams({ token: TOKEN, ...params }).toString();
  const res = await fetch(`${BLYNK_API}/${endpoint}?${qs}`, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`Blynk ${endpoint} returned HTTP ${res.status}`);
  return res.text();
}

const num = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : null; };
const str = (v) => (v === undefined || v === null ? null : String(v));

// ---------- Polling ----------
async function poll() {
  try {
    const [allText, onlineText] = await Promise.all([
      blynk('getAll'),
      blynk('isHardwareConnected'),
    ]);
    const v = JSON.parse(allText);
    live.level = num(v.v0);
    live.volumeL = num(v.v1);
    live.status = str(v.v2) || 'UNKNOWN';
    live.todayL = num(v.v4) ?? 0;
    live.monthL = num(v.v5) ?? 0;
    live.avgL = num(v.v6) ?? 0;
    live.capacityL = num(v.v7);
    live.heightCm = num(v.v8);
    live.deviceStatus = str(v.v15);
    live.sensorOk = live.status !== 'SENSOR ERROR';
    live.online = onlineText.trim() === 'true';
    live.lastSync = new Date().toISOString();
    live.error = null;
    onReading();
  } catch (err) {
    // Blynk unreachable: keep the last values and do not change online state
    live.error = err.message;
  }
}

function onReading() {
  const lv = live.level;
  checkOffline();
  if (lv === null) return;

  levelSeries.push({ t: Date.now(), v: lv });
  if (levelSeries.length > 120) levelSeries.shift();

  // Daily record (device value is authoritative for usage)
  const key = dateKey();
  const rec = (history[key] ||= { usedL: 0, startPct: lv, endPct: lv, refills: 0 });
  rec.usedL = live.todayL ?? rec.usedL;
  rec.endPct = lv;
  if (lastLevel !== null && lv - lastLevel >= 5) rec.refills += 1;   // refill seen between polls
  lastLevel = lv;
  dirty.history = true;

  checkLevelAlerts(lv);
  checkReports();
}

// ---------- Notifications ----------
function addNotification(category, title, message, level) {
  notifications.unshift({
    id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    category, title, message, level,
    time: new Date().toISOString(),
    read: false,
  });
  notifications = notifications.slice(0, 200);
  dirty.notifications = true;
}

// Uses the custom title and message, replacing {threshold} with the current value
function notify(category, level, threshold) {
  const c = settings.custom[category];
  addNotification(category, c.title, c.message.replace('{threshold}', threshold), level);
}

// Same hysteresis as the firmware, so each crossing creates one notification
function checkLevelAlerts(lv) {
  const s = settings;
  if (!flags.high && lv >= s.highThr) {
    flags.high = true;
    if (s.enOverflow) notify('overflow', lv, s.highThr);
  } else if (lv < s.highThr - 5) flags.high = false;

  if (!flags.low && lv <= s.lowThr) {
    flags.low = true;
    if (s.enRefill) notify('refill', lv, s.lowThr);
  } else if (lv > s.lowThr + 5) flags.low = false;

  if (!flags.medium && lv >= 50) {
    flags.medium = true;
    if (s.enMedium) notify('medium', lv, 50);
  } else if (lv < 45) flags.medium = false;
}

function checkOffline() {
  if (live.online === null) return;
  if (lastOnline === true && live.online === false && settings.enOffline) {
    notify('offline', live.level ?? 0, 0);
  }
  lastOnline = live.online;
}

// Daily and monthly summaries at the configured time
function checkReports() {
  const key = dateKey();
  if (hhmm() !== settings.dailyReportTime) return;

  if (settings.enDaily && lastDailySent !== key) {
    lastDailySent = key;
    addNotification('daily', 'Daily Water Summary',
      `Used ${(live.todayL ?? 0).toFixed(2)} L today. Level is now ${live.level ?? '--'}%.`, live.level);
  }
  const reportDay = String(settings.monthlyReportDay).padStart(2, '0');
  if (settings.enMonthly && key.slice(8) === reportDay && lastMonthlySent !== key) {
    lastMonthlySent = key;
    const m = monthSummary();
    addNotification('monthly', 'Monthly Water Summary',
      `Used ${m.total.toFixed(1)} L this month. Average ${m.avg.toFixed(2)} L per day.`, live.level);
  }
}

// ---------- Statistics ----------
const sumKeys = (keys) => keys.reduce((s, k) => s + (history[k]?.usedL || 0), 0);

function weekSummary() {
  const cur = [], prev = [];
  for (let i = 0; i < 7; i++) { cur.push(dateKey(i)); prev.push(dateKey(i + 7)); }
  const withData = cur.filter((k) => history[k]);
  const total = sumKeys(cur);
  const ranked = withData
    .map((k) => ({ date: k, usedL: history[k].usedL }))
    .sort((a, b) => b.usedL - a.usedL);
  const prevTotal = sumKeys(prev);
  return {
    total,
    avg: withData.length ? total / withData.length : 0,
    highest: ranked[0] || null,
    lowest: ranked[ranked.length - 1] || null,
    prevTotal,
    savedL: Math.max(0, prevTotal - total),
    savedPct: prevTotal ? Math.max(0, ((prevTotal - total) / prevTotal) * 100) : 0,
  };
}

function monthSummary() {
  const now = dateKey();
  const prefix = now.slice(0, 7);
  const keys = Object.keys(history).filter((k) => k.startsWith(prefix));
  const total = sumKeys(keys);
  // Going back as many days as today's day-of-month lands on the last day of last month
  const prevPrefix = dateKey(Number(now.slice(8))).slice(0, 7);
  const prevTotal = sumKeys(Object.keys(history).filter((k) => k.startsWith(prevPrefix)));
  return {
    total,
    avg: keys.length ? total / keys.length : 0,
    prevTotal,
    change: prevTotal ? ((total - prevTotal) / prevTotal) * 100 : null,
  };
}

const remainingHours = () =>
  live.avgL > 0 && live.volumeL !== null ? live.volumeL / (live.avgL / 24) : null;

// ---------- Settings validation ----------
function cleanSettings(body) {
  const out = {};
  const ranged = {
    tankHeightCm: [5, 100], tankCapacityL: [0.1, 1000],
    highThr: [50, 100], lowThr: [0, 50], monthlyReportDay: [1, 28],
  };
  for (const [k, [min, max]] of Object.entries(ranged)) {
    if (body[k] === undefined) continue;
    const n = Number(body[k]);
    if (!Number.isFinite(n) || n < min || n > max) throw new Error(`${k} must be between ${min} and ${max}`);
    out[k] = n;
  }
  for (const k of ['enOverflow', 'enRefill', 'enMedium', 'enOffline', 'enDaily', 'enMonthly']) {
    if (body[k] !== undefined) out[k] = Boolean(body[k]);
  }
  if (body.dailyReportTime !== undefined) {
    if (!/^\d{2}:\d{2}$/.test(body.dailyReportTime)) throw new Error('dailyReportTime must be HH:MM');
    out.dailyReportTime = body.dailyReportTime;
  }
  if (body.tankName !== undefined) out.tankName = String(body.tankName).slice(0, 40);
  if (body.theme !== undefined) out.theme = body.theme === 'dark' ? 'dark' : 'light';
  if (body.custom && typeof body.custom === 'object') {
    out.custom = {};
    for (const cat of Object.keys(DEFAULT_SETTINGS.custom)) {
      const c = body.custom[cat];
      if (!c) continue;
      out.custom[cat] = {
        title: String(c.title ?? DEFAULT_SETTINGS.custom[cat].title).slice(0, 60),
        message: String(c.message ?? DEFAULT_SETTINGS.custom[cat].message).slice(0, 200),
      };
    }
  }
  return out;
}

function saveSettings() { writeJSON(FILE.settings, settings); }

// Pushes values to Blynk so the device and app match the web settings
async function pushToBlynk(s) {
  const pins = [
    ['tankCapacityL', 'V7'], ['tankHeightCm', 'V8'], ['highThr', 'V9'], ['lowThr', 'V10'],
    ['enOverflow', 'V11'], ['enRefill', 'V12'], ['enDaily', 'V13'], ['enMonthly', 'V14'],
    ['enMedium', 'V16'],
  ];
  try {
    for (const [key, pin] of pins) {
      const val = typeof s[key] === 'boolean' ? (s[key] ? 1 : 0) : s[key];
      await blynk('update', { [pin]: val });
    }
    return true;
  } catch (err) {
    live.error = 'Blynk sync failed: ' + err.message;
    return false;
  }
}

// ---------- Web server and API ----------
const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, '..', 'frontend')));

app.get('/api/status', (req, res) => {
  const today = history[dateKey()];
  res.json({
    tankName: settings.tankName,
    online: live.online,
    level: live.level,
    volumeL: live.volumeL,
    status: live.status,
    capacityL: live.capacityL ?? settings.tankCapacityL,
    heightCm: live.heightCm ?? settings.tankHeightCm,
    todayL: live.todayL,
    todayStartPct: today?.startPct ?? null,
    todayRefills: today?.refills ?? 0,
    monthL: live.monthL,
    avgL: live.avgL,
    remainingHours: remainingHours(),
    sensorOk: live.sensorOk,
    deviceStatus: live.deviceStatus,
    lastSync: live.lastSync,
    error: live.error,
    levelSeries,
    serverTime: new Date().toISOString(),
  });
});

app.get('/api/history', (req, res) => {
  const rows = Object.entries(history)
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(-60)
    .map(([date, r]) => ({ date, ...r }));
  res.json(rows);
});

app.get('/api/stats', (req, res) => {
  res.json({ week: weekSummary(), month: monthSummary(), remainingHours: remainingHours() });
});

app.get('/api/notifications', (req, res) => res.json(notifications));

app.post('/api/notifications/read', (req, res) => {
  const ids = req.body?.ids;   // array of ids, or "all"
  notifications = notifications.map((n) =>
    ids === 'all' || (Array.isArray(ids) && ids.includes(n.id)) ? { ...n, read: true } : n
  );
  dirty.notifications = true;
  res.json({ ok: true });
});

app.get('/api/settings', (req, res) => res.json(settings));

app.post('/api/settings', async (req, res) => {
  try {
    const changes = cleanSettings(req.body || {});
    settings = { ...settings, ...changes, custom: { ...settings.custom, ...(changes.custom || {}) } };
    saveSettings();
    const synced = await pushToBlynk(settings);
    res.json({ ok: true, settings, blynkSynced: synced });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/settings/reset', async (req, res) => {
  settings = { ...DEFAULT_SETTINGS, custom: { ...DEFAULT_SETTINGS.custom } };
  saveSettings();
  const synced = await pushToBlynk(settings);
  res.json({ ok: true, settings, blynkSynced: synced });
});

// ---------- Background tasks ----------
setInterval(() => {
  if (dirty.notifications) { writeJSON(FILE.notifications, notifications); dirty.notifications = false; }
  if (dirty.history) { writeJSON(FILE.history, history); dirty.history = false; }
}, SAVE_MS);

function flushAndExit() {
  writeJSON(FILE.notifications, notifications);
  writeJSON(FILE.history, history);
  process.exit(0);
}
process.on('SIGINT', flushAndExit);
process.on('SIGTERM', flushAndExit);

poll();
setInterval(poll, POLL_MS);

app.listen(PORT, () => {
  console.log(`AquaSense running at http://localhost:${PORT}`);
});