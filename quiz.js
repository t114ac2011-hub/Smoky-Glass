"use strict";
/* =========================================================
   心情小測驗 → 顯示 AI 粒子配方與即時預覽
   ========================================================= */
(function () {
  const page = document.getElementById("quiz");
  if (!page || !window.SGMood || !window.SGParticles) return;
  const $ = (id) => document.getElementById(id);
  const M = window.SGMood, P = window.SGParticles;
  const N = M.QUESTIONS.length;
  const ss = (k) => { try { return sessionStorage.getItem(k); } catch { return null; } };

  let idx = 0, answers = [], base = null, variant = null;

  /* ---------- 題目 ---------- */
  function renderQuestion() {
    const q = M.QUESTIONS[idx];
    $("q-num").textContent = `Q${idx + 1} / ${N}`;
    $("q-bar").style.width = `${(idx / N) * 100}%`;
    $("q-text").textContent = q.q;
    $("q-back").hidden = idx === 0;
    const box = $("q-options");
    box.replaceChildren();
    q.options.forEach((opt, i) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "sg-option" + (answers[idx] === i ? " picked" : "");
      b.textContent = opt.t;
      b.addEventListener("click", () => choose(i));
      box.append(b);
    });
  }

  function choose(i) {
    answers[idx] = i;
    if (idx < N - 1) { idx += 1; renderQuestion(); }
    else finish();
  }
  $("q-back").addEventListener("click", () => { if (idx > 0) { idx -= 1; renderQuestion(); } });

  function start() {
    idx = 0; answers = [];
    stopPreview();
    if (window.SGMusic) SGMusic.stop();
    $("q-ask").hidden = false;
    $("q-result").hidden = true;
    const name = ss("smokyGlassMemberName");
    $("q-lead").textContent = `${name ? name + "，" : ""}回答 ${N} 個小問題，AI 會依照你的心情${ss("smokyGlassExpression") ? "和掃臉時的表情" : ""}生成專屬的煙霧粒子。`;
    renderQuestion();
  }

  /* ---------- 結果 ---------- */
  function finish() {
    let expr = null;
    try { expr = JSON.parse(ss("smokyGlassExpression")); } catch {}
    const vector = M.vectorFrom(answers, expr);
    base = M.generate(vector);
    base.expression = M.topExpression(expr);
    if (window.SGMusic) base.melody = SGMusic.generate(base);
    M.save(base);
    rememberMood(base.mood.name);
    $("q-bar").style.width = "100%";
    showResult();
  }

  /* 把心情類型記到已登記成員的資料裡 */
  function rememberMood(name) {
    const id = ss("smokyGlassMemberId");
    if (!id) return;
    try {
      const list = JSON.parse(localStorage.getItem("smokyGlassFaces")) || [];
      const m = list.find((x) => x.id === id);
      if (m) { m.lastMood = name; localStorage.setItem("smokyGlassFaces", JSON.stringify(list)); }
    } catch {}
  }

  function showResult() {
    $("q-ask").hidden = true;
    $("q-result").hidden = false;
    $("q-mood").textContent = base.mood.name;
    let desc = base.mood.desc;
    if (base.mood.mixRatio >= 25) desc += `　也帶一點「${base.mood.mix}」的味道（${base.mood.mixRatio}%）。`;
    if (base.expression && base.expression.p > 0.4) desc += `　掃臉時你看起來有點${base.expression.name}，AI 也把它算進去了。`;
    $("q-desc").textContent = desc;
    renderAxes(base.vector);
    $("q-melody").textContent = base.melody ? base.melody.name : "（此瀏覽器不支援）";
    reroll();
    requestAnimationFrame(startPreview);
  }

  function renderAxes(v) {
    const box = $("q-axes");
    box.replaceChildren();
    M.AXES.forEach((a) => {
      const [lo, hi] = M.AXIS_NAMES[a];
      const row = document.createElement("div");
      row.className = "sg-axis";
      const l = document.createElement("span"); l.textContent = lo;
      const track = document.createElement("div"); track.className = "sg-axis-track";
      const dot = document.createElement("i"); dot.style.left = `${(v[a] + 1) * 50}%`;
      track.append(dot);
      const r = document.createElement("span"); r.textContent = hi;
      row.append(l, track, r);
      box.append(row);
    });
  }

  /* 配方卡（測驗頁、煙霧玻璃頁共用） */
  function renderRecipe(v, nameEl, swEl, tagEl) {
    nameEl.textContent = `AI 生成 #${v.n}：${v.name}`;
    swEl.replaceChildren();
    v.hues.forEach((_, i) => {
      const s = document.createElement("i");
      s.style.background = M.color(v, i);
      s.style.boxShadow = `0 0 12px ${M.color(v, i, .8)}`;
      swEl.append(s);
    });
    tagEl.replaceChildren();
    const total = Object.values(v.types).reduce((s, w) => s + w, 0);
    Object.entries(v.types).sort((a, b) => b[1] - a[1]).forEach(([k, w]) => {
      const t = document.createElement("span");
      t.textContent = `${M.TYPE_NAMES[k]} ${Math.round((w / total) * 100)}%`;
      tagEl.append(t);
    });
  }
  window.SGRenderRecipe = renderRecipe;

  /* 目前看到的效果會存起來，成為煙霧玻璃頁的預設效果 */
  function reroll() {
    variant = M.variant(base);
    base.variant = variant;
    M.save(base);
    renderRecipe(variant, $("q-variant"), $("q-swatches"), $("q-tags"));
    parts = [];
  }

  /* ---------- 預覽動畫 ---------- */
  const cv = $("q-canvas"), ctx = cv.getContext("2d");
  let parts = [], raf = null, lastT = 0, burstT = 0, burst = null, w = 0, h = 0;
  function size() {
    const r = cv.getBoundingClientRect();
    if (!r.width) return false;
    const d = Math.min(devicePixelRatio || 1, 2);
    if (Math.abs(r.width - w) > 1 || Math.abs(r.height - h) > 1) {
      w = r.width; h = r.height;
      cv.width = Math.round(w * d); cv.height = Math.round(h * d);
      ctx.setTransform(cv.width / w, 0, 0, cv.height / h, 0, 0);
      parts = [];
    }
    return true;
  }
  function loop(now) {
    raf = requestAnimationFrame(loop);
    if (!size() || !variant) return;
    const dt = Math.min((now - lastT) / 1000 || 0, .04);
    lastT = now;
    const g = { x: w * .06, y: h * .08, w: w * .88, h: h * .84 };
    /* 每隔一陣子在隨機位置噴一團 */
    burstT -= dt;
    if (burstT <= 0) { burstT = 1.6 + Math.random() * 1.4; burst = { x: g.x + g.w * (.2 + Math.random() * .6), y: g.y + g.h * (.25 + Math.random() * .5), t: .7 }; }
    if (burst && burst.t > 0) {
      burst.t -= dt;
      const n = Math.random() < dt * 90 ? 2 : 1;
      for (let i = 0; i < n && parts.length < 900; i++) {
        const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * 40, sp = 10 + Math.random() * 32;
        parts.push(P.make(variant, burst.x + Math.cos(a) * r, burst.y + Math.sin(a) * r, Math.cos(a) * sp, Math.sin(a) * sp, .7));
      }
    }
    for (const p of parts) {
      p.age += dt;
      if (p.type !== "smoke") { const k = Math.exp(-dt * .9); p.vx *= k; p.vy *= k; }
      p.x += p.vx * dt; p.y += p.vy * dt;
      P.extra(p, dt);
    }
    parts = parts.filter((p) => p.age < p.life && p.x > g.x && p.x < g.x + g.w && p.y > g.y && p.y < g.y + g.h);

    ctx.clearRect(0, 0, w, h);
    ctx.save();
    ctx.beginPath(); ctx.roundRect(g.x, g.y, g.w, g.h, 14); ctx.clip();
    const bg = ctx.createLinearGradient(g.x, g.y, g.x + g.w, g.y + g.h);
    bg.addColorStop(0, "rgba(205,225,250,.3)"); bg.addColorStop(1, "rgba(145,180,220,.2)");
    ctx.fillStyle = bg; ctx.fillRect(g.x, g.y, g.w, g.h);
    ctx.globalCompositeOperation = "screen";
    for (const p of parts) P.draw(ctx, p, true);
    ctx.restore();
    ctx.strokeStyle = "rgba(220,238,255,.45)"; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.roundRect(g.x, g.y, g.w, g.h, 14); ctx.stroke();
  }
  function startPreview() { if (raf === null) { lastT = performance.now(); burstT = 0; raf = requestAnimationFrame(loop); } }
  function stopPreview() { if (raf !== null) cancelAnimationFrame(raf); raf = null; parts = []; }

  /* ---------- 按鈕 ---------- */
  $("q-reroll").addEventListener("click", reroll);

  /* ---------- AI 旋律 ---------- */
  $("q-play").addEventListener("click", () => {
    if (!window.SGMusic || !base || !base.melody) return;
    if (SGMusic.isPlaying()) SGMusic.stop(); else SGMusic.play(base.melody);
  });
  $("q-remelody").addEventListener("click", () => {
    if (!window.SGMusic || !base) return;
    base.melody = SGMusic.generate(base);
    M.save(base);
    $("q-melody").textContent = base.melody.name;
    SGMusic.swap(base.melody);
  });
  if (window.SGMusic) SGMusic.onChange((on) => {
    $("q-play").textContent = on ? "■ 停止旋律" : "▶ 播放旋律";
    $("q-play").classList.toggle("playing", on);
  });
  $("q-retake").addEventListener("click", start);
  $("q-go").addEventListener("click", () => {
    stopPreview();
    if (typeof window.navigate === "function") window.navigate("glass"); else location.hash = "glass";
  });

  document.addEventListener("sg:page", (e) => {
    if (e.detail === "quiz") start();
    else {
      stopPreview();
      /* 從測驗進到煙霧玻璃時旋律接著播，其他頁面就停止 */
      if (e.detail !== "glass" && window.SGMusic) SGMusic.stop();
    }
  });
  if (!page.hidden) start();
})();
