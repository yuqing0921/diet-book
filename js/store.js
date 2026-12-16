// 資料都存在瀏覽器的 localStorage。金鑰用 dietbook. 開頭，不會跟同網域的 Money Book 打架。
const KEY = 'dietbook.data';
const DEFAULT_WATER = 2000; // 還沒填體重時的每日水量目標 (ml)
const listeners = [];
let db = load();

function normalize(d) {
  d = d || {};
  return {
    settings: { mlPerKg: 30, sugarLimit: 50, kcalTarget: 0, waterUnit: 400, ...(d.settings || {}) },
    body: Array.isArray(d.body) ? d.body : [],     // [{date, height, weight}]，依日期排序
    foods: Array.isArray(d.foods) ? d.foods : [],  // [{id, date, meal, name, qty, kcal, note, ts}]
    drinks: Array.isArray(d.drinks) ? d.drinks : [], // [{id, date, name, ml, sugar, kcal, hydrate, ts}]
    custom: (Array.isArray(d.custom) ? d.custom : []).map((c) => (c.store === '麵食主義' ? { ...c, store: '麵食' } : c)) // 店家改過名字，舊的跟著改。 在某家店自己輸入過的品項 [{store, kind, name, kcal, ml, sugar}]
  };
}
function load() { try { return normalize(JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) { return normalize(); } }
function save(silent) {
  try { localStorage.setItem(KEY, JSON.stringify(db)); } catch (e) { /* 空間滿了就只留在記憶體 */ }
  if (!silent) listeners.forEach((fn) => { try { fn(); } catch (e) { /* ignore */ } });
}
const num = (v) => { const n = parseFloat(v); return isFinite(n) && n > 0 ? n : 0; };
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

export const onChange = (fn) => listeners.push(fn);
export function today() { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); }

export const bmi = (h, w) => (h > 0 && w > 0 ? Math.round(w / Math.pow(h / 100, 2) * 10) / 10 : 0);
export const bmiStatus = (b) => (!b ? '' : b < 18.5 ? '過輕' : b < 24 ? '正常' : b < 27 ? '過重' : '肥胖'); // 台灣國健署的分級

export const settings = () => db.settings;
// 那一天適用的身高體重：當天或之前最近的一筆；都沒有就用最早的一筆
export function bodyAt(date) {
  let hit = null;
  for (const b of db.body) { if (b.date <= date) hit = b; }
  return hit || db.body[0] || null;
}
export function targets(date) {
  const b = bodyAt(date);
  return {
    water: b ? Math.round(b.weight * db.settings.mlPerKg) : DEFAULT_WATER,
    sugar: db.settings.sugarLimit,
    kcal: db.settings.kcalTarget
  };
}

export function saveProfile(p, date) {
  const h = num(p.height), w = num(p.weight);
  if (!h || !w) throw new Error('請填身高和體重');
  db.settings = { ...db.settings, mlPerKg: num(p.mlPerKg) || 30, sugarLimit: num(p.sugarLimit) || 50, kcalTarget: num(p.kcalTarget) };
  db.body = db.body.filter((b) => b.date !== date).concat({ date, height: h, weight: w }).sort((a, b) => (a.date < b.date ? -1 : 1));
  save();
}
export function addFood(f) {
  const name = String(f.name || '').trim();
  if (!name) throw new Error('請填品項');
  db.foods.push({ id: newId(), date: f.date, meal: f.meal || '', name, qty: num(f.qty) || 1, kcal: Math.round(num(f.kcal)), note: String(f.note || '').trim(), ts: Date.now() });
  save();
}
export function addDrink(d) {
  const ml = num(d.ml);
  if (!ml) throw new Error('請填容量');
  db.drinks.push({ id: newId(), date: d.date, name: String(d.name || '').trim() || '水', ml, sugar: num(d.sugar), kcal: Math.round(num(d.kcal)), hydrate: !!d.hydrate, ts: Date.now() });
  save();
}
export function remove(kind, id) {
  const k = kind === 'food' ? 'foods' : 'drinks';
  db[k] = db[k].filter((x) => x.id !== id);
  save();
}

// 一天的明細和統計
export function day(date) {
  const foods = db.foods.filter((x) => x.date === date);
  const drinks = db.drinks.filter((x) => x.date === date);
  const t = targets(date), b = bodyAt(date);
  let kcal = 0, water = 0, drinkMl = 0, drinkKcal = 0, drinkCount = 0, sugar = 0;
  foods.forEach((f) => { kcal += f.kcal; });
  drinks.forEach((d) => { kcal += d.kcal; sugar += d.sugar; if (d.hydrate) water += d.ml; else { drinkMl += d.ml; drinkKcal += d.kcal; drinkCount += 1; } }); // 水以外都算飲料
  sugar = Math.round(sugar * 10) / 10;
  return {
    date, foods, drinks,
    summary: { kcal, kcalTarget: t.kcal, water, waterTarget: t.water, waterOk: water >= t.water,
               drinkMl, drinkKcal, drinkCount, sugar, sugarLimit: t.sugar, sugarOver: sugar > t.sugar,
               weight: b ? b.weight : 0, bmi: b ? bmi(b.height, b.weight) : 0 }
  };
}
// 有紀錄的日期，新的在前
export function dates() {
  const set = new Set();
  db.foods.forEach((x) => set.add(x.date)); db.drinks.forEach((x) => set.add(x.date));
  return [...set].sort().reverse();
}
export const snapshot = () => JSON.parse(JSON.stringify(db));
export function replaceAll(data, silent) { db = normalize(data); save(silent); }

// 身高體重紀錄（每天一筆，同一天重存會覆蓋）與目標設定，分開存
export const bodyLog = () => db.body.slice();
export function saveBody(p, date) {
  const h = num(p.height), w = num(p.weight);
  if (!h || !w) throw new Error('請填身高和體重');
  db.body = db.body.filter((b) => b.date !== date).concat({ date, height: h, weight: w }).sort((a, b) => (a.date < b.date ? -1 : 1));
  save();
}
export function removeBody(date) { db.body = db.body.filter((b) => b.date !== date); save(); }
export function saveSettings(p) {
  db.settings = { ...db.settings, mlPerKg: num(p.mlPerKg) || 30, sugarLimit: num(p.sugarLimit) || 50, kcalTarget: Math.round(num(p.kcalTarget)),
    waterUnit: Math.round(num(p.waterUnit)) || db.settings.waterUnit || 400 };
  save();
}
export const find = (kind, id) => (kind === 'food' ? db.foods : db.drinks).find((x) => x.id === id) || null;

// 在某家店輸入過、內建清單沒有的品項：記下來，下次選這家店就會出現在商品選單裡
export const customItems = (store, kind) => db.custom.filter((c) => c.store === store && c.kind === kind);
export function rememberItem(item) {
  db.custom = db.custom.filter((c) => !(c.store === item.store && c.kind === item.kind && c.name === item.name)).concat(item);
  save(true);
}

// 修改一筆紀錄（有給日期就一起改）
export function update(kind, id, p) {
  const x = find(kind, id); if (!x) throw new Error('找不到這筆紀錄');
  const name = String(p.name || '').trim();
  if (!name) throw new Error('請填品項');
  if (/^\d{4}-\d{2}-\d{2}$/.test(p.date || '')) x.date = p.date;
  if (kind === 'food') Object.assign(x, { meal: p.meal || x.meal, name, qty: num(p.qty) || 1, kcal: Math.round(num(p.kcal)), note: String(p.note || '').trim() });
  else {
    if (!num(p.ml)) throw new Error('請填容量');
    Object.assign(x, { name, ml: num(p.ml), sugar: num(p.sugar), kcal: Math.round(num(p.kcal)), hydrate: !!p.hydrate });
  }
  save();
}
