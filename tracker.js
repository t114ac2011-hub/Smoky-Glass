"use strict";
/* =========================================================
   瀏覽器版鏡頭追蹤（不用安裝 Python）
   使用和 camara.py 相同的 MediaPipe Hands / Face Mesh 模型，
   算法也照搬 camara.py，輸出的資料格式完全一樣，
   所以煙霧玻璃頁的觸發條件不需要任何改動。
   ========================================================= */
(function () {
  const BASE = "vendor/mediapipe/";
  const clamp = (v, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const r3 = (v) => Math.round(v * 1000) / 1000;

  /* ---------- 與 camara.py 相同的計算 ---------- */
  function eyeOpen(lm, outer, inner, upper, lower) {
    const r = Math.abs(lm[lower].y - lm[upper].y) / Math.max(dist(lm[outer], lm[inner]), 1e-6);
    return clamp((r - 0.12) / (0.28 - 0.12));
  }
  function headFromFace(lm) {
    const nose = lm[1], chin = lm[152], cl = lm[234], cr = lm[454], ea = lm[33], eb = lm[263];
    const faceW = Math.max(dist(cl, cr), 1e-6);
    const mx = (ea.x + eb.x) / 2, my = (ea.y + eb.y) / 2;
    const yaw = (nose.x - (cl.x + cr.x) / 2) / faceW * 2;
    const ratio = (nose.y - my) / Math.max(chin.y - my, 1e-6);
    const pitch = (ratio - 0.55) * 4;
    const [left, right] = [ea, eb].sort((a, b) => a.x - b.x);
    const roll = Math.atan2(right.y - left.y, right.x - left.x) * 180 / Math.PI;
    const mouth = clamp((lm[14].y - lm[13].y) / Math.max(chin.y - my, 1e-6) / 0.25);
    const eye = (eyeOpen(lm, 33, 133, 159, 145) + eyeOpen(lm, 263, 362, 386, 374)) / 2;
    return { present: true, x: mx, y: my, size: faceW, yaw: clamp(yaw, -1, 1), pitch: clamp(pitch, -1, 1), roll: clamp(roll, -45, 45), mouth, eye };
  }
  const EMPTY_HEAD = { present: false, x: 0.5, y: 0.4, size: 0.3, yaw: 0, pitch: 0, roll: 0, mouth: 0, eye: 1 };

  /* ---------- 載入 MediaPipe（第一次使用時才下載，約 40MB） ---------- */
  function loadScript(src) {
    return new Promise((res, rej) => {
      if (document.querySelector(`script[src="${src}"]`)) return res();
      const s = document.createElement("script");
      s.src = src; s.crossOrigin = "anonymous";
      s.onload = res; s.onerror = () => rej(new Error("無法載入 " + src));
      document.head.append(s);
    });
  }
  let models = null;
  function loadModels(onStatus) {
    if (models) return models;
    models = (async () => {
      onStatus && onStatus("載入手部／臉部模型中…（第一次約 10～30 秒）");
      await loadScript(BASE + "hands/hands.js");
      await loadScript(BASE + "face_mesh/face_mesh.js");
      const hands = new window.Hands({ locateFile: (f) => BASE + "hands/" + f });
      hands.setOptions({ selfieMode: true, maxNumHands: 2, modelComplexity: 1, minDetectionConfidence: 0.6, minTrackingConfidence: 0.6 });
      const face = new window.FaceMesh({ locateFile: (f) => BASE + "face_mesh/" + f });
      face.setOptions({ selfieMode: true, maxNumFaces: 1, refineLandmarks: false, minDetectionConfidence: 0.6, minTrackingConfidence: 0.6 });
      await hands.initialize();
      await face.initialize();
      return { hands, face };
    })();
    models.catch(() => { models = null; });
    return models;
  }

  /* ---------- 追蹤器 ---------- */
  let stream = null, video = null, running = false, onData = null, onStatus = null;
  let handRes = null, faceRes = null, smoothY = 0.5, headS = null;

  async function listCameras() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return [];
    const all = await navigator.mediaDevices.enumerateDevices();
    return all.filter((d) => d.kind === "videoinput").map((d, i) => ({ id: d.deviceId, label: d.label || `鏡頭 ${i + 1}` }));
  }

  async function start(deviceId, dataCb, statusCb) {
    stop();
    onData = dataCb; onStatus = statusCb;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error("這個瀏覽器無法使用鏡頭");
    onStatus && onStatus("開啟鏡頭中…");
    const video_c = { width: { ideal: 640 }, height: { ideal: 480 } };
    if (deviceId) video_c.deviceId = { exact: deviceId };
    stream = await navigator.mediaDevices.getUserMedia({ video: video_c, audio: false });
    video = document.createElement("video");
    video.playsInline = true; video.muted = true;
    video.srcObject = stream;
    await video.play();
    const { hands, face } = await loadModels(onStatus);
    if (!stream) return;  /* 載入期間被停止 */
    hands.onResults((r) => { handRes = r; });
    face.onResults((r) => { faceRes = r; });
    running = true;
    smoothY = 0.5; headS = null;
    onStatus && onStatus("");
    loop(hands, face);
  }

  async function loop(hands, face) {
    while (running && video) {
      if (video.readyState >= 2) {
        try {
          await hands.send({ image: video });
          await face.send({ image: video });
        } catch (e) { console.warn(e); }
        if (!running) break;
        emit();
      }
      await new Promise((r) => requestAnimationFrame(r));
    }
  }

  function emit() {
    /* --- 手 --- */
    let data = { present: false, x: 0.5, y: 0.5, pinch: 0 };
    const hl = handRes && handRes.multiHandLandmarks && handRes.multiHandLandmarks[0];
    if (hl) {
      const wrist = hl[0], thumb = hl[4], index = hl[8];
      smoothY = smoothY * 0.8 + wrist.y * 0.2;
      data = { present: true, x: r3(wrist.x), y: r3(smoothY), pinch: r3(dist(thumb, index)) };
    }
    /* --- 頭 --- */
    let head = { ...EMPTY_HEAD };
    const fl = faceRes && faceRes.multiFaceLandmarks && faceRes.multiFaceLandmarks[0];
    if (fl) {
      const raw = headFromFace(fl);
      if (!headS) headS = raw;
      else {
        for (const k of ["x", "y", "size", "yaw", "pitch", "roll"]) headS[k] = headS[k] * 0.6 + raw[k] * 0.4;
        for (const k of ["mouth", "eye"]) headS[k] = headS[k] * 0.3 + raw[k] * 0.7;
      }
      head = {};
      for (const [k, v] of Object.entries(headS)) head[k] = typeof v === "number" ? (k === "roll" ? Math.round(v * 10) / 10 : r3(v)) : v;
      head.present = true;
    } else headS = null;
    data.head = head;
    onData && onData(data);
  }

  function stop() {
    running = false;
    handRes = faceRes = null;
    if (stream) { stream.getTracks().forEach((t) => t.stop()); stream = null; }
    if (video) { video.srcObject = null; video = null; }
  }

  window.SGTracker = { start, stop, listCameras, isRunning: () => running };
})();
