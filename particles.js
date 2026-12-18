"use strict";
/* =========================================================
   粒子產生與繪製（煙霧玻璃、測驗結果預覽共用）
   smoke / dust / cross / ripple 沿用原本實驗室的畫法，
   其餘為 AI 配方新增的凝結粒子，會在玻璃上停留較久。
   ========================================================= */
(function () {
  const TAU = Math.PI * 2;
  const rand = (a, b) => a + Math.random() * (b - a);
  const randi = (a, b) => Math.floor(rand(a, b + 1));
  const pickWeighted = (obj) => {
    const entries = Object.entries(obj).filter(([, w]) => w > 0);
    let r = Math.random() * entries.reduce((s, [, w]) => s + w, 0);
    for (const [k, w] of entries) { if ((r -= w) <= 0) return k; }
    return entries[entries.length - 1][0];
  };

  /* 原本的柔霧貼圖，依色相快取上色版本 */
  const spriteCache = new Map();
  function smokeSprite(hue, sat) {
    const key = Math.round(hue / 10) * 10 + "-" + Math.round(sat / 20);
    if (spriteCache.has(key)) return spriteCache.get(key);
    const c = document.createElement("canvas");
    c.width = c.height = 128;
    const g = c.getContext("2d");
    const s = Math.min(45, sat * 0.45);
    const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    grad.addColorStop(0, `hsla(${hue},${s}%,92%,.3)`);
    grad.addColorStop(.4, `hsla(${hue},${s}%,88%,.16)`);
    grad.addColorStop(1, "transparent");
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
    spriteCache.set(key, c);
    return c;
  }

  /* 各種凝結粒子的基本尺寸 */
  const BASE_SIZE = { droplet: [3, 7], frost: [4, 8], stardust: [3, 6], bokeh: [4, 8], ember: [2, 4], shard: [4, 8], petal: [4, 8], bolt: [3, 6], pixel: [3, 6] };

  /* v：AI 配方變體；linger：暫留倍率 */
  function make(v, x, y, vx, vy, linger = 1) {
    const type = pickWeighted(v.types);
    const classic = type === "smoke" || type === "dust" || type === "cross" || type === "ripple";
    const bs = BASE_SIZE[type];
    return {
      type, x, y, vx, vy, age: 0,
      life: type === "smoke" ? 2 + Math.random() * 3 : rand(v.life[0], v.life[1]) * linger,
      size: classic ? 8 + Math.random() * 25 : rand(bs[0], bs[1]) * v.size,
      hue: (v.hues[Math.floor(Math.random() * v.hues.length)] + rand(-8, 8) + 360) % 360,
      sat: v.sat, light: v.light,
      rot: rand(0, TAU), vr: v.spin * rand(.4, 1.2),
      seed: Math.random() * 1000, tw: v.twinkle * rand(.6, 1.4),
      slideAt: rand(1.5, 6), trail: type === "droplet" ? [] : null,
      grow: rand(4, 14), branches: randi(2, 4),
    };
  }

  /* 種類專屬的小動作（在主要流動之外） */
  function extra(p, dt) {
    switch (p.type) {
      case "droplet":
        if (p.age > p.slideAt && p.size > 4) {
          p.y += rand(8, 26) * dt;
          p.x += Math.sin(p.age * 2 + p.seed) * 3 * dt;
          const last = p.trail[p.trail.length - 1];
          if (!last || Math.hypot(p.x - last.x, p.y - last.y) > 3) {
            p.trail.push({ x: p.x, y: p.y });
            if (p.trail.length > 50) p.trail.shift();
          }
        }
        break;
      case "ember": p.y -= rand(4, 12) * dt; p.x += Math.sin(p.age * 3 + p.seed) * 8 * dt; break;
      case "petal": p.y += rand(4, 10) * dt; p.x += Math.sin(p.age * 1.3 + p.seed) * 12 * dt; break;
      case "stardust": p.y += Math.sin(p.age * .7 + p.seed) * 2 * dt; break;
    }
    p.rot += p.vr * dt;
  }

  /* 原本：淡入淡出 sin；凝結粒子：淡入 0.4 秒、停留、最後 35% 慢慢淡出 */
  function envelope(p) {
    if (p.type === "smoke") return Math.sin(Math.PI * p.age / p.life);
    const fadeIn = Math.min(1, p.age / .4);
    const t = p.age / p.life;
    return Math.max(0, fadeIn * (t < .65 ? 1 : 1 - (t - .65) / .35));
  }

  const col = (p, a, dl = 0) => `hsla(${p.hue.toFixed(0)},${p.sat.toFixed(0)}%,${Math.min(100, p.light + dl).toFixed(0)}%,${Math.max(0, a).toFixed(3)})`;

  /* 呼叫前請設定 ctx.globalCompositeOperation = "screen" */
  function draw(c, p, isFrost = true) {
    const a = envelope(p);
    if (a <= .003) return;
    c.globalAlpha = 1;
    const grownSize = p.size * (1 + Math.min(p.age, 4) * .5);
    switch (p.type) {
      case "smoke": {
        c.globalAlpha = a * (isFrost ? .8 : 1);
        c.drawImage(smokeSprite(p.hue, p.sat), p.x - grownSize * 2, p.y - grownSize * 2, grownSize * 4, grownSize * 4);
        c.globalAlpha = a * .08;
        c.fillStyle = col(p, .7);
        c.beginPath(); c.arc(p.x, p.y, grownSize, 0, TAU); c.fill();
        break;
      }
      case "dust": {
        c.fillStyle = col(p, .75 * a, 10);
        c.beginPath(); c.arc(p.x, p.y, 1.5 + grownSize * .035, 0, TAU); c.fill();
        break;
      }
      case "ripple": {
        c.strokeStyle = col(p, .55 * a, 10); c.lineWidth = 1;
        c.beginPath(); c.arc(p.x, p.y, grownSize, 0, TAU); c.stroke();
        break;
      }
      case "cross": {
        const s = grownSize * .25;
        c.strokeStyle = col(p, .6 * a, 12); c.lineWidth = 1.2;
        c.beginPath(); c.moveTo(p.x - s, p.y); c.lineTo(p.x + s, p.y); c.moveTo(p.x, p.y - s); c.lineTo(p.x, p.y + s); c.stroke();
        break;
      }
      case "droplet": {
        if (p.trail.length > 1) {
          c.strokeStyle = col(p, .2 * a, 10); c.lineWidth = p.size * .6; c.lineCap = "round";
          c.beginPath(); c.moveTo(p.trail[0].x, p.trail[0].y);
          for (const q of p.trail) c.lineTo(q.x, q.y);
          c.lineTo(p.x, p.y); c.stroke();
        }
        const s = p.size;
        c.fillStyle = col(p, .28 * a); c.strokeStyle = col(p, .6 * a, 10); c.lineWidth = .9;
        c.beginPath(); c.ellipse(p.x, p.y, s, s * (p.trail.length > 1 ? 1.2 : 1), 0, 0, TAU); c.fill(); c.stroke();
        c.fillStyle = `rgba(255,255,255,${(.85 * a).toFixed(3)})`;
        c.beginPath(); c.arc(p.x - s * .35, p.y - s * .35, s * .28, 0, TAU); c.fill();
        break;
      }
      case "frost": {
        const g = Math.min(1, p.age / 2.2);
        const L = p.size * 4.5 * (1 - Math.pow(1 - g, 3));
        c.strokeStyle = col(p, .8 * a, 10); c.lineWidth = .9;
        c.beginPath();
        for (let i = 0; i < 6; i++) {
          const ang = p.rot * .1 + i * Math.PI / 3, cx = Math.cos(ang), cy = Math.sin(ang);
          c.moveTo(p.x, p.y); c.lineTo(p.x + cx * L, p.y + cy * L);
          for (const k of [.45, .7]) {
            const bx = p.x + cx * L * k, by = p.y + cy * L * k, bl = L * .28 * (1 - k * .5);
            for (const sg of [-1, 1]) { const ba = ang + sg * Math.PI / 3; c.moveTo(bx, by); c.lineTo(bx + Math.cos(ba) * bl, by + Math.sin(ba) * bl); }
          }
        }
        c.stroke();
        break;
      }
      case "stardust": {
        const tw = .35 + .65 * (.5 + .5 * Math.sin(p.age * p.tw + p.seed));
        const s = p.size * 2.6 * (.7 + .3 * tw);
        c.fillStyle = col(p, a * tw, 15);
        c.beginPath();
        for (let i = 0; i < 8; i++) { const r = i % 2 ? s * .22 : s, ang = p.rot + i * Math.PI / 4; c.lineTo(p.x + Math.cos(ang) * r, p.y + Math.sin(ang) * r); }
        c.closePath(); c.fill();
        c.fillStyle = col(p, .12 * a * tw);
        c.beginPath(); c.arc(p.x, p.y, s * 1.4, 0, TAU); c.fill();
        break;
      }
      case "bokeh": {
        const r = p.size * 3.6 * (1 + .15 * Math.sin(p.age * p.tw * .6 + p.seed));
        c.fillStyle = col(p, .16 * a); c.beginPath(); c.arc(p.x, p.y, r, 0, TAU); c.fill();
        c.strokeStyle = col(p, .38 * a, 10); c.lineWidth = 1; c.stroke();
        c.fillStyle = col(p, .26 * a, 15); c.beginPath(); c.arc(p.x, p.y, r * .45, 0, TAU); c.fill();
        break;
      }
      case "ember": {
        const fl = .5 + .5 * Math.abs(Math.sin(p.age * p.tw * 1.7 + p.seed));
        c.fillStyle = col(p, .16 * a * fl); c.beginPath(); c.arc(p.x, p.y, p.size * 3.2, 0, TAU); c.fill();
        c.fillStyle = col(p, a * fl, 18); c.beginPath(); c.arc(p.x, p.y, p.size * .9, 0, TAU); c.fill();
        break;
      }
      case "shard": {
        const s = p.size * 2.8;
        c.save(); c.translate(p.x, p.y); c.rotate(p.rot);
        c.beginPath(); c.moveTo(0, -s); c.lineTo(s * .7, s * .6); c.lineTo(-s * .5, s * .4); c.closePath();
        const shine = .5 + .5 * Math.sin(p.rot * 3 + p.seed);
        c.fillStyle = col(p, (.12 + .25 * shine) * a); c.fill();
        c.strokeStyle = col(p, .7 * a, 15); c.lineWidth = .8; c.stroke();
        c.restore();
        break;
      }
      case "petal": {
        const s = p.size * 2.4;
        c.save(); c.translate(p.x, p.y); c.rotate(p.rot);
        c.scale(1, .55 + .45 * Math.abs(Math.sin(p.age * 1.5 + p.seed)));
        c.fillStyle = col(p, .6 * a);
        c.beginPath(); c.moveTo(0, -s); c.quadraticCurveTo(s, 0, 0, s); c.quadraticCurveTo(-s, 0, 0, -s); c.fill();
        c.restore();
        break;
      }
      case "bolt": {
        const flick = Math.sin(p.age * p.tw * 2 + p.seed) > 0 ? 1 : .4;
        const L = p.size * 5;
        c.strokeStyle = col(p, .85 * a * flick, 15); c.lineWidth = .9;
        c.beginPath();
        for (let b = 0; b < p.branches; b++) {
          let x = p.x, y = p.y, ang = p.rot + b / p.branches * TAU;
          c.moveTo(x, y);
          for (let k = 0; k < 4; k++) {
            ang += Math.sin(p.seed * (k + 1) + b * 7.3 + Math.floor(p.age * 4)) * .8;
            x += Math.cos(ang) * L * .3; y += Math.sin(ang) * L * .3; c.lineTo(x, y);
          }
        }
        c.stroke();
        c.fillStyle = col(p, .5 * a * flick, 20); c.beginPath(); c.arc(p.x, p.y, p.size * .8, 0, TAU); c.fill();
        break;
      }
      case "pixel": {
        const gsz = 4, x = Math.round(p.x / gsz) * gsz, y = Math.round(p.y / gsz) * gsz;
        const on = Math.sin(p.age * p.tw + p.seed) > -.3 ? 1 : .35;
        const s = Math.max(2, Math.round(p.size * 1.3));
        c.fillStyle = col(p, a * on, 8); c.fillRect(x, y, s, s);
        c.fillStyle = col(p, .15 * a * on); c.fillRect(x - s, y - s, s * 3, s * 3);
        break;
      }
    }
    c.globalAlpha = 1;
  }

  window.SGParticles = { make, extra, draw, envelope };
})();
