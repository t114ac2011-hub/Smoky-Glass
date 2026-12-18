"use strict";
/* =========================================================
   心情測驗 → AI 粒子配方
   五個心情維度（-1 ~ 1）：
     energy 能量、valence 情緒正負、warmth 冷暖、chaos 混亂、vivid 鮮豔
   測驗答案 + 掃臉時偵測到的表情 → 心情向量
   心情向量 → 與 8 種心情原型比對、混合 → 粒子配方（base）
   每次噴煙再從配方隨機生成一個變體（variant），所以每次都不一樣
   ========================================================= */
(function () {
  const AXES = ["energy", "valence", "warmth", "chaos", "vivid"];
  const AXIS_NAMES = { energy: ["平靜", "激昂"], valence: ["低落", "愉快"], warmth: ["冷冽", "溫暖"], chaos: ["秩序", "混亂"], vivid: ["淡雅", "鮮豔"] };

  const QUESTIONS = [
    { q: "現在的你，比較像哪一種天氣？", options: [
      { t: "晴朗微風", v: { valence: .8, warmth: .6, energy: .3 } },
      { t: "陰天微涼", v: { valence: -.3, warmth: -.5, energy: -.4 } },
      { t: "午後雷陣雨", v: { energy: .8, chaos: .7, valence: -.3 } },
      { t: "深夜起霧", v: { energy: -.8, warmth: -.3, chaos: -.4, vivid: -.4 } } ] },
    { q: "今天的能量還剩幾格？", options: [
      { t: "滿格，還能再戰", v: { energy: 1, valence: .4, vivid: .3 } },
      { t: "一半，剛剛好", v: { energy: 0, chaos: -.3 } },
      { t: "快沒電了", v: { energy: -1, valence: -.4 } },
      { t: "忽高忽低", v: { chaos: .9, energy: .3 } } ] },
    { q: "此刻最想做的事是？", options: [
      { t: "放空發呆", v: { energy: -.6, chaos: -.5, vivid: -.3 } },
      { t: "跟朋友大笑", v: { valence: .9, energy: .6, warmth: .5 } },
      { t: "一個人靜靜想事情", v: { valence: -.3, warmth: -.4, chaos: -.3 } },
      { t: "把壓力全部吐出去", v: { energy: .7, chaos: .6, valence: -.5 } } ] },
    { q: "選一個顏色，當作今天的背景色：", options: [
      { t: "琥珀暖橘", v: { warmth: 1, valence: .3 } },
      { t: "深海藍", v: { warmth: -1, chaos: -.2 } },
      { t: "霓虹紫", v: { vivid: 1, chaos: .5, energy: .4 } },
      { t: "霧面灰白", v: { vivid: -1, energy: -.3 } } ] },
    { q: "如果煙霧會說話，它會對你說？", options: [
      { t: "「慢慢來就好」", v: { energy: -.6, chaos: -.6, warmth: .3 } },
      { t: "「今天辛苦了」", v: { valence: -.4, warmth: .7 } },
      { t: "「衝吧！」", v: { energy: .9, vivid: .6, valence: .5 } },
      { t: "「隨便啦～」", v: { chaos: .8, vivid: .3 } } ] },
  ];

  /* 掃臉時的表情（face-api 偵測機率 0~1）對心情的影響 */
  const EXPRESSION_EFFECT = {
    happy:     { valence: .9, energy: .3, warmth: .3 },
    sad:       { valence: -.9, energy: -.5 },
    angry:     { energy: .7, chaos: .7, valence: -.6 },
    fearful:   { chaos: .5, energy: .3, valence: -.4 },
    disgusted: { valence: -.5, chaos: .3 },
    surprised: { energy: .6, vivid: .6 },
    neutral:   { chaos: -.3 },
  };
  const EXPRESSION_NAMES = { happy: "開心", sad: "難過", angry: "生氣", fearful: "緊張", disgusted: "不耐", surprised: "驚訝", neutral: "平靜" };

  /* 粒子種類 */
  const TYPE_NAMES = {
    smoke: "柔霧雲團", dust: "發光微塵", cross: "星芒火花", ripple: "光環漣漪",
    droplet: "水珠凝結", frost: "冰晶霜花", stardust: "星塵閃爍", bokeh: "螢光散景",
    ember: "餘燼火花", shard: "碎光稜片", petal: "花瓣飄落", bolt: "電光細絲", pixel: "像素顆粒",
  };

  /* 8 種心情原型：c 為中心點；其餘為粒子參數範圍 */
  const ARCHETYPES = [
    { id: "fog", name: "深夜霧氣型", desc: "安靜、慢慢的，像凌晨的街燈。煙會輕輕散開，凝成細小的霧珠，在玻璃上停得特別久。",
      c: { energy: -.8, valence: 0, warmth: -.4, chaos: -.5, vivid: -.6 },
      hue: [195, 235], sat: [15, 40], light: [75, 90], types: { smoke: 5, dust: 3, droplet: 2, bokeh: 1 },
      motion: "rise", speed: [15, 30], density: [35, 55], radius: [60, 110], life: [8, 14], size: [.8, 1.3], twinkle: [1, 2] },
    { id: "hearth", name: "暖爐微光型", desc: "心裡有一點溫度。粒子像暖黃的散景光點，柔柔地呼吸、閃爍。",
      c: { energy: -.3, valence: .6, warmth: .9, chaos: -.3, vivid: .1 },
      hue: [25, 50], sat: [55, 85], light: [65, 80], types: { smoke: 3, bokeh: 4, ember: 2, dust: 2 },
      motion: "pulse", speed: [25, 45], density: [45, 65], radius: [40, 80], life: [7, 12], size: [1, 1.6], twinkle: [1.5, 3] },
    { id: "soda", name: "汽水氣泡型", desc: "今天的你很有活力！粒子會像氣泡和星塵一樣跳躍、閃閃發亮。",
      c: { energy: .8, valence: .8, warmth: .3, chaos: .1, vivid: .6 },
      hue: [150, 200], sat: [65, 95], light: [62, 78], types: { smoke: 2, stardust: 4, ripple: 2, bokeh: 2, dust: 1 },
      motion: "radial", speed: [55, 80], density: [60, 85], radius: [50, 100], life: [5, 9], size: [1, 1.5], twinkle: [4, 7] },
    { id: "storm", name: "雷雨電光型", desc: "心裡有點悶、有點躁。把它吐出來吧——煙霧會化成電光細絲和碎片，一口氣炸開。",
      c: { energy: .8, valence: -.6, warmth: -.2, chaos: .8, vivid: .3 },
      hue: [255, 290], sat: [55, 90], light: [62, 78], types: { smoke: 2, bolt: 4, shard: 3, cross: 2 },
      motion: "pulse", speed: [65, 95], density: [65, 90], radius: [70, 130], life: [5, 9], size: [1.1, 1.7], twinkle: [5, 8] },
    { id: "rain", name: "雨窗水珠型", desc: "有點累、有點低落也沒關係。煙會在玻璃上凝成水珠，慢慢滑落，留下一道道痕跡。",
      c: { energy: -.6, valence: -.7, warmth: -.3, chaos: -.2, vivid: -.3 },
      hue: [205, 230], sat: [30, 60], light: [70, 85], types: { smoke: 3, droplet: 5, dust: 1 },
      motion: "rise", speed: [15, 30], density: [40, 60], radius: [50, 100], life: [9, 15], size: [1, 1.6], twinkle: [1, 2] },
    { id: "neon", name: "霓虹迷幻型", desc: "腦袋裡轉個不停、想法很多。粒子會變成霓虹色的像素和漩渦，有點不按牌理出牌。",
      c: { energy: .4, valence: .1, warmth: 0, chaos: .8, vivid: .9 },
      hue: [290, 340], sat: [75, 100], light: [62, 75], types: { smoke: 2, pixel: 4, cross: 2, ripple: 2, stardust: 1 },
      motion: "swirl", speed: [50, 75], density: [55, 80], radius: [60, 120], life: [6, 10], size: [1, 1.5], twinkle: [4, 8] },
    { id: "frost", name: "冰晶結霜型", desc: "頭腦清楚、心很靜。煙一碰到玻璃就結成六角霜花，一片一片長出來。",
      c: { energy: 0, valence: .1, warmth: -.8, chaos: -.7, vivid: 0 },
      hue: [180, 210], sat: [40, 75], light: [75, 90], types: { smoke: 3, frost: 5, dust: 2 },
      motion: "radial", speed: [20, 40], density: [40, 60], radius: [50, 100], life: [9, 15], size: [1.1, 1.7], twinkle: [1, 2] },
    { id: "blossom", name: "落櫻花瓣型", desc: "有一點浪漫、有一點期待。粒子會化成花瓣和光暈，在玻璃上輕輕飄落。",
      c: { energy: .2, valence: .7, warmth: .6, chaos: -.1, vivid: .7 },
      hue: [330, 370], sat: [55, 85], light: [72, 85], types: { smoke: 3, petal: 5, bokeh: 2, stardust: 1 },
      motion: "swirl", speed: [30, 50], density: [45, 70], radius: [60, 110], life: [8, 13], size: [1.1, 1.7], twinkle: [2, 4] },
  ];

  const ADJ = ["靜謐", "幽光", "迷幻", "晨霧", "夜色", "琉璃", "微醺", "極光", "月白", "熾熱", "深海", "薄荷", "蜜糖", "銀河", "雨後", "黃昏", "初雪", "流螢"];

  const rand = (a, b) => a + Math.random() * (b - a);
  const lerp = (a, b, t) => a + (b - a) * t;
  const clamp = (v, a = -1, b = 1) => Math.max(a, Math.min(b, v));
  const pickWeighted = (obj) => {
    const entries = Object.entries(obj).filter(([, w]) => w > 0);
    let r = Math.random() * entries.reduce((s, [, w]) => s + w, 0);
    for (const [k, w] of entries) { if ((r -= w) <= 0) return k; }
    return entries[entries.length - 1][0];
  };

  /* 測驗答案（每題選項索引）＋表情 → 心情向量 */
  function vectorFrom(answers, expressions) {
    const v = Object.fromEntries(AXES.map((a) => [a, 0]));
    answers.forEach((optIndex, qi) => {
      const opt = QUESTIONS[qi] && QUESTIONS[qi].options[optIndex];
      if (!opt) return;
      for (const a of AXES) v[a] += (opt.v[a] || 0);
    });
    const n = Math.max(1, answers.length);
    for (const a of AXES) v[a] = v[a] / n * 1.8;   /* 平均後放大到約 -1~1 */
    if (expressions) {
      for (const [ex, p] of Object.entries(expressions)) {
        const eff = EXPRESSION_EFFECT[ex];
        if (!eff || !(p > 0)) continue;
        for (const a of AXES) v[a] += (eff[a] || 0) * p * 0.35;
      }
    }
    for (const a of AXES) v[a] = Math.round(clamp(v[a]) * 100) / 100;
    return v;
  }

  function topExpression(expressions) {
    if (!expressions) return null;
    const [k, p] = Object.entries(expressions).sort((a, b) => b[1] - a[1])[0] || [];
    return k ? { key: k, name: EXPRESSION_NAMES[k] || k, p } : null;
  }

  /* 心情向量 → 粒子配方（混合最接近的兩種原型） */
  function generate(vector) {
    const scored = ARCHETYPES.map((a) => {
      const d2 = AXES.reduce((s, k) => s + (vector[k] - a.c[k]) ** 2, 0);
      return { a, w: Math.exp(-d2 / 0.9) };
    }).sort((x, y) => y.w - x.w);
    const [p, s] = scored;
    const t = s.w / (p.w + s.w);           /* 第二原型的比重（0 ~ 0.5） */
    const A = p.a, B = s.a;
    const mixRange = (k) => [lerp(A[k][0], B[k][0], t), lerp(A[k][1], B[k][1], t)];
    const types = {};
    for (const [k, w] of Object.entries(A.types)) types[k] = (types[k] || 0) + w * (1 - t);
    for (const [k, w] of Object.entries(B.types)) types[k] = (types[k] || 0) + w * t;
    return {
      mood: { id: A.id, name: A.name, desc: A.desc, mix: B.name, mixRatio: Math.round(t * 100) },
      vector,
      hueA: A.hue, hueB: B.hue, mixT: t,
      sat: mixRange("sat"), light: mixRange("light"), types,
      motion: t > 0.42 && Math.random() < 0.5 ? B.motion : A.motion,
      speed: mixRange("speed"), density: mixRange("density"), radius: mixRange("radius"),
      life: mixRange("life"), size: mixRange("size"), twinkle: mixRange("twinkle"),
      created: Date.now(),
    };
  }

  /* 從配方隨機生成一個變體：每次噴煙都呼叫一次 */
  let counter = 0;
  function variant(base) {
    counter += 1;
    const hueRange = Math.random() < base.mixT ? base.hueB : base.hueA;
    const h0 = rand(hueRange[0], hueRange[1]);
    const spread = rand(8, 45);
    const hues = [h0, h0 + spread * (Math.random() < .5 ? 1 : -1), h0 + rand(-spread, spread) * 1.6].map((h) => ((h % 360) + 360) % 360);
    /* 主要粒子 1 種 + 搭配 1~2 種，柔霧雲團固定保留一點當煙的底 */
    const main = pickWeighted(Object.fromEntries(Object.entries(base.types).filter(([k]) => k !== "smoke")));
    const picks = { smoke: (base.types.smoke || 2) * rand(.6, 1.3), [main]: rand(4, 7) };
    const extra = Math.random() < .75 ? pickWeighted(base.types) : null;
    if (extra && extra !== "smoke" && extra !== main) picks[extra] = rand(1, 3);
    return {
      n: counter,
      name: `${ADJ[Math.floor(Math.random() * ADJ.length)]}・${TYPE_NAMES[main]}`,
      main, hues,
      sat: rand(base.sat[0], base.sat[1]), light: rand(base.light[0], base.light[1]),
      types: picks,
      life: [base.life[0] * rand(.85, 1.1), base.life[1] * rand(.9, 1.2)],
      size: rand(base.size[0], base.size[1]),
      twinkle: rand(base.twinkle[0], base.twinkle[1]),
      spin: rand(-1.5, 1.5),
    };
  }

  /* 沒做測驗時的預設配方（隨機心情） */
  function randomBase() {
    const v = Object.fromEntries(AXES.map((a) => [a, Math.round(rand(-.8, .8) * 100) / 100]));
    const b = generate(v);
    b.random = true;
    return b;
  }

  const KEY = "smokyGlassMood";
  function save(base) { try { sessionStorage.setItem(KEY, JSON.stringify(base)); } catch {} }
  function load() { try { return JSON.parse(sessionStorage.getItem(KEY)); } catch { return null; } }

  const color = (v, i = 0, a = 1) => `hsla(${v.hues[i % v.hues.length].toFixed(0)}, ${v.sat.toFixed(0)}%, ${v.light.toFixed(0)}%, ${a})`;

  window.SGMood = { AXES, AXIS_NAMES, QUESTIONS, TYPE_NAMES, vectorFrom, topExpression, generate, variant, randomBase, save, load, color };
})();
