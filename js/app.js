// 畫面與操作。資料在 store.js，Google 同步在 gsync.js。
import * as S from './store.js';
import * as G from './gsync.js';
import { FOODS, DRINKS } from './foods.js';
import { APP_VERSION } from './version.js';

const $ = (id) => document.getElementById(id);
const foodForm = $('foodForm'), drinkForm = $('drinkForm'), profileForm = $('profileForm');
const curDate = () => $('dateInput').value || S.today();

let toastTimer;
function toast(msg) {
  const t = $('toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 2400);
}
// 包一層：出錯時用提示訊息告訴使用者
function attempt(fn, okMsg) {
  try { fn(); if (okMsg) toast(okMsg); return true; } catch (e) { toast(e.message || String(e)); return false; }
}

// ---------------- 當日總結與清單 ----------------
const pct = (v, max) => (max > 0 ? Math.min(100, Math.round(v / max * 100)) : 0);
function setBar(id, v, max, over) { const b = $(id); b.firstElementChild.style.width = pct(v, max) + '%'; b.classList.toggle('over', !!over); }
function setBadge(id, text, cls) { const b = $(id); b.textContent = text; b.className = 'badge' + (cls ? ' ' + cls : ''); b.hidden = !text; }
const round1 = (n) => Math.round(n * 10) / 10;

function renderDay() {
  const d = S.day(curDate()), s = d.summary;

  $('kcalVal').textContent = s.kcal;
  $('kcalSub').textContent = s.kcalTarget ? '/ ' + s.kcalTarget + ' kcal' : 'kcal';
  setBar('kcalBar', s.kcal, s.kcalTarget, s.kcalTarget && s.kcal > s.kcalTarget);
  if (s.kcalTarget) {
    const left = s.kcalTarget - s.kcal;
    setBadge('kcalBadge', left >= 0 ? '還可以吃 ' + left : '超過 ' + (-left), left >= 0 ? '' : 'bad');
  } else setBadge('kcalBadge', '');

  $('waterVal').textContent = s.water;
  $('waterSub').textContent = '/ ' + s.waterTarget + ' ml';
  setBar('waterBar', s.water, s.waterTarget);
  setBadge('waterBadge', s.waterOk ? '達標' : '還差 ' + (s.waterTarget - s.water) + ' ml', s.waterOk ? '' : 'info');

  $('sugarVal').textContent = s.sugar;
  $('sugarSub').textContent = '/ ' + s.sugarLimit + ' g　飲料共 ' + s.drinkMl + ' ml';
  setBar('sugarBar', s.sugar, s.sugarLimit, s.sugarOver);
  setBadge('sugarBadge', s.sugarOver ? '超標 ' + round1(s.sugar - s.sugarLimit) + ' g' : '正常', s.sugarOver ? 'bad' : '');

  list('drinkItems', 'drinkEmpty', d.drinks, 'drink', (x) => ({
    title: x.name, num: x.ml + ' ml',
    sub: [x.sugar ? '糖 ' + x.sugar + ' g' : '', x.kcal ? x.kcal + ' kcal' : '', x.hydrate ? '計入水分' : ''].filter(Boolean).join('・')
  }));
  list('foodItems', 'foodEmpty', d.foods, 'food', (x) => ({
    title: x.name + (x.qty && x.qty !== 1 ? ' ×' + x.qty : ''), num: x.kcal + ' kcal', sub: [x.meal, x.note].filter(Boolean).join('・')
  }));
}

function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }

function list(ulId, emptyId, items, kind, view) {
  const ul = $(ulId); ul.textContent = '';
  $(emptyId).hidden = items.length > 0;
  items.forEach((it) => {
    const v = view(it), li = el('li'), t = el('div', 't', v.title);
    if (v.sub) t.appendChild(el('small', '', v.sub));
    const del = el('button', '', '刪除'); del.type = 'button'; del.setAttribute('aria-label', '刪除 ' + v.title);
    del.onclick = () => attempt(() => S.remove(kind, it.id), '已刪除');
    li.append(t, el('span', 'n', v.num), del); ul.appendChild(li);
  });
}

function renderHistory() {
  const ul = $('history'); ul.textContent = '';
  const days = S.dates().slice(0, 14);
  $('historyEmpty').hidden = days.length > 0;
  days.forEach((date) => {
    const s = S.day(date).summary, li = el('li');
    li.append(el('div', 't', date + '　' + s.kcal + ' kcal'),
      el('span', 'badge' + (s.waterOk ? '' : ' info'), s.waterOk ? '水分達標' : '水分不足'),
      el('span', 'badge' + (s.sugarOver ? ' bad' : ''), s.sugarOver ? '飲料超標' : '飲料正常'));
    li.onclick = () => { $('dateInput').value = date; renderDay(); window.scrollTo({ top: 0 }); };
    ul.appendChild(li);
  });
}

// ---------------- 個人資料 ----------------
function renderProfile() {
  const b = S.bodyAt(S.today()), st = S.settings();
  if (document.activeElement && profileForm.contains(document.activeElement)) return; // 正在輸入就不要蓋掉
  profileForm.height.value = b ? b.height : ''; profileForm.weight.value = b ? b.weight : '';
  profileForm.mlPerKg.value = st.mlPerKg; profileForm.sugarLimit.value = st.sugarLimit; profileForm.kcalTarget.value = st.kcalTarget || '';
  if (b) { const v = S.bmi(b.height, b.weight); setBadge('profileBadge', 'BMI ' + v + ' ' + S.bmiStatus(v), 'info'); }
  else { setBadge('profileBadge', '尚未設定', 'info'); $('profileBox').open = true; }
  previewProfile();
}
function previewProfile() {
  const h = +profileForm.height.value, w = +profileForm.weight.value, k = +profileForm.mlPerKg.value || 30;
  const v = S.bmi(h, w);
  $('profilePreview').textContent = v
    ? 'BMI ' + v + '（' + S.bmiStatus(v) + '）・每日建議水量 ' + Math.round(w * k) + ' ml'
    : '填身高體重後會算出 BMI 和每日建議水量。';
}

// ---------------- Google 同步 ----------------
const STATUS_TEXT = { off: '未連線', idle: '已同步', pending: '等待同步', syncing: '同步中…', 'need-login': '需要重新登入', conflict: '需要你決定', error: '同步失敗' };

function syncButton(label, cls, fn) {
  const b = el('button', cls, label); b.type = 'button';
  b.onclick = async () => { b.disabled = true; try { await fn(); } catch (e) { toast(e.message || String(e)); } finally { b.disabled = false; } };
  return b;
}
function renderSync() {
  const i = G.info(), box = $('syncActions');
  setBadge('syncBadge', STATUS_TEXT[i.status] || i.status, i.status === 'idle' ? '' : i.status === 'error' || i.status === 'conflict' || i.status === 'need-login' ? 'warn' : 'info');
  box.textContent = '';
  const text = $('syncText'); text.textContent = '';

  if (!i.connected) {
    text.textContent = '用 Google 登入後，資料會自動同步到你自己雲端硬碟裡的「飲食紀錄 App 資料」試算表。App 只碰得到它自己建立的檔案。';
    box.append(syncButton('連接 Google 試算表', '', async () => {
      const r = await G.connect();
      toast(r === 'new' ? '已連接，資料已上傳' : '試算表裡已經有資料，請選擇要用哪一邊');
    }));
  } else {
    const last = i.lastSync ? '上次同步：' + new Date(i.lastSync).toLocaleString('zh-TW') : '還沒同步過';
    text.append(i.status === 'conflict' ? '試算表和這支手機的資料不一樣，請選一邊保留。' : (i.error || last) + '　');
    const a = el('a', '', '開啟試算表'); a.href = i.url; a.target = '_blank'; a.rel = 'noopener'; text.append(a);
    if (i.status === 'conflict') {
      box.append(syncButton('用試算表的資料（取代這支手機）', '', async () => { await G.restore(); renderAll(); toast('已從試算表還原'); }),
                 syncButton('用這支手機的資料（覆蓋試算表）', 'plain', async () => { await G.syncNow(true); toast('已同步'); }));
    } else {
      box.append(syncButton(i.status === 'need-login' ? '重新登入並同步' : '立即同步', '', async () => { await G.syncNow(); toast('已同步'); }),
                 syncButton('從試算表還原', 'plain', async () => { await G.restore(); renderAll(); toast('已從試算表還原'); }));
    }
    box.append(syncButton('中斷連線', 'risky', async () => { G.disconnect(); toast('已中斷，試算表會留在雲端硬碟'); }));
  }

  // 需要使用者處理時，在最上面放一條提醒
  const bar = $('syncBar');
  const msg = i.status === 'need-login' ? 'Google 登入過期了，點這裡重新登入並同步'
    : i.status === 'conflict' ? '試算表被另一台裝置更新過，點這裡選擇要保留哪一邊'
    : i.status === 'error' ? '同步失敗：' + i.error : '';
  bar.textContent = msg; bar.hidden = !msg;
}
$('syncBar').onclick = async () => {
  if (G.info().status === 'need-login') { try { await G.syncNow(); toast('已同步'); } catch (e) { toast(e.message || String(e)); } }
  else { $('syncBox').open = true; $('syncBox').scrollIntoView({ block: 'center' }); }
};

// ---------------- 表單 ----------------
function fillList(id, obj) { Object.keys(obj).forEach((k) => { const o = document.createElement('option'); o.value = k; $(id).appendChild(o); }); }
fillList('foodList', FOODS); fillList('drinkList', DRINKS);

function autoKcal() {
  const base = FOODS[foodForm.name.value.trim()];
  if (base) foodForm.kcal.value = Math.round(base * (+foodForm.qty.value || 1));
}
foodForm.name.addEventListener('input', autoKcal);
foodForm.qty.addEventListener('input', autoKcal);

drinkForm.name.addEventListener('input', () => {
  const d = DRINKS[drinkForm.name.value.trim()];
  if (!d) return;
  drinkForm.ml.value = d[0]; drinkForm.sugar.value = d[1]; drinkForm.kcal.value = d[2];
  drinkForm.hydrate.checked = d[1] === 0 && !/啤酒/.test(drinkForm.name.value);
});
drinkForm.sugar.addEventListener('input', () => { if (+drinkForm.sugar.value > 0) drinkForm.hydrate.checked = false; });

foodForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const ok = attempt(() => S.addFood({ date: curDate(), meal: foodForm.meal.value, name: foodForm.name.value, qty: foodForm.qty.value, kcal: foodForm.kcal.value, note: foodForm.note.value }), '已記錄');
  if (ok) { const meal = foodForm.meal.value; foodForm.reset(); foodForm.meal.value = meal; }
});
drinkForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const ok = attempt(() => S.addDrink({ date: curDate(), name: drinkForm.name.value, ml: drinkForm.ml.value, sugar: drinkForm.sugar.value, kcal: drinkForm.kcal.value, hydrate: drinkForm.hydrate.checked }), '已記錄');
  if (ok) drinkForm.reset();
});
document.querySelectorAll('[data-water]').forEach((b) => {
  b.addEventListener('click', () => attempt(() => S.addDrink({ date: curDate(), name: '水', ml: b.dataset.water, hydrate: true }), '水 +' + b.dataset.water + ' ml'));
});
profileForm.addEventListener('input', previewProfile);
profileForm.addEventListener('submit', (e) => {
  e.preventDefault();
  document.activeElement && document.activeElement.blur();
  const ok = attempt(() => S.saveProfile({ height: profileForm.height.value, weight: profileForm.weight.value, mlPerKg: profileForm.mlPerKg.value,
    sugarLimit: profileForm.sugarLimit.value, kcalTarget: profileForm.kcalTarget.value }, S.today()), '個人資料已儲存');
  if (ok) $('profileBox').open = false;
});
$('dateInput').addEventListener('change', renderDay);
$('syncBox').addEventListener('toggle', () => { if ($('syncBox').open) G.preload(); });

// ---------------- 啟動 ----------------
function renderAll() { renderDay(); renderHistory(); renderProfile(); }
$('dateInput').value = S.today();
$('versionText').textContent = '版本 ' + APP_VERSION + '・資料存在這支手機的瀏覽器裡';
S.onChange(renderAll);
G.onStatus(renderSync);
G.start();
renderAll(); renderSync();

// ---------------- 離線快取與換版 ----------------
// 新版的 service worker 在背景把檔案抓齊並接管後，這裡會收到 controllerchange，請使用者點一下重新載入。
// 回到前景時主動檢查一次，因為 iPhone 主畫面 App 從背景回來不算重新開啟。
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('./sw.js').then((reg) => {
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); });
  }).catch(() => {});
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadController) $('updateBar').hidden = false; });
  $('updateBar').onclick = () => location.reload();
}
