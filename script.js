"use strict";

/* ================= 載入動畫：手繪白色香菸，每 10% 斷一截，燒完接年齡確認頁 ================= */
(function runLoader() {
  const loader = document.querySelector("#loader");
  const body = document.querySelector("#cig-body");
  if (!loader || !body) return;
  const svg = body.ownerSVGElement;
  const smoke = document.querySelector("#cig-smoke");
  const bits = document.querySelector("#cig-bits");
  const noise = document.querySelector("#sketch-noise");
  const num = document.querySelector("#loader-num");
  const NS = "http://www.w3.org/2000/svg";

  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const MIN_MS = reduced ? 1500 : 5200;  /* 最短播放時間 */
  const MAX_WAIT = 10000;                /* 網路再慢也最多等 10 秒 */

  /* 香菸尺寸（SVG 座標） */
  const X0 = 40, TOP = 120, BOT = 182, R = 10;
  const FILTER_END = 270, FULL_END = 1040;
  const SEG = (FULL_END - FILTER_END) / 10;

  /* 固定亂數：同一段的鋸齒每次都一樣，只靠濾鏡讓線條「抖」 */
  const jitter = (seed) => { const x = Math.sin(seed * 999.7) * 43758.5453; return x - Math.floor(x); };
  function jaggedPoints(x, seed, dir = 1) {
    const pts = [];
    const n = 6;
    for (let i = 0; i <= n; i++) {
      const y = TOP + ((BOT - TOP) * i) / n;
      const dx = i === 0 || i === n ? 0 : (jitter(seed + i) - 0.5) * 22 * dir;
      pts.push([x + dx, y]);
    }
    return pts;
  }
  const el = (tag, attrs) => {
    const node = document.createElementNS(NS, tag);
    Object.entries(attrs).forEach(([k, v]) => node.setAttribute(k, v));
    return node;
  };

  function drawBody(step) {
    body.replaceChildren();
    const end = FULL_END - SEG * step;
    const jag = jaggedPoints(end, step * 7 + 3);
    const outline = (o) =>
      `M ${X0 + R + o} ${TOP + o} L ${jag[0][0]} ${TOP + o} ` +
      jag.slice(1).map(([x, y]) => `L ${x + o} ${y}`).join(" ") +
      ` L ${X0 + R} ${BOT + o} Q ${X0 + o} ${BOT}, ${X0 + o} ${BOT - R} L ${X0 - o} ${TOP + R} Q ${X0} ${TOP - o}, ${X0 + R + o} ${TOP + o}`;
    /* 兩次描線＝手繪感 */
    body.append(el("path", { class: "line", d: outline(0) }));
    body.append(el("path", { class: "line-2", d: outline(2.2) }));

    /* 濾嘴：交界線＋斜線排線 */
    body.append(el("path", { class: "line", d: `M ${FILTER_END} ${TOP + 2} Q ${FILTER_END + 3} ${(TOP + BOT) / 2}, ${FILTER_END - 1} ${BOT - 2}` }));
    for (let x = X0 + 22; x < FILTER_END - 12; x += 24) {
      body.append(el("path", { class: "hatch", d: `M ${x} ${BOT - 8} L ${x + 16} ${TOP + 8}` }));
    }
    /* 菸紙上的幾筆紋路 */
    if (end - FILTER_END > 60) {
      body.append(el("path", { class: "hatch", d: `M ${FILTER_END + 30} ${TOP + 14} L ${Math.min(end - 40, FILTER_END + 220)} ${TOP + 13}` }));
    }

    if (step < 10) {
      /* 燒焦處的短線 */
      for (let i = 0; i < 4; i++) {
        const y = TOP + 10 + i * 14;
        body.append(el("path", { class: "tick", d: `M ${end - 26 - jitter(step + i) * 10} ${y} l 10 ${3 - i}` }));
      }
      /* 火點周圍的小線條 */
      [[18, -10], [24, 6], [16, 22]].forEach(([dx, dy], i) =>
        body.append(el("path", { class: "spark", d: `M ${end + 10} ${(TOP + BOT) / 2 + dy - 6} l ${dx} ${dy / 2}`, style: `animation-delay:${-i * 0.3}s` })));
      smoke.setAttribute("transform", `translate(${end + 4} ${TOP - 6})`);
    }
  }

  /* 斷掉的一截：兩端都是鋸齒，往下掉 */
  function dropBit(step) {
    const right = FULL_END - SEG * (step - 1);
    const left = right - SEG;
    const a = jaggedPoints(left, step * 7 + 3);
    const b = jaggedPoints(right, (step - 1) * 7 + 3).reverse();
    const d = `M ${a[0][0]} ${a[0][1]} ` + a.slice(1).map(([x, y]) => `L ${x} ${y}`).join(" ") +
      " " + b.map(([x, y]) => `L ${x} ${y}`).join(" ") + " Z";
    const g = el("g", { class: "bit" });
    g.append(el("path", { class: "line", d }));
    g.append(el("path", { class: "hatch", d: `M ${left + 18} ${TOP + 20} l ${SEG - 40} 6 M ${left + 24} ${TOP + 40} l ${SEG - 46} -4` }));
    bits.append(g);
    g.addEventListener("animationend", () => g.remove());
  }

  /* 線條抖動（手繪動畫的 line boil） */
  let seed = 1;
  const boil = reduced ? null : setInterval(() => { seed = (seed % 4) + 1; noise.setAttribute("seed", seed); }, 140);

  let loaded = document.readyState === "complete";
  window.addEventListener("load", () => { loaded = true; });
  setTimeout(() => { loaded = true; }, MAX_WAIT);

  const start = performance.now();
  let shown = 1;
  let step = 0;
  drawBody(0);

  function finish() {
    svg.classList.add("is-out");
    setTimeout(() => {
      if (boil) clearInterval(boil);
      loader.classList.add("is-done");
      document.documentElement.classList.remove("is-loading");
      setTimeout(() => loader.remove(), 900);
    }, 1100);
  }

  function tick(now) {
    const t = Math.min(1, (now - start) / MIN_MS);
    let target = 1 + t * 99;
    if (!loaded) target = Math.min(target, 92);   /* 還沒載完就停在 92% 等 */
    shown += (target - shown) * 0.2;
    if (target - shown < 0.05) shown = target;

    const pct = Math.max(1, Math.min(100, Math.floor(shown)));
    num.textContent = pct;
    loader.setAttribute("aria-valuenow", String(pct));

    /* 每到 10% 才燒掉一截（不連續） */
    const nextStep = Math.min(10, Math.floor(pct / 10));
    while (step < nextStep) { step += 1; dropBit(step); drawBody(step); }

    if (pct >= 100) finish();
    else requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
})();

/* ================= 基本設定 ================= */
const DESIGN_WIDTH = 1920;
const app = document.querySelector("#app");
const pages = [...document.querySelectorAll(".page")];
const validPageIds = new Set(pages.map((p) => p.id));
let pendingScrollTarget = null;

/* 共用頁首、頁尾（age 頁沒有） */
document.querySelectorAll(".site-header").forEach((el) =>
  el.append(document.querySelector("#header-template").content.cloneNode(true)));
document.querySelectorAll(".site-footer").forEach((el) =>
  el.append(document.querySelector("#footer-template").content.cloneNode(true)));

/* ================= 電腦滿版：依視窗寬度等比例縮放 ================= */
function fitPageToWindow() {
  const width = document.documentElement.clientWidth;
  if (width <= 0) return;
  /* 手機版（820px 以下）改用自適應排版；會員資料中間欄（600px 寬）縮放到手機寬度 */
  const isMobile = window.matchMedia("(max-width: 820px)").matches;
  document.documentElement.style.setProperty("--mz", String(width / 600));
  /* 煙霧玻璃全螢幕時不縮放，讓玻璃鋪滿螢幕 */
  const zoom = isMobile || document.fullscreenElement ? "1" : String(width / DESIGN_WIDTH);
  if (app.style.zoom !== zoom) app.style.zoom = zoom;
}
let frame = null;
function scheduleFit() {
  if (frame !== null) return;
  frame = requestAnimationFrame(() => { frame = null; fitPageToWindow(); });
}
window.addEventListener("resize", scheduleFit);
window.addEventListener("load", scheduleFit);
if ("ResizeObserver" in window) new ResizeObserver(scheduleFit).observe(document.documentElement);

/* ================= 選單 ================= */
function closeMenus() {
  document.querySelectorAll(".menu-panel").forEach((m) => (m.hidden = true));
  document.querySelectorAll(".menu-button").forEach((b) => {
    b.setAttribute("aria-expanded", "false");
    b.setAttribute("aria-label", "開啟選單");
  });
}

/* ================= 頁面切換（網址 #hash） ================= */
const AGE_KEY = "smokyGlassAgeOK";
const AGE_GATED = new Set(["face", "quiz", "glass"]);
const LOGIN_GATED = new Set(["quiz", "glass"]);
const PAGE_ALIAS = { login: "face" };   /* 登入與註冊合併到「登入／註冊」頁 */
function renderPage() {
  let id = location.hash.slice(1);
  id = PAGE_ALIAS[id] || id;
  if (!validPageIds.has(id)) id = "age";
  let ageOK = false, loggedIn = false;
  try { ageOK = sessionStorage.getItem(AGE_KEY) === "1"; loggedIn = !!sessionStorage.getItem("smokyGlassMemberName"); } catch {}
  /* 登入頁、測驗、煙霧玻璃需要先通過年齡確認；測驗與煙霧玻璃要先登入 */
  if (AGE_GATED.has(id) && !ageOK) id = "age";
  else if (LOGIN_GATED.has(id) && !loggedIn) id = "face";
  updateAuthNav(loggedIn);
  pages.forEach((p) => (p.hidden = p.id !== id));
  closeMenus();
  fitPageToWindow();
  window.scrollTo({ top: 0, left: 0, behavior: "instant" });

  const targetId = pendingScrollTarget;
  pendingScrollTarget = null;
  requestAnimationFrame(() => requestAnimationFrame(() => {
    const target = targetId && document.getElementById(targetId);
    if (target && document.getElementById(id).contains(target)) {
      target.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }));
  /* 通知掃臉／測驗／煙霧玻璃頁目前在哪一頁 */
  document.dispatchEvent(new CustomEvent("sg:page", { detail: id }));
}

function navigate(id, scrollTarget = null) {
  if (!validPageIds.has(id)) return;
  pendingScrollTarget = scrollTarget;
  if (location.hash === `#${id}`) renderPage();
  else location.hash = id;
}
window.addEventListener("hashchange", renderPage);

/* ================= 年齡確認 ================= */
/* 已滿20歲 → 首頁；按「登入」→ 掃臉登入／註冊 → 心情測驗 → 煙霧玻璃 */
document.querySelector("#age-yes").addEventListener("click", () => {
  try { sessionStorage.setItem(AGE_KEY, "1"); } catch {}
  navigate("home");
});

/* 頁首：未登入顯示「登入」；登入後顯示「會員」與「登出」 */
function updateAuthNav(loggedIn) {
  document.querySelectorAll(".nav-login").forEach((a) => {
    a.textContent = loggedIn ? "會員" : "登入";
    a.setAttribute("href", loggedIn ? "#member" : "#face");
  });
  document.querySelectorAll(".nav-register").forEach((a) => { a.hidden = !loggedIn; });
}
document.querySelector("#age-no").addEventListener("click", () => window.alert("未滿20歲不得吸菸。"));

/* ================= 點擊事件：選單、Logo、首頁捲動 ================= */
document.addEventListener("click", (event) => {
  const logo = event.target.closest(".logo");
  if (logo) { event.preventDefault(); navigate("home"); return; }

  const toggle = event.target.closest(".menu-button");
  if (toggle) {
    const menu = toggle.parentElement.querySelector(".menu-panel");
    const open = menu.hidden;
    closeMenus();
    menu.hidden = !open;
    toggle.setAttribute("aria-expanded", String(open));
    toggle.setAttribute("aria-label", open ? "關閉選單" : "開啟選單");
    return;
  }

  const scrollLink = event.target.closest("[data-scroll-target]");
  if (scrollLink) { event.preventDefault(); navigate("home", scrollLink.dataset.scrollTarget); return; }

  if (event.target.closest('[data-action="logout"]')) {
    event.preventDefault();
    closeMenus();
    logout();
    return;
  }
  if (event.target.closest('[data-action="settings"]')) {
    closeMenus();
    navigate("settings");
    return;
  }
  if (!event.target.closest(".menu-panel")) closeMenus();
});
document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeMenus(); });

/* ================= 會員名字與隨機資料 ================= */
const NAME_KEY = "smokyGlassMemberName";
const DATA_KEY = "smokyGlassMemberData";
const BRANDS = ["Marlboro", "Parliament", "Kent", "Lucky Strike", "Mevius", "Winston", "Camel"];
const WEEKDAYS = ["日", "一", "二", "三", "四", "五", "六"];
const rand = (a, b) => Math.floor(Math.random() * (b - a + 1)) + a;
const pad = (n) => String(n).padStart(2, "0");

function setMemberName(name) {
  document.querySelectorAll(".js-member-name").forEach((el) => {
    el.textContent = name || "名字";
    el.title = name || "";
  });
}
const store = {
  get: (k) => { try { return sessionStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { sessionStorage.setItem(k, v); } catch {} }
};

const dayKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const weekLabels = (now = new Date()) => Array.from({ length: 7 }, (_, i) => WEEKDAYS[new Date(now.getFullYear(), now.getMonth(), now.getDate() - (6 - i)).getDay()]);
const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

/* 跨日時把「近一週」往前推，今天從 0 開始 */
function rollDays(data) {
  const now = new Date();
  const today = dayKey(now);
  if (data.date && data.date !== today) {
    const diff = Math.round((new Date(today) - new Date(data.date)) / 86400000);
    if (diff > 0) data.week = diff >= 7 ? [0, 0, 0, 0, 0, 0, 0] : [...data.week.slice(diff), ...Array(diff).fill(0)];
  }
  data.date = today;
  data.days = weekLabels(now);
  if (data.autoCount === undefined) data.autoCount = true;
  if (!Array.isArray(data.records)) data.records = [];
  return data;
}

function createMemberData() {
  const now = new Date();
  const age = rand(20, 55);
  const week = Array.from({ length: 7 }, () => rand(1, 14));
  week[6] = 0;   /* 今日吸菸從 0 開始，進入煙霧玻璃頁才累加 */
  const records = Array.from({ length: 3 }, () => {
    const d = new Date(now);
    d.setDate(d.getDate() - rand(1, 3));   /* 過去的紀錄只放在前幾天，今天的由使用時新增 */
    d.setHours(rand(8, 23), rand(0, 59));
    return { time: d.getTime(), brand: BRANDS[rand(0, BRANDS.length - 1)], count: rand(1, 2) };
  }).sort((a, b) => b.time - a.time);
  return {
    zeroToday: true, autoCount: true, date: dayKey(now),
    age, years: rand(1, Math.min(25, age - 18)), minutes: rand(4, 12), week, records,
    days: week.map((_, i) => WEEKDAYS[new Date(now.getFullYear(), now.getMonth(), now.getDate() - (6 - i)).getDay()])
  };
}

/* 吸菸時長：6分12秒、45秒 */
function fmtDuration(sec) {
  sec = Math.max(0, Math.round(sec));
  const m = Math.floor(sec / 60), s = sec % 60;
  return m ? `${m}分${s ? s + "秒" : ""}` : `${s}秒`;
}
function renderMemberData(data) {
  const set = (k, v) => document.querySelectorAll(`[data-stat="${k}"]`).forEach((el) => (el.textContent = v));
  set("age", data.age);
  set("years", data.years);

  const total = data.week.reduce((s, n) => s + n, 0);
  const avg = (total / 7).toFixed(1);
  const today = data.week[6];
  const diff = (today - total / 7).toFixed(1);
  const last = data.records.length ? new Date(data.records[0].time) : null;
  const lastText = !last ? "尚無紀錄" :
    `${last.toDateString() === new Date().toDateString() ? "" : `${last.getMonth() + 1}/${last.getDate()} `}${pad(last.getHours())}:${pad(last.getMinutes())}`;

  document.querySelector("#card-habit .data-inner").innerHTML =
    `<div class="data-row"><span>每日平均</span><strong>${avg} 支</strong></div>
     <div class="data-row"><span>平均每支時長</span><strong>${data.minutes} 分鐘</strong></div>`;
  document.querySelector("#card-today .data-inner").innerHTML =
    `<div class="data-row"><span>今日吸菸</span><strong>${today} 支</strong></div>
     <div class="data-row"><span>上次吸菸 ${lastText}</span><span>${diff >= 0 ? "高於" : "低於"}週平均 ${Math.abs(diff)} 支</span></div>`;
  document.querySelector("#card-week .data-inner").innerHTML =
    `<div class="bars">${data.week.map((n, i) =>
      `<div><span>${n}</span><i style="height:${Math.max(8, Math.min(90, (n / 14) * 90))}px"></i><span>${esc(data.days[i])}</span></div>`).join("")}</div>`;
  document.querySelector("#card-records .data-inner").innerHTML =
    `<div class="rec head"><span>日期</span><span>時間</span><span>菸品品牌</span><span>支數</span></div>` +
    data.records.slice(0, 3).map((r) => {
      const d = new Date(r.time);
      const dur = r.duration > 0 ? ` <small class="rec-dur">· ${fmtDuration(r.duration)}</small>` : "";
      return `<div class="rec"><span>${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())}</span><span>${pad(d.getHours())}:${pad(d.getMinutes())}</span><span>${esc(r.brand)}${dur}</span><span>${esc(r.count)}</span></div>`;
    }).join("");
}

setMemberName(store.get(NAME_KEY) || "");
let memberData;
try { memberData = JSON.parse(store.get(DATA_KEY)); } catch { memberData = null; }
if (!memberData || !memberData.week || !memberData.zeroToday) memberData = createMemberData();
rollDays(memberData);
store.set(DATA_KEY, JSON.stringify(memberData));
renderMemberData(memberData);

/* 存檔：分頁內（sessionStorage）＋已掃臉登記的成員另存到這台裝置（localStorage） */
const FACES_KEY = "smokyGlassFaces";
const MEMBER_ID_KEY = "smokyGlassMemberId";
function readFaces() { try { return JSON.parse(localStorage.getItem(FACES_KEY)) || []; } catch { return []; } }
function writeFaces(list) { try { localStorage.setItem(FACES_KEY, JSON.stringify(list)); return true; } catch { return false; } }
function persistMember() {
  store.set(DATA_KEY, JSON.stringify(memberData));
  const id = store.get(MEMBER_ID_KEY);
  if (!id) return;
  const list = readFaces();
  const m = list.find((x) => x.id === id);
  if (m) { m.profile = memberData; writeFaces(list); }
}
/* 換成某位成員的資料（掃臉、登入時呼叫）；沒有存過就用新的資料 */
function loadMemberProfile(profile) {
  memberData = rollDays(profile && profile.week ? JSON.parse(JSON.stringify(profile)) : createMemberData());
  persistMember();
  renderMemberData(memberData);
}
window.SGMember = {
  get: () => memberData,
  lastAuto: null,
  /* 把這次在煙霧玻璃頁的實際時長寫進紀錄，並用真實時長更新「平均每支時長」 */
  setDuration(time, sec) {
    const r = memberData.records.find((x) => x.time === time);
    if (!r) return false;
    r.duration = Math.max(0, Math.round(sec));
    const ds = memberData.records.filter((x) => x.duration >= 30).map((x) => x.duration);
    if (ds.length) memberData.minutes = Math.max(1, Math.round(ds.reduce((a, b) => a + b, 0) / ds.length / 60));
    persistMember();
    renderMemberData(memberData);
    return true;
  },
  fmtDuration,
  set(data) { memberData = rollDays(data); persistMember(); renderMemberData(memberData); },
  load: loadMemberProfile,
  fresh: createMemberData,
  readFaces, writeFaces,
  brands: BRANDS,
};

/* 今日吸菸頻率的「+」：新增一次吸菸（隨機品牌），今日、近一週、菸品紀錄會一起更新 */
function addSmokeRecord() {
  const record = { time: Date.now(), brand: BRANDS[rand(0, BRANDS.length - 1)], count: 1 };
  memberData.records.unshift(record);
  memberData.records = memberData.records.slice(0, 10);
  rollDays(memberData);
  memberData.week[6] += 1;
  persistMember();
  renderMemberData(memberData);
  return record;
}
document.querySelector("#add-record").addEventListener("click", () => addSmokeRecord());

/* 進入「煙霧玻璃」頁＝開始一次吸菸，今日吸菸 +1
   （3 分鐘內重新整理或來回切換頁面不重複計算） */
const LAST_COUNT_KEY = "smokyGlassLastCount";
const COUNT_COOLDOWN = 3 * 60 * 1000;
document.addEventListener("sg:page", (e) => {
  if (e.detail !== "glass" || memberData.autoCount === false) return;
  const lastCount = Number(store.get(LAST_COUNT_KEY)) || 0;
  if (Date.now() - lastCount < COUNT_COOLDOWN) return;
  /* 離開煙霧玻璃頁不到 3 分鐘就回來：算同一次吸菸，繼續計時，不重複 +1 */
  let session = null;
  try { session = JSON.parse(sessionStorage.getItem("smokyGlassSession")); } catch {}
  if (session && session.lastLeave && Date.now() - session.lastLeave < COUNT_COOLDOWN && session.who === (store.get(NAME_KEY) || "")) return;
  store.set(LAST_COUNT_KEY, String(Date.now()));
  const record = addSmokeRecord();
  /* 讓煙霧玻璃頁知道這次進來新增的是哪一筆，離開時把時長寫進去 */
  window.SGMember.lastAuto = { time: record.time, at: Date.now() };
});

/* ================= 密碼（前端雜湊，只存在這台裝置） ================= */
const bytesToHex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
async function hashPassword(password, saltHex) {
  if (!window.crypto || !crypto.subtle) throw new Error("需要以 https 或 localhost 開啟才能使用密碼功能");
  const salt = saltHex ? new Uint8Array(saltHex.match(/../g).map((h) => parseInt(h, 16))) : crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", salt, iterations: 120000, hash: "SHA-256" }, key, 256);
  return { salt: bytesToHex(salt), hash: bytesToHex(bits) };
}
async function checkPassword(password, stored) {
  if (!stored || !stored.salt) return false;
  return (await hashPassword(password, stored.salt)).hash === stored.hash;
}
window.SGPassword = { hash: hashPassword, check: checkPassword };

/* ================= 登入／登出 ================= */
/* 帳號名稱＝註冊（掃臉）時的名字，需在「設定」設過密碼才能用帳號密碼登入 */
async function loginWithPassword(name, password) {
  name = String(name || "").trim();
  if (!name || !password) return { ok: false, error: "請輸入帳號名稱和密碼。" };
  const member = readFaces().find((m) => m.name.toLowerCase() === name.toLowerCase());
  if (!member) return { ok: false, error: "這台裝置上找不到這個帳號。第一次來請用「掃臉登入／註冊」。" };
  if (!member.password) return { ok: false, error: "這個帳號還沒設定密碼，請先用掃臉登入，之後可在「設定」設定密碼。" };
  let ok = false;
  try { ok = await checkPassword(password, member.password); } catch (e) { return { ok: false, error: e.message }; }
  if (!ok) return { ok: false, error: "密碼錯誤，請再試一次。" };
  setMemberName(member.name);
  store.set(NAME_KEY, member.name);
  store.set(MEMBER_ID_KEY, member.id);
  loadMemberProfile(member.profile);
  return { ok: true, member };
}
window.SGLogin = loginWithPassword;

/* 舊的登入頁已合併到「登入／註冊」頁，這裡保留相容 */
const loginForm = document.querySelector("#login-form");
loginForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const r = await loginWithPassword(document.querySelector("#account").value, document.querySelector("#password").value);
  if (!r.ok) { window.alert(r.error); return; }
  document.querySelector("#password").value = "";
  navigate("quiz");
});
document.querySelector("#register").addEventListener("click", () => navigate("face"));

function logout() {
  /* 先讓煙霧玻璃頁把這次的時長寫進目前會員的紀錄 */
  document.dispatchEvent(new CustomEvent("sg:logout"));
  for (const k of [NAME_KEY, MEMBER_ID_KEY, "smokyGlassExpression", "smokyGlassMood", "smokyGlassLastCount", "smokyGlassSession", "smokyGlassFaceShot"]) {
    try { sessionStorage.removeItem(k); } catch {}
  }
  memberData = rollDays(createMemberData());
  store.set(DATA_KEY, JSON.stringify(memberData));
  renderMemberData(memberData);
  setMemberName("");
  navigate("home");
}
window.SGLogout = logout;

/* ================= 聯絡我們：真的寄到你的信箱（Web3Forms） ================= */

/*
  設定方式：
  1. 到 https://web3forms.com 輸入「要收信的信箱」，Access Key 會寄到那個信箱。
  2. 把下面的字串換成你收到的 Access Key。
  3. 之後有人在「聯絡我們」按發送，訊息就會寄到那個信箱。
  （Access Key 本來就可以公開放在網頁裡，不是密碼。）
*/
const WEB3FORMS_ACCESS_KEY = "dd17a795-8c8f-4885-ae93-7ffdf6d3e88e";

const contactForm = document.querySelector("#contact-form");
contactForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!contactForm.reportValidity()) return;

  /* 防垃圾訊息：機器人會勾到這個隱藏欄位，真人看不到 */
  if (document.querySelector("#c-botcheck").checked) return;

  if (WEB3FORMS_ACCESS_KEY === "YOUR_ACCESS_KEY_HERE") {
    window.alert("尚未設定收信用的 Access Key，請先在 script.js 填入。");
    return;
  }

  const name = document.querySelector("#c-name").value.trim();
  const button = contactForm.querySelector('button[type="submit"]');
  const label = button.textContent;
  button.disabled = true;
  button.textContent = "發送中…";

  try {
    const response = await fetch("https://api.web3forms.com/submit", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        access_key: WEB3FORMS_ACCESS_KEY,
        subject: `SMOKY GLASS 聯絡我們：${name}`,
        from_name: "SMOKY GLASS 網站",
        name,
        email: document.querySelector("#c-mail").value.trim(),
        message: document.querySelector("#c-msg").value.trim()
      })
    });
    const result = await response.json();

    if (!result.success) throw new Error(result.message || "send failed");

    window.alert("已送出，我們會盡快回覆您。");
    contactForm.reset();
  } catch (error) {
    window.alert("發送失敗，請稍後再試，或確認網路連線。");
  } finally {
    button.disabled = false;
    button.textContent = label;
  }
});

/* ================= 文字捲動效果：由上到下、一行一行由淺到深 ================= */
(function scrollRevealText() {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

  const TARGETS = "h1, h2, h3, p, li, label, .map-title";
  /* 會被程式改內容的文字不拆（名字、數字、資料卡），載入畫面也不拆 */
  const SKIP = "#loader, .js-member-name, [data-stat], .data-inner, .visually-hidden, .no-reveal";
  const LIGHT = 0.16;   /* 最淺的透明度 */
  const items = [];

  document.querySelectorAll(TARGETS).forEach((el) => {
    if (el.closest(SKIP)) return;
    const chars = [];
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (walker.nextNode()) {
      const node = walker.currentNode;
      /* 巢狀目標（例如 li 裡面還有 li）交給內層自己處理 */
      if (node.parentElement.closest(TARGETS) !== el) continue;
      if (node.parentElement.closest(SKIP)) continue;
      if (!node.textContent.trim()) continue;
      nodes.push(node);
    }
    nodes.forEach((node) => {
      const text = node.textContent;
      const frag = document.createDocumentFragment();
      /* 讀屏軟體讀原文，畫面上顯示拆開的字 */
      const sr = document.createElement("span");
      sr.className = "visually-hidden";
      sr.textContent = text;
      const visual = document.createElement("span");
      visual.setAttribute("aria-hidden", "true");
      /* 中文一字一格；英文、數字以單字為一格，避免斷行跑掉 */
      (text.match(/[A-Za-z0-9.,'’%@\-]+|\s+|./gsu) || []).forEach((piece) => {
        if (/^\s+$/.test(piece)) { visual.append(piece); return; }
        const s = document.createElement("span");
        s.className = "sr-char";
        s.textContent = piece;
        visual.append(s);
        chars.push(s);
      });
      frag.append(sr, visual);
      node.replaceWith(frag);
    });
    if (chars.length) items.push({ el, chars, lines: null, measured: false, scroller: el.closest(".col-scroll") });
  });

  /* 量出每個字在第幾行（相對於段落頂端的高度），只在換頁、縮放時重新量 */
  function measure(item) {
    const elTop = item.el.getBoundingClientRect().top;
    const lines = [];
    item.chars.forEach((c) => {
      const r = c.getBoundingClientRect();
      const dy = r.top + r.height / 2 - elTop;
      let line = lines.find((l) => Math.abs(l.dy - dy) < Math.max(4, r.height * 0.4));
      if (!line) { line = { dy, chars: [], last: -1 }; lines.push(line); }
      line.chars.push(c);
    });
    item.lines = lines;
    item.measured = true;
  }

  let queued = false;
  function update() {
    queued = false;
    const vh = window.innerHeight;
    const docMax = Math.max(0, document.documentElement.scrollHeight - vh - window.scrollY);
    const start = vh * 0.95;   /* 這一行在畫面 95% 高度時最淺 */
    const end = vh * 0.6;      /* 往上到畫面 60% 高度時全深 */
    const progressAt = (y) => (start - y) / (start - end);

    items.forEach((item) => {
      if (!item.el.getClientRects().length) { item.measured = false; return; }  /* 隱藏中的頁面 */
      if (!item.measured) measure(item);
    });

    /* 先全部讀位置，再一起改透明度 */
    const jobs = [];
    items.forEach((item) => {
      if (!item.measured) return;
      const elTop = item.el.getBoundingClientRect().top;
      let remain = docMax;
      if (item.scroller) {
        const sc = item.scroller;
        const scale = sc.getBoundingClientRect().height / (sc.clientHeight || 1);
        remain += Math.max(0, sc.scrollHeight - sc.clientHeight - sc.scrollTop) * scale;
      }
      item.lines.forEach((line) => {
        const y = elTop + line.dy;
        /* 一進頁面就在第一個畫面裡的字，直接全深 */
        if (!item.scroller && y + window.scrollY < start) {
          if (line.last !== 1) jobs.push([line, 1]);
          return;
        }
        let p = progressAt(y);
        /* 頁尾附近、捲不上去的行：捲到底時也要全深 */
        const reachable = progressAt(y - remain);
        if (reachable < 1) p = reachable > 0 ? p / reachable : 1;
        p = Math.round(Math.min(1, Math.max(0, p)) * 100) / 100;
        if (p !== line.last) jobs.push([line, p]);
      });
    });
    jobs.forEach(([line, p]) => {
      line.last = p;
      const o = (LIGHT + (1 - LIGHT) * p).toFixed(2);
      line.chars.forEach((c) => { c.style.opacity = o; });
    });
  }
  const remeasure = () => { items.forEach((i) => { i.measured = false; i.lines && i.lines.forEach((l) => (l.last = -1)); }); schedule(); };
  const schedule = () => { if (!queued) { queued = true; requestAnimationFrame(update); } };

  window.addEventListener("scroll", schedule, { passive: true });
  window.addEventListener("resize", remeasure);
  window.addEventListener("hashchange", () => requestAnimationFrame(remeasure));
  window.addEventListener("load", remeasure);
  if (document.fonts) document.fonts.ready.then(remeasure);
  document.querySelectorAll(".col-scroll").forEach((sc) => sc.addEventListener("scroll", schedule, { passive: true }));
  schedule();
})();

renderPage();