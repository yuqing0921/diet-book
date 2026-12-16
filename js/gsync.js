// Google 試算表同步（做法跟 Money Book 相同）
// - 用 Google 登入（只要求 drive.file 權限：只能碰這個 App 自己建立的檔案）
// - 自動建立一份「飲食紀錄 App 資料」試算表，App 有變更就把資料整份寫上去
// - 換手機時可以從試算表還原
import * as S from './store.js';
import { GOOGLE_CLIENT_ID } from './config.js';
import { APP_VERSION } from './version.js';

const KEY = 'dietbook.gsync';
const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const SHEET_NAME = '飲食紀錄 App 資料';
const TABS = ['每日總結', '飲食紀錄', '飲水紀錄', '個人資料', '設定'];
const SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets';
const DRIVE = 'https://www.googleapis.com/drive/v3/files';

const HEAD_DAY = ['日期', '總熱量kcal', '熱量目標kcal', '喝水ml', '建議水量ml', '水分', '飲料ml', '飲料糖g', '糖上限g', '飲料', '體重kg', 'BMI'];
const HEAD_FOOD = ['日期', '餐別', '品項', '份數', '熱量kcal', '備註', '編號', '建立時間'];
const HEAD_DRINK = ['日期', '品項', '容量ml', '糖g', '熱量kcal', '計入水分', '編號', '建立時間'];
const HEAD_BODY = ['日期', '身高cm', '體重kg', 'BMI', '判定', '每日建議水量ml'];

let st = load();
// status: off（沒連線）/ idle（已同步）/ pending（有變更等同步）/ syncing / need-login / conflict / error
let status = st.sheetId ? (st.pending ? 'pending' : 'idle') : 'off';
let lastError = '';
let timer = null;
let busy = false;
const listeners = [];

function load() {
  try { return { deviceId: Math.random().toString(36).slice(2, 10), ...JSON.parse(localStorage.getItem(KEY) || '{}') }; }
  catch (e) { return { deviceId: Math.random().toString(36).slice(2, 10) }; }
}
function persist() { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch (e) { /* ignore */ } }
function setStatus(s, err = '') { status = s; lastError = err; listeners.forEach((fn) => { try { fn(); } catch (e) { /* ignore */ } }); }

export const onStatus = (fn) => listeners.push(fn);
export const info = () => ({
  status, error: lastError, connected: !!st.sheetId,
  url: st.sheetId ? 'https://docs.google.com/spreadsheets/d/' + st.sheetId : '',
  lastSync: st.lastSync || 0, pending: !!st.pending
});

// ---------------- 登入 ----------------
let gisLoading = null;
function loadGis() {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  if (!gisLoading) {
    gisLoading = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'https://accounts.google.com/gsi/client';
      s.onload = resolve;
      s.onerror = () => { gisLoading = null; reject(new Error('連不上 Google，請確認網路')); };
      document.head.appendChild(s);
    });
  }
  return gisLoading;
}
// 先把 Google 的登入程式載好，按下按鈕時才能馬上跳出登入視窗
export function preload() { loadGis().catch(() => {}); }

const tokenValid = () => st.token && st.exp && Date.now() < st.exp - 60000;

// 必須由使用者點按鈕觸發（瀏覽器才會讓 Google 的登入視窗跳出來）
async function signIn() {
  await loadGis();
  return new Promise((resolve, reject) => {
    const tc = window.google.accounts.oauth2.initTokenClient({
      client_id: GOOGLE_CLIENT_ID, scope: SCOPE,
      callback: (resp) => {
        if (resp.error) return reject(new Error(resp.error === 'access_denied' ? '你取消了授權' : 'Google 登入失敗：' + resp.error));
        if (resp.scope && !resp.scope.split(' ').includes(SCOPE)) return reject(new Error('登入時請勾選「查看、編輯這個應用程式建立的檔案」那一項'));
        st.token = resp.access_token;
        st.exp = Date.now() + (Number(resp.expires_in) || 3600) * 1000;
        persist(); resolve();
      },
      error_callback: (err) => reject(new Error(err?.type === 'popup_closed' ? '登入視窗被關掉了' : err?.type === 'popup_failed_to_open' ? '登入視窗被瀏覽器擋住了，請允許彈出視窗' : 'Google 登入失敗'))
    });
    tc.requestAccessToken({ prompt: st.sheetId ? '' : 'consent' });
  });
}

class ApiError extends Error { constructor(code, msg) { super(msg); this.status = code; } }

async function api(url, opts = {}) {
  if (!tokenValid()) throw new ApiError(401, '需要重新登入 Google');
  const res = await fetch(url, { ...opts, headers: { Authorization: 'Bearer ' + st.token, ...(opts.body ? { 'Content-Type': 'application/json' } : {}) } });
  if (res.status === 401) { st.token = null; persist(); throw new ApiError(401, '需要重新登入 Google'); }
  if (!res.ok) {
    let msg = '';
    try { msg = (await res.json()).error?.message || ''; } catch (e) { /* ignore */ }
    throw new ApiError(res.status, msg || 'Google 回應錯誤（' + res.status + '）');
  }
  return res.status === 204 ? null : res.json();
}

// ---------------- 試算表 ----------------
async function findSheet() {
  const q = encodeURIComponent(`name='${SHEET_NAME}' and mimeType='application/vnd.google-apps.spreadsheet' and trashed=false`);
  const r = await api(`${DRIVE}?q=${q}&fields=files(id,name,modifiedTime)&orderBy=modifiedTime desc&pageSize=5`);
  return r.files && r.files[0] ? r.files[0].id : null;
}

async function ensureTabs() {
  const r = await api(`${SHEETS}/${st.sheetId}?fields=sheets.properties.title`);
  const have = (r.sheets || []).map((s) => s.properties.title);
  const missing = TABS.filter((t) => !have.includes(t));
  if (missing.length) {
    await api(`${SHEETS}/${st.sheetId}:batchUpdate`, { method: 'POST', body: JSON.stringify({
      requests: missing.map((title) => ({ addSheet: { properties: { title, gridProperties: { frozenRowCount: 1 } } } }))
    }) });
  }
}

async function ensureSpreadsheet() {
  if (st.sheetId) {
    try { await ensureTabs(); return; }
    catch (e) { if (!(e instanceof ApiError) || (e.status !== 404 && e.status !== 403)) throw e; st.sheetId = null; }
  }
  st.sheetId = await findSheet();
  if (st.sheetId) { await ensureTabs(); }
  else {
    const r = await api(SHEETS, { method: 'POST', body: JSON.stringify({
      properties: { title: SHEET_NAME, locale: 'zh_TW', timeZone: 'Asia/Taipei' },
      sheets: TABS.map((title) => ({ properties: { title, gridProperties: { frozenRowCount: 1 } } }))
    }) });
    st.sheetId = r.spreadsheetId;
  }
  persist();
}

function buildTables() {
  const db = S.snapshot(), now = Date.now();
  const iso = (ts) => (ts ? new Date(ts).toISOString() : '');
  const byDate = (a, b) => (a.date === b.date ? (a.ts || 0) - (b.ts || 0) : a.date < b.date ? -1 : 1);
  const days = S.dates().map((d) => {
    const s = S.day(d).summary;
    return [d, s.kcal, s.kcalTarget || '', s.water, s.waterTarget, s.waterOk ? '達標' : '不足',
            s.drinkMl, s.sugar, s.sugarLimit, s.sugarOver ? '超標' : '正常', s.weight || '', s.bmi || ''];
  });
  return {
    now,
    days: [HEAD_DAY, ...days],
    foods: [HEAD_FOOD, ...db.foods.sort(byDate).map((f) => [f.date, f.meal, f.name, f.qty, f.kcal, f.note, f.id, iso(f.ts)])],
    drinks: [HEAD_DRINK, ...db.drinks.sort(byDate).map((d) => [d.date, d.name, d.ml, d.sugar, d.kcal, d.hydrate ? '是' : '否', d.id, iso(d.ts)])],
    body: [HEAD_BODY, ...db.body.map((b) => { const v = S.bmi(b.height, b.weight); return [b.date, b.height, b.weight, v, S.bmiStatus(v), Math.round(b.weight * db.settings.mlPerKg)]; })],
    settings: [
      ['最後同步時間戳', now], ['最後同步裝置', st.deviceId], ['最後同步時間', new Date(now).toLocaleString('zh-TW')],
      ['每公斤喝水ml', db.settings.mlPerKg], ['飲料糖上限g', db.settings.sugarLimit], ['每日熱量目標kcal', db.settings.kcalTarget || ''], ['每杯水ml', db.settings.waterUnit || 400],
      ['性別', db.settings.sex === 'm' ? '男' : db.settings.sex === 'f' ? '女' : ''], ['出生年', db.settings.birthYear || ''], ['活動量係數', db.settings.activity || 1.375],
      ['熱量目標方向', { lose: '減重', keep: '維持', gain: '增重' }[db.settings.goal] || '維持'],
      ['App 版本', APP_VERSION]
    ]
  };
}

async function readTabs(ranges) {
  const qs = ranges.map((r) => 'ranges=' + encodeURIComponent(r)).join('&');
  const r = await api(`${SHEETS}/${st.sheetId}/values:batchGet?${qs}&valueRenderOption=UNFORMATTED_VALUE`);
  return (r.valueRanges || []).map((v) => v.values || []);
}

async function remoteMeta() {
  const [rows] = await readTabs(['設定!A1:B30']);
  const m = {};
  rows.forEach(([k, v]) => { m[k] = v; });
  return { stamp: Number(m['最後同步時間戳']) || 0, device: m['最後同步裝置'] || '', map: m };
}

async function push(force) {
  await ensureSpreadsheet();
  if (!force) {
    const meta = await remoteMeta();
    // 試算表被另一支手機更新過 → 先停下來問
    if (meta.stamp && meta.device && meta.device !== st.deviceId && meta.stamp > (st.lastSync || 0)) {
      const err = new Error('試算表被另一台裝置更新過'); err.conflict = true; throw err;
    }
  }
  const t = buildTables();
  await api(`${SHEETS}/${st.sheetId}/values:batchClear`, { method: 'POST', body: JSON.stringify({ ranges: TABS }) });
  await api(`${SHEETS}/${st.sheetId}/values:batchUpdate`, { method: 'POST', body: JSON.stringify({
    valueInputOption: 'RAW', // RAW：備註裡就算有 = 或 + 開頭的字也不會被當成公式
    data: [
      { range: '每日總結!A1', values: t.days }, { range: '飲食紀錄!A1', values: t.foods }, { range: '飲水紀錄!A1', values: t.drinks },
      { range: '個人資料!A1', values: t.body }, { range: '設定!A1', values: t.settings }
    ]
  }) });
  st.lastSync = t.now; st.pending = false; persist();
}

// 從試算表還原：用試算表的內容取代這支手機上的資料
async function pull() {
  await ensureSpreadsheet();
  const meta = await remoteMeta();
  const [foods, drinks, body] = await readTabs(['飲食紀錄!A2:H', '飲水紀錄!A2:H', '個人資料!A2:C']);
  const str = (v) => (v == null ? '' : String(v));
  const ts = (v) => Date.parse(v) || 0;
  S.replaceAll({
    custom: S.snapshot().custom, // 自己記的店家品項只存在手機上，還原時保留
    settings: { mlPerKg: Number(meta.map['每公斤喝水ml']) || 30, sugarLimit: Number(meta.map['飲料糖上限g']) || 50, kcalTarget: Number(meta.map['每日熱量目標kcal']) || 0, waterUnit: Number(meta.map['每杯水ml']) || 400,
      sex: meta.map['性別'] === '男' ? 'm' : meta.map['性別'] === '女' ? 'f' : '', birthYear: Number(meta.map['出生年']) || 0, activity: Number(meta.map['活動量係數']) || 1.375,
      goal: { 減重: 'lose', 維持: 'keep', 增重: 'gain' }[meta.map['熱量目標方向']] || 'keep' },
    body: body.filter((r) => r[0] && r[2]).map((r) => ({ date: str(r[0]).slice(0, 10), height: Number(r[1]) || 0, weight: Number(r[2]) || 0 })),
    foods: foods.filter((r) => r[0] && r[2]).map((r, i) => ({ date: str(r[0]).slice(0, 10), meal: str(r[1]), name: str(r[2]), qty: Number(r[3]) || 1, kcal: Number(r[4]) || 0, note: str(r[5]), id: str(r[6]) || 'f' + i, ts: ts(r[7]) })),
    drinks: drinks.filter((r) => r[0] && r[2]).map((r, i) => ({ date: str(r[0]).slice(0, 10), name: str(r[1]), ml: Number(r[2]) || 0, sugar: Number(r[3]) || 0, kcal: Number(r[4]) || 0, hydrate: r[5] === '是', id: str(r[6]) || 'd' + i, ts: ts(r[7]) }))
  }, true);
  st.lastSync = Date.now(); st.pending = false; persist();
}

async function run(job, { interactive }) {
  if (busy) return;
  busy = true;
  try {
    if (!tokenValid()) {
      if (!interactive) { setStatus('need-login'); return; }
      await signIn();
    }
    setStatus('syncing');
    const out = await job();
    setStatus('idle');
    return out;
  } catch (e) {
    if (e.conflict) setStatus('conflict');
    else if (e instanceof ApiError && e.status === 401) setStatus('need-login');
    else if (e instanceof TypeError && st.sheetId) setStatus('pending', '目前連不上網路，連上後會自動同步');
    else setStatus(st.sheetId ? 'error' : 'off', e.message || String(e));
    if (interactive) throw e;
  } finally { busy = false; }
}

// 第一次連線：登入 → 找到或建立試算表。回傳 'new'（新建並已上傳）或 'existing'（雲端已有資料，要問使用者）
export async function connect() {
  let had = false;
  await run(async () => {
    await ensureSpreadsheet();
    had = !!(await remoteMeta()).stamp;
    if (!had) await push(true);
  }, { interactive: true });
  if (had) setStatus('conflict');
  return had ? 'existing' : 'new';
}
export const syncNow = (force = false) => run(() => push(force), { interactive: true });
export const restore = () => run(() => pull(), { interactive: true });
export function disconnect() {
  const token = st.token;
  st = { deviceId: st.deviceId };
  persist(); setStatus('off');
  if (token && window.google?.accounts?.oauth2) { try { window.google.accounts.oauth2.revoke(token); } catch (e) { /* ignore */ } }
}

// App 資料有變更 → 幾秒後自動同步（登入過期時改成提醒）
export function notifyChange() {
  if (!st.sheetId) return;
  st.pending = true; persist();
  if (status === 'conflict') return;
  if (status !== 'syncing') setStatus(tokenValid() ? 'pending' : 'need-login');
  clearTimeout(timer);
  timer = setTimeout(() => { if (st.pending && status !== 'conflict') run(() => push(false), { interactive: false }); }, 2500);
}

export function start() {
  S.onChange(notifyChange);
  if (st.sheetId && st.pending) {
    if (tokenValid()) notifyChange(); else setStatus('need-login');
  }
  window.addEventListener('online', () => { if (st.sheetId && st.pending && tokenValid()) notifyChange(); });
}
