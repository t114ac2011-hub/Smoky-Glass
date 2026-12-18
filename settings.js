"use strict";
/* =========================================================
   設定頁：名字、年齡、菸齡、每支時長、密碼、近一週吸菸頻率、菸品紀錄
   資料透過 script.js 的 SGMember 讀寫，會員資料頁會同步更新
   ========================================================= */
(function () {
  const page = document.getElementById("settings");
  if (!page || !window.SGMember) return;
  const $ = (id) => document.getElementById(id);
  const M = window.SGMember;
  const ss = {
    get: (k) => { try { return sessionStorage.getItem(k); } catch { return null; } },
    set: (k, v) => { try { sessionStorage.setItem(k, v); } catch {} },
  };
  const pad = (n) => String(n).padStart(2, "0");
  const toLocal = (t) => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`; };
  const clone = (o) => JSON.parse(JSON.stringify(o));

  function note(id, text, bad = false) {
    const el = $(id);
    el.textContent = text;
    el.classList.toggle("bad", bad);
    clearTimeout(el._t);
    if (!bad) el._t = setTimeout(() => (el.textContent = ""), 3000);
  }
  const currentMember = () => {
    const id = ss.get("smokyGlassMemberId");
    return id ? M.readFaces().find((m) => m.id === id) || null : null;
  };
  const intIn = (id, lo, hi) => {
    const v = Number($(id).value);
    return Number.isInteger(v) && v >= lo && v <= hi ? v : null;
  };

  /* ---------- 基本資料 ---------- */
  function fillProfile() {
    const d = M.get();
    $("s-name").value = ss.get("smokyGlassMemberName") || "";
    $("s-age").value = d.age;
    $("s-years").value = d.years;
    $("s-minutes").value = d.minutes;
  }
  $("s-profile").addEventListener("submit", (e) => {
    e.preventDefault();
    const name = $("s-name").value.trim().replace(/\s+/g, " ").slice(0, 20);
    const age = intIn("s-age", 0, 120), years = intIn("s-years", 0, 100), minutes = intIn("s-minutes", 1, 60);
    if (!name) return note("s-profile-note", "請輸入名字。", true);
    if (age === null) return note("s-profile-note", "年齡請輸入 0～120 的整數。", true);
    if (age < 20) return note("s-profile-note", "依法未滿 20 歲不得吸菸，無法使用本服務。", true);
    if (years === null || years > age) return note("s-profile-note", "菸齡請輸入 0 到年齡之間的整數。", true);
    if (minutes === null) return note("s-profile-note", "每支時長請輸入 1～60 分鐘。", true);

    const d = M.get();
    d.age = age; d.years = years; d.minutes = minutes;
    /* 已登記成員連同名字一起改 */
    const id = ss.get("smokyGlassMemberId");
    if (id) {
      const list = M.readFaces();
      const m = list.find((x) => x.id === id);
      if (m) { m.name = name; M.writeFaces(list); }
    }
    ss.set("smokyGlassMemberName", name);
    if (typeof window.setMemberName === "function") window.setMemberName(name);
    M.set(d);
    fillWho();
    note("s-profile-note", "已儲存 ✓");
  });

  /* ---------- 密碼 ---------- */
  function fillPassword() {
    const m = currentMember();
    const has = !!(m && m.password);
    $("s-pass-fields").hidden = !m;
    $("s-pass-face").hidden = !!m;
    $("s-pass-state").textContent = m ? (has ? "已設定" : "尚未設定") : "";
    $("s-pass-hint").textContent = m
      ? `設定後，在「登入」頁輸入帳號「${m.name}」和密碼也能登入。密碼只會加密後存在這台裝置。`
      : "密碼會綁定在掃臉登記的成員上。目前沒有登記的成員身分，請先掃臉登記，或用已設定密碼的帳號登入。";
    $("s-old-wrap").hidden = !has;
    $("s-pass-remove").hidden = !has;
    for (const id of ["s-old", "s-new", "s-new2"]) $(id).value = "";
  }
  async function verifyOld(m) {
    if (!m.password) return true;
    const ok = await window.SGPassword.check($("s-old").value, m.password);
    if (!ok) note("s-pass-note", "目前密碼不正確。", true);
    return ok;
  }
  $("s-pass").addEventListener("submit", async (e) => {
    e.preventDefault();
    const m = currentMember();
    if (!m) return;
    const a = $("s-new").value, b = $("s-new2").value;
    if (a.length < 4) return note("s-pass-note", "新密碼至少要 4 個字元。", true);
    if (a !== b) return note("s-pass-note", "兩次輸入的新密碼不一樣。", true);
    const btn = $("s-pass-save");
    btn.disabled = true;
    try {
      if (!(await verifyOld(m))) return;
      const hashed = await window.SGPassword.hash(a);
      const list = M.readFaces();
      const target = list.find((x) => x.id === m.id);
      target.password = hashed;
      if (!M.writeFaces(list)) return note("s-pass-note", "瀏覽器不允許儲存資料（可能是無痕模式）。", true);
      fillPassword();
      note("s-pass-note", "密碼已更新 ✓");
    } catch (err) {
      note("s-pass-note", err.message, true);
    } finally {
      btn.disabled = false;
    }
  });
  $("s-pass-remove").addEventListener("click", async () => {
    const m = currentMember();
    if (!m || !m.password) return;
    try { if (!(await verifyOld(m))) return; } catch (err) { return note("s-pass-note", err.message, true); }
    if (!window.confirm("確定移除密碼？之後輸入帳號名稱就能直接登入。")) return;
    const list = M.readFaces();
    delete list.find((x) => x.id === m.id).password;
    M.writeFaces(list);
    fillPassword();
    note("s-pass-note", "已移除密碼。");
  });

  /* ---------- 近一週吸菸頻率 ---------- */
  function fillWeek() {
    const d = M.get();
    const box = $("s-week-inputs");
    box.replaceChildren();
    d.week.forEach((n, i) => {
      const cell = document.createElement("label");
      cell.className = "sg-day" + (i === 6 ? " today" : "");
      const t = document.createElement("span");
      t.textContent = i === 6 ? "今天" : `週${d.days[i]}`;
      const inp = document.createElement("input");
      inp.className = "field";
      inp.type = "number"; inp.min = "0"; inp.max = "99"; inp.step = "1";
      inp.value = n;
      inp.dataset.i = i;
      cell.append(t, inp);
      box.append(cell);
    });
    $("s-auto").checked = d.autoCount !== false;
  }
  $("s-week").addEventListener("submit", (e) => {
    e.preventDefault();
    const vals = [...$("s-week-inputs").querySelectorAll("input")].map((el) => Number(el.value));
    if (vals.some((v) => !Number.isInteger(v) || v < 0 || v > 99)) return note("s-week-note", "每天請輸入 0～99 的整數。", true);
    const d = M.get();
    d.week = vals;
    d.autoCount = $("s-auto").checked;
    M.set(d);
    note("s-week-note", "已儲存 ✓");
  });

  /* ---------- 菸品紀錄 ---------- */
  let draft = [];
  function fillRecords() {
    draft = clone(M.get().records || []);
    $("s-brands").replaceChildren(...M.brands.map((b) => { const o = document.createElement("option"); o.value = b; return o; }));
    renderRecords();
  }
  function renderRecords() {
    const list = $("s-rec-list");
    list.replaceChildren();
    if (!draft.length) {
      const p = document.createElement("p");
      p.className = "sg-meta";
      p.textContent = "目前沒有紀錄。";
      list.append(p);
    }
    draft.forEach((r, i) => {
      const row = document.createElement("div");
      row.className = "sg-rec";
      const dt = document.createElement("input");
      dt.className = "field"; dt.type = "datetime-local"; dt.value = toLocal(r.time);
      dt.setAttribute("aria-label", "日期時間");
      dt.addEventListener("change", () => { const t = new Date(dt.value).getTime(); if (!isNaN(t)) r.time = t; });
      const br = document.createElement("input");
      br.className = "field"; br.type = "text"; br.maxLength = 24; br.value = r.brand; br.setAttribute("list", "s-brands");
      br.setAttribute("aria-label", "菸品品牌");
      br.addEventListener("input", () => (r.brand = br.value));
      const ct = document.createElement("input");
      ct.className = "field"; ct.type = "number"; ct.min = "1"; ct.max = "20"; ct.step = "1"; ct.value = r.count;
      ct.setAttribute("aria-label", "支數");
      ct.addEventListener("input", () => (r.count = Number(ct.value)));
      const del = document.createElement("button");
      del.type = "button"; del.className = "sg-del"; del.textContent = "×";
      del.setAttribute("aria-label", "刪除這筆紀錄");
      del.addEventListener("click", () => { draft.splice(i, 1); renderRecords(); });
      row.append(dt, br, ct, del);
      list.append(row);
    });
    $("s-rec-add").hidden = draft.length >= 10;
  }
  $("s-rec-add").addEventListener("click", () => {
    if (draft.length >= 10) return;
    draft.unshift({ time: Date.now(), brand: M.brands[0], count: 1 });
    renderRecords();
  });
  $("s-records").addEventListener("submit", (e) => {
    e.preventDefault();
    for (const r of draft) {
      r.brand = String(r.brand || "").trim().slice(0, 24);
      if (!r.brand) return note("s-rec-note", "每一筆都要填菸品品牌。", true);
      if (!Number.isInteger(r.count) || r.count < 1 || r.count > 20) return note("s-rec-note", "支數請輸入 1～20 的整數。", true);
      if (!(r.time > 0)) return note("s-rec-note", "請填寫正確的日期時間。", true);
      if (r.time > Date.now() + 60000) return note("s-rec-note", "紀錄時間不能在未來。", true);
    }
    const d = M.get();
    d.records = draft.slice().sort((a, b) => b.time - a.time).slice(0, 10);
    M.set(d);
    fillRecords();
    note("s-rec-note", "已儲存 ✓（「今日吸菸」的數字請在上方吸菸頻率調整）");
  });
  $("s-clear").addEventListener("click", () => {
    if (!window.confirm("確定清空近一週吸菸頻率與全部菸品紀錄？")) return;
    const d = M.get();
    d.week = [0, 0, 0, 0, 0, 0, 0];
    d.records = [];
    M.set(d);
    fillWeek(); fillRecords();
    note("s-rec-note", "已清空。");
  });

  /* ---------- 進入頁面 ---------- */
  function fillWho() {
    const m = currentMember();
    const name = ss.get("smokyGlassMemberName");
    $("s-who").textContent = m
      ? `${m.name}，這些設定會存在這台裝置上，下次掃臉或登入時自動帶入。`
      : `${name ? name + "，" : ""}目前不是已登記成員，設定只會保留到關閉分頁為止。掃臉登記後就能長期保存，也能設定密碼。`;
  }
  function onEnter() { fillWho(); fillProfile(); fillPassword(); fillWeek(); fillRecords(); }
  document.addEventListener("sg:page", (e) => { if (e.detail === "settings") onEnter(); });
  if (!page.hidden) onEnter();
})();
