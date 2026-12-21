"use strict";
/* =========================================================
   煙霧玻璃實驗室（由原本 123/index.html 移植）
   保留：玻璃材質、演出動態、半徑／密度／速度、Arduino(Web Serial)、
         鏡頭追蹤(camara.py → WebSocket)、自動演出、暫停、清除、全螢幕
   改變：粒子效果與色調改由「AI 粒子配方」決定，
         每次重新開始噴煙都會生成新的變體，凝結粒子暫留更久
   ========================================================= */
(function () {
  const page = document.getElementById("glass");
  if (!page || !window.SGMood || !window.SGParticles) return;
  const $ = (id) => document.getElementById("g-" + id);
  const M = window.SGMood, P = window.SGParticles;
  const c = $("canvas"), ctx = c.getContext("2d"), stage = $("stage");
  const MAX_PARTICLES = 1800;

  let serialMsg = "", serialLines = 0, serialLast = "", sensor = null, sensorActive = false, serialPort = null, serialReader = null,
    w = 0, h = 0, glass = null, particles = [], pointer = null, auto = false, paused = false, last = 0, time = 0, carry = 0, visible = false;
  /* AI 粒子配方 */
  /* mode：mine＝測驗結果的專屬效果（預設，固定不變）；random＝隨機生成（每次噴煙都換新效果） */
  let base = null, variant = null, mineVariant = null, mode = "mine", emitting = false, emitT = 0, appliedAt = null, genTimer = null;

  const noise = document.createElement("canvas"); noise.width = noise.height = 160;
  { const nx = noise.getContext("2d"), data = nx.createImageData(160, 160); for (let i = 0; i < data.data.length; i += 4) { const v = Math.random() * 255; data.data.set([v, v, v, 32], i); } nx.putImageData(data, 0, 0); }

  const isFull = () => document.fullscreenElement === stage;
  function resize() {
    const r = c.getBoundingClientRect();
    if (!r.width || !r.height) return;
    if (Math.abs(r.width - w) < 1 && Math.abs(r.height - h) < 1 && glass) return;
    w = r.width; h = r.height;
    const d = Math.min(devicePixelRatio || 1, 2);
    c.width = Math.round(w * d); c.height = Math.round(h * d);
    ctx.setTransform(c.width / w, 0, 0, c.height / h, 0, 0);
    glass = isFull() ? { x: w * .02, y: h * .04, w: w * .96, h: h * .92 } : { x: w * .075, y: h * .12, w: w * .85, h: h * .76 };
    particles = [];
  }
  if ("ResizeObserver" in window) new ResizeObserver(resize).observe(c);
  window.addEventListener("resize", () => requestAnimationFrame(resize));

  function inside(p) { return p && glass && p.x >= glass.x && p.x <= glass.x + glass.w && p.y >= glass.y && p.y <= glass.y + glass.h; }
  function point(e) { const r = c.getBoundingClientRect(); return { x: (e.clientX - r.left) * (w / r.width), y: (e.clientY - r.top) * (h / r.height), id: e.pointerId }; }
  c.onpointerdown = (e) => { if (pointer) return; pointer = point(e); c.setPointerCapture(e.pointerId); };
  c.onpointermove = (e) => { if (pointer && pointer.id === e.pointerId) pointer = point(e); };
  function release(e) { if (pointer && pointer.id === e.pointerId) pointer = null; }
  c.onpointerup = release; c.onpointercancel = release; c.onlostpointercapture = release;
  window.addEventListener("blur", () => (pointer = null));

  const OUT = { radius: (v) => v + " px", density: (v) => v + "%", speed: (v) => v + "%", frost: (v) => v + "%", linger: (v) => (v / 100).toFixed(1) + " 倍", smin: (v) => v, smax: (v) => v, remindAt: (v) => v + " 分鐘", cap: (v) => v + " 人" };
  /* 即時資訊的設定記在這台裝置 */
  for (const [id, key] of [["remindAt", "smokyGlassRemindAt"], ["cap", "smokyGlassCap"]]) {
    try { const v = Number(localStorage.getItem(key)); if (v >= +$(id).min && v <= +$(id).max) $(id).value = v; } catch {}
    $(id).addEventListener("change", () => { try { localStorage.setItem(key, $(id).value); } catch {} });
  }
  const updateOut = (id) => { $(id + "Out").value = OUT[id]($(id).value); };
  for (const id of Object.keys(OUT)) { $(id).addEventListener("input", () => updateOut(id)); updateOut(id); }
  function setSlider(id, v) { const e = $(id); e.value = Math.round(Math.min(+e.max, Math.max(+e.min, v))); updateOut(id); }

  $("panel").onclick = () => {
    const off = page.classList.toggle("panel-off");
    $("panel").textContent = off ? "打開控制" : "收合控制";
    $("panel").setAttribute("aria-expanded", String(!off));
  };
  $("auto").onclick = () => { auto = !auto; $("auto").textContent = auto ? "停止演出" : "自動演出"; $("auto").setAttribute("aria-pressed", String(auto)); };
  $("clear").onclick = () => { particles = []; carry = 0; };

  async function toggleFullscreen() {
    try { if (document.fullscreenElement) await document.exitFullscreen(); else await stage.requestFullscreen(); }
    catch { $("status").textContent = "此瀏覽器不支援全螢幕"; }
  }
  $("fullscreen").onclick = toggleFullscreen;
  $("exitFullscreen").onclick = toggleFullscreen;
  document.addEventListener("fullscreenchange", () => {
    pointer = null;
    if (typeof window.fitPageToWindow === "function") window.fitPageToWindow();
    glass = null; w = 0;
    requestAnimationFrame(() => requestAnimationFrame(resize));
  });

  /* ================= AI 粒子配方 ================= */
  function showGen(text) {
    const el = $("gen");
    el.textContent = text;
    el.classList.add("show");
    clearTimeout(genTimer);
    genTimer = setTimeout(() => el.classList.remove("show"), 2600);
  }
  function showVariant(label) {
    if (window.SGRenderRecipe) window.SGRenderRecipe(variant, $("variant"), $("swatches"), $("tags"));
    showGen(label);
  }
  function renderMode() {
    const rnd = mode === "random";
    const btn = $("random");
    btn.textContent = rnd ? "回到我的效果" : "隨機生成";
    btn.setAttribute("aria-pressed", String(rnd));
    btn.classList.toggle("primary", rnd);
    const moodName = base && !base.random ? `${base.mood.name}${base.mood.mixRatio >= 25 ? " × " + base.mood.mix : ""}` : "";
    $("mood").textContent = rnd ? "隨機生成中：每次噴煙都會換一種新效果"
      : base && base.random ? "預設效果（還沒做心情測驗）" : `我的效果 · ${moodName}`;
  }
  /* 隨機生成：從隨機的心情產生一種全新的粒子 */
  let randomBase = null;
  function newRandom() {
    randomBase = M.randomBase();
    variant = M.variant(randomBase);
    showVariant(`隨機生成 #${variant.n} · ${variant.name}`);
  }
  function useMine() {
    variant = mineVariant;
    showVariant(`我的效果 · ${variant.name}`);
  }
  $("random").onclick = () => {
    mode = mode === "mine" ? "random" : "mine";
    if (mode === "random") {
      newRandom(); variant.used = false;
      setMelody(MU ? MU.generate(randomBase) : null);   /* 隨機模式也換一段隨機旋律 */
    } else {
      useMine();
      setMelody(mineMelody);
    }
    renderMode();
    unlockMusic();
  };

  /* ================= AI 旋律 ================= */
  const MU = window.SGMusic || null;
  const MUSIC_KEY = "smokyGlassMusic";
  let mineMelody = null, curMelody = null;
  let musicWanted = (() => { try { return localStorage.getItem(MUSIC_KEY) !== "0"; } catch { return true; } })();
  function setMelody(mel) {
    curMelody = mel;
    $("melody").textContent = mel ? mel.name : "（此瀏覽器不支援）";
    if (MU && mel) MU.swap(mel);
  }
  /* 瀏覽器規定要使用者操作後才能出聲：第一次觸碰玻璃或按按鈕時開始播放 */
  function unlockMusic() {
    if (!MU || !musicWanted || !visible || !curMelody || MU.isPlaying()) return;
    MU.unlock();
    MU.play(curMelody);
  }
  if (MU) {
    MU.onChange((on) => {
      $("play").textContent = on ? "■ 停止" : "▶ 播放";
      $("play").classList.toggle("playing", on);
    });
    $("play").onclick = () => {
      if (MU.isPlaying()) { MU.stop(); musicWanted = false; }
      else { musicWanted = true; MU.unlock(); MU.play(curMelody); }
      try { localStorage.setItem(MUSIC_KEY, musicWanted ? "1" : "0"); } catch {}
    };
    $("remelody").onclick = () => {
      if (mode === "mine") {
        mineMelody = MU.generate(base);
        if (!base.random) { base.melody = mineMelody; M.save(base); }
        setMelody(mineMelody);
      } else setMelody(MU.generate(randomBase));
      unlockMusic();
    };
    $("volume").addEventListener("input", () => { $("volumeOut").value = $("volume").value + "%"; MU.setVolume(+$("volume").value / 100); });
    $("volumeOut").value = $("volume").value + "%";
    MU.setVolume(+$("volume").value / 100);
    c.addEventListener("pointerdown", unlockMusic);
    $("auto").addEventListener("click", unlockMusic);
    $("cam").addEventListener("click", unlockMusic);
  } else {
    $("play").disabled = true; $("remelody").disabled = true; $("volume").disabled = true;
  }
  function applyBase(b) {
    base = b;
    appliedAt = `${b.created}-${b.variant ? b.variant.n : ""}`;
    if (!camWant) {
      const mid = (r) => (r[0] + r[1]) / 2;
      $("motion").value = b.motion;
      setSlider("radius", mid(b.radius));
      setSlider("density", mid(b.density));
      setSlider("speed", mid(b.speed));
    }
    /* 測驗結果頁看到的效果，就是這裡的預設效果 */
    mineVariant = b.variant && b.variant.types ? b.variant : M.variant(b);
    /* 測驗結果頁聽到的旋律，就是這裡的預設旋律 */
    mineMelody = b.melody && b.melody.notes ? b.melody : (MU ? MU.generate(b) : null);
    if (!b.melody && mineMelody && !b.random) { b.melody = mineMelody; M.save(b); }
    mode = "mine";
    useMine();
    setMelody(mineMelody);
    renderMode();
  }

  /* ================= Arduino / Web Serial ================= */
  const serialBtn = $("serial");
  if (!("serial" in navigator)) {
    serialBtn.disabled = true;
    serialBtn.title = "需使用桌面版 Chrome 或 Edge，並以 https、localhost 開啟";
    $("serialHint").textContent = "此瀏覽器不支援 Web Serial，請改用桌面版 Chrome／Edge。";
  }
  function parseLine(line) {
    const t = line.trim().split(/[,\s]+/).map(parseFloat);
    if (!t.length || t.some(isNaN)) return;
    let x = null, y = null, v;
    if (t.length >= 3) { x = t[0]; y = t[1]; v = t[2]; } else v = t[t.length - 1];
    const lo = +$("smin").value, hi = Math.max(lo + 1, +$("smax").value);
    sensor = { raw: v, level: Math.min(1, Math.max(0, (v - lo) / (hi - lo))), x: x === null ? null : Math.min(1, Math.max(0, x)), y: y === null ? null : Math.min(1, Math.max(0, y)), t: performance.now() };
    $("sraw").value = v;
  }
  async function disconnectSerial() { try { if (serialReader) await serialReader.cancel(); } catch {} }
  async function connectSerial() {
    if (serialPort) { await disconnectSerial(); return; }
    let port, closed = null;
    serialMsg = "";
    try { port = await navigator.serial.requestPort(); } catch { return; }
    try {
      await port.open({ baudRate: +$("baud").value });
      try { await port.setSignals({ dataTerminalReady: true, requestToSend: true }); } catch {}
      serialPort = port; serialLines = 0; serialLast = ""; serialMsg = "";
      serialBtn.textContent = "中斷 Arduino"; serialBtn.classList.add("primary"); $("baud").disabled = true;
      const dec = new TextDecoderStream();
      closed = port.readable.pipeTo(dec.writable).catch(() => {});
      serialReader = dec.readable.getReader();
      let buf = "";
      while (true) {
        const { value, done } = await serialReader.read();
        if (done) break;
        buf += value;
        let i;
        while ((i = buf.indexOf("\n")) >= 0) { serialLines++; serialLast = buf.slice(0, i).trim().slice(0, 24); parseLine(buf.slice(0, i)); buf = buf.slice(i + 1); }
        if (buf.length > 256) buf = "";
      }
    } catch (e) { serialMsg = "序列埠錯誤：" + e.message; }
    finally {
      try { serialReader && serialReader.releaseLock(); } catch {}
      try { if (closed) await closed; } catch {}   /* 等資料管線真的結束，序列埠才關得掉 */
      try { await port.close(); } catch {}
      serialPort = null; serialReader = null; sensor = null; sensorActive = false; $("sraw").value = "—";
      serialBtn.textContent = "連接 Arduino"; serialBtn.classList.remove("primary"); $("baud").disabled = false;
    }
  }
  serialBtn.onclick = connectSerial;
  if ("serial" in navigator) navigator.serial.addEventListener("disconnect", () => { if (serialPort) disconnectSerial(); });

  let posT = 0, tx = .5, ty = .5, cx = .5, cy = .5;
  function sensorPos(dt) {
    const m = $("spos").value;
    let x = .5, y = .5;
    if (m === "wander") { x = .5 + .4 * Math.sin(time * .45) + .08 * Math.sin(time * 1.3); y = .5 + .38 * Math.cos(time * .62) + .08 * Math.sin(time * 1.7); }
    else if (m === "sweep") { x = .5 + .42 * Math.sin(time * .8); y = .5 + .12 * Math.sin(time * .3); }
    else if (m === "random") { posT -= dt; if (posT <= 0) { posT = 1.2 + Math.random() * 1.5; tx = .1 + Math.random() * .8; ty = .12 + Math.random() * .76; } const k = 1 - Math.exp(-dt * 2.5); cx += (tx - cx) * k; cy += (ty - cy) * k; x = cx; y = cy; }
    return { x: Math.min(.95, Math.max(.05, x)), y: Math.min(.95, Math.max(.05, y)) };
  }

  function spawn(p) {
    const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * +$("radius").value, sp = 10 + Math.random() * 32;
    const part = P.make(variant, p.x + Math.cos(a) * r, p.y + Math.sin(a) * r, Math.cos(a) * sp, Math.sin(a) * sp, +$("linger").value / 100);
    /* 凝結粒子不要太密：一部分改成柔霧，讓煙的感覺保留下來 */
    if (part.type !== "smoke" && Math.random() > .4) { part.type = "smoke"; part.life = 2 + Math.random() * 3; part.size = 8 + Math.random() * 25; }
    if (particles.length >= MAX_PARTICLES) particles.shift();   /* 滿了就讓最舊的先消失 */
    particles.push(part);
  }

  /* ================= 鏡頭追蹤（camara.py → WebSocket） ================= */
  /* 鏡頭來源：browser＝瀏覽器直接開這台電腦的鏡頭（tracker.js）；python＝原本的 camara.py */
  const camBtn = $("cam"), camLock = () => camWant && $("clock").checked, mon = $("mon"), mx = mon.getContext("2d");
  let camWant = false, camWs = null, cam = null, camOn = false, camStatus = "", camLevel = .15, camMode = null, camLoading = "", camErr = "";
  const SRC_KEY = "smokyGlassCamSource", DEV_KEY = "smokyGlassCamDevice";
  const lsGet = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch {} };
  if (lsGet(SRC_KEY) === "python") $("csrc").value = "python";
  const camActive = () => camMode === "python" ? !!(camWs && camWs.readyState === 1) : camMode === "browser" ? !!(window.SGTracker && SGTracker.isRunning()) : false;
  const setCamBtn = (text, on) => { camBtn.textContent = text; camBtn.classList.toggle("primary", on); };
  function camSrcUI() {
    const b = $("csrc").value === "browser";
    $("cdev-wrap").hidden = !b;
    $("camSrcHint").textContent = camErr || (b
      ? "直接使用這台電腦的鏡頭（一般網路攝影機、筆電鏡頭、外接 USB 鏡頭都可以），不用安裝 Python。第一次連接要下載約 40MB 的模型。"
      : "先執行 camera/camara.py 再按連接。可用 camara.py 1 指定鏡頭編號，或 camara.py http://手機IP:4747/video 使用手機鏡頭。");
  }
  async function refreshDevices() {
    if (!window.SGTracker) return;
    const sel = $("cdev"), want = sel.value || lsGet(DEV_KEY) || "";
    let list = [];
    try { list = await SGTracker.listCameras(); } catch {}
    sel.replaceChildren(new Option("預設鏡頭", ""), ...list.map((d) => new Option(d.label, d.id)));
    sel.value = list.some((d) => d.id === want) ? want : "";
  }
  function camConnectPython() {
    if (camWs) return;
    camMode = "python";
    camWs = new WebSocket("ws://localhost:8765");
    camWs.onopen = () => setCamBtn("中斷鏡頭追蹤", true);
    camWs.onmessage = (e) => { try { cam = JSON.parse(e.data); cam.t = performance.now(); } catch {} };
    camWs.onclose = () => {
      camWs = null; cam = null;
      if (camWant && camMode === "python") { setCamBtn("等待 camara.py…", true); setTimeout(() => { if (camWant && camMode === "python") camConnectPython(); }, 1000); }
      else if (!camWant) setCamBtn("連接鏡頭追蹤", false);
    };
    camWs.onerror = () => { camWs && camWs.close(); };
  }
  async function camStartBrowser() {
    if (!window.SGTracker) return;
    camMode = "browser"; camErr = ""; camSrcUI();
    setCamBtn("鏡頭啟動中…", true);
    try {
      await SGTracker.start($("cdev").value || null, (d) => { cam = d; cam.t = performance.now(); }, (s) => { camLoading = s; if (s) setCamBtn(s.startsWith("載入") ? "載入模型中…" : s, true); });
      camLoading = "";
      if (!camWant || camMode !== "browser") { SGTracker.stop(); return; }
      setCamBtn("中斷鏡頭追蹤", true);
      refreshDevices();
    } catch (e) {
      console.error(e);
      SGTracker.stop();
      camWant = false; camMode = null; camLoading = "";
      camErr = e.name === "NotAllowedError" ? "鏡頭權限被拒絕，請在網址列允許使用鏡頭。" :
        e.name === "NotReadableError" ? "鏡頭被其他程式佔用（例如 camara.py 或掃臉頁），請關閉後再試。" :
        e.name === "OverconstrainedError" || e.name === "NotFoundError" ? "找不到選擇的鏡頭，請改選其他鏡頭。" : "鏡頭追蹤啟動失敗：" + e.message;
      camSrcUI();
      setCamBtn("連接鏡頭追蹤", false);
      for (const id of ["radius", "density", "speed"]) $(id).disabled = false;
    }
  }
  function camConnect() { if ($("csrc").value === "browser") camStartBrowser(); else camConnectPython(); }
  function camDisconnect() {
    const mode = camMode;
    camMode = null; cam = null; camLoading = "";
    if (mode === "python" && camWs) camWs.close();
    if (mode === "browser" && window.SGTracker) SGTracker.stop();
  }
  camBtn.onclick = () => {
    camWant = !camWant;
    camErr = ""; camSrcUI();
    if (camWant) camConnect();
    else { camDisconnect(); setCamBtn("連接鏡頭追蹤", false); for (const id of ["radius", "density", "speed"]) $(id).disabled = false; }
  };
  /* 換來源或換鏡頭時，若正在追蹤就自動重新連線 */
  $("csrc").onchange = () => { lsSet(SRC_KEY, $("csrc").value); camErr = ""; camSrcUI(); if (camWant) { camDisconnect(); camConnect(); } };
  $("cdev").onchange = () => { lsSet(DEV_KEY, $("cdev").value); if (camWant && camMode === "browser") { camDisconnect(); camConnect(); } };
  camSrcUI();
  function camLabels() {
    $("crefOut").value = (+$("cref").value / 100).toFixed(2);
    $("ctolOut").value = "±" + $("ctol").value + "%";
    $("cgapOut").value = (+$("cgap").value / 10).toFixed(1) + " 倍臉寬";
    $("caddOut").value = "+" + $("cadd").value;
    $("cdecOut").value = "−" + (+$("cdec").value / 10).toFixed(1) + " / 秒";
    $("cfullOut").value = $("cfull").value;
  }
  for (const id of ["cref", "ctol", "cgap", "cadd", "cdec", "cfull"]) $(id).oninput = camLabels;
  camLabels();
  $("ccal").onclick = () => { if (cam && cam.head && cam.head.present) { $("cref").value = Math.round(cam.head.size * 100); camLabels(); } };
  function camEval() {
    camOn = false; camStatus = "";
    if (!cam || performance.now() - cam.t > 500) { $("craw").value = "—"; camStatus = camWant ? (camLoading || "沒有資料") : ""; return; }
    const hd = cam.head, ref = +$("cref").value / 100, tol = +$("ctol").value / 100;
    if (!(hd && hd.present)) { $("craw").value = "沒看到臉"; camStatus = "沒看到臉"; return; }
    const lo = ref * (1 - tol), hi = ref * (1 + tol), st = hd.size < lo ? "太遠，請靠近" : hd.size > hi ? "太近，請退後" : "距離剛好";
    $("craw").value = st + "（臉寬 " + hd.size.toFixed(2) + "）";
    if (st !== "距離剛好") { camStatus = "距離不在範圍內"; return; }
    if (!cam.present) { camStatus = "等待舉手"; return; }
    const gap = (cam.y - hd.y) / hd.size;
    $("craw").value += " · 上下差 " + gap.toFixed(1) + " 倍";
    if (gap < .7) { camStatus = "手要在頭下面"; return; }
    if (gap > +$("cgap").value / 10) { camStatus = "手離頭太遠"; return; }
    camOn = true; camStatus = "符合條件 · 濃度 " + Math.round(camLevel * 100) + "%";
  }
  /* 頻率分數：條件「由不成立變成立」算一次觸發，每次加分、隨時間遞減；分數越高煙越濃 */
  let heat = 0, heatT = performance.now(), camWas = false, camOffAt = 0;
  function camHeat() {
    const now = performance.now(), dt = Math.min((now - heatT) / 1000, 1);
    heatT = now;
    const full = +$("cfull").value;
    if (!camOn) heat = Math.max(0, heat - dt * +$("cdec").value / 10);
    if (camOn) { if (!camWas && now - camOffAt > 400) heat = Math.min(full, heat + +$("cadd").value); camWas = true; }
    else { if (camWas) camOffAt = now; camWas = false; }
    camLevel = Math.min(1, heat / full);
    camDrive(camLevel);
    $("cheat").value = heat.toFixed(1) + " / " + full;
  }
  /* 鏡頭連線時，分數(0~1)決定煙霧半徑／生成密度／流動速度，從滑桿最小值一路拉到最大值 */
  function camDrive(t) {
    if (!camWant) return;
    for (const id of ["radius", "density", "speed"]) {
      const e = $(id);
      e.disabled = true;
      e.value = Math.round(+e.min + (+e.max - +e.min) * t);
      updateOut(id);
    }
  }
  function camDraw() {
    const W = mon.width, H = mon.height;
    mx.clearRect(0, 0, W, H);
    const live = cam && performance.now() - cam.t < 500;
    if (live) {
      const hd = cam.head;
      if (hd && hd.present) {
        const R = hd.size * W * .62, hx = hd.x * W, hy = hd.y * H + R * .25, fx = hd.yaw * R * .45, fy = hd.pitch * R * .4;
        mx.save(); mx.translate(hx, hy); mx.rotate(hd.roll * Math.PI / 180);
        mx.strokeStyle = mx.fillStyle = "rgba(255,245,237,.9)"; mx.lineWidth = 1.5;
        mx.beginPath(); mx.ellipse(0, 0, R * (1 - Math.abs(hd.yaw) * .12), R * 1.2, 0, 0, Math.PI * 2); mx.stroke();
        for (const k of [-1, 1]) { mx.beginPath(); mx.ellipse(fx + k * R * .38, fy - R * .2, 5, Math.max(1, 5 * hd.eye), 0, 0, Math.PI * 2); mx.fill(); }
        mx.beginPath(); mx.moveTo(fx * 1.2, fy - R * .05); mx.lineTo(fx * 1.2, fy + R * .15); mx.stroke();
        mx.beginPath(); mx.ellipse(fx * 1.1, fy + R * .5, R * .22, 2 + hd.mouth * R * .22, 0, 0, Math.PI * 2); mx.stroke();
        mx.restore();
      }
      if (cam.present) {
        const r = 5 + Math.min(cam.pinch, .3) / .3 * 22, g = mx.createRadialGradient(cam.x * W, cam.y * H, 0, cam.x * W, cam.y * H, r);
        g.addColorStop(0, "rgba(160,212,255,.9)"); g.addColorStop(1, "rgba(160,212,255,0)");
        mx.fillStyle = g; mx.beginPath(); mx.arc(cam.x * W, cam.y * H, r, 0, Math.PI * 2); mx.fill();
      }
    } else {
      mx.fillStyle = "rgba(255,245,237,.6)"; mx.font = "15px system-ui,sans-serif"; mx.textAlign = "center";
      mx.fillText(camWant ? (camLoading ? "載入模型中…" : "等待鏡頭資料…") : "尚未連接鏡頭追蹤", W / 2, H / 2);
    }
    const hv = Math.min(1, heat / +$("cfull").value);
    mx.fillStyle = "rgba(255,245,237,.18)"; mx.fillRect(0, H - 6, W, 6);
    mx.fillStyle = "#7fd4a8"; mx.fillRect(0, H - 6, W * hv, 6);
    mon.style.borderColor = camOn ? "#7fd4a8" : "rgba(255,245,237,.2)";
  }

  /* ================= 背景：預設／掃臉畫面／即時鏡頭 ================= */
  /* 來源 × 風格 × 模糊程度，放在玻璃後方，像隔著霧面玻璃看見自己 */
  const BG_PREF = { src: ["smokyGlassBgSrc", "default"], style: ["smokyGlassBgStyle", "original"], blur: ["smokyGlassBgBlur", "12"] };
  const pref = (k) => { try { return localStorage.getItem(BG_PREF[k][0]) || BG_PREF[k][1]; } catch { return BG_PREF[k][1]; } };
  const setPref = (k, v) => { try { localStorage.setItem(BG_PREF[k][0], v); } catch {} };
  const PALETTES = {
    /* 依亮度對應的色票：[位置, R, G, B] */
    duotone: [[0, 6, 14, 40], [.35, 17, 39, 92], [.7, 74, 116, 186], [1, 248, 236, 222]],
    glow: [[0, 20, 10, 24], [.4, 92, 44, 58], [.75, 226, 140, 96], [1, 255, 236, 200]],
    mono: [[0, 10, 12, 18], [.5, 96, 100, 110], [1, 236, 236, 232]],
  };
  const lutCache = {};
  /* 查表：亮度 0~255 → 顏色（加一點對比的 S 曲線） */
  function lutFor(style) {
    if (lutCache[style]) return lutCache[style];
    const stops = PALETTES[style], lut = new Uint8ClampedArray(256 * 3);
    for (let i = 0; i < 256; i++) {
      let t = i / 255; t = t * t * (3 - 2 * t);
      let k = 1; while (k < stops.length - 1 && t > stops[k][0]) k++;
      const [p0, r0, g0, b0] = stops[k - 1], [p1, r1, g1, b1] = stops[k], f = (t - p0) / (p1 - p0 || 1);
      lut[i * 3] = r0 + (r1 - r0) * f; lut[i * 3 + 1] = g0 + (g1 - g0) * f; lut[i * 3 + 2] = b0 + (b1 - b0) * f;
    }
    return (lutCache[style] = lut);
  }
  function recolor(cx, w, h, style) {
    if (!PALETTES[style]) return;
    const data = cx.getImageData(0, 0, w, h), px = data.data, lut = lutFor(style);
    for (let i = 0; i < px.length; i += 4) {
      const l = Math.round(px[i] * .299 + px[i + 1] * .587 + px[i + 2] * .114) * 3;
      px[i] = lut[l]; px[i + 1] = lut[l + 1]; px[i + 2] = lut[l + 2];
    }
    cx.putImageData(data, 0, 0);
  }
  function stylize(img, style) {
    const w = Math.min(960, img.naturalWidth), h = Math.round(img.naturalHeight * w / img.naturalWidth);
    const cv = document.createElement("canvas"); cv.width = w; cv.height = h;
    const cx = cv.getContext("2d");
    cx.drawImage(img, 0, 0, w, h);
    recolor(cx, w, h, style);
    return cv.toDataURL("image/jpeg", .9);
  }

  /* ---------- 即時鏡頭 ---------- */
  const liveCv = $("bglive"), liveCx = liveCv.getContext("2d", { willReadFrequently: true });
  let liveStream = null, liveVideo = null, liveRaf = null, liveLast = 0, liveStarting = null, liveStyle = "original";
  async function startLive() {
    if (liveStream) return;
    if (liveStarting) return liveStarting;
    liveStarting = (async () => {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error("這個瀏覽器無法使用鏡頭");
      const v = { width: { ideal: 640 }, height: { ideal: 480 } };
      const dev = (() => { try { return localStorage.getItem("smokyGlassCamDevice"); } catch { return null; } })();
      if (dev) v.deviceId = { ideal: dev };
      const stream = await navigator.mediaDevices.getUserMedia({ video: v, audio: false });
      if ($("bgsrc").value !== "live" || !visible) { stream.getTracks().forEach((t) => t.stop()); return; }
      liveStream = stream;
      liveVideo = document.createElement("video");
      liveVideo.playsInline = true; liveVideo.muted = true;
      liveVideo.srcObject = stream;
      await liveVideo.play();
      /* 背景會模糊，不需要高解析度：480px 寬就夠，省效能 */
      liveCv.width = 480;
      liveCv.height = Math.round(480 * (liveVideo.videoHeight || 480) / (liveVideo.videoWidth || 640));
      liveLoop();
    })();
    try { await liveStarting; } finally { liveStarting = null; }
  }
  function liveLoop(now = 0) {
    liveRaf = requestAnimationFrame(liveLoop);
    if (!visible || !liveVideo || liveVideo.readyState < 2 || now - liveLast < 40) return;  /* 約 25fps */
    liveLast = now;
    const w = liveCv.width, h = liveCv.height;
    liveCx.save(); liveCx.translate(w, 0); liveCx.scale(-1, 1);   /* 鏡像，跟照鏡子一樣 */
    liveCx.drawImage(liveVideo, 0, 0, w, h);
    liveCx.restore();
    recolor(liveCx, w, h, liveStyle);
  }
  function stopLive() {
    if (liveRaf) cancelAnimationFrame(liveRaf);
    liveRaf = null;
    if (liveStream) liveStream.getTracks().forEach((t) => t.stop());
    liveStream = null;
    if (liveVideo) liveVideo.srcObject = null;
    liveVideo = null;
  }

  /* ---------- 套用 ---------- */
  let bgKey = null, bgJob = 0, bgError = "";
  function showBg(kind) {   /* kind: "none" | "shot" | "live" */
    stage.classList.toggle("has-photo", kind !== "none");
    $("bg").style.display = kind === "shot" ? "" : "none";
    liveCv.style.display = kind === "live" ? "" : "none";
  }
  function applyBg() {
    let shot = null;
    try { shot = sessionStorage.getItem("smokyGlassFaceShot"); } catch {}
    const srcSel = $("bgsrc"), styleSel = $("bgstyle");
    srcSel.querySelector('option[value="shot"]').disabled = !shot;
    let src = pref("src");
    if (![...srcSel.options].some((o) => o.value === src) || (src === "shot" && !shot)) src = "default";
    srcSel.value = src;
    styleSel.value = [...styleSel.options].some((o) => o.value === pref("style")) ? pref("style") : "original";
    $("bgblur").value = pref("blur"); updateBlur();
    styleSel.disabled = src === "default";
    const style = styleSel.value;
    stage.dataset.bg = style;
    liveStyle = style;
    $("bgHint").textContent = bgError || (src === "live"
      ? "即時鏡頭畫面只在這台電腦上顯示，不會錄影、不會上傳；離開這一頁就會關閉鏡頭。"
      : shot ? "掃臉時的畫面只存在這個分頁，登出或關閉分頁就會刪除。"
      : "用「掃臉登入／註冊」登入後，才能使用掃臉畫面；即時鏡頭畫面不需要登入。");
    if (src !== "live") stopLive();
    if (src === "default") { showBg("none"); return; }

    if (src === "live") {
      startLive().then(() => {
        if ($("bgsrc").value === "live" && liveStream) { bgError = ""; showBg("live"); }
      }).catch((e) => {
        console.warn(e);
        bgError = e.name === "NotAllowedError" ? "鏡頭權限被拒絕，請在網址列允許使用鏡頭。" :
          e.name === "NotReadableError" ? "鏡頭被其他程式佔用（例如 camara.py），請關閉後再試。" : "無法開啟鏡頭：" + e.message;
        setPref("src", "default");
        applyBg();
        bgError = "";
      });
      return;
    }

    /* 掃臉畫面 */
    const key = style + shot.length + shot.slice(-40);
    if (key === bgKey) { showBg("shot"); return; }
    if (style === "original") { $("bg").src = shot; bgKey = key; showBg("shot"); return; }
    const job = ++bgJob, img = new Image();
    img.onload = () => {
      if (job !== bgJob) return;
      $("bg").src = stylize(img, style);
      bgKey = key;
      if ($("bgsrc").value === "shot") showBg("shot");
    };
    img.src = shot;
  }
  function updateBlur() {
    $("bgblurOut").value = $("bgblur").value + " px";
    stage.style.setProperty("--bg-blur", $("bgblur").value + "px");
  }
  $("bgsrc").addEventListener("change", () => { setPref("src", $("bgsrc").value); applyBg(); });
  $("bgstyle").addEventListener("change", () => { setPref("style", $("bgstyle").value); applyBg(); });
  $("bgblur").addEventListener("input", () => { setPref("blur", $("bgblur").value); updateBlur(); });

  /* ================= 即時資訊面板 ================= */
  /* 人數、空氣品質是模擬數據；吸菸計時是真實時間，離開時寫進紀錄 */
  const SESSION_KEY = "smokyGlassSession", RESUME_MS = 3 * 60 * 1000, SNOOZE_S = 5 * 60;
  const ssGet = (k) => { try { return sessionStorage.getItem(k); } catch { return null; } };
  const sim = { others: 1 + Math.floor(Math.random() * 4), pm: 10 + Math.random() * 8, fan: false, nextMove: 6 + Math.random() * 8 };
  let session = null, infoTimer = null, lastSave = 0;

  function loadSession() { try { return JSON.parse(ssGet(SESSION_KEY)); } catch { return null; } }
  function saveSession() { try { sessionStorage.setItem(SESSION_KEY, JSON.stringify(session)); } catch {} }
  const elapsedSec = () => session ? Math.max(0, (Date.now() - session.startedAt) / 1000) : 0;

  function startSession() {
    const now = Date.now(), who = ssGet("smokyGlassMemberName") || "";
    const prev = loadSession();
    if (prev && prev.lastLeave && now - prev.lastLeave < RESUME_MS && prev.who === who) {
      /* 3 分鐘內回到這頁：視為同一次，繼續計時 */
      session = { ...prev, startedAt: now - prev.elapsed * 1000, lastLeave: null };
    } else {
      const la = window.SGMember && window.SGMember.lastAuto;
      session = { who, startedAt: now, elapsed: 0, lastLeave: null, recordTime: la && now - la.at < 3000 ? la.time : null, nextRemind: null, reminded: 0, aqWarned: false };
    }
    saveSession();
  }
  function writeDuration() {
    if (!session) return;
    session.elapsed = Math.round(elapsedSec());
    if (session.recordTime && window.SGMember) window.SGMember.setDuration(session.recordTime, session.elapsed);
    saveSession();
  }
  function endSession() {
    if (!session) return;
    writeDuration();
    session.lastLeave = Date.now();
    saveSession();
    session = null;
    closeRemind();
  }

  /* 模擬：人數隨機進出；PM2.5 跟著人數與噴煙上升、換氣時下降 */
  function simulate(dt) {
    const cap = +$("cap").value;
    sim.nextMove -= dt;
    if (sim.nextMove <= 0) {
      sim.nextMove = 8 + Math.random() * 14;
      const r = Math.random();
      sim.others += r < .4 ? -1 : r < .75 ? 1 : 0;
    }
    sim.others = Math.max(0, Math.min(cap - 1, sim.others));
    const target = 8 + sim.others * 3.5 + (emitting ? 38 : 0) + Math.min(particles.length / 60, 15);
    const vent = sim.fan ? .16 : .06;
    sim.pm += (target - sim.pm) * Math.min(1, dt * vent) + (Math.random() - .5) * dt * 3;
    sim.pm = Math.max(3, sim.pm);
    if (sim.pm > 35) sim.fan = true; else if (sim.pm < 22) sim.fan = false;

    if (!session) return;
    const el = elapsedSec(), limit = +$("remindAt").value * 60;
    const due = session.nextRemind === null ? limit : session.nextRemind;
    if (el >= due && $("remind").hidden) openRemind(el);
    if (sim.pm > 54.4 && !session.aqWarned) { session.aqWarned = true; showGen("空氣品質不佳，換氣系統已加強"); }
    if (Date.now() - lastSave > 15000) { lastSave = Date.now(); writeDuration(); }
  }

  /* 台灣 AQI 的 PM2.5 分級 */
  function aqLevel(pm) {
    if (pm <= 15.4) return ["良好", "#3fbf7f"];
    if (pm <= 35.4) return ["普通", "#e8c547"];
    if (pm <= 54.4) return ["對敏感族群不健康", "#f08c3a"];
    return ["不健康", "#e0524a"];
  }
  const mmss = (sec) => { sec = Math.floor(sec); const h = Math.floor(sec / 3600), m = Math.floor(sec / 60) % 60, s = sec % 60; return (h ? h + ":" : "") + String(m).padStart(2, "0") + ":" + String(s).padStart(2, "0"); };

  function renderInfo() {
    if (!visible) return;
    const cap = +$("cap").value, people = Math.min(cap, sim.others + 1);
    $("people").textContent = `${people}/${cap}`;
    const pr = people / cap;
    $("peopleBar").style.width = pr * 100 + "%";
    $("peopleBar").style.background = pr >= .8 ? "#e0524a" : pr >= .5 ? "#e8c547" : "#3fbf7f";
    const [label, color] = aqLevel(sim.pm);
    $("aq").querySelector("span").textContent = label;
    $("aq").querySelector(".sg-dot").style.background = color;
    $("aqSub").textContent = `PM2.5 ${Math.round(sim.pm)} µg/m³ · 換氣${sim.fan ? "加強中" : "正常"}${pr >= .8 ? " · 人多擁擠" : ""}`;
    const el = elapsedSec(), limit = +$("remindAt").value * 60;
    $("timer").textContent = mmss(el);
    const tr = Math.min(1, el / limit);
    $("timerBar").style.width = tr * 100 + "%";
    $("timerBar").style.background = el >= limit ? "#e0524a" : tr >= .8 ? "#f08c3a" : "var(--cream)";
    $("timer").classList.toggle("over", el >= limit);
  }

  /* 健康提醒 */
  function openRemind(el) {
    session.reminded += 1;
    const m = Math.floor(el / 60);
    $("remindTitle").textContent = `你已經待了 ${m} 分鐘`;
    $("remindText").textContent = session.reminded === 1
      ? "長時間待在吸菸室，二手菸裡的細懸浮微粒和一氧化碳會在身體裡累積。建議先離開到通風的地方，喝杯水、深呼吸一下。"
      : "休息一下吧！如果想試著少抽一點或戒菸，可以撥打國民健康署免付費戒菸專線 0800-636363（週一至週六 9:00–21:00）。";
    $("remind").hidden = false;
    writeDuration();
    $("snooze").focus({ preventScroll: true });
  }
  function closeRemind() { $("remind").hidden = true; }
  $("snooze").onclick = () => { if (session) { session.nextRemind = elapsedSec() + SNOOZE_S; saveSession(); } closeRemind(); };
  $("end").onclick = () => {
    closeRemind();
    if (typeof window.navigate === "function") window.navigate("dashboard"); else location.hash = "dashboard";
  };
  $("remindAt").addEventListener("input", () => { if (session) { session.nextRemind = null; saveSession(); } });

  $("infoToggle").onclick = () => {
    const open = $("infoBody").hidden;
    $("infoBody").hidden = !open;
    $("infoToggle").setAttribute("aria-expanded", String(open));
    $("info").classList.toggle("collapsed", !open);
  };
  $("infoShow").addEventListener("change", () => { $("info").hidden = !$("infoShow").checked; });

  window.addEventListener("pagehide", () => { if (visible && session) { writeDuration(); session.lastLeave = Date.now(); saveSession(); } });
  document.addEventListener("sg:logout", () => { endSession(); try { sessionStorage.removeItem(SESSION_KEY); } catch {} });

  /* ================= 主迴圈 ================= */
  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min((now - last) / 1000 || 0, .04);
    last = now;
    if (!visible) return;
    if (!glass) resize();
    if (!glass || !variant) return;
    if (!paused) {
      time += dt;
      camEval(); camHeat();
      const lock = camLock();
      let p = lock ? null : pointer;
      sensorActive = false;
      if (!p && !lock && sensor && performance.now() - sensor.t < 500 && sensor.level > .03) {
        sensorActive = true;
        const q = sensorPos(dt);
        p = { x: glass.x + (sensor.x === null ? q.x : sensor.x) * glass.w, y: glass.y + (sensor.y === null ? q.y : sensor.y) * glass.h, level: sensor.level };
      }
      if (((auto && !lock) || camOn) && !p) p = { x: w / 2 + Math.sin(time * .7) * glass.w * .28, y: h / 2 + Math.cos(time * .9) * glass.h * .25 };

      /* 每一次「開始噴煙」都重新生成粒子；連續噴超過 10 秒也換一次 */
      const isEmit = inside(p);
      /* 隨機生成模式：每一次「開始噴煙」都換新效果；連續噴超過 10 秒也換一次 */
      if (mode === "random") {
        if (isEmit && !emitting) { if (variant.used) newRandom(); variant.used = true; emitT = 0; }
        if (isEmit) { emitT += dt; if (emitT > 10) { newRandom(); variant.used = true; emitT = 0; } }
      }
      /* 開始噴煙時響一聲鐘音；噴煙中旋律變明顯 */
      if (MU) { if (isEmit && !emitting) MU.accent(); MU.setIntensity(isEmit ? 1 : 0); }
      emitting = isEmit;

      if (isEmit) {
        carry += dt * +$("density").value * 5 * (p.level === undefined ? 1 : p.level);
        while (carry >= 1) { spawn(p); carry--; }
      } else carry = 0;

      const motion = $("motion").value, speed = +$("speed").value / 35;
      const settle = Math.exp(-dt * .9);
      for (const q of particles) {
        q.age += dt;
        /* 凝結粒子會慢慢停在玻璃上 */
        if (q.type !== "smoke") { q.vx *= settle; q.vy *= settle; }
        let vx = q.vx, vy = q.vy;
        if (motion === "swirl") { const a = time * 1.5; vx = q.vx * Math.cos(a) - q.vy * Math.sin(a); vy = q.vx * Math.sin(a) + q.vy * Math.cos(a); }
        if (motion === "rise") vy = -Math.abs(vy) - 18 * (q.type === "smoke" ? 1 : Math.exp(-q.age));
        if (motion === "pulse") { vx *= 1.6 + Math.sin(time * 5); vy *= 1.6 + Math.sin(time * 5); }
        q.x += vx * dt * speed; q.y += vy * dt * speed;
        P.extra(q, dt);
      }
      particles = particles.filter((q) => q.age < q.life && inside(q));
    }

    /* 繪製玻璃與粒子 */
    ctx.clearRect(0, 0, w, h);
    const g = glass, isFrost = $("material").value === "frost", f = +$("frost").value / 100;
    ctx.save();
    ctx.beginPath(); ctx.roundRect(g.x, g.y, g.w, g.h, 18); ctx.clip();
    const bg = ctx.createLinearGradient(g.x, g.y, g.x + g.w, g.y + g.h);
    /* 原色掃臉背景：玻璃只留極淡的一層，不蓋白霧，讓照片保持本來的顏色 */
    const tint = stage.classList.contains("has-photo") && stage.dataset.bg === "original" ? .12 : 1;
    bg.addColorStop(0, isFrost ? `rgba(205,225,250,${(.2 + f * .22) * tint})` : "rgba(210,232,255,.07)");
    bg.addColorStop(1, isFrost ? `rgba(145,180,220,${(.12 + f * .2) * tint})` : "rgba(210,232,255,.02)");
    ctx.fillStyle = bg; ctx.fillRect(g.x, g.y, g.w, g.h);
    if (isFrost) { ctx.globalAlpha = f * (tint < 1 ? .3 : 1); ctx.fillStyle = ctx.createPattern(noise, "repeat"); ctx.fillRect(g.x, g.y, g.w, g.h); ctx.globalAlpha = 1; }
    ctx.globalCompositeOperation = "screen";
    for (const q of particles) P.draw(ctx, q, isFrost);
    ctx.restore();
    ctx.strokeStyle = "rgba(255,245,237,.45)"; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.roundRect(g.x, g.y, g.w, g.h, 18); ctx.stroke();
    ctx.strokeStyle = "rgba(255,255,255,.08)";
    ctx.beginPath(); ctx.roundRect(g.x + 5, g.y + 5, g.w - 10, g.h - 10, 14); ctx.stroke();
    camDraw();
    simulate(dt);

    $("status").textContent =
      (paused ? "已暫停" : inside(camLock() ? null : pointer) ? "煙霧輸入中" : sensorActive ? "Arduino 輸入中 · " + Math.round(sensor.level * 100) + "%" : ((auto && !camLock()) || camOn) ? (camOn ? "鏡頭觸發中" : "自動演出中") : "等待觸碰") +
      " · " + particles.length + " particles" +
      (serialPort ? " · 序列埠已連線，收到 " + serialLines + " 行" + (serialLast ? "，最新：「" + serialLast + "」" : "") : "") +
      (serialMsg ? " · " + serialMsg : "") +
      (camActive() ? " · 鏡頭：" + (camStatus || "沒有資料") : "");
  }
  requestAnimationFrame(frame);

  /* ================= 換頁 ================= */
  function onEnter() {
    visible = true;
    const name = (() => { try { return sessionStorage.getItem("smokyGlassMemberName"); } catch { return null; } })();
    $("hello").textContent = name ? `${name}，按住滑鼠或觸碰玻璃，注入煙霧。` : "按住滑鼠或觸碰玻璃，注入煙霧。";
    const saved = M.load();
    if (saved && `${saved.created}-${saved.variant ? saved.variant.n : ""}` !== appliedAt) applyBase(saved);
    else if (!base) applyBase(M.randomBase());
    glass = null; w = 0;
    requestAnimationFrame(resize);
    refreshDevices();
    /* 從測驗頁一路播過來，或聲音已解鎖：直接接著播自己的旋律 */
    if (MU && musicWanted && curMelody && (MU.isPlaying() || MU.canPlay())) MU.play(curMelody);
    /* 回到這頁時，若之前開著瀏覽器鏡頭追蹤就重新開啟 */
    if (camWant && $("csrc").value === "browser" && !camMode) camStartBrowser();
    startSession();
    applyBg();
    renderInfo();
    if (!infoTimer) infoTimer = setInterval(renderInfo, 500);
  }
  document.addEventListener("sg:page", (e) => {
    if (e.detail === "glass") onEnter();
    else {
      visible = false; pointer = null;
      endSession();
      stopLive();
      if (infoTimer) { clearInterval(infoTimer); infoTimer = null; }
      if (MU && e.detail !== "quiz") MU.stop();
      if (document.fullscreenElement === stage) document.exitFullscreen().catch(() => {});
      /* 離開時釋放瀏覽器鏡頭，讓掃臉頁可以使用 */
      if (camMode === "browser") camDisconnect();
    }
  });
  if (!page.hidden) onEnter();
})();
