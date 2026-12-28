/**
 * Who Pays? (@WhoPaysYT) — Stickman Rig v3 ("Big-Head Editorial" edition)
 *
 * Drop-in successor to stickman-rig.js (v2). Same global (window.StickmanRig), same
 * createCharacter(svgParent, presetOrOpts, id) signature and same v2 methods
 * (place, setFacing, setFace, glance, addBlinks, addBreathing, showFX, attachProp,
 * sit, stand, walkTo, poseArm, talk) — plus an expression system, a pose library,
 * layered secondary motion and IK hand placement.
 *
 * Design notes
 *  - Proportions: head r=50 (~1/3 of the ~290u height), tapered 2-segment limbs with
 *    seamless rounded joints (ink silhouette layer under a colour layer), mitt hands.
 *  - Every animated property lives on its own nested <g> "channel" so layers never
 *    fight: pose (arms/legs/head tilt/lean) vs beat (talk gestures, walk swing) vs
 *    motion (talk head wobble, breathing) vs bob (walk bounce, squash, hops).
 *  - 100% deterministic: no Math.random, no Date. Variation comes from an integer hash
 *    seeded by the character id, so HyperFrames can seek to any frame.
 *  - All methods take (tl, ..., at) and write absolute-time tweens into tl. To build a
 *    reusable clip, pass a fresh gsap.timeline() and parent.add(clip, t).
 *  - Methods that depend on "current state" (prop upright counter-rotation, talk mouth
 *    shapes following the current face) assume calls are made in chronological order
 *    per character, which is how compositions are normally written.
 */
(function (global) {
  "use strict";
  const SVG_NS = "http://www.w3.org/2000/svg";
  const INK = "#1A1D23";
  const SKIN = "#FFFDF8";
  const O = 4.5;            // visible outline thickness on limbs (ink stroke = 2*O)
  const LINE = 5;           // outline on head / torso / hair (thumbnail-style thick ink)
  let charSeq = 0;

  // ---------------------------------------------------------------- utilities
  function el(tag, attrs, parent) {
    const node = document.createElementNS(SVG_NS, tag);
    if (attrs) for (const k in attrs) node.setAttribute(k, String(attrs[k]));
    if (parent) parent.appendChild(node);
    return node;
  }
  function hashStr(s) {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  function hash01(n) {
    let x = (n | 0) ^ 0x9e3779b9;
    x = Math.imul(x ^ (x >>> 16), 0x85ebca6b);
    x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
    x ^= x >>> 16;
    return (x >>> 0) / 4294967296;
  }
  function shade(hex, amt) {
    const n = parseInt(hex.slice(1), 16);
    const f = (c) => Math.max(0, Math.min(255, Math.round(c * (1 - amt))));
    const r = f((n >> 16) & 255), g = f((n >> 8) & 255), b = f(n & 255);
    return "#" + ((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1);
  }
  const DEG = Math.PI / 180;
  function normDeg(a) { while (a > 180) a -= 360; while (a < -180) a += 360; return a; }
  // Tapered capsule from (0,0) radius a to (0,L) radius b.
  function capsule(L, a, b) {
    return `M${-a},0 L${-b},${L} A${b},${b} 0 0 0 ${b},${L} L${a},0 A${a},${a} 0 0 0 ${-a},0 Z`;
  }

  // ---------------------------------------------------------------- cast presets
  const CAST_PRESETS = {
    tom: {
      shirt: "#E86F51", shirtShade: "#D1593D", pants: "#334E68", shoes: "#F8FAFC", shoeSole: "#CBD5E1",
      hair: "#7A4A2A", hairHighlight: "#9A6440", hairStyle: "sidePart", outfit: "hoodie",
      strap: "#3B2A22", pack: "#4E5D70", scale: 1.0,
    },
    sophie: {
      shirt: "#2A6F77", shirtShade: "#1F565D", lapel: "#1F565D", innerShirt: "#FFFFFF", pants: "#232931",
      shoes: "#1F242D", shoeSole: "#4A5568", hair: "#2A1F1B", hairHighlight: "#4A3832", hairStyle: "ponytail",
      outfit: "blazer", scale: 0.96,
    },
    exec: {
      shirt: "#223A5E", shirtShade: "#182A46", lapel: "#2E4C76", innerShirt: "#FFFDF8", tie: "#F4B840",
      pants: "#1B283C", shoes: "#1A1D23", shoeSole: "#475569", hair: "#C9CED6", hairHighlight: "#E3E7EC",
      hairStyle: "partedGrey", outfit: "suit", scale: 1.04,
    },
    staff: {
      shirt: "#1D4E3E", shirtShade: "#143A2E", innerShirt: "#F7F3EA", pants: "#1F242D", shoes: "#1A1D23",
      shoeSole: "#4A5568", hair: "#24272E", hairHighlight: "#3E434F", hairStyle: "neat", outfit: "polo", scale: 1.0,
    },
    stranger1: {
      shirt: "#E9A825", shirtShade: "#CC8E16", pants: "#3D4852", shoes: "#FFFFFF", shoeSole: "#CBD5E1",
      hair: "#3B2820", hairHighlight: "#5C4034", hairStyle: "short", outfit: "tee", sleeves: "short", scale: 0.98,
    },
    stranger2: {
      shirt: "#7C5CBF", shirtShade: "#6346A1", pants: "#2D3748", shoes: "#F5F7FA", shoeSole: "#CBD5E1",
      hair: "#1F1D20", hairHighlight: "#3F3B42", hairStyle: "bun", outfit: "tee", scale: 0.94,
    },
    stranger3: {
      shirt: "#3A86A8", shirtShade: "#2A6B88", pants: "#2B3A42", shoes: "#F5F7FA", shoeSole: "#CBD5E1",
      hair: "#6B4423", hairHighlight: "#8C5B33", hairStyle: "curly", outfit: "tee", sleeves: "short", scale: 1.01,
    },
    // ep 2: Tom's 9-year-old nephew (kid proportions: small body, bigger head)
    leo: {
      shirt: "#3A86A8", shirtShade: "#2A6B88", pants: "#4A5568", shoes: "#FFD154", shoeSole: "#1A1D23",
      hair: "#5A3A22", hairHighlight: "#7A5236", hairStyle: "curly", outfit: "tee", sleeves: "short",
      scale: 0.7, headScale: 1.2,
    },
    // ep 2: the "whale" big spender (gold everything + crown)
    whale: {
      shirt: "#F4B840", shirtShade: "#D99A1E", pants: "#2E2A24", shoes: "#FFFFFF", shoeSole: "#F4B840",
      hair: "#1F1D20", hairHighlight: "#3F3B42", hairStyle: "short", outfit: "tee", scale: 1.06, crown: true,
    },
  };
  // v2 accessory names -> v3 outfits
  const ACCESSORY_TO_OUTFIT = { backpack: "hoodie", blazer: "blazer", suit: "suit", nametag: "polo", collar: "tee" };

  // ---------------------------------------------------------------- expressions
  // Mouth shapes: [Lx,Ly, u1x,u1y, u2x,u2y, Rx,Ry, l2x,l2y, l1x,l1y] around the mouth centre.
  // Path = M L C u1 u2 R C l2 l1 L Z  (identical command structure => GSAP can morph any->any)
  function MS(L, u1, u2, R, l1, l2) {
    l1 = l1 || u1; l2 = l2 || u2;
    return [L[0], L[1], u1[0], u1[1], u2[0], u2[1], R[0], R[1], l2[0], l2[1], l1[0], l1[1]];
  }
  const MOUTHS = {
    neutral: MS([-9, 0], [-3, 2], [3, 2], [9, 0]),
    smile: MS([-12, -3], [-5, 5], [5, 5], [12, -3]),
    grin: MS([-15, -4], [-6, 1], [6, 1], [15, -4], [-11, 17], [11, 17]),
    laugh: MS([-17, -6], [-8, -3], [8, -3], [17, -6], [-13, 24], [13, 24]),
    smirk: MS([-11, 3], [-3, 6], [7, 5], [14, -7]),
    O: MS([-10, 2], [-10, -13], [10, -13], [10, 2], [-10, 19], [10, 19]),
    frown: MS([-11, 6], [-5, -4], [5, -4], [11, 6]),
    tired: MS([-10, 3], [-4, 1], [3, 4], [10, 2]),
    skew: MS([-10, 3], [-3, 2], [4, -1], [11, -3]),
    angry: MS([-13, 5], [-6, -3], [6, -3], [13, 5], [-6, 5], [6, 5]),
    pursed: MS([0, 1], [3, -2], [8, 2], [12, -1]),
    wavy: MS([-11, 3], [-5, -3], [4, 6], [11, 0]),
    // talk visemes
    tA: MS([-11, -1], [-5, -3], [5, -3], [11, -1], [-8, 14], [8, 14]),
    tO: MS([-7, 2], [-7, -7], [7, -7], [7, 2], [-7, 12], [7, 12]),
    tE: MS([-13, 0], [-6, -2], [6, -2], [13, 0], [-8, 8], [8, 8]),
    tS: MS([-14, -4], [-6, 0], [6, 0], [14, -4], [-9, 12], [9, 12]),
    tF: MS([-12, 4], [-6, -3], [6, -3], [12, 4], [-6, 9], [6, 9]),
    tSmirk: MS([-11, 3], [-3, 4], [7, 2], [14, -6], [-2, 12], [8, 8]),
  };
  function mouthD(k) {
    const m = MOUTHS[k] || MOUTHS.neutral;
    const f = (v) => (Math.round(v * 100) / 100);
    return `M${f(m[0])},${f(m[1])} C${f(m[2])},${f(m[3])} ${f(m[4])},${f(m[5])} ${f(m[6])},${f(m[7])} C${f(m[8])},${f(m[9])} ${f(m[10])},${f(m[11])} ${f(m[0])},${f(m[1])} Z`;
  }
  function browD(c) { return `M-12,0 Q0,${-2 * c} 12,0`; }

  // brow: y offset (neg = raised), r = rotation (+ = inner end down / angry, - = inner up / worried), c = arch
  // lid: u = upper lid closure 0..1, l = lower lid raise 0..1, t = tilt (+ = inner corner down)
  // [0] = far-side (back) brow/eye, [1] = near/facing-side brow/eye
  const B = (y, r, c) => ({ y, r, c });
  const LID = (u, l, t) => ({ u: u || 0, l: l || 0, t: t || 0 });
  const EXPRESSIONS = {
    neutral:   { brow: [B(0, 0, 3), B(0, 0, 3)], lid: [LID(0.2), LID(0.2)], eye: 1, pupil: { s: 1, x: 1, y: 0 }, mouth: "neutral", talk: ["tA", "tE", "tO"] },
    happy:     { brow: [B(-4, -5, 5), B(-4, -5, 5)], lid: [LID(0.04, 0.32), LID(0.04, 0.32)], eye: 1, pupil: { s: 1, x: 1, y: 0 }, mouth: "grin", blush: 0.55, talk: ["tS", "tA", "tS"] },
    laugh:     { brow: [B(-6, -8, 6), B(-6, -8, 6)], lid: [LID(0), LID(0)], arcs: true, eye: 1, pupil: { s: 1, x: 0, y: 0 }, mouth: "laugh", blush: 0.6, talk: ["laugh", "tS"] },
    smug:      { brow: [B(3, 8, 1), B(-8, -8, 7)], lid: [LID(0.5, 0.1), LID(0.46, 0.1)], eye: 1, pupil: { s: 1, x: 4, y: 1 }, mouth: "smirk", talk: ["tSmirk", "tE"] },
    shocked:   { brow: [B(-11, -8, 8), B(-11, -8, 8)], lid: [LID(0), LID(0)], eye: 1.3, pupil: { s: 0.62, x: 0, y: 0 }, mouth: "O", talk: ["O", "tO", "tA"] },
    sad:       { brow: [B(-1, -18, 2), B(-1, -18, 2)], lid: [LID(0.3, 0, -12), LID(0.3, 0, -12)], eye: 1, pupil: { s: 1, x: 0, y: 3 }, mouth: "frown", talk: ["tF", "tO"] },
    tired:     { brow: [B(3, -6, 0), B(3, -6, 0)], lid: [LID(0.58, 0.12), LID(0.58, 0.12)], eye: 1, pupil: { s: 1, x: 0, y: 2 }, mouth: "tired", talk: ["tE", "tF"] },
    skeptical: { brow: [B(4, 12, 0), B(-9, -4, 6)], lid: [LID(0.44, 0.08), LID(0.08)], eye: 1, pupil: { s: 1, x: 3, y: 0 }, mouth: "skew", talk: ["tE", "tA"] },
    angry:     { brow: [B(4, 24, -1), B(4, 24, -1)], lid: [LID(0.32, 0, 16), LID(0.32, 0, 16)], eye: 1, pupil: { s: 0.9, x: 1, y: 0 }, mouth: "angry", talk: ["tF", "tA"] },
    thinking:  { brow: [B(2, 8, 2), B(-8, -6, 6)], lid: [LID(0.22), LID(0.18)], eye: 1, pupil: { s: 1, x: 4, y: -5 }, mouth: "pursed", talk: ["tO", "tE"] },
    worried:   { brow: [B(-4, -16, 3), B(-4, -16, 3)], lid: [LID(0.06), LID(0.06)], eye: 1.08, pupil: { s: 0.82, x: 0, y: 0 }, mouth: "wavy", talk: ["tO", "tF"] },
    confused:  { brow: [B(-8, -6, 6), B(4, 12, 1)], lid: [LID(0.04), LID(0.32)], eye: 1, pupil: { s: 1, x: -2, y: -2 }, mouth: "wavy", talk: ["tO", "tE"] },
  };
  const EXPRESSION_ALIASES = { flat: "neutral", frown: "sad", smirk: "smug", surprised: "shocked", mad: "angry", think: "thinking", sceptical: "skeptical" };
  function resolveFace(name) { const n = EXPRESSION_ALIASES[name] || name; return EXPRESSIONS[n] ? n : "neutral"; }

  // ---------------------------------------------------------------- poses
  // f / b = front (facing-side) arm / back arm: {s: shoulder, e: elbow, h: hand rot, hand: variant}
  //   or {ik: [x, y], bend: "out" | "in" | "down" | "up"} to place the hand at a body-space point.
  // Rotation sign: negative shoulder rotation swings the arm forward (towards facing direction).
  const POSES = {
    rest:        { f: { s: -8, e: 6 }, b: { s: 8, e: -6 }, head: 0, lean: 0 },
    point:       { f: { s: -86, e: -4, hand: "point" }, b: { s: 6, e: -8 }, head: 2, lean: 3 },
    pointUp:     { f: { s: -160, e: -8, hand: "point" }, b: { s: 8, e: -6 }, head: -7, lean: -2 },
    shrug:       { f: { s: -26, e: -96, h: -14, hand: "open" }, b: { s: 26, e: 96, h: 14, hand: "open" }, head: 10, lean: 0 },
    palmsUp:     { f: { s: -40, e: -48, h: -10, hand: "open" }, b: { s: 40, e: 48, h: 10, hand: "open" }, head: -3, lean: -1 },
    present:     { f: { s: -64, e: -26, h: -10, hand: "open" }, b: { s: 8, e: -6 }, head: 5, lean: 2 },
    explain:     { f: { s: -22, e: -104, h: -8, hand: "open" }, b: { s: 10, e: -10 }, head: -4, lean: 1 },
    facepalm:    { f: { ik: [-4, -234], bend: "down", h: 10, hand: "open" }, b: { s: 12, e: -10 }, head: 12, lean: 5 },
    handOnChin:  { f: { ik: [10, -190], bend: "down", h: 0, hand: "mitt" }, b: { s: 4, e: -8 }, head: -7, lean: -2 },
    armsCrossed: { f: { ik: [-18, -140], bend: "out", hand: "mitt" }, b: { ik: [16, -140], bend: "out", hand: "mitt" }, head: -5, lean: -3, overlay: "crossed" },
    handsOnHips: { f: { ik: [33, -112], bend: "out", hand: "mitt" }, b: { ik: [-33, -112], bend: "out", hand: "mitt" }, head: 0, lean: -1 },
    cheer:       { f: { s: -140, e: -22, hand: "open" }, b: { s: 140, e: 22, hand: "open" }, head: -6, lean: -2 },
    handsUp:     { f: { s: -124, e: -46, h: -12, hand: "open" }, b: { s: 118, e: 40, h: 12, hand: "open" }, head: -7, lean: -6 },
    hold:        { f: { s: -28, e: -58, hand: "mitt" }, b: { s: 8, e: -6 }, head: 0, lean: 0 },
    holdUp:      { f: { s: -146, e: 16, hand: "mitt" }, b: { s: 8, e: -6 }, head: -5, lean: -2 },
    headScratch: { f: { ik: [36, -276], bend: "out", h: -20, hand: "mitt" }, b: { s: 8, e: -6 }, head: -9, lean: 0 },
    wave:        { f: { s: -142, e: -30, h: -6, hand: "open" }, b: { s: 8, e: -6 }, head: 4, lean: 0 },
    lap:         { f: { s: -40, e: -30 }, b: { s: -26, e: -40 }, head: 0, lean: 0 },
  };
  const POSE_ALIASES = { idle: "rest", neutral: "rest", think: "handOnChin", chin: "handOnChin", crossed: "armsCrossed", hips: "handsOnHips", armsUp: "cheer", holdProp: "hold", showProp: "holdUp", palms: "palmsUp", scratch: "headScratch" };

  // ---------------------------------------------------------------- body geometry
  const G = {
    hipY: -100, hipX: 12,
    thigh: { L: 50, a: 11, b: 9.5 }, shin: { L: 46, a: 9.5, b: 8 },
    shoulderY: -174, shoulderX: 21,
    upperArm: { L: 42, a: 8.5, b: 7.5 }, foreArm: { L: 38, a: 7.5, b: 6.5 }, handReach: 6,
    neckY: -186, headY: -238, headR: 50,
    upperPivotY: -104,
  };

  function solveIK(S, T, L1, L2, bend, sideSign) {
    const dx = T[0] - S[0], dy = T[1] - S[1];
    let d = Math.hypot(dx, dy);
    d = Math.max(Math.abs(L1 - L2) + 1, Math.min(L1 + L2 - 0.5, d));
    const base = Math.atan2(-dx, dy) / DEG;
    const a = Math.acos(Math.max(-1, Math.min(1, (L1 * L1 + d * d - L2 * L2) / (2 * L1 * d)))) / DEG;
    const sols = [1, -1].map((sg) => {
      const t1 = base + sg * a;
      const E = [S[0] - L1 * Math.sin(t1 * DEG), S[1] + L1 * Math.cos(t1 * DEG)];
      const tf = Math.atan2(-(T[0] - E[0]), T[1] - E[1]) / DEG;
      return { s: normDeg(t1), e: normDeg(tf - t1), E };
    });
    const score = (sol) => {
      if (bend === "down") return sol.E[1];
      if (bend === "up") return -sol.E[1];
      if (bend === "in") return -sol.E[0] * sideSign;
      return sol.E[0] * sideSign; // "out"
    };
    return score(sols[0]) >= score(sols[1]) ? sols[0] : sols[1];
  }

  // ---------------------------------------------------------------- props
  function buildProp(propName, parent) {
    const g = el("g", { class: `prop-${propName}` }, parent);
    const S = { stroke: INK, "stroke-linejoin": "round" };
    const A = (o) => Object.assign({}, S, o);
    if (propName === "sandwich") {
      el("path", A({ d: "M-26,-11 L28,-6 L11,22 Z", fill: "#E2B679", "stroke-width": 4 }), g);
      el("path", { d: "M-21,-7 L23,-3 L10,16 Z", fill: "#F7DFB2" }, g);
      el("path", A({ d: "M-21,-4 L23,-1 L17,8 L-16,5 Z", fill: "#E58B8B", "stroke-width": 2.6 }), g);
      el("path", { d: "M-17,4 Q-6,12 4,7 Q12,12 16,6", fill: "none", stroke: "#58A55C", "stroke-width": 4, "stroke-linecap": "round" }, g);
      el("rect", A({ x: 8, y: -30, width: 44, height: 25, rx: 6, fill: "#FFD154", "stroke-width": 3.5 }), g);
      const t = el("text", { x: 30, y: -12, "text-anchor": "middle", "font-family": "Archivo Black, Outfit, sans-serif", "font-size": 15, fill: INK }, g);
      t.textContent = "$14";
    } else if (propName === "water") {
      el("rect", A({ x: -12, y: -46, width: 24, height: 50, rx: 8, fill: "#CDEBFA", "stroke-width": 4 }), g);
      el("rect", { x: -8, y: -40, width: 5, height: 36, rx: 2, fill: "#FFFFFF", opacity: 0.75 }, g);
      el("rect", A({ x: -7, y: -55, width: 14, height: 10, rx: 2.5, fill: "#2A6F77", "stroke-width": 3.5 }), g);
      el("rect", A({ x: -12, y: -26, width: 24, height: 15, fill: "#FFFFFF", "stroke-width": 3 }), g);
    } else if (propName === "amex_card" || propName === "card") {
      el("rect", A({ x: -8, y: -28, width: 50, height: 32, rx: 6, fill: "#B8BEC8", "stroke-width": 4 }), g);
      el("polygon", { points: "12,-26 24,-26 10,2 -2,2", fill: "#FFFFFF", opacity: 0.55 }, g);
      el("rect", A({ x: 0, y: -19, width: 12, height: 10, rx: 2, fill: "#FFD154", "stroke-width": 2.4 }), g);
      el("line", { x1: 18, y1: -7, x2: 35, y2: -7, stroke: INK, "stroke-width": 3, opacity: 0.5, "stroke-linecap": "round" }, g);
    } else if (propName === "champagne") {
      el("line", { x1: 0, y1: -10, x2: 0, y2: 12, stroke: INK, "stroke-width": 9, "stroke-linecap": "round" }, g);
      el("line", { x1: 0, y1: -10, x2: 0, y2: 12, stroke: "#E8F4F8", "stroke-width": 3.5, "stroke-linecap": "round" }, g);
      el("path", A({ d: "M-14,-58 L14,-58 L10,-18 C8,-11 4,-8 0,-8 C-4,-8 -8,-11 -10,-18 Z", fill: "#F0F9FC", "stroke-width": 4 }), g);
      el("path", { d: "M-12,-44 L12,-44 L9,-19 C7,-13 4,-11 0,-11 C-4,-11 -7,-13 -9,-19 Z", fill: "#F4C443" }, g);
      el("circle", { cx: -3, cy: -30, r: 2.2, fill: "#FFFFFF" }, g);
      el("circle", { cx: 4, cy: -22, r: 1.8, fill: "#FFFFFF" }, g);
    } else if (propName === "espresso" || propName === "coffee") {
      el("ellipse", A({ cx: 0, cy: -2, rx: 22, ry: 5.5, fill: "#FFFFFF", "stroke-width": 3.5 }), g);
      el("path", A({ d: "M-14,-24 L14,-24 L10,-5 L-10,-5 Z", fill: "#FFFFFF", "stroke-width": 3.8 }), g);
      el("ellipse", A({ cx: 0, cy: -24, rx: 14, ry: 3.5, fill: "#5C3A21", "stroke-width": 2.6 }), g);
      el("path", { d: "M13,-20 C22,-20 22,-8 11,-8", fill: "none", stroke: INK, "stroke-width": 3.4 }, g);
      el("path", { d: "M-5,-31 Q-8,-39 -2,-46", fill: "none", stroke: "#94A3B8", "stroke-width": 2.8, "stroke-linecap": "round" }, g);
      el("path", { d: "M4,-31 Q1,-39 7,-46", fill: "none", stroke: "#94A3B8", "stroke-width": 2.8, "stroke-linecap": "round" }, g);
    } else if (propName === "phone") {
      el("rect", A({ x: -13, y: -40, width: 26, height: 44, rx: 6, fill: "#1F2937", "stroke-width": 3.6 }), g);
      el("rect", { x: -9, y: -34, width: 18, height: 30, rx: 2, fill: "#F9FAFB" }, g);
      el("rect", { x: -6, y: -24, width: 12, height: 7, rx: 1.5, fill: "#DC4A38" }, g);
    } else if (propName === "charger") {
      el("rect", A({ x: -10, y: -16, width: 20, height: 19, rx: 4, fill: "#FFFFFF", "stroke-width": 3.4 }), g);
      el("line", { x1: -4, y1: -16, x2: -4, y2: -26, stroke: INK, "stroke-width": 3.4 }, g);
      el("line", { x1: 4, y1: -16, x2: 4, y2: -26, stroke: INK, "stroke-width": 3.4 }, g);
      el("path", { d: "M0,3 Q-15,20 6,32", fill: "none", stroke: INK, "stroke-width": 3.4, "stroke-linecap": "round" }, g);
    } else if (propName === "muffin_plate") {
      el("ellipse", A({ cx: 0, cy: -4, rx: 36, ry: 9, fill: "#FFFFFF", "stroke-width": 4 }), g);
      for (const [mx, my] of [[-14, -15], [14, -15], [0, -30]]) {
        el("path", A({ d: `M${mx - 11},${my + 8} L${mx + 11},${my + 8} L${mx + 8},${my + 19} L${mx - 8},${my + 19} Z`, fill: "#D4A373", "stroke-width": 2.8 }), g);
        el("path", A({ d: `M${mx - 14},${my + 8} Q${mx},${my - 9} ${mx + 14},${my + 8} Z`, fill: "#B87A45", "stroke-width": 3 }), g);
      }
    } else if (propName === "clipboard") {
      el("rect", A({ x: -18, y: -48, width: 38, height: 50, rx: 5, fill: "#B87A45", "stroke-width": 3.6 }), g);
      el("rect", A({ x: -13, y: -41, width: 28, height: 38, rx: 2, fill: "#FFFFFF", "stroke-width": 2.6 }), g);
      el("rect", A({ x: -8, y: -51, width: 18, height: 9, rx: 3, fill: "#94A3B8", "stroke-width": 2.8 }), g);
      el("line", { x1: -8, y1: -30, x2: 10, y2: -30, stroke: "#168A5B", "stroke-width": 3 }, g);
      el("line", { x1: -8, y1: -21, x2: 8, y2: -21, stroke: INK, "stroke-width": 2.6 }, g);
      el("line", { x1: -8, y1: -13, x2: 6, y2: -13, stroke: INK, "stroke-width": 2.6 }, g);
    } else if (propName === "cash") {
      el("rect", A({ x: -30, y: -22, width: 60, height: 32, rx: 4, fill: "#9BD3A8", "stroke-width": 4, transform: "rotate(-8)" }), g);
      el("circle", A({ cx: 0, cy: -6, r: 9, fill: "#168A5B", "stroke-width": 2.6, transform: "rotate(-8)" }), g);
      const t = el("text", { x: 0, y: -1, "text-anchor": "middle", "font-family": "Archivo Black, sans-serif", "font-size": 13, fill: "#FFFFFF", transform: "rotate(-8)" }, g);
      t.textContent = "$";
    } else if (propName === "controller") {
      el("path", A({ d: "M-30,-30 Q-30,-40 -20,-40 L20,-40 Q30,-40 30,-30 L34,-6 Q36,6 24,6 Q16,6 12,-4 L-12,-4 Q-16,6 -24,6 Q-36,6 -34,-6 Z", fill: "#2D3748", "stroke-width": 4 }), g);
      el("path", { d: "M-20,-24 L-12,-24 M-16,-28 L-16,-20", stroke: "#F5EFE4", "stroke-width": 3, "stroke-linecap": "round" }, g);
      el("circle", { cx: 14, cy: -26, r: 3.2, fill: "#DC4A38" }, g);
      el("circle", { cx: 21, cy: -20, r: 3.2, fill: "#FFD154" }, g);
    } else if (propName === "coin") {
      el("circle", A({ cx: 0, cy: -18, r: 17, fill: "#FFD154", "stroke-width": 4 }), g);
      el("circle", { cx: 0, cy: -18, r: 10.5, fill: "none", stroke: "#D99A1E", "stroke-width": 2.6 }, g);
      const t = el("text", { x: 0, y: -12.5, "text-anchor": "middle", "font-family": "Archivo Black, sans-serif", "font-size": 15, fill: INK }, g);
      t.textContent = "V";
    } else if (propName === "receipt") {
      el("path", A({ d: "M-16,-56 L16,-56 L16,0 L11,-4 L6,0 L0,-4 L-6,0 L-11,-4 L-16,0 Z", fill: "#FFFFFF", "stroke-width": 3.6 }), g);
      for (let i = 0; i < 4; i++) el("line", { x1: -10, y1: -46 + i * 10, x2: i === 3 ? 10 : 6, y2: -46 + i * 10, stroke: i === 3 ? "#DC4A38" : INK, "stroke-width": 2.6, "stroke-linecap": "round" }, g);
    }
    return g;
  }

  // ---------------------------------------------------------------- hair (thumbnail space: head r=118 at (0,370))
  function buildHair(style, o, back, front) {
    const k = G.headR / 118;
    const wrapB = el("g", { transform: `scale(${k}) translate(0,-370)` }, back);
    const wrapF = el("g", { transform: `scale(${k}) translate(0,-370)` }, front);
    const P = (d, fill, parent, sw) => el("path", { d, fill, stroke: INK, "stroke-width": sw || 13, "stroke-linejoin": "round" }, parent);
    const HL = (d, parent) => el("path", { d, fill: "none", stroke: o.hairHighlight || o.hair, "stroke-width": 10, "stroke-linecap": "round" }, parent);
    if (style === "sidePart") {
      P("M-118,352 C-128,262 -62,232 0,236 C72,234 128,270 120,350 C98,300 62,286 22,300 C-10,280 -72,290 -118,352 Z", o.hair, wrapF);
      HL("M-56,268 Q0,250 52,264", wrapF);
    } else if (style === "partedGrey") {
      P("M-116,342 C-122,262 -52,236 10,240 C78,244 124,280 118,346 C102,306 68,292 36,296 L26,272 C4,292 -60,288 -116,342 Z", o.hair, wrapF);
      HL("M-60,272 Q-20,256 18,258", wrapF);
    } else if (style === "ponytail") {
      // pony behind head on the far side + gold hair tie
      P("M-92,290 C-170,250 -214,340 -196,430 C-188,474 -160,506 -132,520 C-150,470 -146,416 -120,372 Z", o.hair, wrapB);
      HL("M-170,330 C-184,380 -176,430 -158,470", wrapB);
      el("rect", { x: -124, y: 284, width: 30, height: 40, rx: 10, fill: "#FFD154", stroke: INK, "stroke-width": 10, transform: "rotate(-30 -109 304)" }, wrapB);
      P("M-122,378 C-132,262 -52,230 10,234 C86,238 130,296 120,376 C106,326 86,302 58,292 C34,320 -12,324 -62,306 C-92,320 -112,344 -122,378 Z", o.hair, wrapF);
      HL("M-40,262 Q14,248 62,268", wrapF);
    } else if (style === "bun") {
      P("M-30,252 C-40,196 40,196 30,252 Z", o.hair, wrapB);
      el("circle", { cx: 0, cy: 214, r: 42, fill: o.hair, stroke: INK, "stroke-width": 13 }, wrapB);
      P("M-116,350 C-120,262 -52,236 2,238 C64,236 122,266 116,350 C98,304 52,288 0,292 C-48,288 -98,304 -116,350 Z", o.hair, wrapF);
    } else if (style === "curly") {
      P("M-118,350 C-136,320 -128,282 -100,272 C-96,240 -60,226 -36,236 C-20,212 20,212 36,236 C62,226 96,240 100,272 C128,282 136,320 118,350 C100,316 70,300 40,306 C20,290 -20,290 -40,306 C-70,300 -100,316 -118,350 Z", o.hair, wrapF);
    } else { // neat / short
      P("M-116,348 C-122,264 -54,236 2,238 C64,236 124,266 116,348 C98,306 52,288 0,292 C-48,288 -98,304 -116,348 Z", o.hair, wrapF);
      HL("M-50,264 Q0,250 46,262", wrapF);
    }
  }

  // ---------------------------------------------------------------- clothing details (drawn over torso fill)
  function buildOutfit(o, g) {
    const sw = 3.6;
    if (o.outfit === "hoodie") {
      el("path", { d: "M-25,-187 Q0,-162 25,-187", fill: o.shirtShade, stroke: INK, "stroke-width": 4.2, "stroke-linejoin": "round" }, g);
      el("path", { d: "M-7,-176 L-8,-158 M7,-176 L8,-160", stroke: INK, "stroke-width": 3, "stroke-linecap": "round", fill: "none" }, g);
      el("path", { d: "M-21,-116 L-16,-140 L16,-140 L21,-116", fill: o.shirtShade, stroke: INK, "stroke-width": sw, "stroke-linejoin": "round" }, g);
      el("path", { d: "M-27,-188 L31,-114", stroke: o.strap, "stroke-width": 10, "stroke-linecap": "butt", fill: "none" }, g);
      el("circle", { cx: 0, cy: -153, r: 5.5, fill: "#FFD154", stroke: INK, "stroke-width": 3 }, g);
    } else if (o.outfit === "blazer" || o.outfit === "suit") {
      el("path", { d: "M-15,-188 L15,-188 L0,-146 Z", fill: o.innerShirt || "#FFFFFF", stroke: INK, "stroke-width": sw, "stroke-linejoin": "round" }, g);
      if (o.outfit === "suit") {
        el("path", { d: "M-4.5,-184 L4.5,-184 L6.5,-152 L0,-143 L-6.5,-152 Z", fill: o.tie || "#F4B840", stroke: INK, "stroke-width": 3.2, "stroke-linejoin": "round" }, g);
      }
      el("path", { d: "M-16,-188 L-2,-148 L-25,-136 L-24,-178 Z", fill: o.lapel || o.shirtShade, stroke: INK, "stroke-width": sw, "stroke-linejoin": "round" }, g);
      el("path", { d: "M16,-188 L2,-148 L25,-136 L24,-178 Z", fill: o.lapel || o.shirtShade, stroke: INK, "stroke-width": sw, "stroke-linejoin": "round" }, g);
      if (o.outfit === "suit") {
        el("path", { d: "M-29,-160 l12,-3 l2,7 l-12,3 Z", fill: "#FFD154", stroke: INK, "stroke-width": 2.4, "stroke-linejoin": "round" }, g);
      } else {
        el("circle", { cx: 0, cy: -132, r: 3.4, fill: "#FFD154", stroke: INK, "stroke-width": 2.2 }, g);
        el("circle", { cx: 0, cy: -121, r: 3.4, fill: "#FFD154", stroke: INK, "stroke-width": 2.2 }, g);
      }
    } else if (o.outfit === "polo") {
      el("path", { d: "M-13,-188 L13,-188 L0,-164 Z", fill: o.innerShirt, stroke: INK, "stroke-width": sw, "stroke-linejoin": "round" }, g);
      el("path", { d: "M-15,-189 L-4,-170 L-20,-172 Z M15,-189 L4,-170 L20,-172 Z", fill: o.innerShirt, stroke: INK, "stroke-width": 3, "stroke-linejoin": "round" }, g);
      el("rect", { x: 8, y: -160, width: 18, height: 11, rx: 2.5, fill: "#FFD154", stroke: INK, "stroke-width": 2.6 }, g);
    } else {
      el("path", { d: "M-15,-187 Q0,-174 15,-187", fill: "none", stroke: INK, "stroke-width": 3.6, "stroke-linecap": "round" }, g);
    }
  }

  // ---------------------------------------------------------------- character factory
  function createCharacter(svgParent, presetOrOpts, id) {
    const opts = typeof presetOrOpts === "string"
      ? Object.assign({}, CAST_PRESETS[presetOrOpts] || CAST_PRESETS.tom)
      : Object.assign({}, CAST_PRESETS[(presetOrOpts && presetOrOpts.preset) || "tom"], presetOrOpts || {});
    if (!opts.outfit && opts.accessory) opts.outfit = ACCESSORY_TO_OUTFIT[opts.accessory] || "tee";
    if (opts.accessory && ACCESSORY_TO_OUTFIT[opts.accessory] && !(presetOrOpts && presetOrOpts.outfit)) opts.outfit = ACCESSORY_TO_OUTFIT[opts.accessory];
    opts.shirtShade = opts.shirtShade || shade(opts.shirt, 0.12);
    const uid = id || `char3-${++charSeq}`;
    const seed = hashStr(uid);

    const ANIM = []; // every animated group gets svgOrigin "0 0"
    const A = (parent, attrs) => { const n = el("g", attrs || {}, parent); ANIM.push(n); return n; };
    const T = (parent, x, y) => el("g", { transform: `translate(${x},${y})` }, parent);

    const root = el("g", { id: uid, class: "stickman-v3" }, svgParent);
    ANIM.push(root);
    const bodyWrap = A(root, { class: "body-wrap" });
    const shadow = A(bodyWrap, { class: "shadow" });
    el("ellipse", { cx: 0, cy: 2, rx: 46, ry: 9, fill: "rgba(26,29,35,0.16)" }, shadow);
    const bobGroup = A(bodyWrap, { class: "bob-group" });

    // ---- limb factory: ink silhouette layer + colour layer, nested pose/beat channels
    function makeLimb(parent, x, y, segs, cls) {
      const g = el("g", { class: cls, transform: `translate(${x},${y})` }, parent);
      const ink = el("g", {}, g), fill = el("g", {}, g);
      const joints = [];
      let pI = ink, pF = fill, off = 0;
      segs.forEach((s) => {
        const wI = T(pI, 0, off), wF = T(pF, 0, off);
        const poseI = A(wI), poseF = A(wF);
        const beatI = A(poseI), beatF = A(poseF);
        const d = capsule(s.L, s.a, s.b);
        el("path", { d, fill: INK, stroke: INK, "stroke-width": 2 * O, "stroke-linejoin": "round" }, beatI);
        el("path", { d, fill: s.color }, beatF);
        if (s.cuff) el("path", { d: `M${-s.b - 0.5},${s.L - 7} L${s.b + 0.5},${s.L - 7}`, stroke: shade(s.color, 0.18), "stroke-width": 4 }, beatF);
        joints.push({ pose: [poseI, poseF], beat: [beatI, beatF] });
        pI = beatI; pF = beatF; off = s.L;
      });
      const endW = T(pF, 0, off);
      const end = A(endW);
      return { g, joints, end };
    }

    function makeHand(endGroup) {
      // prop slot sits UNDER the hand so the mitt "grips" it
      const propCounter = A(endGroup, { class: "prop-upright" });
      const propBeat = A(propCounter, { class: "prop-beat" }); // cancels beat-channel swing
      const propSlot = T(propBeat, 0, 6);
      const variants = {};
      const mitt = el("g", {}, endGroup);
      el("circle", { cx: 0, cy: 6, r: 10.5, fill: SKIN, stroke: INK, "stroke-width": 4.5 }, mitt);
      variants.mitt = mitt;
      const open = el("g", { opacity: 0 }, endGroup);
      el("ellipse", { cx: 9, cy: 3, rx: 4.6, ry: 6.5, fill: SKIN, stroke: INK, "stroke-width": 4, transform: "rotate(-35 9 3)" }, open);
      el("ellipse", { cx: 0, cy: 9, rx: 10, ry: 12.5, fill: SKIN, stroke: INK, "stroke-width": 4.5 }, open);
      variants.open = open;
      const point = el("g", { opacity: 0 }, endGroup);
      el("rect", { x: -3.8, y: 6, width: 7.6, height: 24, rx: 3.8, fill: SKIN, stroke: INK, "stroke-width": 4 }, point);
      el("circle", { cx: 0, cy: 5, r: 9.5, fill: SKIN, stroke: INK, "stroke-width": 4.5 }, point);
      variants.point = point;
      return { propCounter, propBeat, propSlot, variants };
    }

    const backArmColor = opts.shirtShade;
    const sleeveShort = opts.sleeves === "short";
    const armSegs = (c) => [
      { L: G.upperArm.L, a: G.upperArm.a, b: G.upperArm.b, color: c },
      { L: G.foreArm.L, a: G.foreArm.a, b: G.foreArm.b, color: sleeveShort ? SKIN : c, cuff: !sleeveShort },
    ];
    const legSegs = (c) => [
      { L: G.thigh.L, a: G.thigh.a, b: G.thigh.b, color: c },
      { L: G.shin.L, a: G.shin.a, b: G.shin.b, color: c },
    ];
    function addShoe(endGroup) {
      el("path", { d: "M-10,-7 L6,-7 Q20,-7 23,1 Q24,5 19,5 L-10,5 Q-13,5 -13,0 Q-13,-7 -10,-7 Z", fill: opts.shoes, stroke: INK, "stroke-width": 4.5, "stroke-linejoin": "round" }, endGroup);
      el("path", { d: "M-10,1.5 L20,1.5", stroke: opts.shoeSole || "#94A3B8", "stroke-width": 2.6, "stroke-linecap": "round" }, endGroup);
    }

    // ---- legs (behind pelvis/torso)
    const legsG = el("g", { class: "legs" }, bobGroup);
    const legBack = makeLimb(legsG, -G.hipX, G.hipY, legSegs(shade(opts.pants, 0.1)), "leg-back");
    addShoe(legBack.end);
    const legFront = makeLimb(legsG, G.hipX, G.hipY, legSegs(opts.pants), "leg-front");
    addShoe(legFront.end);
    el("path", { d: "M-33,-122 L33,-122 L33,-101 Q33,-94 26,-94 L-26,-94 Q-33,-94 -33,-101 Z", fill: opts.pants, stroke: INK, "stroke-width": LINE, "stroke-linejoin": "round" }, bobGroup);

    // ---- upper body: pivot at hips; channels upperPose (lean) > upperBreath (breathing)
    const upperPivot = T(bobGroup, 0, G.upperPivotY);
    const upperPose = A(upperPivot, { class: "upper-pose" });
    const upperBreath = A(upperPose, { class: "upper-breath" });
    const upper = T(upperBreath, 0, -G.upperPivotY);

    if (opts.outfit === "hoodie") {
      el("rect", { x: -48, y: -182, width: 30, height: 64, rx: 11, fill: opts.pack || "#4E5D70", stroke: INK, "stroke-width": LINE }, upper);
      el("path", { d: "M-46,-150 L-22,-150", stroke: INK, "stroke-width": 3, opacity: 0.55 }, upper);
    }
    const armBack = makeLimb(upper, -G.shoulderX, G.shoulderY, armSegs(backArmColor), "arm-back");
    const handBack = makeHand(armBack.end);

    const torso = el("g", { class: "torso-shape" }, upper);
    const torsoD = "M-23,-188 C-31,-187 -35,-180 -35,-168 L-34,-116 Q0,-108 34,-116 L35,-168 C35,-180 31,-187 23,-188 Q0,-192 -23,-188 Z";
    el("path", { d: torsoD, fill: opts.shirt }, torso);
    el("path", { d: "M-35,-168 C-35,-180 -31,-187 -23,-188 L-25,-113 L-34,-116 Z", fill: opts.shirtShade }, torso);
    buildOutfit(opts, torso);
    el("path", { d: torsoD, fill: "none", stroke: INK, "stroke-width": LINE, "stroke-linejoin": "round" }, torso);

    // crossed-arms overlay (back forearm drawn in FRONT of the torso), computed from IK
    const overlay = el("g", { class: "overlay-crossed", opacity: 0 }, upper);

    // ---- neck + head: headPivot(neck) > headPose (tilt/nod) > headMotion (talk wobble, breathing)
    el("rect", { x: -8, y: -198, width: 16, height: 16, rx: 3, fill: SKIN, stroke: INK, "stroke-width": 4.5 }, upper);
    const headPivot = T(upper, 0, G.neckY);
    const headPose = A(headPivot, { class: "head" });
    const headMotion = A(headPose, { class: "head-motion" });
    const headC = T(headMotion, 0, G.headY - G.neckY);
    const hairBack = el("g", { class: "hair-back" }, headC);
    el("circle", { cx: 0, cy: 0, r: G.headR, fill: SKIN, stroke: INK, "stroke-width": LINE + 0.5 }, headC);
    el("path", { d: "M-34,30 A48,48 0 0 0 40,26 A50,50 0 0 1 -34,30 Z", fill: "rgba(26,29,35,0.06)" }, headC);
    const hairFront = el("g", { class: "hair-front" }, headC);
    buildHair(opts.hairStyle, opts, hairBack, hairFront);
    if (opts.headScale && opts.headScale !== 1) {
      // bigger head for kids; scale around the neck so the head stays attached
      headC.setAttribute("transform", `translate(0,${G.headY - G.neckY}) translate(0,${G.headR}) scale(${opts.headScale}) translate(0,${-G.headR})`);
    }
    if (opts.crown) {
      const cr = el("g", { class: "crown", transform: "translate(6,-50) rotate(8)" }, headC);
      el("path", { d: "M-30,8 L-34,-26 L-16,-10 L0,-34 L16,-10 L34,-26 L30,8 Z", fill: "#FFD154", stroke: INK, "stroke-width": 4.5, "stroke-linejoin": "round" }, cr);
      el("rect", { x: -31, y: 2, width: 62, height: 11, rx: 3, fill: "#F4B840", stroke: INK, "stroke-width": 4.5 }, cr);
      [[-16, 7, "#DC4A38"], [0, 7, "#2A6F77"], [16, 7, "#DC4A38"]].forEach(([x, y, c]) => el("circle", { cx: x, cy: y, r: 3.2, fill: c }, cr));
      [[-34, -26], [0, -34], [34, -26]].forEach(([x, y]) => el("circle", { cx: x, cy: y, r: 4.2, fill: "#FFF2A8", stroke: INK, "stroke-width": 3 }, cr));
    }

    // ---- face
    const FX0 = 5; // features nudged toward facing direction (3/4 read)
    const faceShift = A(headC, { class: "face" });
    const face = T(faceShift, FX0, 0);
    const blushes = [];
    for (const bx of [-25, 31]) blushes.push(el("ellipse", { cx: bx, cy: 15, rx: 8, ry: 4.5, fill: "#F29C84", opacity: 0 }, face));

    const blinkWrap = A(face, { class: "eyes-open" });
    const eyesGroup = A(blinkWrap, { class: "eyes" });  // v2-compatible glance target
    const exprEyes = A(eyesGroup);
    const arcEyes = A(eyesGroup); gsap.set(arcEyes, { opacity: 0 });
    const blinkLines = A(face, { class: "eyes-closed" }); gsap.set(blinkLines, { opacity: 0 });
    const EYE = { rx: 10.5, ry: 12.5 };
    const eyes = [];
    [-19, 19].forEach((ex, i) => {
      const pos = T(exprEyes, ex, -2);
      const scaleG = A(pos);
      el("ellipse", { cx: 0, cy: 0, rx: EYE.rx, ry: EYE.ry, fill: "#FFFFFF" }, scaleG);
      const pupilExpr = A(scaleG);
      const pupilGlance = A(pupilExpr);
      el("circle", { cx: 0, cy: 0, r: 6.2, fill: INK }, pupilGlance);
      el("circle", { cx: -1.8, cy: -2.2, r: 1.8, fill: "#FFFFFF" }, pupilGlance);
      const clipId = `${uid}-eyeclip-${i}`;
      const cp = el("clipPath", { id: clipId }, scaleG);
      el("ellipse", { cx: 0, cy: 0, rx: EYE.rx, ry: EYE.ry }, cp);
      const lidsG = el("g", { "clip-path": `url(#${clipId})` }, scaleG);
      const upperLid = A(lidsG);
      el("rect", { x: -18, y: -40, width: 36, height: 40, fill: SKIN }, upperLid);
      el("line", { x1: -16, y1: 0, x2: 16, y2: 0, stroke: INK, "stroke-width": 4.2 }, upperLid);
      const lowerLid = A(lidsG);
      el("rect", { x: -18, y: 0, width: 36, height: 40, fill: SKIN }, lowerLid);
      el("line", { x1: -16, y1: 0, x2: 16, y2: 0, stroke: INK, "stroke-width": 3.6 }, lowerLid);
      el("ellipse", { cx: 0, cy: 0, rx: EYE.rx, ry: EYE.ry, fill: "none", stroke: INK, "stroke-width": 4 }, scaleG);
      el("path", { d: "M-11,4 Q0,-8 11,4", transform: `translate(${ex},-2)`, fill: "none", stroke: INK, "stroke-width": 5, "stroke-linecap": "round" }, arcEyes);
      el("path", { d: "M-11,0 Q0,6 11,0", transform: `translate(${ex},0)`, fill: "none", stroke: INK, "stroke-width": 5, "stroke-linecap": "round" }, blinkLines);
      gsap.set(upperLid, { y: -13.5 });
      gsap.set(lowerLid, { y: 13.5 });
      eyes.push({ scaleG, pupilExpr, pupilGlance, upperLid, lowerLid });
    });
    const brows = [];
    [-19, 19].forEach((bx) => {
      const pos = T(face, bx, -22);
      const beat = A(pos);
      const expr = A(beat);
      // skin-coloured halo keeps brows readable when they rise over dark hair
      const halo = el("path", { d: browD(3), fill: "none", stroke: SKIN, "stroke-width": 8.2, "stroke-linecap": "round", opacity: 0.75 }, expr);
      const line = el("path", { d: browD(3), fill: "none", stroke: INK, "stroke-width": 6.5, "stroke-linecap": "round" }, expr);
      brows.push({ beat, expr, path: [halo, line] });
    });
    const mouthPos = T(face, 0, 27);
    const mClipId = `${uid}-mouthclip`;
    const mClip = el("clipPath", { id: mClipId }, mouthPos);
    const mouthClipPath = el("path", { d: mouthD("neutral") }, mClip);
    const mouthFill = el("path", { d: mouthD("neutral"), fill: "#7A1F1A" }, mouthPos);
    const tongueG = el("g", { "clip-path": `url(#${mClipId})` }, mouthPos);
    el("ellipse", { cx: 0, cy: 16, rx: 10, ry: 7, fill: "#E86F51" }, tongueG);
    const mouthLine = el("path", { d: mouthD("neutral"), fill: "none", stroke: INK, "stroke-width": 4.6, "stroke-linejoin": "round", "stroke-linecap": "round" }, mouthPos);
    const mouthParts = [mouthFill, mouthClipPath, mouthLine];

    // ---- comic FX (head space). Text FX get counter-flipped so "?" and "$" never mirror.
    const fxGroup = el("g", { class: "fx-group" }, headC);
    const fxNodes = {}, fxFlip = [];
    function fxText(name, x, y, txt, size, fill) {
      const g = A(fxGroup); gsap.set(g, { opacity: 0 });
      const flip = T(g, x, y); const inner = A(flip); fxFlip.push(inner);
      const t = el("text", { x: 0, y: size * 0.36, "text-anchor": "middle", "font-family": "Archivo Black, sans-serif", "font-size": size, fill, stroke: INK, "stroke-width": 4, "paint-order": "stroke fill" }, inner);
      t.textContent = txt;
      fxNodes[name] = g;
    }
    {
      const g = A(fxGroup); gsap.set(g, { opacity: 0 });
      el("path", { d: "M56,-44 C48,-28 50,-16 60,-15 C70,-16 70,-28 56,-44 Z", fill: "#8FD3F4", stroke: INK, "stroke-width": 3.5, "stroke-linejoin": "round" }, g);
      fxNodes.sweat = g;
      const a = A(fxGroup); gsap.set(a, { opacity: 0 });
      el("path", { d: "M34,-64 Q40,-56 46,-64 M34,-44 Q40,-52 46,-44 M30,-54 Q38,-50 30,-46 M50,-54 Q42,-50 50,-46", fill: "none", stroke: "#DC4A38", "stroke-width": 4.5, "stroke-linecap": "round" }, a);
      fxNodes.anger = a;
      const s = A(fxGroup); gsap.set(s, { opacity: 0 });
      el("path", { d: "M-66,-30 l-14,-6 M-62,-48 l-12,-12 M-48,-60 l-6,-14", fill: "none", stroke: INK, "stroke-width": 4, "stroke-linecap": "round" }, s);
      el("path", { d: "M66,-30 l14,-6 M62,-48 l12,-12 M48,-60 l6,-14", fill: "none", stroke: INK, "stroke-width": 4, "stroke-linecap": "round" }, s);
      fxNodes.shock = s;
    }
    fxText("question", 64, -58, "?", 40, "#FFD154");
    fxText("dollar", 64, -56, "$", 38, "#168A5B");
    fxText("exclaim", 62, -60, "!", 44, "#DC4A38");

    // ---- front arm (drawn over torso and head so it can reach the face)
    const armFront = makeLimb(upper, G.shoulderX, G.shoulderY, armSegs(opts.shirt), "arm-front");
    const handFront = makeHand(armFront.end);

    // ---- crossed-arms overlay geometry (back forearm across chest, under the front forearm)
    {
      const ikB = solveIK([-G.shoulderX, G.shoulderY], POSES.armsCrossed.b.ik, G.upperArm.L, G.foreArm.L + G.handReach, "out", -1);
      const fa = ikB.s + ikB.e;
      const og = el("g", { transform: `translate(${ikB.E[0]},${ikB.E[1]}) rotate(${fa})` }, overlay);
      const d = capsule(G.foreArm.L, G.foreArm.a, G.foreArm.b);
      el("path", { d, fill: INK, stroke: INK, "stroke-width": 2 * O, "stroke-linejoin": "round" }, og);
      el("path", { d, fill: sleeveShort ? SKIN : backArmColor }, og);
      el("circle", { cx: 0, cy: G.foreArm.L + 6, r: 10.5, fill: SKIN, stroke: INK, "stroke-width": 4.5 }, og);
      // move overlay just before the front arm in z-order
      upper.insertBefore(overlay, armFront.g);
    }

    // ---- origins
    gsap.set(ANIM, { svgOrigin: "0 0" });
    gsap.set(bodyWrap, { scale: opts.scale });

    // resting arm pose
    const ARMS = { front: { limb: armFront, hand: handFront, sign: 1 }, back: { limb: armBack, hand: handBack, sign: -1 } };
    const LEGS = { front: legFront, back: legBack };
    function setArmNow(side, s, e, h) {
      const a = ARMS[side];
      gsap.set(a.limb.joints[0].pose, { rotation: s });
      gsap.set(a.limb.joints[1].pose, { rotation: e });
      gsap.set(a.limb.end, { rotation: h || 0 });
    }
    setArmNow("front", POSES.rest.f.s, POSES.rest.f.e, 0);
    setArmNow("back", POSES.rest.b.s, POSES.rest.b.e, 0);

    // ---- build-time state (chronological per character)
    const state = {
      facing: 1, x: 0, y: 0, lean: 0, head: 0,
      arm: { front: { s: POSES.rest.f.s, e: POSES.rest.f.e, h: 0, hand: "mitt" }, back: { s: POSES.rest.b.s, e: POSES.rest.b.e, h: 0, hand: "mitt" } },
      faceKeys: [{ t: -1, face: "neutral" }], overlay: false, seed,
    };
    function faceAt(t) {
      let f = "neutral";
      for (const k of state.faceKeys) if (k.t <= t + 1e-6) f = k.face;
      return f;
    }
    function uprightTween(tl, side, at, dur, ease) {
      const a = state.arm[side];
      tl.to(ARMS[side].hand.propCounter, { rotation: -(state.lean + a.s + a.e + a.h), duration: dur, ease: ease || "power2.out" }, at);
    }
    function setHandVariant(tl, side, variant, at) {
      const v = ARMS[side].hand.variants;
      for (const k in v) tl.set(v[k], { opacity: k === variant ? 1 : 0 }, at);
      state.arm[side].hand = variant;
    }

    function applyFace(tl, faceName, at, dur) {
      const name = resolveFace(faceName);
      const E = EXPRESSIONS[name];
      dur = dur == null ? 0.18 : dur;
      const ease = "power2.out";
      brows.forEach((b, i) => {
        const p = E.brow[i];
        const r = i === 0 ? p.r : -p.r;
        tl.to(b.expr, { y: p.y, rotation: r, duration: dur, ease }, at);
        tl.to(b.path, { attr: { d: browD(p.c) }, duration: dur, ease }, at);
      });
      eyes.forEach((e, i) => {
        const L = E.lid[i];
        const t = i === 0 ? L.t : -L.t;
        tl.to(e.upperLid, { y: -13.5 + L.u * 27, rotation: t, duration: dur, ease }, at);
        tl.to(e.lowerLid, { y: 13.5 - L.l * 27, duration: dur, ease }, at);
        tl.to(e.scaleG, { scale: E.eye || 1, duration: dur, ease: E.eye > 1 ? "back.out(2.5)" : ease }, at);
        tl.to(e.pupilExpr, { x: E.pupil.x, y: E.pupil.y, scale: E.pupil.s, duration: dur, ease }, at);
      });
      tl.to(exprEyes, { opacity: E.arcs ? 0 : 1, duration: Math.min(dur, 0.08) }, at);
      tl.to(arcEyes, { opacity: E.arcs ? 1 : 0, duration: Math.min(dur, 0.08) }, at);
      tl.to(blushes, { opacity: E.blush || 0, duration: dur }, at);
      tl.to(mouthParts, { attr: { d: mouthD(E.mouth) }, duration: dur, ease }, at);
      state.faceKeys.push({ t: at, face: name });
      state.faceKeys.sort((a, b) => a.t - b.t);
    }

    function poseArmInternal(tl, side, s, e, h, at, dur, ease) {
      const a = ARMS[side];
      const eas = ease || "back.out(1.5)";
      tl.to(a.limb.joints[0].pose, { rotation: s, duration: dur, ease: eas }, at);
      // follow-through: forearm and hand trail the shoulder slightly
      tl.to(a.limb.joints[1].pose, { rotation: e, duration: dur * 1.05, ease: "back.out(1.9)" }, at + dur * 0.12);
      tl.to(a.limb.end, { rotation: h || 0, duration: dur, ease: "power2.out" }, at + dur * 0.2);
      state.arm[side].s = s; state.arm[side].e = e; state.arm[side].h = h || 0;
      uprightTween(tl, side, at, dur * 1.1);
    }

    function resolveArm(spec, side) {
      if (!spec) return null;
      if (spec.ik) {
        const S = [ARMS[side].sign * G.shoulderX, G.shoulderY];
        const r = solveIK(S, spec.ik, G.upperArm.L, G.foreArm.L + G.handReach, spec.bend || "out", ARMS[side].sign);
        return { s: r.s, e: r.e, h: spec.h || 0, hand: spec.hand || "mitt" };
      }
      return { s: spec.s, e: spec.e, h: spec.h || 0, hand: spec.hand || "mitt" };
    }

    const rig = {
      version: 3, id: uid, opts, state,
      root, bodyWrap, bobGroup, shadow,
      torsoGroup: upperPose, upperPose, upperBreath,
      headGroup: headPose, headMotion, faceGroup: faceShift, eyesGroup,
      armFrontShoulder: armFront.joints[0].pose, armFrontElbow: armFront.joints[1].pose, armFrontHand: armFront.end,
      armBackShoulder: armBack.joints[0].pose, armBackElbow: armBack.joints[1].pose, armBackHand: armBack.end,
      armFrontBeat: armFront.joints.map((j) => j.beat), armBackBeat: armBack.joints.map((j) => j.beat),
      legFrontHip: legFront.joints[0].pose, legFrontKnee: legFront.joints[1].pose,
      legBackHip: legBack.joints[0].pose, legBackKnee: legBack.joints[1].pose,
      propFront: handFront.propSlot, propBack: handBack.propSlot,
      mouth: mouthParts, brows, eyes, fxNodes,

      // ------------------------------------------------ placement
      place(tl, x, y, facing = 1, at = 0) {
        tl.set(root, { x, y }, at);
        rig.setFacing(tl, facing, at);
        state.x = x; state.y = y;
        return rig;
      },
      setFacing(tl, facing, at = 0) {
        tl.set(bodyWrap, { scaleX: facing * opts.scale, scaleY: opts.scale }, at);
        tl.set(fxFlip, { scaleX: facing }, at);
        state.facing = facing;
        return rig;
      },
      /** Quick turn-around with a squash so the flip doesn't pop. */
      turn(tl, facing, at = 0) {
        rig.squash(tl, at - 0.02, 0.06);
        return rig.setFacing(tl, facing, at + 0.04);
      },

      // ------------------------------------------------ face
      setFace(tl, face, at = 0, dur) { applyFace(tl, face, at, dur); return rig; },
      expression(tl, face, at = 0, dur) { applyFace(tl, face, at, dur); return rig; },
      glance(tl, dx, dy, at, dur = 0.18) {
        tl.to(eyes.map((e) => e.pupilGlance), { x: dx, y: dy, duration: dur, ease: "power2.out" }, at);
        return rig;
      },
      /** Turn the face: dir -1 (away) .. 0 .. 1 (toward facing). Shifts features + pupils for a 3/4 head turn. */
      lookAt(tl, dir, at, dur = 0.22) {
        tl.to(faceShift, { x: dir * 7, duration: dur, ease: "power2.inOut" }, at);
        tl.to(eyes.map((e) => e.pupilGlance), { x: dir * 3, duration: dur, ease: "power2.out" }, at);
        return rig;
      },
      blink(tl, at) {
        tl.set(blinkWrap, { opacity: 0 }, at);
        tl.set(blinkLines, { opacity: 1 }, at);
        tl.set(blinkWrap, { opacity: 1 }, at + 0.11);
        tl.set(blinkLines, { opacity: 0 }, at + 0.11);
        return rig;
      },
      addBlinks(tl, start, end, interval = 3.2) {
        let i = 0;
        let t = start + 0.5 + hash01(seed + 11) * 1.4;
        while (t < end - 0.3) {
          rig.blink(tl, t);
          if (hash01(seed + i * 31 + 5) < 0.2 && t + 0.3 < end - 0.3) rig.blink(tl, t + 0.24);
          t += interval * (0.7 + 0.6 * hash01(seed + i * 17 + 3));
          i++;
        }
        return rig;
      },
      showFX(tl, type, start, dur = 1.6) {
        const node = fxNodes[type];
        if (!node) return rig;
        tl.fromTo(node, { opacity: 0, y: 8, scale: 0.5 }, { opacity: 1, y: 0, scale: 1, duration: 0.25, ease: "back.out(2.2)", immediateRender: false }, start);
        tl.to(node, { opacity: 0, y: -8, duration: 0.25, ease: "power2.in" }, start + dur);
        return rig;
      },

      // ------------------------------------------------ props
      attachProp(side, propName, o) {
        o = o || {};
        const slot = side === "front" ? handFront.propSlot : handBack.propSlot;
        const wrap = el("g", { transform: `translate(${o.x || 0},${o.y || 0}) scale(${o.scale || 1.15})` }, slot);
        if (o.upright === false) gsap.set(ARMS[side].hand.propCounter, { rotation: 0 });
        else gsap.set(ARMS[side].hand.propCounter, { rotation: -(state.lean + state.arm[side].s + state.arm[side].e + state.arm[side].h) });
        return buildProp(propName, wrap);
      },
      holdProp(side, propName, o) { return rig.attachProp(side, propName, o); },

      // ------------------------------------------------ arms / poses
      poseArm(tl, side, shoulderDeg, elbowDeg, at, dur = 0.32, handDeg) {
        poseArmInternal(tl, side, shoulderDeg, elbowDeg, handDeg == null ? state.arm[side].h : handDeg, at, dur);
        return rig;
      },
      setHand(tl, side, variant, at = 0) { setHandVariant(tl, side, variant, at); return rig; },
      /**
       * Named pose from POSES. opts: {face, ease, keepBack, keepFront, head, lean}
       */
      pose(tl, name, at = 0, dur = 0.36, o) {
        o = o || {};
        const key = POSE_ALIASES[name] || name;
        const P = POSES[key] || POSES.rest;
        const f = resolveArm(P.f, "front"), b = resolveArm(P.b, "back");
        const lean = o.lean != null ? o.lean : (P.lean || 0);
        const head = o.head != null ? o.head : (P.head || 0);
        tl.to(upperPose, { rotation: lean, duration: dur * 1.2, ease: "power2.inOut" }, at);
        state.lean = lean;
        tl.to(headPose, { rotation: head, duration: dur * 1.25, ease: "back.out(1.4)" }, at + dur * 0.08);
        state.head = head;
        if (f && !o.keepFront) {
          poseArmInternal(tl, "front", f.s, f.e, f.h, at, dur, o.ease);
          setHandVariant(tl, "front", f.hand, at + dur * 0.35);
        } else uprightTween(tl, "front", at, dur);
        if (b && !o.keepBack) {
          poseArmInternal(tl, "back", b.s, b.e, b.h, at + 0.03, dur, o.ease);
          setHandVariant(tl, "back", b.hand, at + dur * 0.35);
        } else uprightTween(tl, "back", at, dur);
        const wantOverlay = P.overlay === "crossed" && !o.keepBack;
        if (wantOverlay !== state.overlay) {
          tl.to(overlay, { opacity: wantOverlay ? 1 : 0, duration: 0.1 }, wantOverlay ? at + dur * 0.7 : at);
          state.overlay = wantOverlay;
        }
        if (o.face) applyFace(tl, o.face, at, Math.min(0.2, dur));
        return rig;
      },
      /** Wave the front hand (pose "wave" + elbow oscillation on the beat channel). */
      wave(tl, at = 0, dur = 1.4, o) {
        rig.pose(tl, "wave", at, 0.3, o);
        const beat = armFront.joints[1].beat;
        let t = at + 0.3, i = 0;
        while (t < at + dur - 0.2) { tl.to(beat, { rotation: i % 2 ? 16 : -20, duration: 0.17, ease: "sine.inOut" }, t); t += 0.17; i++; }
        tl.to(beat, { rotation: 0, duration: 0.15 }, t);
        return rig;
      },
      headScratch(tl, at = 0, dur = 1.2, o) {
        rig.pose(tl, "headScratch", at, 0.34, o);
        const beat = armFront.joints[1].beat;
        let t = at + 0.36, i = 0;
        while (t < at + dur - 0.1) { tl.to(beat, { rotation: i % 2 ? 7 : -7, duration: 0.12, ease: "sine.inOut" }, t); t += 0.12; i++; }
        tl.to(beat, { rotation: 0, duration: 0.12 }, t);
        return rig;
      },

      // ------------------------------------------------ head motion
      nod(tl, at = 0, count = 2, amp = 7) {
        let t = at;
        for (let i = 0; i < count; i++) {
          tl.to(headPose, { rotation: state.head + amp, duration: 0.13, ease: "power2.out" }, t);
          tl.to(headPose, { rotation: state.head - amp * 0.25, duration: 0.15, ease: "sine.inOut" }, t + 0.13);
          t += 0.28;
        }
        tl.to(headPose, { rotation: state.head, duration: 0.18, ease: "sine.out" }, t);
        return rig;
      },
      shakeHead(tl, at = 0, count = 3, amp = 6) {
        let t = at;
        for (let i = 0; i < count; i++) { tl.to(faceShift, { x: i % 2 ? amp : -amp, duration: 0.14, ease: "sine.inOut" }, t); t += 0.14; }
        tl.to(faceShift, { x: 0, duration: 0.14, ease: "sine.out" }, t);
        return rig;
      },
      tiltHead(tl, deg, at = 0, dur = 0.3) {
        tl.to(headPose, { rotation: deg, duration: dur, ease: "back.out(1.6)" }, at);
        state.head = deg;
        return rig;
      },
      lean(tl, deg, at = 0, dur = 0.35) {
        tl.to(upperPose, { rotation: deg, duration: dur, ease: "power2.inOut" }, at);
        state.lean = deg;
        uprightTween(tl, "front", at, dur); uprightTween(tl, "back", at, dur);
        return rig;
      },

      // ------------------------------------------------ body motion
      /** Breathing idle: chest rise + head bob (own channels; safe to overlap with talk and poses). */
      idle(tl, start, end, o) {
        o = o || {};
        const c = (o.cycle || 2.6) * (0.9 + 0.2 * hash01(seed + 101));
        const amp = o.amp == null ? 1 : o.amp;
        for (let t = start; t + c <= end + 1e-6; t += c) {
          tl.to(upperBreath, { y: -1.8 * amp, scaleY: 1 + 0.012 * amp, duration: c * 0.45, ease: "sine.inOut" }, t);
          tl.to(upperBreath, { y: 0, scaleY: 1, duration: c * 0.55, ease: "sine.inOut" }, t + c * 0.45);
          tl.to(headMotion, { y: -1.4 * amp, duration: c * 0.45, ease: "sine.inOut" }, t + 0.12);
          tl.to(headMotion, { y: 0, duration: c * 0.5, ease: "sine.inOut" }, t + 0.12 + c * 0.45);
        }
        return rig;
      },
      addBreathing(tl, start, end, cycle = 2.6) { return rig.idle(tl, start, end, { cycle }); },
      squash(tl, at = 0, amt = 0.08) {
        tl.to(bobGroup, { scaleY: 1 - amt, scaleX: 1 + amt * 0.6, duration: 0.07, ease: "power2.out" }, at);
        tl.to(bobGroup, { scaleY: 1, scaleX: 1, duration: 0.38, ease: "elastic.out(1, 0.45)" }, at + 0.07);
        return rig;
      },
      hop(tl, at = 0, height = 26, dur = 0.34) {
        rig.squash(tl, at, 0.06);
        tl.to(bobGroup, { y: -height, duration: dur * 0.5, ease: "power2.out" }, at + 0.06);
        tl.to(bobGroup, { y: 0, duration: dur * 0.5, ease: "power2.in" }, at + 0.06 + dur * 0.5);
        tl.to(shadow, { scaleX: 0.8, duration: dur * 0.5, ease: "power2.out" }, at + 0.06);
        tl.to(shadow, { scaleX: 1, duration: dur * 0.5, ease: "power2.in" }, at + 0.06 + dur * 0.5);
        rig.squash(tl, at + 0.06 + dur, 0.09);
        return rig;
      },
      /** Shocked jump-back: face, hop backwards, arms fly up, land with squash, settle in handsUp. */
      react(tl, at = 0, o) {
        o = o || {};
        const dist = o.dist == null ? 44 : o.dist;
        const h = o.height == null ? 34 : o.height;
        const dir = state.facing;
        applyFace(tl, o.face || "shocked", at, 0.08);
        if (o.fx !== false) rig.showFX(tl, o.fx || "shock", at, o.fxDur || 1.2);
        tl.to(root, { x: state.x - dir * dist, duration: 0.42, ease: "power2.out" }, at);
        state.x = state.x - dir * dist;
        tl.to(bobGroup, { y: -h, duration: 0.17, ease: "power2.out" }, at);
        tl.to(bobGroup, { y: 0, duration: 0.15, ease: "power2.in" }, at + 0.17);
        tl.to(shadow, { scaleX: 0.75, duration: 0.17 }, at);
        tl.to(shadow, { scaleX: 1, duration: 0.15 }, at + 0.17);
        tl.to(legFront.joints[0].pose, { rotation: -18, duration: 0.12, ease: "power2.out" }, at);
        tl.to(legFront.joints[1].pose, { rotation: 36, duration: 0.12, ease: "power2.out" }, at);
        tl.to(legBack.joints[0].pose, { rotation: 10, duration: 0.12, ease: "power2.out" }, at);
        tl.to(legBack.joints[1].pose, { rotation: 30, duration: 0.12, ease: "power2.out" }, at);
        tl.to([legFront.joints[0].pose, legFront.joints[1].pose, legBack.joints[0].pose, legBack.joints[1].pose], { rotation: 0, duration: 0.14, ease: "power2.in" }, at + 0.18);
        rig.pose(tl, o.pose || "handsUp", at, 0.22, { ease: "back.out(2.4)" });
        tl.to(upperPose, { rotation: -12, duration: 0.14, ease: "power2.out" }, at);
        tl.to(upperPose, { rotation: POSES[o.pose || "handsUp"].lean, duration: 0.5, ease: "elastic.out(1, 0.5)" }, at + 0.32);
        tl.to(headPose, { rotation: -12, duration: 0.12, ease: "power2.out" }, at + 0.04);
        tl.to(headPose, { rotation: state.head, duration: 0.55, ease: "elastic.out(1, 0.45)" }, at + 0.33);
        tl.to(bobGroup, { scaleY: 0.86, scaleX: 1.1, duration: 0.06, ease: "power2.out" }, at + 0.32);
        tl.to(bobGroup, { scaleY: 1, scaleX: 1, duration: 0.45, ease: "elastic.out(1, 0.4)" }, at + 0.38);
        return rig;
      },
      sit(tl, at = 0, dur = 0.01, o) {
        o = o || {};
        tl.to(bobGroup, { y: 50, duration: dur, ease: "power2.inOut" }, at);
        tl.to(legFront.joints[0].pose, { rotation: -86, duration: dur }, at);
        tl.to(legFront.joints[1].pose, { rotation: 86, duration: dur }, at);
        tl.to(legBack.joints[0].pose, { rotation: -80, duration: dur }, at);
        tl.to(legBack.joints[1].pose, { rotation: 80, duration: dur }, at);
        if (o.arms !== false) rig.pose(tl, "lap", at, Math.max(dur, 0.01));
        return rig;
      },
      stand(tl, at = 0, dur = 0.25) {
        tl.to(bobGroup, { y: 0, duration: dur, ease: "power2.out" }, at);
        tl.to([legFront.joints[0].pose, legFront.joints[1].pose, legBack.joints[0].pose, legBack.joints[1].pose], { rotation: 0, duration: dur, ease: "power2.out" }, at);
        rig.pose(tl, "rest", at, dur);
        return rig;
      },
      /**
       * Walk cycle with 2-segment legs, bob, counter arm swing (beat channel, so held props stay held),
       * forearm follow-through and a settle squash at the end.
       */
      walkTo(tl, fromX, toX, start, dur, stepDur = 0.36, o) {
        o = o || {};
        const dir = toX >= fromX ? 1 : -1;
        rig.setFacing(tl, dir, start);
        tl.fromTo(root, { x: fromX }, { x: toX, duration: dur, ease: o.ease || "none", immediateRender: false }, start);
        state.x = toX;
        let nQ = Math.max(4, Math.round(dur / (stepDur / 2)));
        if (nQ % 2) nQ++;
        const q = dur / nQ;
        const KEYS = [[-24, 4], [2, 6], [22, 16], [-6, 46]]; // [hip, knee]: contact, stance, push-off, passing
        const swing = o.armSwing == null ? 0.85 : o.armSwing;
        const fShB = armFront.joints[0].beat, fElB = armFront.joints[1].beat;
        const bShB = armBack.joints[0].beat, bElB = armBack.joints[1].beat;
        tl.to(upperPose, { rotation: state.lean + 3, duration: 0.25, ease: "power2.out" }, start);
        for (let k = 0; k < nQ; k++) {
          const t0 = start + k * q;
          const kf = KEYS[k % 4], kb = KEYS[(k + 2) % 4];
          tl.to(legFront.joints[0].pose, { rotation: kf[0], duration: q, ease: "sine.inOut" }, t0);
          tl.to(legFront.joints[1].pose, { rotation: kf[1], duration: q, ease: "sine.inOut" }, t0);
          tl.to(legBack.joints[0].pose, { rotation: kb[0], duration: q, ease: "sine.inOut" }, t0);
          tl.to(legBack.joints[1].pose, { rotation: kb[1], duration: q, ease: "sine.inOut" }, t0);
          const aF = -kf[0] * swing, aB = kb[0] * swing; // arms swing opposite to the same-side leg
          tl.to(fShB, { rotation: aF, duration: q, ease: "sine.inOut" }, t0);
          tl.to(bShB, { rotation: -aB, duration: q, ease: "sine.inOut" }, t0);
          const eF = aF < 0 ? -20 : -4, eB = -aB < 0 ? -16 : 2;
          tl.to(fElB, { rotation: eF, duration: q, ease: "sine.inOut" }, t0 + q * 0.3);
          tl.to(bElB, { rotation: eB, duration: q, ease: "sine.inOut" }, t0 + q * 0.3);
          tl.to(handFront.propBeat, { rotation: -(aF + eF), duration: q, ease: "sine.inOut" }, t0 + q * 0.15);
          tl.to(handBack.propBeat, { rotation: -(-aB + eB), duration: q, ease: "sine.inOut" }, t0 + q * 0.15);
          tl.to(bobGroup, { y: k % 2 === 0 ? 3 : -6, duration: q, ease: "sine.inOut" }, t0);
          if (k % 2 === 0) tl.to(headMotion, { rotation: (k % 4 === 0 ? 1.6 : -1.6), duration: q * 2, ease: "sine.inOut" }, t0);
        }
        const tE = start + dur;
        tl.to([legFront.joints[0].pose, legFront.joints[1].pose, legBack.joints[0].pose, legBack.joints[1].pose], { rotation: 0, duration: 0.18, ease: "power2.out" }, tE);
        tl.to([fShB, bShB], { rotation: 0, duration: 0.3, ease: "back.out(1.6)" }, tE);
        tl.to([fElB, bElB], { rotation: 0, duration: 0.36, ease: "back.out(1.6)" }, tE + 0.05);
        tl.to([handFront.propBeat, handBack.propBeat], { rotation: 0, duration: 0.36, ease: "back.out(1.6)" }, tE + 0.03);
        tl.to(bobGroup, { y: 0, duration: 0.12, ease: "power2.out" }, tE);
        tl.to(headMotion, { rotation: 0, duration: 0.25 }, tE);
        tl.to(upperPose, { rotation: state.lean, duration: 0.3, ease: "back.out(2)" }, tE);
        rig.squash(tl, tE + 0.1, 0.045);
        return rig;
      },

      // ------------------------------------------------ speech
      /**
       * Lip-sync-ish talking between start and end. Mouth visemes follow the face active at each
       * moment (call setFace first, or pass o.face). Adds head wobble, brow beats and (optionally)
       * small front-arm beat gestures. restingFace is applied at the end (v2 behaviour).
       * o: {face, gestures (default true), intensity (0..1.5), headAmp}
       */
      talk(tl, start, end, restingFace = "neutral", o) {
        o = o || {};
        if (o.face) applyFace(tl, o.face, start, 0.15);
        const s0 = seed + Math.round(start * 1000);
        let t = start, i = 0;
        while (t < end - 0.1) {
          const r = hash01(s0 + i * 7);
          const syl = 0.11 + r * 0.09;
          if (i > 1 && hash01(s0 + i * 13 + 1) < 0.1 && t + 0.4 < end) {
            const fz = EXPRESSIONS[faceAt(t)];
            tl.to(mouthParts, { attr: { d: mouthD(fz.mouth) }, duration: 0.06 }, t);
            t += 0.2 + r * 0.14; i++;
            continue;
          }
          const fz = EXPRESSIONS[faceAt(t)];
          const shapes = fz.talk;
          const open = shapes[Math.floor(hash01(s0 + i * 3 + 2) * shapes.length) % shapes.length];
          tl.to(mouthParts, { attr: { d: mouthD(open) }, duration: 0.055, ease: "power1.out" }, t);
          tl.to(mouthParts, { attr: { d: mouthD(fz.mouth) }, duration: 0.05, ease: "power1.in" }, t + syl * 0.62);
          t += syl; i++;
        }
        // head wobble (headMotion rotation channel)
        const hAmp = o.headAmp == null ? 1 : o.headAmp;
        let ht = start, j = 0;
        while (ht < end - 0.35) {
          const r = hash01(s0 + j * 19 + 7);
          const seg = Math.min(0.55 + r * 0.4, end - ht);
          tl.to(headMotion, { rotation: (j % 2 ? -1 : 1) * (1.2 + r * 2.4) * hAmp, duration: seg, ease: "sine.inOut" }, ht);
          ht += seg; j++;
        }
        tl.to(headMotion, { rotation: 0, duration: 0.2, ease: "sine.out" }, Math.max(ht, end - 0.05));
        // brow beats on emphasis
        let bt = start + 0.25 + hash01(s0 + 3) * 0.5, m = 0;
        while (bt < end - 0.5) {
          tl.to(brows.map((b) => b.beat), { y: -4, duration: 0.12, ease: "power2.out" }, bt);
          tl.to(brows.map((b) => b.beat), { y: 0, duration: 0.3, ease: "sine.inOut" }, bt + 0.28);
          bt += 1.3 + hash01(s0 + m * 23 + 9) * 1.1; m++;
        }
        // beat gestures on the front arm (beat channel = additive to the current pose)
        if (o.gestures !== false) {
          const inten = o.intensity == null ? 1 : o.intensity;
          const sh = armFront.joints[0].beat, elb = armFront.joints[1].beat;
          let gt = start + 0.35 + hash01(s0 + 41) * 0.4, n = 0;
          while (gt < end - 0.7) {
            const r = hash01(s0 + n * 29 + 13);
            tl.to(sh, { rotation: -(4 + r * 7) * inten, duration: 0.2, ease: "power2.out" }, gt);
            tl.to(elb, { rotation: -(6 + r * 12) * inten, duration: 0.22, ease: "back.out(2)" }, gt + 0.04);
            tl.to(handFront.propBeat, { rotation: (10 + r * 19) * inten, duration: 0.24, ease: "power2.out" }, gt + 0.02);
            tl.to(handFront.propBeat, { rotation: 0, duration: 0.38, ease: "sine.inOut" }, gt + 0.36);
            tl.to(sh, { rotation: 0, duration: 0.34, ease: "sine.inOut" }, gt + 0.34);
            tl.to(elb, { rotation: 0, duration: 0.36, ease: "sine.inOut" }, gt + 0.38);
            gt += 0.95 + r * 0.8; n++;
          }
        }
        applyFace(tl, restingFace, end, 0.16);
        return rig;
      },
    };
    return rig;
  }

  global.StickmanRig = {
    version: "3.0.0",
    createCharacter, CAST_PRESETS, INK, SKIN,
    EXPRESSIONS: Object.keys(EXPRESSIONS), EXPRESSION_ALIASES,
    POSES: Object.keys(POSES), POSE_ALIASES,
    PROPS: ["sandwich", "water", "amex_card", "card", "champagne", "espresso", "coffee", "phone", "charger", "muffin_plate", "clipboard", "cash", "receipt", "controller", "coin"],
    MOUTHS: Object.keys(MOUTHS),
    buildProp,
  };
})(window);
