"use strict";
/* =========================================================
   掃臉登記（全部在瀏覽器內完成，不上傳）
   - face-api.js 偵測臉部、取得 128 維臉部特徵
   - 與這台裝置 localStorage 裡已登記的成員比對
   - 認得 → 歡迎回來；不認得 → 輸入名字存檔
   - 同時記錄表情，提供給心情測驗當作 AI 參考
   ========================================================= */
(function () {
  const page = document.getElementById("face");
  if (!page) return;
  const $ = (id) => document.getElementById(id);
  const video = $("f-video"), overlay = $("f-overlay"), octx = overlay.getContext("2d");

  const MODEL_URL = "models";
  const FACES_KEY = "smokyGlassFaces";        /* localStorage：已登記成員（名字＋臉部特徵） */
  const CUR_KEY = "smokyGlassMemberId";       /* sessionStorage：目前成員 */
  const NAME_KEY = "smokyGlassMemberName";    /* sessionStorage：與原網站共用的名字 */
  const EXPR_KEY = "smokyGlassExpression";    /* sessionStorage：掃臉時的表情 */
  const SHOT_KEY = "smokyGlassFaceShot";      /* sessionStorage：掃臉畫面（煙霧玻璃背景用，關閉分頁即刪除） */
  const MATCH = 0.5;                          /* 特徵距離小於此值視為同一人 */
  const SAMPLES = 6;                          /* 取幾張臉平均 */

  let stream = null, loading = null, scanning = false, lastDesc = null, matched = null, lastExpr = null;

  const faces = {
    all() { try { return JSON.parse(localStorage.getItem(FACES_KEY)) || []; } catch { return []; } },
    save(list) {
      try { localStorage.setItem(FACES_KEY, JSON.stringify(list)); return true; }
      catch { status("瀏覽器不允許儲存資料（可能是無痕模式），這次登記不會被記住。"); return false; }
    },
  };
  const ss = {
    get: (k) => { try { return sessionStorage.getItem(k); } catch { return null; } },
    set: (k, v) => { try { sessionStorage.setItem(k, v); } catch {} },
    del: (k) => { try { sessionStorage.removeItem(k); } catch {} },
  };

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const status = (t) => { $("f-status").textContent = t; };
  const tip = (t) => { $("f-tip").textContent = t; };
  const progress = (p) => { $("f-progress").style.width = Math.round(p * 100) + "%"; };
  const step = (name) => page.querySelectorAll(".sg-step").forEach((s) => (s.hidden = s.dataset.step !== name));
  const euclid = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += (a[i] - b[i]) ** 2; return Math.sqrt(s); };
  function average(list) {
    const out = new Float32Array(list[0].length);
    list.forEach((d) => d.forEach((v, i) => (out[i] += v / list.length)));
    return out;
  }
  const fmtDate = (t) => { const d = new Date(t); return `${d.getMonth() + 1}/${d.getDate()}`; };

  /* ---------- 已登記成員列表 ---------- */
  function renderList() {
    const list = faces.all();
    $("f-count").textContent = list.length;
    const ul = $("f-list");
    ul.replaceChildren();
    if (!list.length) {
      const li = document.createElement("li");
      li.className = "empty";
      li.textContent = "還沒有人登記。";
      ul.append(li);
      return;
    }
    list.forEach((m) => {
      const li = document.createElement("li");
      const info = document.createElement("span");
      const name = document.createElement("strong");
      name.textContent = m.name;
      const meta = document.createElement("small");
      meta.textContent = `來訪 ${m.visits || 1} 次 · 最近 ${fmtDate(m.lastSeen || m.created)}${m.lastMood ? " · " + m.lastMood : ""}`;
      info.append(name, meta);
      const del = document.createElement("button");
      del.type = "button";
      del.className = "sg-link";
      del.textContent = "刪除";
      del.addEventListener("click", () => {
        if (!window.confirm(`確定刪除「${m.name}」的臉部資料？`)) return;
        faces.save(faces.all().filter((x) => x.id !== m.id));
        if (ss.get(CUR_KEY) === m.id) ss.del(CUR_KEY);
        renderList();
      });
      li.append(info, del);
      ul.append(li);
    });
  }
  $("f-clear-all").addEventListener("click", () => {
    if (!faces.all().length) return;
    if (!window.confirm("確定刪除這台裝置上全部的臉部資料？此動作無法復原。")) return;
    faces.save([]);
    ss.del(CUR_KEY);
    renderList();
    status("已刪除全部臉部資料。");
  });

  /* ---------- 鏡頭與模型 ---------- */
  function loadModels() {
    if (loading) return loading;
    if (!window.faceapi) return Promise.reject(new Error("臉部辨識程式沒有載入"));
    loading = (async () => {
      status("載入 AI 臉部辨識模型中…（第一次約需幾秒）");
      try { await faceapi.tf.setBackend("webgl"); } catch {}
      await faceapi.tf.ready();
      await Promise.all([
        faceapi.nets.tinyFaceDetector.loadFromUri(MODEL_URL),
        faceapi.nets.faceLandmark68Net.loadFromUri(MODEL_URL),
        faceapi.nets.faceRecognitionNet.loadFromUri(MODEL_URL),
        faceapi.nets.faceExpressionNet.loadFromUri(MODEL_URL),
      ]);
    })();
    loading.catch(() => { loading = null; });
    return loading;
  }

  async function startCamera() {
    if (stream) return;
    stream = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: "user" }, audio: false,
    });
    video.srcObject = stream;
    await video.play();
    overlay.width = video.videoWidth || 640;
    overlay.height = video.videoHeight || 480;
    page.classList.add("cam-on");
  }

  function stopCamera(keepFrame = false) {
    scanning = false;
    if (keepFrame && stream && video.readyState >= 2) {
      /* 停住最後一個畫面 */
      octx.clearRect(0, 0, overlay.width, overlay.height);
      octx.drawImage(video, 0, 0, overlay.width, overlay.height);
    } else {
      octx.clearRect(0, 0, overlay.width, overlay.height);
    }
    if (stream) { stream.getTracks().forEach((t) => t.stop()); stream = null; }
    video.srcObject = null;
    if (!keepFrame) page.classList.remove("cam-on");
  }

  function drawBox(r) {
    octx.clearRect(0, 0, overlay.width, overlay.height);
    if (!r) return;
    const { x, y, width, height } = r.detection.box;
    octx.strokeStyle = "rgba(255,245,237,.9)";
    octx.lineWidth = 3;
    const L = Math.min(width, height) * .22;
    octx.beginPath();
    for (const [cx, cy, dx, dy] of [[x, y, 1, 1], [x + width, y, -1, 1], [x, y + height, 1, -1], [x + width, y + height, -1, -1]]) {
      octx.moveTo(cx + dx * L, cy); octx.lineTo(cx, cy); octx.lineTo(cx, cy + dy * L);
    }
    octx.stroke();
  }

  /* ---------- 掃描 ---------- */
  async function scan() {
    scanning = true;
    const samples = [];
    const exprSum = {};
    progress(0);
    status("請正對鏡頭、保持不動，大約 2 秒…");
    const opts = new faceapi.TinyFaceDetectorOptions({ inputSize: 320, scoreThreshold: 0.5 });
    const started = performance.now();
    while (scanning) {
      if (video.readyState < 2) { await sleep(100); continue; }
      let r = null;
      try {
        r = await faceapi.detectSingleFace(video, opts).withFaceLandmarks().withFaceExpressions().withFaceDescriptor();
      } catch (e) { console.warn(e); }
      if (!scanning) return;
      drawBox(r);
      if (!r) tip("沒看到臉，請進入畫面中央");
      else if (r.detection.box.width / (video.videoWidth || 640) < 0.16) tip("再靠近鏡頭一點");
      else if (r.detection.score < 0.7) tip("請正對鏡頭");
      else {
        samples.push(r.descriptor);
        for (const [k, v] of Object.entries(r.expressions)) if (typeof v === "number") exprSum[k] = (exprSum[k] || 0) + v;
        tip("掃描中…");
        progress(samples.length / SAMPLES);
        if (samples.length >= SAMPLES) { finishScan(samples, exprSum); return; }
      }
      if (performance.now() - started > 25000) {
        stopCamera();
        progress(0);
        tip("掃描逾時");
        status("掃描逾時：請確認光線充足、臉在畫面中央，再按一次「掃臉登入／註冊」。");
        step("intro");
        return;
      }
      await sleep(90);
    }
  }

  /* 拍下掃臉完成的畫面（鏡像，和使用者看到的一樣），給煙霧玻璃當背景 */
  function saveSnapshot() {
    try {
      const vw = video.videoWidth || 640, vh = video.videoHeight || 480;
      const k = Math.min(1, 960 / vw);
      const cv = document.createElement("canvas");
      cv.width = Math.round(vw * k); cv.height = Math.round(vh * k);
      const cx = cv.getContext("2d");
      cx.translate(cv.width, 0); cx.scale(-1, 1);
      cx.drawImage(video, 0, 0, cv.width, cv.height);
      ss.set(SHOT_KEY, cv.toDataURL("image/jpeg", 0.85));
    } catch (e) { console.warn(e); }
  }

  function finishScan(samples, exprSum) {
    const d = average(samples);
    lastDesc = d;
    lastExpr = {};
    for (const k of Object.keys(exprSum)) lastExpr[k] = Math.round(exprSum[k] / samples.length * 1000) / 1000;
    ss.set(EXPR_KEY, JSON.stringify(lastExpr));
    saveSnapshot();
    stopCamera(true);
    tip("掃描完成");

    let best = null, bd = Infinity;
    for (const m of faces.all()) {
      if (!Array.isArray(m.descriptor)) continue;
      const dist = euclid(d, m.descriptor);
      if (dist < bd) { bd = dist; best = m; }
    }
    const top = window.SGMood ? SGMood.topExpression(lastExpr) : null;
    const mood = top ? ` · 表情偵測：${top.name}` : "";
    if (best && bd < MATCH) {
      matched = best;
      $("f-known-name").textContent = best.name;
      $("f-known-meta").textContent = `第 ${(best.visits || 1) + 1} 次來訪 · 相符度 ${Math.round((1 - bd) * 100)}%${mood}`;
      status("辨識成功！按「是我，登入」繼續。");
      step("known");
    } else {
      matched = null;
      $("f-new-title").textContent = "第一次見面！";
      status(`沒有找到你的帳號，輸入名字就完成註冊。${mood}`);
      step("new");
      setTimeout(() => $("f-name").focus(), 50);
    }
  }

  /* ---------- 進入測驗 ---------- */
  function enter(member) {
    ss.set(NAME_KEY, member.name);
    if (member.id) ss.set(CUR_KEY, member.id); else ss.del(CUR_KEY);
    if (typeof window.setMemberName === "function") window.setMemberName(member.name);
    /* 載入這位成員存過的年齡、菸齡、吸菸紀錄（第一次登記則建立新的） */
    if (window.SGMember) window.SGMember.load(member.profile);
    stopCamera();
    if (typeof window.navigate === "function") window.navigate("quiz");
    else location.hash = "quiz";
  }

  /* ---------- 按鈕 ---------- */
  $("f-start").addEventListener("click", async () => {
    if (!$("f-consent").checked) { status("請先勾選同意，才能使用掃臉登入／註冊。"); $("f-consent").focus(); return; }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { status("這個瀏覽器無法開啟鏡頭，請改用「不掃臉，直接輸入名字」。"); return; }
    if (location.protocol === "file:") { status("直接雙擊開啟檔案時無法載入 AI 模型，請用 GitHub Pages 或本機伺服器開啟（見 README）。"); return; }
    const btn = $("f-start");
    btn.disabled = true;
    try {
      tip("開啟鏡頭中…");
      status("開啟鏡頭中…（請允許瀏覽器使用鏡頭）");
      await startCamera();
      tip("載入模型中…");
      await loadModels();
      step("scanning");
      await scan();
    } catch (e) {
      console.error(e);
      stopCamera();
      tip("無法開啟鏡頭");
      step("intro");
      status(
        e.name === "NotAllowedError" ? "鏡頭權限被拒絕。請在網址列允許使用鏡頭，或改用「不掃臉，直接輸入名字」。" :
        e.name === "NotReadableError" ? "鏡頭被其他程式佔用（例如 camara.py），請先關閉後再試。" :
        e.name === "NotFoundError" ? "找不到鏡頭裝置。" :
        "無法啟動掃臉：" + e.message);
    } finally {
      btn.disabled = false;
    }
  });

  $("f-cancel").addEventListener("click", () => {
    stopCamera();
    progress(0);
    tip("已取消");
    status("已取消掃描。準備好後再按「掃臉登入／註冊」。");
    step("intro");
  });

  $("f-skip").addEventListener("click", () => {
    stopCamera();
    lastDesc = null;
    matched = null;
    ss.del(EXPR_KEY);
    ss.del(SHOT_KEY);
    $("f-new-title").textContent = "訪客登入（不儲存臉部資料）";
    status("以訪客身分使用，名字和紀錄只保留到關閉分頁為止。");
    step("new");
    setTimeout(() => $("f-name").focus(), 50);
  });

  /* 帳號密碼登入 */
  $("f-pw").addEventListener("click", () => {
    stopCamera();
    status("輸入帳號名稱（註冊時的名字）和密碼。");
    step("password");
    setTimeout(() => $("f-account").focus(), 50);
  });
  $("f-pw-back").addEventListener("click", () => { status("準備好後，按下「掃臉登入／註冊」。"); step("intro"); });
  $("f-pw-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!window.SGLogin) return;
    const btn = $("f-pw-go");
    btn.disabled = true;
    try {
      const r = await window.SGLogin($("f-account").value, $("f-password").value);
      if (!r.ok) { status(r.error); return; }
      $("f-password").value = "";
      ss.del(EXPR_KEY);
      ss.del(SHOT_KEY);
      stopCamera();
      if (typeof window.navigate === "function") window.navigate("quiz"); else location.hash = "quiz";
    } finally {
      btn.disabled = false;
    }
  });

  $("f-known-go").addEventListener("click", () => {
    if (!matched) return;
    const list = faces.all();
    const m = list.find((x) => x.id === matched.id);
    if (m) {
      m.visits = (m.visits || 1) + 1;
      m.lastSeen = Date.now();
      /* 每次來都微調特徵，讓辨識越來越準 */
      if (lastDesc && Array.isArray(m.descriptor)) m.descriptor = m.descriptor.map((v, i) => +(v * .8 + lastDesc[i] * .2).toFixed(5));
      faces.save(list);
    }
    enter(m || matched);
  });

  $("f-known-not").addEventListener("click", () => {
    matched = null;
    $("f-new-title").textContent = "登記一位新成員";
    status("輸入名字，就會把剛剛掃到的臉存成新成員。");
    step("new");
    setTimeout(() => $("f-name").focus(), 50);
  });

  function save() {
    const name = $("f-name").value.trim().replace(/\s+/g, " ").slice(0, 20);
    if (!name) { status("請輸入名字。"); $("f-name").focus(); return; }
    if (!lastDesc) { enter({ id: null, name }); return; }
    const member = {
      id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      name,
      descriptor: Array.from(lastDesc, (v) => +v.toFixed(5)),
      created: Date.now(), lastSeen: Date.now(), visits: 1,
    };
    const list = faces.all();
    list.push(member);
    faces.save(list);
    renderList();
    enter(member);
  }
  $("f-save").addEventListener("click", save);
  $("f-name").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); save(); } });

  $("f-retry").addEventListener("click", () => {
    step("intro");
    if ($("f-consent").checked) $("f-start").click();
  });

  /* ---------- 換頁 ---------- */
  function onEnter() {
    stopCamera();
    lastDesc = null;
    matched = null;
    progress(0);
    tip("尚未開啟鏡頭");
    $("f-name").value = "";
    $("f-password").value = "";
    status("準備好後，按下「掃臉登入／註冊」。");
    step("intro");
    renderList();
  }
  document.addEventListener("sg:page", (e) => { if (e.detail === "face") onEnter(); else stopCamera(); });
  if (!page.hidden) onEnter();
  window.addEventListener("pagehide", () => stopCamera());
})();
