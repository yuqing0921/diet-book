// 畫面與操作。資料在 store.js，Google 同步在 gsync.js。
// 四個分頁（今日、紀錄、身體、設定）加中間的新增鈕；新增是一整頁，單筆明細用從底部滑上來的面板。
import * as S from './store.js';
import * as G from './gsync.js';
import { FOODS, DRINKS } from './foods.js';
import { STORES, SWEETNESS } from './stores.js';
import { APP_VERSION } from './version.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n) => Number(n || 0).toLocaleString('en-US');
const round1 = (n) => Math.round(n * 10) / 10;
const pct = (v, max) => (max > 0 ? Math.max(0, Math.min(100, Math.round(v / max * 100))) : 0);
const MEALS = ['早餐', '午餐', '晚餐', '點心', '宵夜'];
const WD = ['日', '一', '二', '三', '四', '五', '六'];

const state = { tab: 'home', date: S.today(), sheet: null, adding: null, updateReady: false };

const ICONS = {
  home: '<path d="M4 11l8-7 8 7v8a1 1 0 0 1-1 1h-4v-6h-6v6H5a1 1 0 0 1-1-1z"/>',
  history: '<path d="M5 20V11M12 20V4M19 20v-7"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  body: '<path d="M12 20s-7-4.4-7-9.6A4 4 0 0 1 12 8a4 4 0 0 1 7 2.4C19 15.6 12 20 12 20z"/>',
  settings: '<path d="M4 7h9M19 7h1M4 17h1M11 17h9"/><circle cx="16" cy="7" r="2.5"/><circle cx="8" cy="17" r="2.5"/>',
  down: '<path d="M6 9l6 6 6-6"/>',
  edit: '<path d="M4 20h4L18.5 9.5l-4-4L4 16v4zM13 7l4 4"/>',
  trash: '<path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13M10 11v5M14 11v5"/>',
  prev: '<path d="M15 5l-7 7 7 7"/>', next: '<path d="M9 5l7 7-7 7"/>'
};
const ic = (name) => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;

let toastTimer;
function toast(msg) {
  const t = $('toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 2400);
}
function attempt(fn, okMsg) {
  try { fn(); if (okMsg) toast(okMsg); return true; } catch (e) { toast(e.message || String(e)); return false; }
}

// ---------------- 日期 ----------------
function shift(date, days) { const d = new Date(date + 'T12:00:00'); d.setDate(d.getDate() + days); return d.toISOString().slice(0, 10); }
function dateLabel(date) {
  const d = new Date(date + 'T12:00:00');
  return `${d.getMonth() + 1}月${d.getDate()}日 週${WD[d.getDay()]}`;
}
function dateNote(date) {
  const t = S.today();
  return date === t ? '今天' : date === shift(t, -1) ? '昨天' : date === shift(t, 1) ? '明天' : date.slice(0, 4) + ' 年';
}
function defaultMeal() { const h = new Date().getHours(); return h < 10 ? '早餐' : h < 14 ? '午餐' : h < 17 ? '點心' : h < 21 ? '晚餐' : '宵夜'; }

// ---------------- 今日 ----------------
function noticeBars() {
  const i = G.info();
  const sync = i.status === 'need-login' ? 'Google 登入過期了，點這裡重新登入並同步'
    : i.status === 'conflict' ? '試算表被另一台裝置更新過，點這裡選擇要保留哪一邊'
    : i.status === 'error' ? '同步失敗：' + i.error : '';
  return (state.updateReady ? '<button class="notice" data-act="reload">新版已經準備好，點這裡重新載入</button>' : '')
    + (sync ? `<button class="notice warn" data-act="sync-attention">${esc(sync)}</button>` : '');
}

// 一筆紀錄的列：往左滑會露出修改、刪除兩顆按鈕；直接點是看明細
function row(kind, x, inner) {
  const id = esc(x.id), nm = esc(x.name);
  return `<div class="swipe">
    <div class="swipe-actions">
      <button data-act="edit" data-kind="${kind}" data-id="${id}" aria-label="修改 ${nm}">${ic('edit')}</button>
      <button class="del" data-act="delete-item" data-kind="${kind}" data-id="${id}" aria-label="刪除 ${nm}">${ic('trash')}</button>
    </div>
    <button class="list-item swipe-content" data-act="item" data-kind="${kind}" data-id="${id}">${inner}</button>
  </div>`;
}

function viewHome() {
  const d = S.day(state.date), s = d.summary;
  const left = s.kcalTarget - s.kcal;
  const kcalTag = !s.kcalTarget ? '' : left >= 0 ? `<span class="tag">還可以吃 ${fmt(left)}</span>` : `<span class="tag over">超過 ${fmt(-left)}</span>`;
  const cups = Array.from({ length: 8 }, (_, i) => {
    const fill = Math.max(0, Math.min(1, s.water / s.waterTarget * 8 - i));
    return `<div class="cup"><i style="height:${Math.round(fill * 100)}%"></i></div>`;
  }).join('');

  const foodRow = (f) => row('food', f, `
          <span class="dot">${esc(f.name.slice(0, 1))}</span>
          <span class="t">${esc(f.name)}${f.qty !== 1 ? ' ×' + f.qty : ''}${f.note ? `<small>${esc(f.note)}</small>` : ''}</span>
          <span class="n num">${fmt(f.kcal)} <small>kcal</small></span>`);
  const meals = MEALS.map((m) => {
    const items = d.foods.filter((f) => f.meal === m);
    if (!items.length) return '';
    const sum = items.reduce((a, f) => a + f.kcal, 0);
    return `<div class="section-title"><span>${m}</span><span class="num">${fmt(sum)} kcal</span></div>
      <section class="card flush">${items.map(foodRow).join('')}</section>`;
  }).join('');
  const other = d.foods.filter((f) => !MEALS.includes(f.meal));
  const drinks = d.drinks.length ? `<div class="section-title"><span>喝的</span><span class="num">${fmt(d.drinks.reduce((a, x) => a + x.ml, 0))} ml</span></div>
    <section class="card flush">${d.drinks.map((x) => row('drink', x, `
        <span class="dot ${x.hydrate ? 'water' : x.sugar > 0 ? 'over' : ''}">${x.hydrate ? '水' : x.sugar > 0 ? '糖' : '飲'}</span>
        <span class="t">${esc(x.name)}<small>${[x.sugar ? '糖 ' + x.sugar + ' g' : '', x.kcal ? x.kcal + ' kcal' : '', x.hydrate ? '計入水分' : '飲料'].filter(Boolean).join('・')}</small></span>
        <span class="n num">${fmt(x.ml)} <small>ml</small></span>`)).join('')}</section>` : '';

  return `
  <div class="topbar">
    <button class="icon-btn" data-act="day" data-v="-1" aria-label="前一天">${ic('prev')}</button>
    <label class="datebtn"><div class="d">${dateLabel(state.date)}</div><div class="s">${dateNote(state.date)}</div>
      <input type="date" id="datePick" value="${state.date}" aria-label="選擇日期"></label>
    <button class="icon-btn" data-act="day" data-v="1" aria-label="後一天">${ic('next')}</button>
  </div>
  ${noticeBars()}
  <section class="hero" aria-label="當日總結">
    <div>
      <div class="label">吃進的熱量${s.kcalAuto ? '（目標是建議值）' : ''}</div>
      <div class="line"><div class="big num">${fmt(s.kcal)} <small>${s.kcalTarget ? '/ ' + fmt(s.kcalTarget) + ' kcal' : 'kcal'}</small></div>${kcalTag}</div>
    </div>
    ${s.kcalTarget ? `<div class="bar ${s.kcal > s.kcalTarget ? 'over' : ''}"><i style="width:${pct(s.kcal, s.kcalTarget)}%"></i></div>` : ''}
    <div class="hero-grid">
      <div><div class="k"><span>水分</span><span class="tag">${s.waterOk ? '達標' : '還差 ' + fmt(s.waterTarget - s.water)}</span></div>
        <div class="v num">${fmt(s.water)} <small>/ ${fmt(s.waterTarget)} ml</small></div>
        <div class="bar water"><i style="width:${pct(s.water, s.waterTarget)}%"></i></div></div>
      <div><div class="k"><span>飲料</span><span class="tag ${s.sugarOver ? 'over' : ''}">${s.sugarOver ? '糖超標 ' + round1(s.sugar - s.sugarLimit) : s.drinkCount ? '糖正常' : '還沒喝'}</span></div>
        <div class="v num">${s.drinkCount} <small>杯・${fmt(s.drinkMl)} ml</small></div>
        <div class="bar ${s.sugarOver ? 'over' : ''}"><i style="width:${pct(s.sugar, s.sugarLimit)}%"></i></div>
        <div class="sub2 num">糖 ${s.sugar} / ${s.sugarLimit} g・${fmt(s.drinkKcal)} kcal</div></div>
    </div>
  </section>

  <section class="card">
    <div class="card-head"><h2>喝水</h2><span class="sub num">${pct(s.water, s.waterTarget)}%</span></div>
    <div class="cups" aria-hidden="true">${cups}</div>
    <div class="water-row">
      <div class="water-step">
        <button type="button" data-act="water-step" data-v="-50" aria-label="少 50 ml">−</button>
        <label><input id="waterIn" type="number" inputmode="numeric" min="1" step="any" value="${waterUnit()}" aria-label="這次喝了幾 ml"><span>ml</span></label>
        <button type="button" data-act="water-step" data-v="50" aria-label="多 50 ml">＋</button>
      </div>
      <button class="water-go" data-act="water">喝水</button>
      <button class="alt" data-act="add" data-v="drink">飲料</button>
    </div>
  </section>

  ${meals}
  ${other.length ? `<div class="section-title"><span>其他</span></div><section class="card flush">${other.map(foodRow).join('')}</section>` : ''}
  ${d.foods.length ? '' : `<section class="card"><p class="empty">這天還沒有飲食紀錄</p><button class="btn" data-act="add" data-v="food">記一筆飲食</button></section>`}
  ${drinks}
  ${d.foods.length || d.drinks.length ? '<p class="foot">往左滑可以修改或刪除</p>' : ''}`;
}

// ---------------- 紀錄 ----------------
function viewHistory() {
  const t = S.today();
  const week = Array.from({ length: 7 }, (_, i) => shift(t, i - 6)).map((date) => ({ date, s: S.day(date).summary, has: S.dates().includes(date) }));
  const logged = week.filter((w) => w.has);
  const waterOk = logged.filter((w) => w.s.waterOk).length, over = logged.filter((w) => w.s.sugarOver).length;
  const avg = logged.length ? Math.round(logged.reduce((a, w) => a + w.s.kcal, 0) / logged.length) : 0;
  const days = S.dates();
  return `
  <div class="topbar"><h1>紀錄</h1></div>
  <section class="card">
    <div class="card-head"><h2>最近 7 天</h2><span class="sub">柱子是喝水量</span></div>
    <div class="kpis">
      <div><div class="v num">${waterOk}<small> / ${logged.length} 天</small></div><div class="k">水分達標</div></div>
      <div><div class="v num">${over}<small> 天</small></div><div class="k">飲料超標</div></div>
      <div><div class="v num">${fmt(avg)}</div><div class="k">平均 kcal</div></div>
    </div>
    <div class="week">${week.map((w) => `
      <button class="col ${w.date === t ? 'today' : ''}" data-act="goto" data-v="${w.date}" aria-label="${dateLabel(w.date)}，喝水 ${w.s.water} ml${w.s.sugarOver ? '，飲料超標' : ''}">
        <span class="mark ${w.s.sugarOver ? 'over' : ''}"></span>
        <span class="track ${w.s.waterOk ? 'ok' : ''}"><i style="height:${pct(w.s.water, w.s.waterTarget)}%"></i></span>
        <span class="wd">${WD[new Date(w.date + 'T12:00:00').getDay()]}</span>
      </button>`).join('')}</div>
    <div class="legend"><span style="--c:var(--accent)">水分達標</span><span style="--c:var(--water)">水分不足</span><span style="--c:var(--over)">飲料的糖超標</span></div>
  </section>
  <div class="section-title"><span>每天的紀錄</span><span>${days.length} 天</span></div>
  <section class="card flush">${days.length ? days.slice(0, 60).map((date) => {
    const s = S.day(date).summary;
    return `<button class="list-item" data-act="goto" data-v="${date}">
      <span class="t">${dateLabel(date)}<small class="num">${fmt(s.kcal)} kcal・水 ${fmt(s.water)} ml・糖 ${s.sugar} g</small></span>
      <span class="tags"><span class="tag ${s.waterOk ? '' : 'water'}">${s.waterOk ? '水分達標' : '水分不足'}</span>${s.sugarOver ? '<span class="tag over">飲料超標</span>' : ''}</span>
    </button>`;
  }).join('') : '<p class="empty">開始記錄後，這裡會列出每天水分有沒有達標、飲料有沒有超標</p>'}</section>`;
}

// ---------------- 身體 ----------------
// 每日建議熱量：需要性別、出生年、活動量；填好就顯示基礎代謝、每日消耗和建議攝取
function kcalCard() {
  const st = S.settings(), adv = S.kcalAdvice(S.today()), own = st.kcalTarget;
  const opt = (list, cur) => list.map(([v, t]) => `<option value="${v}" ${String(cur) === String(v) ? 'selected' : ''}>${t}</option>`).join('');
  const result = adv ? `
    <div class="bmi-num num">${fmt(adv.target)} <small style="font-size:16px;font-weight:500">kcal</small></div>
    <div class="kv num"><span>基礎代謝 ${fmt(adv.bmr)}</span><span>每日消耗 ${fmt(adv.tdee)}</span><span>${adv.age} 歲</span></div>
    <p class="hint">${own ? `你在設定頁自己填了 ${fmt(own)} kcal，首頁用你填的；清空就會改用這個建議值。` : '首頁「吃進的熱量」用這個當目標。想自己訂可以到設定頁填。'}</p>`
    : '<p class="hint">填性別和出生年，就能算出每天建議吃多少熱量。</p>';
  return `<section class="card">
    <div class="card-head"><h2>每日建議熱量</h2>${adv ? `<span class="sub">${{ lose: '減重', keep: '維持', gain: '增重' }[st.goal] || '維持'}</span>` : ''}</div>
    ${result}
    <form id="kcalForm" class="stack">
      <div class="cols">
        <label class="field">性別<select name="sex" class="select" required><option value="">請選</option>${opt([['f', '女'], ['m', '男']], st.sex)}</select></label>
        <label class="field">出生年（西元）<input name="birthYear" type="number" inputmode="numeric" min="1900" max="2020" placeholder="1995" value="${st.birthYear || ''}" required></label>
      </div>
      <label class="field">活動量<select name="activity" class="select">${opt(S.ACTIVITY, st.activity)}</select></label>
      <label class="field">目標<select name="goal" class="select">${opt(S.GOALS, st.goal)}</select></label>
      <button class="btn plain">${adv ? '更新' : '計算建議熱量'}</button>
    </form>
  </section>`;
}
function viewBody() {
  const b = S.bodyAt(S.today()), st = S.settings(), log = S.bodyLog();
  const v = b ? S.bmi(b.height, b.weight) : 0;
  const pin = Math.max(0, Math.min(100, (v - 15) / 17 * 100));
  let spark = '';
  if (log.length >= 2) {
    const pts = log.slice(-12), ws = pts.map((p) => p.weight), lo = Math.min(...ws), hi = Math.max(...ws), span = hi - lo || 1;
    const xy = pts.map((p, i) => [10 + i * (300 / (pts.length - 1)), 58 - (p.weight - lo) / span * 46]);
    spark = `<svg class="spark" viewBox="0 0 320 70" preserveAspectRatio="none" role="img" aria-label="體重變化，最近 ${pts.length} 筆，從 ${ws[0]} 到 ${ws[ws.length - 1]} 公斤">
      <polyline points="${xy.map((p) => p.join(',')).join(' ')}" fill="none" stroke="var(--accent)" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>
      <circle cx="${xy[xy.length - 1][0]}" cy="${xy[xy.length - 1][1]}" r="5" fill="var(--accent)"/></svg>`;
  }
  return `
  <div class="topbar"><h1>身體</h1></div>
  ${b ? `<section class="card">
    <div class="card-head"><h2>BMI</h2><span class="tag ${v >= 24 || v < 18.5 ? 'warn' : ''}">${S.bmiStatus(v)}</span></div>
    <div class="bmi-num num">${v.toFixed(1)}</div>
    <div class="scale"><span class="pin" style="left:${pin}%"></span>
      <div class="segs"><i style="background:var(--water)"></i><i style="background:var(--accent)"></i><i style="background:#E5B64A"></i><i style="background:var(--over)"></i></div>
      <div class="labs"><span>過輕</span><span>正常 18.5–24</span><span>過重</span><span>肥胖 27+</span></div></div>
    <p class="hint num">身高 ${b.height} cm・體重 ${b.weight} kg</p>
  </section>
  <section class="card">
    <div class="card-head"><h2>每日建議水量</h2><span class="sub num">${b.weight} kg × ${st.mlPerKg} ml</span></div>
    <div class="bmi-num num">${fmt(Math.round(b.weight * st.mlPerKg))} <small style="font-size:16px;font-weight:500">ml</small></div>
  </section>
  ${kcalCard()}` : `<section class="card"><p class="empty">填身高和體重後，會算出 BMI 和每天建議喝多少水</p></section>`}
  <section class="card">
    <div class="card-head"><h2>${b ? '更新身高體重' : '填寫身高體重'}</h2><span class="sub">記在今天</span></div>
    <form id="bodyForm" class="stack">
      <div class="cols">
        <label class="field">身高 cm<input name="height" type="number" inputmode="decimal" min="50" max="250" step="0.1" value="${b ? b.height : ''}" required></label>
        <label class="field">體重 kg<input name="weight" type="number" inputmode="decimal" min="10" max="300" step="0.1" value="${b ? b.weight : ''}" required></label>
      </div>
      <button class="btn">儲存</button>
    </form>
  </section>
  ${log.length ? `<div class="section-title"><span>體重紀錄</span><span>${log.length} 筆</span></div>
  <section class="card">${spark}<div>${log.slice().reverse().slice(0, 30).map((p) => `
    <div class="list-item"><span class="t">${dateLabel(p.date)}<small>${p.date.slice(0, 4)}</small></span>
      <span class="n num">${p.weight} <small>kg・BMI ${S.bmi(p.height, p.weight).toFixed(1)}</small></span></div>`).join('')}</div></section>` : ''}`;
}

// ---------------- 設定 ----------------
const STATUS_TEXT = { off: '未連線', idle: '已同步', pending: '等待同步', syncing: '同步中…', 'need-login': '需要重新登入', conflict: '需要你決定', error: '同步失敗' };

function syncCard() {
  const i = G.info();
  const cls = i.status === 'idle' ? '' : ['error', 'conflict', 'need-login'].includes(i.status) ? 'warn' : 'water';
  let body;
  if (!i.connected) {
    body = `<p class="hint">用 Google 登入後，資料會自動同步到你自己雲端硬碟裡的「飲食紀錄 App 資料」試算表。App 只碰得到它自己建立的檔案。</p>
      <button class="btn" data-act="g-connect">連接 Google 試算表</button>`;
  } else {
    const last = i.lastSync ? '上次同步：' + new Date(i.lastSync).toLocaleString('zh-TW') : '還沒同步過';
    body = `<p class="hint">${i.status === 'conflict' ? '試算表和這支手機的資料不一樣，請選一邊保留。' : esc(i.error || last)}
        <a href="${esc(i.url)}" target="_blank" rel="noopener">開啟試算表</a></p>
      ${i.status === 'conflict'
        ? `<button class="btn" data-act="g-restore">用試算表的資料（取代這支手機）</button><button class="btn plain" data-act="g-force">用這支手機的資料（覆蓋試算表）</button>`
        : `<button class="btn" data-act="g-sync">${i.status === 'need-login' ? '重新登入並同步' : '立即同步'}</button><button class="btn plain" data-act="g-restore">從試算表還原</button>`}
      <button class="btn risky" data-act="g-disconnect">中斷連線</button>`;
  }
  return `<div class="card-head"><h2>Google 試算表同步</h2><span class="tag ${cls}">${STATUS_TEXT[i.status] || esc(i.status)}</span></div><div class="stack">${body}</div>`;
}

function viewSettings() {
  const st = S.settings();
  return `
  <div class="topbar"><h1>設定</h1></div>
  ${noticeBars()}
  <section class="card">
    <div class="card-head"><h2>每日目標</h2></div>
    <form id="goalForm" class="stack">
      <div class="cols">
        <label class="field">每公斤體重喝水 ml<input name="mlPerKg" type="number" inputmode="numeric" min="20" max="50" value="${st.mlPerKg}"></label>
        <label class="field">飲料糖上限 g<input name="sugarLimit" type="number" inputmode="numeric" min="1" value="${st.sugarLimit}"></label>
      </div>
      <label class="field">喝水一杯幾 ml（首頁預設帶這個數字）<input name="waterUnit" type="number" inputmode="numeric" min="1" max="5000" value="${waterUnit()}"></label>
      <label class="field">每日熱量目標 kcal（不填就用「身體」頁的建議熱量）<input name="kcalTarget" type="number" inputmode="numeric" min="0" value="${st.kcalTarget || ''}"></label>
      <button class="btn">儲存目標</button>
    </form>
  </section>
  <section class="card">
    <div class="card-head"><h2>外觀</h2></div>
    <div class="seg three">${[['system', '跟隨系統'], ['light', '淺色'], ['dark', '深色']].map(([v, t]) => `<button data-act="theme" data-v="${v}" aria-pressed="${themeMode() === v}">${t}</button>`).join('')}</div>
    <div class="seg three">${PALETTES.map(([v, t]) => `<button data-act="palette" data-v="${v}" aria-pressed="${paletteMode() === v}">${t}</button>`).join('')}</div>
  </section>
  <section class="card" id="syncCard">${syncCard()}</section>
  <p class="foot">Diet Book ${esc(APP_VERSION)}<br>資料存在這支手機的瀏覽器裡；內建的熱量和糖量是估算值</p>`;
}

// ---------------- 外觀：深淺（跟隨系統 / 淺色 / 深色）和色系（薄荷綠 / 暖橘 / 奶茶） ----------------
const THEME_KEY = 'dietbook.theme', PALETTE_KEY = 'dietbook.palette';
const PALETTES = [['mint', '薄荷綠'], ['warm', '暖橘'], ['latte', '奶茶']];
function themeMode() { try { const t = localStorage.getItem(THEME_KEY); return t === 'light' || t === 'dark' ? t : 'system'; } catch (e) { return 'system'; } }
function paletteMode() { try { const p = localStorage.getItem(PALETTE_KEY); return p === 'warm' || p === 'latte' ? p : 'mint'; } catch (e) { return 'mint'; } }
function store(key, value, def) { try { if (value === def) localStorage.removeItem(key); else localStorage.setItem(key, value); } catch (e) { /* ignore */ } }
function applyLook(theme = themeMode(), palette = paletteMode()) {
  store(THEME_KEY, theme, 'system'); store(PALETTE_KEY, palette, 'mint');
  const root = document.documentElement;
  if (theme === 'system') delete root.dataset.theme; else root.dataset.theme = theme;
  if (palette === 'mint') delete root.dataset.palette; else root.dataset.palette = palette;
  syncBarColor();
}
// 瀏覽器上方狀態列的顏色跟著目前的底色走
function syncBarColor() {
  const bg = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
  if (bg) document.querySelectorAll('meta[name="theme-color"]').forEach((m) => { m.content = bg; });
}
window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', syncBarColor);

// ---------------- 分頁 ----------------
const TABS = [['home', '今日'], ['history', '紀錄'], ['plus', ''], ['body', '身體'], ['settings', '設定']];
const VIEWS = { home: viewHome, history: viewHistory, body: viewBody, settings: viewSettings };

function renderTabbar() {
  const alert = ['need-login', 'conflict', 'error'].includes(G.info().status);
  $('tabbar').innerHTML = TABS.map(([id, label]) => id === 'plus'
    ? `<button data-act="add" data-v="food" aria-label="新增紀錄"><span class="plus">${ic('plus')}</span></button>`
    : `<button data-act="tab" data-v="${id}" ${state.tab === id ? 'aria-current="page"' : ''}>${ic(id)}<span>${label}</span>${id === 'settings' && alert ? '<span class="alert"></span>' : ''}</button>`).join('');
}
function render() {
  $('app').innerHTML = state.adding ? viewAdd() : VIEWS[state.tab]();
  $('tabbar').hidden = !!state.adding; // 新增是一整頁，底部換成「儲存」按鈕
  renderTabbar();
}
const waterUnit = () => S.settings().waterUnit || 400; // 首頁「喝水」預設一次幾 ml，設定頁可以改
function go(tab) { state.tab = tab; render(); window.scrollTo(0, 0); }

// ---------------- 新增面板 ----------------
// ---------------- 店家與商品（新增頁的兩層選單） ----------------
const storesFor = (mode) => STORES.filter((s) => (mode === 'food' ? s.foods : s.drinks));
// 目前可選的品項：選了店家就是那家店的商品（內建 + 自己記過的），沒選就是一般清單。
// 回傳 { 品名: { kcal } } 或 { 品名: { ml, sugar, base, adjustable } }（adjustable：甜度可調，熱量 = base + 糖 × 4）
// 飲料一律整理成 { sizes: [{ label, ml, kcal, sugar }], adjustable }：sizes 是各杯型全糖時的數字，adjustable 表示甜度可調
function itemsNow() {
  const a = state.adding, food = a.mode === 'food', out = {};
  const one = (ml, sugar, kcal) => ({ sizes: [{ label: '', ml, kcal, sugar }], adjustable: false });
  const st = STORES.find((s) => s.name === a.store);
  if (!st) {
    if (food) Object.keys(FOODS).forEach((n) => { out[n] = { kcal: FOODS[n] }; });
    else Object.keys(DRINKS).forEach((n) => { const d = DRINKS[n]; out[n] = one(d[0], d[1], d[2]); });
    return out;
  }
  if (food) Object.keys(st.foods || {}).forEach((n) => { out[n] = { kcal: st.foods[n] }; });
  else Object.keys(st.drinks || {}).forEach((n) => {
    const d = st.drinks[n];
    if (d.fixed) { out[n] = one(d.fixed[0], d.fixed[1], d.fixed[2]); return; }
    const sizes = ['M', 'L'].filter((k) => d[k]).map((k) => ({ label: k, ml: (st.sizes || {})[k] || 700, kcal: Math.round(d[k][0]), sugar: Math.round(d[k][1] * 10) / 10 }));
    out[n] = { sizes, adjustable: !!st.sweet && !(st.fixed || []).includes(n) };
  });
  S.customItems(st.name, a.mode).forEach((c) => { out[c.name] = food ? { kcal: c.kcal } : one(c.ml, c.sugar, c.kcal); });
  return out;
}
const pickSize = (it, label) => it.sizes.find((z) => z.label === label) || it.sizes[it.sizes.length - 1]; // 沒指定就拿最大杯
function itemHint(it, food) {
  if (food) return it.kcal + ' kcal';
  const z = pickSize(it);
  return (z.label ? z.label + ' ' : z.ml + ' ml・') + (it.adjustable ? '全糖 ' : '') + z.kcal + ' kcal';
}

// 品項的下拉選單：打字時列出符合的品項；按輸入框右邊的箭頭可以展開整份清單
function presetOptions(mode, q) {
  const src = itemsNow(), food = mode === 'food';
  q = q.trim();
  return Object.keys(src).filter((n) => !q || n.includes(q)).map((n) =>
    `<button type="button" class="opt" role="option" data-act="preset" data-v="${esc(n)}"><span>${esc(n)}</span><small class="num">${itemHint(src[n], food)}</small></button>`).join('');
}
function showList(q, all) {
  const box = $('presetList'), input = $('addName');
  const html = (q.trim() || all) ? presetOptions(state.adding.mode, all ? '' : q) : '';
  box.innerHTML = html; box.hidden = !html; box.scrollTop = 0;
  input.setAttribute('aria-expanded', String(!!html));
}

function viewAdd() {
  const a = state.adding, food = a.mode === 'food';
  return `
  <div class="topbar">
    <button class="icon-btn" data-act="close-add" aria-label="返回">${ic('prev')}</button>
    <div class="datebtn"><div class="d">${a.edit ? '修改紀錄' : '新增紀錄'}</div><div class="s">${dateLabel(a.date)}・${dateNote(a.date)}</div></div>
    <span style="width:40px"></span>
  </div>
  <div class="seg"><button data-act="add-mode" data-v="food" aria-pressed="${food}">飲食</button><button data-act="add-mode" data-v="drink" aria-pressed="${!food}">飲料 / 水</button></div>
  <form id="addForm" class="addform" autocomplete="off">
    <section class="card"><label class="field">日期<input name="date" id="addDate" type="date" value="${esc(a.date)}" max="2099-12-31" required></label></section>
    <section class="card">
      <label class="field">店家（可不選）<select id="storeSel" class="select">
        <option value="">不指定，直接輸入</option>
        ${storesFor(a.mode).map((s) => `<option value="${esc(s.name)}" ${a.store === s.name ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}
      </select></label>
      ${a.store ? `<label class="field">${esc(a.store)}的商品<select id="productSel" class="select">
        <option value="">選擇商品，或在下面自己輸入</option>
        ${Object.keys(itemsNow()).map((n) => `<option value="${esc(n)}">${esc(n)}　${itemHint(itemsNow()[n], food)}</option>`).join('')}
      </select></label>` : ''}
      <div id="sizeBox" hidden></div>
      <div id="sweetBox" hidden><div class="field">甜度</div><div class="pills">${SWEETNESS.map(([t, f]) => `<button type="button" class="pill" data-act="sweet" data-v="${f}" aria-pressed="${a.sweet === f}">${t}</button>`).join('')}</div></div>
    </section>
    ${food ? `<section class="card"><div class="card-head"><h2>哪一餐</h2></div>
      <div class="pills">${MEALS.map((m) => `<button type="button" class="pill" data-act="meal" data-v="${m}" aria-pressed="${a.meal === m}">${m}</button>`).join('')}</div></section>` : ''}
    <section class="card">
      <label class="field" for="addName">${food ? '吃了什麼' : '喝了什麼'}</label>
      <div class="combo-in">
        <input name="name" id="addName" role="combobox" aria-expanded="false" aria-controls="presetList" aria-autocomplete="list" placeholder="${food ? '例：雞腿便當' : '例：珍珠奶茶 半糖'}" required>
        <button type="button" class="combo-btn" data-act="toggle-list" aria-label="從清單選">${ic('down')}</button>
      </div>
      <div class="droplist" id="presetList" role="listbox" hidden></div>
    </section>
    <section class="card">
    ${food ? `<div class="cols">
        <div class="field">份數（或顆數）<div class="stepper"><button type="button" data-act="qty" data-v="-1" aria-label="減少">−</button><input id="qtyIn" type="number" inputmode="decimal" min="0.1" step="any" value="${a.qty}" aria-label="份數"><button type="button" data-act="qty" data-v="1" aria-label="增加">＋</button></div></div>
        <label class="field">熱量 kcal<input name="kcal" type="number" inputmode="numeric" min="0" placeholder="可自填"></label>
      </div>
      <label class="field">備註<input name="note" placeholder="選填"></label>`
    : `<div class="cols three">
        <label class="field">容量 ml<input name="ml" type="number" inputmode="numeric" min="1" required></label>
        <label class="field">糖 g<input name="sugar" type="number" inputmode="decimal" min="0" step="0.1"></label>
        <label class="field">熱量 kcal<input name="kcal" type="number" inputmode="numeric" min="0"></label>
      </div>
      <label class="switch">算進水分（只有白開水才勾，其他都算飲料）<input type="checkbox" name="hydrate"></label>`}
    </section>
    <div class="addbar"><button class="btn">儲存</button></div>
  </form>`;
}

function sheetItem() {
  const { kind, id } = state.sheet, x = S.find(kind, id);
  if (!x) return '<p class="empty">找不到這筆紀錄</p>';
  const rows = kind === 'food'
    ? [['餐別', x.meal], ['份數', x.qty], ['熱量', fmt(x.kcal) + ' kcal'], ['備註', x.note || '—']]
    : [['容量', fmt(x.ml) + ' ml'], ['糖', x.sugar + ' g'], ['熱量', fmt(x.kcal) + ' kcal'], ['算成', x.hydrate ? '水分' : '飲料']];
  return `<h2>${esc(x.name)}</h2>
    <div>${rows.map(([k, v]) => `<div class="list-item" style="min-height:44px"><span class="t">${k}</span><span class="n num">${esc(v)}</span></div>`).join('')}</div>
    <button class="btn" data-act="edit" data-kind="${kind}" data-id="${esc(id)}">修改</button><button class="btn risky" data-act="delete">刪除這筆</button><button class="btn plain" data-act="close-sheet">關閉</button>`;
}

function renderSheet() {
  const box = $('sheet');
  if (!state.sheet) { box.innerHTML = ''; document.body.style.overflow = ''; return; }
  box.innerHTML = `<div class="sheet-wrap"><button class="scrim" data-act="close-sheet" aria-label="關閉"></button>
    <div class="sheet" role="dialog" aria-modal="true"><div class="grab"></div>${sheetItem()}</div></div>`;
  document.body.style.overflow = 'hidden';
}
function openAdd(mode) { state.adding = { mode, date: state.date, meal: defaultMeal(), qty: 1, base: 0, store: '', sweet: 1, size: '', item: null }; render(); window.scrollTo(0, 0); }
function closeAdd() { state.adding = null; render(); }
// 修改：用同一頁，把原本的內容填進去
function openEdit(kind, id) {
  const x = S.find(kind, id); if (!x) return;
  const food = kind === 'food';
  state.sheet = null; renderSheet();
  const mode = food ? 'food' : 'drink';
  // 品名是「店家 品項 杯型 甜度」拼起來的：拆回去，畫面才會跟新增時選的一樣
  let name = x.name, store = '', size = '', sweet = 1;
  const st = storesFor(mode).find((s) => name.startsWith(s.name + ' '));
  if (st) { store = st.name; name = name.slice(st.name.length + 1); }
  state.adding = { mode, date: x.date, meal: x.meal || defaultMeal(), qty: food ? x.qty || 1 : 1, base: food ? x.kcal / (x.qty || 1) : 0, store, sweet: 1, size: '', item: null, edit: { kind, id, date: x.date } };
  const items = itemsNow();
  let item = items[name] || null;
  if (!item && !food) {
    let rest = name;
    const sw = SWEETNESS.find(([t]) => rest.endsWith(' ' + t));
    if (sw) { rest = rest.slice(0, -sw[0].length - 1); sweet = sw[1]; }
    const m = rest.match(/^(.*) ([ML])$/);
    if (m && items[m[1]]) { rest = m[1]; size = m[2]; }
    if (items[rest]) { item = items[rest]; name = rest; } else { sweet = 1; size = ''; }
  }
  const a = state.adding; a.item = item; a.sweet = sweet; a.size = item && !food ? pickSize(item, size).label : '';
  render(); window.scrollTo(0, 0);
  const f = $('addForm');
  f.name.value = name; f.kcal.value = x.kcal || '';
  if (food) f.note.value = x.note || '';
  else { f.ml.value = x.ml; f.sugar.value = x.sugar || ''; f.hydrate.checked = !!x.hydrate; }
  if (item) { // 把商品、杯型、甜度的選單擺回原本的樣子，數字維持這筆紀錄存的
    const sel = $('productSel'); if (sel) sel.value = name;
    if (!food) {
      const multi = item.sizes.length > 1, sizeBox = $('sizeBox');
      $('sweetBox').hidden = !item.adjustable; sizeBox.hidden = !multi;
      if (multi) sizeBox.innerHTML = `<div class="field">杯型</div><div class="pills">${item.sizes.map((z) => `<button type="button" class="pill" data-act="size" data-v="${z.label}" aria-pressed="${z.label === a.size}">${z.label}　${z.ml} ml</button>`).join('')}</div>`;
    }
  }
}
function closeSheet() { state.sheet = null; renderSheet(); }

function applyPreset(name) {
  const f = $('addForm'), a = state.adding, it = itemsNow()[name];
  f.name.value = name;
  showList('', false);
  const sel = $('productSel'); if (sel) sel.value = it ? name : '';
  a.item = it || null;
  const sizeBox = $('sizeBox'), multi = !!(it && it.sizes && it.sizes.length > 1);
  $('sweetBox').hidden = !(it && it.adjustable);
  sizeBox.hidden = !multi;
  if (!it) return;
  if (a.mode === 'food') { a.base = it.kcal; f.kcal.value = Math.round(a.base * a.qty); return; }
  a.size = pickSize(it, a.size).label;
  if (multi) sizeBox.innerHTML = `<div class="field">杯型</div><div class="pills">${it.sizes.map((z) => `<button type="button" class="pill" data-act="size" data-v="${z.label}" aria-pressed="${z.label === a.size}">${z.label}　${z.ml} ml</button>`).join('')}</div>`;
  fillDrink();
}
// 飲料的容量、糖和熱量：依選的杯型和甜度算。少掉的糖每公克扣 4 大卡。
function fillDrink() {
  const f = $('addForm'), a = state.adding, it = a.item; if (!it) return;
  const z = pickSize(it, a.size);
  const sugar = it.adjustable ? Math.round(z.sugar * a.sweet) : z.sugar;
  const kcal = Math.max(0, Math.round(z.kcal - (z.sugar - sugar) * 4));
  f.ml.value = z.ml; f.sugar.value = sugar; f.kcal.value = kcal;
  // 只有水算進水分，其他（茶、豆漿、鮮乳⋯）都算飲料；需要的話可以自己勾
  f.hydrate.checked = /^(白開)?水$/.test(f.name.value.trim());
}

// ---------------- Google 同步的按鈕 ----------------
async function syncAct(btn, fn) {
  btn.disabled = true;
  try { await fn(); } catch (e) { toast(e.message || String(e)); } finally { btn.disabled = false; }
}
const SYNC_ACTS = {
  'g-connect': async () => { const r = await G.connect(); toast(r === 'new' ? '已連接，資料已上傳' : '試算表裡已經有資料，請選擇要用哪一邊'); },
  'g-sync': async () => { await G.syncNow(); toast('已同步'); },
  'g-force': async () => { await G.syncNow(true); toast('已同步'); },
  'g-restore': async () => { await G.restore(); render(); toast('已從試算表還原'); },
  'g-disconnect': async () => { G.disconnect(); toast('已中斷，試算表會留在雲端硬碟'); }
};

// ---------------- 事件 ----------------
document.addEventListener('click', (e) => {
  if (Date.now() - swipedAt < 350) { e.preventDefault(); return; } // 剛滑完的那一下不算點擊
  if (state.adding && $('presetList') && !$('presetList').hidden && !e.target.closest('.combo-in, .droplist')) showList('', false);
  const el = e.target.closest('[data-act]'); if (!el) return;
  const act = el.dataset.act, v = el.dataset.v;
  if (act === 'tab') go(v);
  else if (act === 'day') { state.date = shift(state.date, Number(v)); render(); }
  else if (act === 'goto') { state.date = v; go('home'); }
  else if (act === 'water-step') { const i = $('waterIn'); i.value = Math.max(50, Math.round((Number(i.value) || 0) + Number(v))); }
  else if (act === 'water') {
    const ml = Math.round(Number($('waterIn') && $('waterIn').value) || 0);
    if (ml <= 0 || ml > 5000) { toast('水量要在 1 到 5000 ml 之間'); return; }
    attempt(() => S.addDrink({ date: state.date, name: '水', ml, hydrate: true }), '水 +' + ml + ' ml');
  }
  else if (act === 'add') openAdd(v);
  else if (act === 'add-mode') { const a = state.adding; a.mode = v; a.qty = 1; a.base = 0; a.item = null; if (!storesFor(v).some((s) => s.name === a.store)) a.store = ''; render(); }
  else if (act === 'size') { state.adding.size = v; el.parentNode.querySelectorAll('.pill').forEach((p) => p.setAttribute('aria-pressed', String(p === el))); fillDrink(); }
  else if (act === 'sweet') { state.adding.sweet = Number(v); el.parentNode.querySelectorAll('.pill').forEach((p) => p.setAttribute('aria-pressed', String(p === el))); fillDrink(); }
  else if (act === 'close-add') closeAdd();
  else if (act === 'meal') { state.adding.meal = v; el.parentNode.querySelectorAll('.pill').forEach((p) => p.setAttribute('aria-pressed', String(p === el))); }
  else if (act === 'preset') applyPreset(v);
  else if (act === 'toggle-list') showList('', $('presetList').hidden);
  else if (act === 'qty') {
    // 加減鈕一次 1 份；1 份再減是半份。要其他數字（例如 1.5 份、12 顆）直接在中間輸入。
    const a = state.adding; a.qty = Number(v) > 0 ? (a.qty < 1 ? 1 : round1(a.qty + 1)) : (a.qty <= 1 ? 0.5 : round1(a.qty - 1)); $('qtyIn').value = a.qty;
    if (a.base) $('addForm').kcal.value = Math.round(a.base * a.qty);
  }
  else if (act === 'item') {
    if (el.parentNode.classList.contains('open')) { el.parentNode.classList.remove('open'); return; } // 滑開的時候點一下是收回去
    state.sheet = { type: 'item', kind: el.dataset.kind, id: el.dataset.id }; renderSheet();
  }
  else if (act === 'edit') openEdit(el.dataset.kind, el.dataset.id);
  else if (act === 'delete-item') attempt(() => S.remove(el.dataset.kind, el.dataset.id), '已刪除');
  else if (act === 'delete') { const s = state.sheet; closeSheet(); attempt(() => S.remove(s.kind, s.id), '已刪除'); }
  else if (act === 'close-sheet') closeSheet();
  else if (act === 'theme') { applyLook(v, paletteMode()); render(); }
  else if (act === 'palette') { applyLook(themeMode(), v); render(); }
  else if (act === 'reload') location.reload();
  else if (act === 'sync-attention') { if (G.info().status === 'need-login') syncAct(el, SYNC_ACTS['g-sync']); else go('settings'); }
  else if (SYNC_ACTS[act]) { if (act === 'g-connect') G.preload(); syncAct(el, SYNC_ACTS[act]); }
});

// ---------------- 往左滑：露出修改和刪除 ----------------
const SWIPE_W = 116; // 兩顆按鈕的寬度，要跟 CSS 的 .swipe.open 一致
let swipe = null, swipedAt = 0;
function closeSwipes(except) { document.querySelectorAll('.swipe.open').forEach((s) => { if (s !== except) s.classList.remove('open'); }); }
document.addEventListener('touchstart', (e) => {
  const c = e.target.closest('.swipe-content');
  if (!e.target.closest('.swipe-actions')) closeSwipes(c && c.parentNode);
  if (!c) { swipe = null; return; }
  const t = e.touches[0];
  swipe = { el: c, x0: t.clientX, y0: t.clientY, base: c.parentNode.classList.contains('open') ? -SWIPE_W : 0, dx: 0, lock: null };
}, { passive: true });
document.addEventListener('touchmove', (e) => {
  if (!swipe) return;
  const t = e.touches[0], dx = t.clientX - swipe.x0, dy = t.clientY - swipe.y0;
  if (swipe.lock === null && (Math.abs(dx) > 8 || Math.abs(dy) > 8)) swipe.lock = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y'; // 先判斷是左右滑還是上下捲
  if (swipe.lock !== 'x') return;
  swipe.dx = dx;
  swipe.el.style.transition = 'none';
  swipe.el.style.transform = `translateX(${Math.max(-SWIPE_W, Math.min(0, swipe.base + dx))}px)`;
}, { passive: true });
function endSwipe() {
  if (!swipe) return;
  if (swipe.lock === 'x') {
    swipe.el.parentNode.classList.toggle('open', swipe.base + swipe.dx < -SWIPE_W / 2);
    swipe.el.style.transition = ''; swipe.el.style.transform = '';
    swipedAt = Date.now();
  }
  swipe = null;
}
document.addEventListener('touchend', endSwipe);
document.addEventListener('touchcancel', endSwipe);

document.addEventListener('input', (e) => {
  if (e.target.id === 'addName' && state.adding) {
    const a = state.adding, name = e.target.value.trim();
    showList(name, false);
    if (itemsNow()[name]) applyPreset(name);
    else if (!a.edit) { a.base = 0; a.item = null; $('sweetBox').hidden = true; $('sizeBox').hidden = true; if ($('productSel')) $('productSel').value = ''; }
  }
  if (e.target.name === 'sugar' && Number(e.target.value) > 0) $('addForm').hydrate.checked = false;
  if (e.target.id === 'qtyIn' && state.adding) { const a = state.adding; a.qty = Number(e.target.value) > 0 ? Number(e.target.value) : 1; if (a.base) $('addForm').kcal.value = Math.round(a.base * a.qty); }
});
document.addEventListener('change', (e) => {
  if (e.target.id === 'datePick' && e.target.value) { state.date = e.target.value; render(); }
  else if (e.target.id === 'addDate' && e.target.value && state.adding) state.adding.date = e.target.value; // 記著，換店家重畫時才不會跳回去
  else if (e.target.id === 'storeSel') { const a = state.adding; a.store = e.target.value; a.item = null; a.base = 0; a.qty = 1; render(); } // 換店家：重畫出第二層
  else if (e.target.id === 'productSel' && e.target.value) applyPreset(e.target.value);
});

document.addEventListener('submit', (e) => {
  e.preventDefault();
  const f = e.target;
  if (f.id === 'addForm') {
    const a = state.adding, typed = f.name.value.trim();
    const date = f.date.value || a.date, moved = date !== state.date;
    const sizeTag = a.item && a.item.sizes && a.item.sizes.length > 1 ? ' ' + a.size : '';
    const sweetTag = a.item && a.item.adjustable ? ' ' + SWEETNESS.find((x) => x[1] === a.sweet)[0] : '';
    const name = (a.store && !typed.startsWith(a.store) ? a.store + ' ' : '') + typed + sizeTag + sweetTag;
    // 選了店家、打的是清單裡沒有的品項：記下來，下次這家店的商品選單就有
    if (a.store && typed && !itemsNow()[typed]) {
      S.rememberItem(a.mode === 'food'
        ? { store: a.store, kind: 'food', name: typed, kcal: Math.round(Number(f.kcal.value) / (a.qty || 1)) || 0 }
        : { store: a.store, kind: 'drink', name: typed, ml: Number(f.ml.value) || 0, sugar: Number(f.sugar.value) || 0, kcal: Number(f.kcal.value) || 0 });
    }
    const rec = a.mode === 'food'
      ? { date, meal: a.meal, name, qty: a.qty, kcal: f.kcal.value, note: f.note.value }
      : { date, name, ml: f.ml.value, sugar: f.sugar.value, kcal: f.kcal.value, hydrate: f.hydrate.checked };
    const msg = (a.edit ? '已更新' : '已儲存') + (moved ? '，在 ' + dateLabel(date) : '');
    const ok = attempt(() => {
      if (a.edit && a.edit.kind === a.mode) { S.update(a.edit.kind, a.edit.id, rec); return; }
      if (a.mode === 'food') S.addFood(rec); else S.addDrink(rec);
      if (a.edit) S.remove(a.edit.kind, a.edit.id); // 修改時把飲食改成飲料（或反過來）：新的存好才刪舊的
    }, msg);
    if (ok) { state.adding = null; if (moved) state.date = date; go('home'); } // 日期不是原本那天就跳過去，才看得到這筆
  } else if (f.id === 'bodyForm') {
    attempt(() => S.saveBody({ height: f.height.value, weight: f.weight.value }, S.today()), '已儲存');
  } else if (f.id === 'kcalForm') {
    attempt(() => S.saveKcalProfile({ sex: f.sex.value, birthYear: f.birthYear.value, activity: f.activity.value, goal: f.goal.value }), '已儲存');
  } else if (f.id === 'goalForm') {
    attempt(() => S.saveSettings({ mlPerKg: f.mlPerKg.value, sugarLimit: f.sugarLimit.value, kcalTarget: f.kcalTarget.value, waterUnit: f.waterUnit.value }), '目標已儲存');
  }
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target.id === 'waterIn') { e.preventDefault(); e.target.blur(); document.querySelector('[data-act="water"]').click(); return; }
  if (e.key !== 'Escape') return; if (state.sheet) closeSheet(); else if (state.adding) closeAdd(); });

// ---------------- 啟動 ----------------
S.onChange(() => { if (!state.adding) render(); });
// 同步狀態變了：只更新同步那張卡和底部分頁，不重畫整頁，才不會打斷正在填的表單
G.onStatus(() => {
  renderTabbar();
  const card = $('syncCard'); if (card) card.innerHTML = syncCard();
  if (state.tab === 'home' && !state.adding) render();
});
applyLook();
G.start();
render();
window.__dietbookBooted = true; // index.html 的啟動檢查看這個
if (state.tab === 'home' && !S.bodyAt(S.today()) && !S.dates().length) go('body'); // 第一次開啟先填身高體重

// ---------------- 離線快取與換版 ----------------
// 新版的 service worker 在背景把檔案抓齊並接管後，這裡會收到 controllerchange，請使用者點一下重新載入。
// 回到前景時主動檢查一次，因為 iPhone 主畫面 App 從背景回來不算重新開啟。
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('./sw.js').then((reg) => {
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); });
  }).catch(() => {});
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadController) { state.updateReady = true; if (!state.sheet && !state.adding) render(); } });
}
