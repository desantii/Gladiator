/* Gladiator — 3D Arena.
 * Acts out a real game (same engine and AI as the playable game) in a 3D arena with paper-miniature
 * Gladiators cut from the card art. The rules are untouched: this module only listens to the engine's
 * events and wraps a few engine methods to animate before/after them. While disabled it passes every
 * call straight through.
 *
 *   const arena = Arena3D.create({ canvas, huds, banner });   // needs THREE (r128) loaded
 *   arena.attach(game);  arena.setEnabled(true);  arena.sync();
 *   await arena.roll(p, v) / flip(label, heads) / card(kind, def, p) / pack(a, t) / arenaEnd(game)
 */
(function (root) {
  'use strict';
  const D = root.GLAD_DATA;
  const FACES = root.GLAD_CARD_FACES || {};
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const reduceMotion = root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches;


  // What a Sacred Coin flip means, in plain words. ctx (optional) names the killer for Furor Mortis.
  function coinVerdict(label, heads, ctx) {
    const R = D.RULES;
    const m1 = /^The Emperor's Favor for (.+)$/.exec(label);
    if (m1) {
      const n = m1[1];
      return heads
        ? { icon: '👍', title: 'THE EMPEROR SHOWS MERCY', text: `Medics rush onto the sand. ${n} is revived with ${R.reviveVita} VITA and fights on.`, tone: 'heal' }
        : { icon: '👎', title: 'THUMBS DOWN', text: `The Emperor is not impressed. ${n} is removed from the arena as the crowd boos.`, tone: 'kill' };
    }
    const m2 = /^Furor Mortis: (.+)'s revenge$/.exec(label);
    if (m2) {
      const n = m2[1], k = ctx && ctx.killer ? ctx.killer.name : 'their killer';
      return heads
        ? { icon: '⚔️', title: 'FUROR MORTIS!', text: `With a dying breath, ${n} makes one final attack on ${k}.`, tone: 'crit' }
        : { icon: '⛵', title: 'NO REVENGE', text: `${n} boards Charon's boat to Hades. There is no final attack.`, tone: 'dim' };
    }
    const h = Object.values(D.HADES).find((x) => x.name === label);
    if (h) {
      let eff = h.text.replace(/^Flip the Sacred Coin\.\s*Heads:\s*/i, '').replace(/\s*Tails:.*$/i, '');
      eff = eff.charAt(0).toUpperCase() + eff.slice(1);
      return heads
        ? { icon: '👻', title: `${h.name.toUpperCase()}`, text: `Heads: ${eff}`, tone: 'hades' }
        : { icon: '🌫️', title: 'THE UNDERWORLD STIRS…', text: `Tails: ${h.name} has no effect this time.`, tone: 'dim' };
    }
    return { icon: '🪙', title: heads ? 'HEADS' : 'TAILS', text: label, tone: heads ? 'heal' : 'kill' };
  }

  function create(opts) {
  const state = { speed: 1, slow: 1, bigOnly: false, gen: 0, game: null, figures: new Map(), enabled: true };

  // ------------------------------------------------------------------ three.js scene
  const canvas = opts.canvas;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputEncoding = THREE.sRGBEncoding;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x120c08);
  scene.fog = new THREE.Fog(0x120c08, 26, 48);
  const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 200);

  // ------------------------------------------------------------------ arena: sand, stone wall, stands, crowd
  // Sand: grain at several scales, footprints, drag and rake marks, old blood, darker under the wall.
  // The same canvas doubles as a bump map so the surface catches the light.
  function sandTextures(base = '#b8935c', blood = 1) {
    const N = 1024;
    const c = document.createElement('canvas');
    c.width = c.height = N;
    const g = c.getContext('2d');
    g.fillStyle = base;
    g.fillRect(0, 0, N, N);
    const blob = (x, y, r, col) => {
      const gr = g.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, col); gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
    };
    // broad drifts, then medium patches (drawn wrapped so the texture tiles seamlessly)
    const wrap = (fn) => { for (const dx of [-N, 0, N]) for (const dy of [-N, 0, N]) fn(dx, dy); };
    for (let i = 0; i < 40; i++) {
      const x = Math.random() * N, y = Math.random() * N, r = 120 + Math.random() * 220;
      const col = Math.random() < 0.5 ? `rgba(214,180,120,${0.12 + Math.random() * 0.12})` : `rgba(140,104,60,${0.1 + Math.random() * 0.12})`;
      wrap((dx, dy) => blob(x + dx, y + dy, r, col));
    }
    for (let i = 0; i < 260; i++) {
      const x = Math.random() * N, y = Math.random() * N, r = 14 + Math.random() * 46;
      const col = Math.random() < 0.5 ? `rgba(230,200,145,${0.08 + Math.random() * 0.1})` : `rgba(120,88,50,${0.08 + Math.random() * 0.1})`;
      wrap((dx, dy) => blob(x + dx, y + dy, r, col));
    }
    // fine grain
    for (let i = 0; i < 60000; i++) {
      const v = Math.random();
      g.fillStyle = v < 0.45 ? `rgba(95,68,38,${0.15 + Math.random() * 0.25})` : v < 0.9 ? `rgba(245,222,175,${0.12 + Math.random() * 0.25})` : `rgba(60,45,30,${0.3 + Math.random() * 0.3})`;
      const sz = Math.random() < 0.97 ? 1 + Math.random() * 1.5 : 2 + Math.random() * 2.5;
      g.fillRect(Math.random() * N, Math.random() * N, sz, sz);
    }
    // rake arcs and drag marks
    for (let i = 0; i < 26; i++) {
      g.strokeStyle = `rgba(130,96,55,${0.12 + Math.random() * 0.12})`;
      g.lineWidth = 2 + Math.random() * 3;
      const x = Math.random() * N, y = Math.random() * N, len = 80 + Math.random() * 200, a = Math.random() * Math.PI;
      for (let k = 0; k < 4; k++) { // a rake leaves parallel lines
        const o = k * 7;
        g.beginPath();
        g.moveTo(x + Math.cos(a + 1.57) * o, y + Math.sin(a + 1.57) * o);
        g.quadraticCurveTo(x + Math.cos(a) * len * 0.5 + 30, y + Math.sin(a) * len * 0.5 + o, x + Math.cos(a) * len + Math.cos(a + 1.57) * o, y + Math.sin(a) * len + Math.sin(a + 1.57) * o);
        g.stroke();
      }
    }
    // footprints: little paired ovals along wandering paths
    for (let path = 0; path < 14; path++) {
      let x = Math.random() * N, y = Math.random() * N, a = Math.random() * Math.PI * 2;
      for (let step = 0; step < 18; step++) {
        a += (Math.random() - 0.5) * 0.5;
        x += Math.cos(a) * 22; y += Math.sin(a) * 22;
        const side = step % 2 ? 1 : -1;
        g.save();
        g.translate(x + Math.cos(a + 1.57) * 6 * side, y + Math.sin(a + 1.57) * 6 * side);
        g.rotate(a);
        g.fillStyle = 'rgba(105,76,42,0.22)';
        g.beginPath(); g.ellipse(0, 0, 7, 3.6, 0, 0, Math.PI * 2); g.fill();
        g.fillStyle = 'rgba(240,215,165,0.12)';
        g.beginPath(); g.ellipse(-1, -2, 6, 1.6, 0, 0, Math.PI * 2); g.fill();
        g.restore();
      }
    }
    // old blood, soaked in
    for (let i = 0; i < 9 * blood; i++) {
      const x = Math.random() * N, y = Math.random() * N;
      for (let k = 0; k < 6; k++) blob(x + (Math.random() - 0.5) * 40, y + (Math.random() - 0.5) * 40, 6 + Math.random() * 22, `rgba(95,28,18,${0.12 + Math.random() * 0.15})`);
    }
    const map = new THREE.CanvasTexture(c);
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.repeat.set(3, 3);
    map.encoding = THREE.sRGBEncoding;
    map.anisotropy = renderer.capabilities.getMaxAnisotropy ? Math.min(8, renderer.capabilities.getMaxAnisotropy()) : 1;
    const bump = new THREE.CanvasTexture(c);
    bump.wrapS = bump.wrapT = THREE.RepeatWrapping;
    bump.repeat.set(3, 3);
    return { map, bump };
  }
  // Stone: rows of dressed blocks with mortar, weathering and a dark stain line at the bottom.
  function stoneTexture(w, h, rows, tint) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const g = c.getContext('2d');
    g.fillStyle = '#5b4a37';
    g.fillRect(0, 0, w, h);
    const rh = h / rows;
    for (let r = 0; r < rows; r++) {
      let x = r % 2 ? -rh : 0;
      while (x < w) {
        const bw = rh * (1.6 + Math.random() * 1.4);
        const l = 0.85 + Math.random() * 0.3;
        const [cr, cg, cb] = tint;
        g.fillStyle = `rgb(${cr * l | 0},${cg * l | 0},${cb * l | 0})`;
        g.fillRect(x + 2, r * rh + 2, bw - 4, rh - 4);
        for (let k = 0; k < 40; k++) { // weathering
          g.fillStyle = `rgba(${Math.random() < 0.5 ? '40,30,20' : '230,215,185'},${Math.random() * 0.12})`;
          g.fillRect(x + Math.random() * bw, r * rh + Math.random() * rh, 2 + Math.random() * 6, 1 + Math.random() * 3);
        }
        x += bw;
      }
    }
    const grad = g.createLinearGradient(0, h * 0.7, 0, h);
    grad.addColorStop(0, 'rgba(30,20,12,0)'); grad.addColorStop(1, 'rgba(30,20,12,0.55)');
    g.fillStyle = grad; g.fillRect(0, h * 0.7, w, h * 0.3);
    const t = new THREE.CanvasTexture(c);
    t.wrapS = THREE.RepeatWrapping;
    t.encoding = THREE.sRGBEncoding;
    return t;
  }

  // Timber: vertical planks with grain and nail heads (the training school's palisade).
  function woodTexture(w, h, tint) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const g = c.getContext('2d');
    const pw = 40;
    for (let x = 0; x < w; x += pw) {
      const l = 0.8 + Math.random() * 0.35, [r, gg, b] = tint;
      g.fillStyle = `rgb(${r * l | 0},${gg * l | 0},${b * l | 0})`;
      g.fillRect(x, 0, pw - 3, h);
      for (let k = 0; k < 14; k++) { g.strokeStyle = `rgba(40,25,12,${0.1 + Math.random() * 0.15})`; g.lineWidth = 1; const gx = x + 3 + Math.random() * (pw - 8); g.beginPath(); g.moveTo(gx, 0); g.bezierCurveTo(gx + 3, h * 0.3, gx - 3, h * 0.6, gx + 1, h); g.stroke(); }
      g.fillStyle = 'rgba(20,12,6,.6)'; g.fillRect(x + pw - 3, 0, 3, h);
      g.fillStyle = '#2a2018'; for (const y of [h * 0.18, h * 0.8]) { g.beginPath(); g.arc(x + pw / 2, y, 2.5, 0, Math.PI * 2); g.fill(); }
    }
    const grad = g.createLinearGradient(0, h * 0.7, 0, h);
    grad.addColorStop(0, 'rgba(30,20,12,0)'); grad.addColorStop(1, 'rgba(30,20,12,0.5)');
    g.fillStyle = grad; g.fillRect(0, h * 0.7, w, h * 0.3);
    const t = new THREE.CanvasTexture(c);
    t.wrapS = THREE.RepeatWrapping;
    t.encoding = THREE.sRGBEncoding;
    return t;
  }

  const ARENA_R = 11;
  const sand = sandTextures();
  const floor = new THREE.Mesh(new THREE.CircleGeometry(ARENA_R + 0.4, 96), new THREE.MeshStandardMaterial({ map: sand.map, bumpMap: sand.bump, bumpScale: 0.035, roughness: 1 }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);
  // the sand darkens toward the wall, where it is shaded and trampled
  const edgeShade = new THREE.Mesh(new THREE.RingGeometry(ARENA_R - 2.6, ARENA_R + 0.4, 96, 1), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { inner: { value: ARENA_R - 2.6 }, outer: { value: ARENA_R + 0.4 } },
    vertexShader: 'varying vec2 vP; void main(){ vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: 'uniform float inner; uniform float outer; varying vec2 vP; void main(){ float d = (length(vP)-inner)/(outer-inner); gl_FragColor = vec4(0.16,0.10,0.05, smoothstep(0.0,1.0,d)*0.45); }',
  }));
  edgeShade.rotation.x = -Math.PI / 2;
  edgeShade.position.y = 0.01;
  scene.add(edgeShade);

  // Arena wall: dressed stone with a bronze-coloured coping.
  const wallTex = stoneTexture(1024, 128, 3, [150, 124, 92]);
  wallTex.repeat.set(10, 1);
  const wall = new THREE.Mesh(new THREE.CylinderGeometry(ARENA_R + 0.4, ARENA_R + 0.4, 2.2, 96, 1, true), new THREE.MeshStandardMaterial({ map: wallTex, roughness: 0.95, side: THREE.BackSide }));
  wall.position.y = 1.1;
  wall.receiveShadow = true;
  scene.add(wall);
  const coping = new THREE.Mesh(new THREE.TorusGeometry(ARENA_R + 0.45, 0.12, 6, 96), new THREE.MeshStandardMaterial({ color: 0x8a6a3a, roughness: 0.6, metalness: 0.3 }));
  coping.rotation.x = Math.PI / 2;
  coping.position.y = 2.22;
  scene.add(coping);

  // Stands: stone tiers, and a crowd of little people (instanced, so hundreds cost little).
  const stepTex = stoneTexture(1024, 64, 1, [128, 106, 80]);
  stepTex.repeat.set(14, 1);
  const TIERS = 4;
  const LITE = (root.matchMedia && root.matchMedia('(max-width: 700px)').matches) || (navigator.hardwareConcurrency || 8) <= 4;
  const seats = [];
  const tierMeshes = [];
  for (let tier = 0; tier < TIERS; tier++) {
    const r = ARENA_R + 1.2 + tier * 1.3, y = 2.3 + tier * 0.9;
    const step = new THREE.Mesh(new THREE.CylinderGeometry(r + 0.6, r + 0.6, 0.35, 96, 1, true), new THREE.MeshStandardMaterial({ map: stepTex, color: 0xb0a08a, side: THREE.BackSide }));
    step.position.y = y - 0.35;
    scene.add(step);
    const tread = new THREE.Mesh(new THREE.RingGeometry(r - 0.7, r + 0.6, 96, 1), new THREE.MeshStandardMaterial({ color: 0x6e5a44, roughness: 1, side: THREE.DoubleSide }));
    tread.rotation.x = -Math.PI / 2;
    tread.position.y = y - 0.18;
    scene.add(tread);
    tierMeshes.push({ step, tread });
    // two staggered rows on each tier, packed shoulder to shoulder with uneven gaps
    for (const [row, dr] of [[0, -0.36], [1, 0.3]]) {
      if (LITE && row === 1 && tier % 2 === 0) continue; // fewer people on phones and low-powered devices
      const rr0 = r + dr;
      const count = Math.round((Math.PI * 2 * rr0) / 0.6);
      for (let k = 0; k < count; k++) {
        if (Math.random() < 0.07) continue; // the odd empty place
        const a = ((k + row * 0.5) / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.012;
        const rr = rr0 + (Math.random() - 0.5) * 0.12;
        seats.push({
          x: Math.cos(a) * rr, z: Math.sin(a) * rr, y: y - 0.2 + row * 0.06, rot: Math.atan2(-Math.cos(a), -Math.sin(a)),
          phase: Math.random() * 6, keen: 0.55 + Math.random() * 0.9, jitter: Math.random() * 0.35, h: 0.88 + Math.random() * 0.24,
          tier, row, fillRank: Math.random(), present: true,
        });
      }
    }
  }
  // Spectators: seated Romans built from smooth shapes. A shaped torso and neck, a toga draped over one
  // shoulder, folded legs, a head with a nose, and one of several hairstyles (short, bald, a bun, a veil),
  // some with beards; men, women and a few children, in the muted colours of dyed wool and linen.
  // Each has an idle habit (hands in the lap, leaning on the knees, arms crossed, chin in hand, chatting
  // to a neighbour), and some at the back of the top tier stand. Heads follow the fight. Excitement
  // spreads outward from the action, so the nearest people react first; they clap as it builds, and at
  // its peak throw their arms up, pump their fists or point at the sand. Every part is one InstancedMesh.
  const TUNICS = [0xd9cdb3, 0xc8b898, 0xb5a17e, 0xe6dcc6, 0x9a3b2a, 0x8a4a36, 0x7a2e22, 0x4e6a86, 0x5d7a94, 0xc4a24a, 0xa88a3e, 0x6f5038, 0x8a6a48, 0x6b7550, 0x5c6644, 0x3a3128, 0x5e2f4f];
  const TOGAS = [0xeee6d2, 0xe2d8c0, 0xd6ccb4, 0xeee6d2, 0xe9e0cb, 0x8a3a2a, 0x5e2f4f, 0xb89a48];
  const VEILS = [0xe2d8c0, 0x6e3a52, 0x4e6a86, 0xa88a3e, 0x8a4a36, 0x6b7550, 0x3a3128];
  const SKIN = [0xf1c8a0, 0xe6b98f, 0xdcae84, 0xcf9e76, 0xc08a5e, 0xb57d55, 0x9a6640, 0x84553a, 0x70482c];
  const HAIR = [0x1c140e, 0x2e1f14, 0x4a3020, 0x6b4a2e, 0x120c08, 0x3a2618, 0x8a6a40];
  const POSES = ['lap', 'lap', 'lean', 'lean', 'cross', 'chin', 'talk', 'talk'];
  const xf = (geo, x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) => {
    geo.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz)));
    return geo;
  };
  // torso: a lathed profile from the hips up to the neck (seated, origin on the seat)
  const torsoProfile = [[0.0, 0.08], [0.15, 0.08], [0.15, 0.16], [0.12, 0.3], [0.15, 0.44], [0.16, 0.5], [0.1, 0.55], [0.045, 0.58], [0.045, 0.64], [0, 0.64]].map(([r, y]) => new THREE.Vector2(r, y));
  const torsoGeo = xf(new THREE.LatheGeometry(torsoProfile, 10), 0, 0, 0, 0, 0, 0, 1, 1, 0.72);
  const togaGeo = xf(new THREE.CylinderGeometry(0.03, 0.05, 0.56, 6, 1), 0.02, 0.33, 0.0, 0, 0, 0.62, 1, 1, 3.6); // a broad fold from shoulder to hip
  const lapGeo = xf(new THREE.BoxGeometry(0.29, 0.13, 0.32), 0, 0.08, 0.14);
  const skirtGeo = xf(new THREE.CylinderGeometry(0.16, 0.19, 0.24, 8, 1, true), 0, -0.05, 0.27, 0, 0, 0, 1, 1, 0.55);
  const feetGeo = xf(new THREE.BoxGeometry(0.24, 0.05, 0.12), 0, -0.24, 0.33);
  // the head and everything on it share the head's matrix (a pivot at the neck)
  const headGeo = xf(new THREE.SphereGeometry(0.092, 10, 8), 0, 0.1, 0.005, 0, 0, 0, 0.95, 1.12, 1);
  const noseGeo = xf(new THREE.ConeGeometry(0.016, 0.04, 5), 0, 0.095, 0.098, Math.PI / 2, 0, 0);
  const hairShortGeo = xf(new THREE.SphereGeometry(0.097, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.52), 0, 0.115, -0.006, -0.32, 0, 0, 1, 1.1, 1.04);
  const bunGeo = xf(new THREE.SphereGeometry(0.05, 8, 6), 0, 0.15, -0.09);
  const veilGeo = xf(new THREE.SphereGeometry(0.115, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.62), 0, 0.1, -0.012, -0.35, 0, 0, 1, 1.25, 1.05);
  const beardGeo = xf(new THREE.SphereGeometry(0.07, 8, 6, 0, Math.PI * 2, Math.PI * 0.45, Math.PI * 0.55), 0, 0.085, 0.022, 0, 0, 0, 1, 1, 0.95);
  // arms: upper arm from the shoulder, forearm from the elbow (each pivots at its top), hand at the wrist
  const upperGeo = xf(new THREE.CylinderGeometry(0.036, 0.031, 0.2, 6), 0, -0.1, 0);
  const foreGeo = xf(new THREE.CylinderGeometry(0.03, 0.025, 0.19, 6), 0, -0.095, 0);
  const handGeo = xf(new THREE.SphereGeometry(0.033, 6, 5), 0, -0.21, 0, 0, 0, 0, 0.9, 1.15, 0.7);
  const N = seats.length;
  const mat = (o = {}) => new THREE.MeshStandardMaterial({ roughness: 0.92, ...o });
  const im = (geo, m) => new THREE.InstancedMesh(geo, m || mat(), N);
  const people = {
    torso: im(torsoGeo), toga: im(togaGeo, mat({ roughness: 1 })), lap: im(lapGeo), skirt: im(skirtGeo, mat({ side: THREE.DoubleSide })), feet: im(feetGeo),
    head: im(headGeo, mat({ roughness: 0.75 })), nose: im(noseGeo), hair: im(hairShortGeo), bun: im(bunGeo), veil: im(veilGeo, mat({ roughness: 1 })), beard: im(beardGeo),
    upperL: im(upperGeo), upperR: im(upperGeo), foreL: im(foreGeo), foreR: im(foreGeo), handL: im(handGeo), handR: im(handGeo),
  };
  const pick = (arr) => arr[(Math.random() * arr.length) | 0];
  const col = new THREE.Color();
  const vary = (hex, amt = 0.08) => col.set(hex).offsetHSL((Math.random() - 0.5) * 0.02, (Math.random() - 0.5) * 0.08, (Math.random() - 0.5) * amt * 2);
  const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
  seats.forEach((s, i) => {
    const tunic = pick(TUNICS), skin = pick(SKIN), hair = Math.random() < 0.12 ? 0x8a8178 : pick(HAIR);
    let toga = pick(TOGAS); if (toga === tunic) toga = 0xeee6d2;
    s.child = Math.random() < 0.06;
    s.woman = !s.child && Math.random() < 0.4;
    s.style = s.woman ? (Math.random() < 0.45 ? 'veil' : 'bun') : (s.child ? 'short' : Math.random() < 0.15 ? 'bald' : 'short');
    s.beard = !s.woman && !s.child && Math.random() < 0.35;
    s.toga = !s.child && Math.random() < 0.6;
    s.broad = s.child ? 0.75 : s.woman ? 0.86 + Math.random() * 0.1 : 0.92 + Math.random() * 0.22;
    if (s.child) s.h = 0.72;
    s.stand = s.tier === TIERS - 1 && s.row === 1 && Math.random() < 0.3;
    s.pose = s.stand ? pick(['cross', 'hang', 'hang']) : pick(POSES);
    s.pointer = Math.random() < 0.18;
    s.talkSide = Math.random() < 0.5 ? -1 : 1;
    s.look = 0; s.lookPitch = 0;
    for (const k of ['torso', 'upperL', 'upperR', 'lap', 'skirt']) people[k].setColorAt(i, vary(tunic));
    people.toga.setColorAt(i, vary(toga, 0.05));
    people.feet.setColorAt(i, vary(0x5b3a22));
    const sk = vary(skin, 0.04).clone();
    for (const k of ['head', 'nose', 'foreL', 'foreR', 'handL', 'handR']) people[k].setColorAt(i, sk);
    for (const k of ['hair', 'bun', 'beard']) people[k].setColorAt(i, col.set(hair));
    people.veil.setColorAt(i, vary(pick(VEILS)));
    // unused parts are scaled to nothing once, and never touched again
    if (!s.toga) people.toga.setMatrixAt(i, ZERO);
    if (s.style !== 'bun') people.bun.setMatrixAt(i, ZERO);
    if (s.style !== 'veil') people.veil.setMatrixAt(i, ZERO);
    if (s.style !== 'short') people.hair.setMatrixAt(i, ZERO);
    if (!s.beard) people.beard.setMatrixAt(i, ZERO);
  });
  for (const m of Object.values(people)) { m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.castShadow = false; scene.add(m); }
  const BODY = ['torso', 'lap', 'skirt', 'feet'];
  const HEAD = ['head', 'nose'];
  const dummy = new THREE.Object3D();
  const loc = new THREE.Object3D();
  const headM = new THREE.Matrix4(), upM = new THREE.Matrix4(), foreM = new THREE.Matrix4();
  let crowdExcite = 0; // 0 calm … 1 on their feet
  function cheer(level) { crowdExcite = Math.max(crowdExcite, level); }
  // the recent history of the crowd's excitement, in 50 ms steps, so that each person can react a little late
  const HIST = new Float32Array(48);
  let histT = 0;
  let crowdTick = 0;
  const lookAt = new THREE.Vector3();
  // calm arm poses: [shoulder forward, shoulder out, elbow bend, forearm inward] for the left (−1) and right (+1) arm
  function calmArm(s, side, now) {
    switch (s.pose) {
      case 'lean': return [-0.75, 0.15, -0.85, 0.25];
      case 'cross': return [-0.4, 0.22, -1.45, 1.15];
      case 'hang': return [0.02, 0.1, -0.15, 0];
      case 'chin': return side === 1 ? [-0.75, 0.1, -2.45, 0.35] : [-0.35, 0.12, -1.2, 0];
      case 'talk': {
        const on = Math.sin(now / 2300 + s.phase) > 0.2;
        return side === s.talkSide && on ? [-0.6, 0.25, -1.4 + Math.sin(now / 260 + s.phase) * 0.35, 0.1] : [-0.35, 0.12, -1.2, 0];
      }
      default: return [-0.35, 0.12, -1.2, 0];
    }
  }
  function animateCrowd(now, dt) {
    crowdExcite = Math.max(0, crowdExcite - dt * 0.3);
    histT += dt;
    while (histT >= 0.05) { histT -= 0.05; HIST.copyWithin(1, 0); HIST[0] = crowdExcite; }
    let any = 0; for (let h = 0; h < HIST.length; h++) any = Math.max(any, HIST[h]);
    if (any < 0.02 && (crowdTick++ % 2)) return; // a calm crowd: update every other frame
    lookAt.copy(cam.focus ? cam.focus.target : curTarget);
    const follow = Math.min(1, dt * 3);
    seats.forEach((s, i) => {
      if (!s.present) return; // hidden by the arena's theme (matrices zeroed when the theme was applied)
      const fidget = reduceMotion ? 0 : Math.sin(now / 1300 + s.phase) * 0.03;
      // excitement reaches people further from the action a little later
      const dx = lookAt.x - s.x, dz = lookAt.z - s.z;
      const delay = Math.sqrt(dx * dx + dz * dz) * 0.035 + s.jitter;
      const k = HIST[Math.min(HIST.length - 1, (delay / 0.05) | 0)] * s.keen;
      const rise = reduceMotion ? (s.stand ? 1 : 0) : Math.min(1, (s.stand ? 1 : 0) + k * 1.7); // 0 seated … 1 standing
      const jump = reduceMotion ? 0 : k * Math.max(0, Math.sin(now / 150 + s.phase)) * 0.16;
      const lean = s.pose === 'lean' ? 0.3 * (1 - Math.min(1, k * 2)) : 0;
      dummy.position.set(s.x, s.y + rise * 0.17 + jump, s.z);
      dummy.rotation.set(-rise * 0.08 + lean + fidget * 0.5, s.rot, fidget * 0.4);
      dummy.scale.set(s.broad, s.h, s.broad);
      dummy.updateMatrix();
      for (const b of BODY) people[b].setMatrixAt(i, dummy.matrix);
      if (s.toga) people.toga.setMatrixAt(i, dummy.matrix);
      // the head turns toward the action (within what a neck allows), or to a neighbour while chatting
      let want = Math.atan2(dx, dz) - s.rot;
      want = Math.atan2(Math.sin(want), Math.cos(want));
      if (s.pose === 'talk' && k < 0.15 && Math.sin(now / 2300 + s.phase) > 0.2) want = s.talkSide * 1.0;
      want = Math.max(-1.1, Math.min(1.1, want));
      s.look += (want - s.look) * follow;
      const pitchWant = (s.pose === 'chin' ? 0.42 : s.pose === 'lean' ? 0.15 : 0.32) - k * 0.25 - lean * 0.6;
      s.lookPitch += ((reduceMotion ? 0.3 : pitchWant) - s.lookPitch) * follow;
      loc.position.set(0, 0.6, 0.0);
      loc.rotation.set(s.lookPitch, s.look, fidget);
      loc.scale.set(1, 1, 1);
      loc.updateMatrix();
      headM.multiplyMatrices(dummy.matrix, loc.matrix);
      for (const h of HEAD) people[h].setMatrixAt(i, headM);
      if (s.style === 'short') people.hair.setMatrixAt(i, headM);
      else if (s.style === 'bun') people.bun.setMatrixAt(i, headM);
      else if (s.style === 'veil') people.veil.setMatrixAt(i, headM);
      if (s.beard) people.beard.setMatrixAt(i, headM);
      // arms: the person's habit → clapping → arms up (or pointing at the sand)
      const clap = reduceMotion ? 0 : Math.min(1, Math.max(0, (k - 0.12) * 4)) * (1 - Math.min(1, Math.max(0, (k - 0.45) * 3)));
      const up = reduceMotion ? 0 : Math.min(1, Math.max(0, (k - 0.45) * 3));
      const calm = 1 - clap - up;
      const beat = Math.sin(now / 105 + s.phase);
      for (const [U, F, H, side] of [[people.upperL, people.foreL, people.handL, -1], [people.upperR, people.foreR, people.handR, 1]]) {
        const [csx, csz, cex, cez] = calmArm(s, side, now);
        const point = s.pointer && side === 1;
        // shoulder
        const usx = point ? -1.45 : -0.3, usz = point ? 0.1 : 2.5 + Math.sin(now / 130 + s.phase + side) * 0.15;
        const sx = csx * calm - 1.15 * clap + usx * up;
        const sz = side * (csz * calm + usz * up) - side * clap * 0.35;
        loc.position.set(0.155 * side, 0.5, 0.0);
        loc.rotation.set(sx, point ? s.look * 0.6 * up : 0, sz);
        loc.updateMatrix();
        upM.multiplyMatrices(dummy.matrix, loc.matrix);
        U.setMatrixAt(i, upM);
        // elbow
        const uex = point ? -0.05 : -(0.25 + Math.max(0, beat) * 0.6);
        const ex = cex * calm - 0.9 * clap + uex * up;
        const ez = side * (-cez * calm + clap * (-0.55 + Math.max(0, beat) * 0.35));
        loc.position.set(0, -0.2, 0);
        loc.rotation.set(ex, 0, ez);
        loc.updateMatrix();
        foreM.multiplyMatrices(upM, loc.matrix);
        F.setMatrixAt(i, foreM);
        H.setMatrixAt(i, foreM);
      }
    });
    for (const m of Object.values(people)) m.instanceMatrix.needsUpdate = true;
  }

  // Light: dusk sky plus flickering torches.
  const hemi = new THREE.HemisphereLight(0x8a7055, 0x1a120c, 0.55);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xffe2b0, 0.9);
  sun.position.set(8, 18, 6);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, { left: -14, right: 14, top: 14, bottom: -14 });
  scene.add(sun);
  const torches = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.3;
    const pos = new THREE.Vector3(Math.cos(a) * (ARENA_R - 0.2), 2.6, Math.sin(a) * (ARENA_R - 0.2));
    const light = new THREE.PointLight(0xff9a3c, 0.9, 12, 2);
    light.position.copy(pos);
    scene.add(light);
    const flame = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 8), new THREE.MeshBasicMaterial({ color: 0xffb347 }));
    flame.position.copy(pos);
    scene.add(flame);
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 1, 6), new THREE.MeshStandardMaterial({ color: 0x3a2a18 }));
    post.position.set(pos.x, pos.y - 0.6, pos.z);
    scene.add(post);
    torches.push({ light, flame, post, seed: Math.random() * 10 });
  }
  let torchPower = 1;

  // ------------------------------------------------------------------ the venues: each arena of a game is fought somewhere new
  // Sky dome: a vertical gradient from the horizon to the zenith.
  const sky = new THREE.Mesh(new THREE.SphereGeometry(95, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: new THREE.Color(0x120c08) }, horizon: { value: new THREE.Color(0x2a1a10) } },
    vertexShader: 'varying float vY; void main(){ vY = normalize(position).y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: 'uniform vec3 top; uniform vec3 horizon; varying float vY; void main(){ gl_FragColor = vec4(mix(horizon, top, smoothstep(-0.05, 0.6, vY)), 1.0); }',
  }));
  scene.add(sky);
  const decor = new THREE.Group(); // banners, awning, columns, palms: rebuilt for each venue
  scene.add(decor);
  const VENUES = [
    { name: 'The Ludus of Capua', sub: 'The training yard of the gladiator school. A handful of trainers and buyers watch.',
      sand: '#c9b07a', blood: 0.3, wall: { wood: [140, 98, 58] }, step: [120, 96, 66], tread: 0x6a5238, coping: 0x5a4028,
      skyTop: 0x6d93b8, skyHorizon: 0xe0c9a0, fog: 0xd8c4a0, fogNear: 30, fogFar: 70, hemi: [0xbfd2e6, 0x4a3a28, 0.85], sun: [0xfff1d8, 1.15, [12, 20, -4]],
      torches: 0, tiers: 2, fill: 0.45, banners: [], awning: null, columns: false, palms: 0 },
    { name: 'The Amphitheatre of Pompeii', sub: 'Golden evening light over the oldest stone arena in Italy.',
      sand: '#c4945a', blood: 0.8, wall: { stone: [176, 122, 86] }, step: [160, 112, 80], tread: 0x7a5a40, coping: 0x8a6a3a,
      skyTop: 0x3b4f7a, skyHorizon: 0xf09a50, fog: 0xc98455, fogNear: 28, fogFar: 62, hemi: [0xffb27a, 0x2a1a10, 0.7], sun: [0xffb066, 1.1, [-14, 9, 8]],
      torches: 0.5, tiers: 3, fill: 0.8, banners: [0x9a2418, 0xd4a63a], awning: null, columns: false, palms: 0 },
    { name: 'The Colosseum of Rome', sub: 'Fifty thousand Romans under the great awning. The Emperor is watching.',
      sand: '#d8c49a', blood: 1, wall: { stone: [214, 204, 186] }, step: [200, 190, 172], tread: 0x9a8e7a, coping: 0xc9a24a,
      skyTop: 0x3d74b8, skyHorizon: 0xb8d0e6, fog: 0xbcd0e0, fogNear: 34, fogFar: 80, hemi: [0xdfeaff, 0x5a4a38, 0.9], sun: [0xfff6e6, 1.25, [6, 22, 10]],
      torches: 0, tiers: 4, fill: 1, banners: [0x5a1f6e, 0xd4a63a], awning: [0x9a2418, 0xf2ead8], columns: true, palms: 0 },
    { name: 'The Night Games', sub: 'Ludi nocturni: the sand lit only by torches, the crowd restless in the dark.',
      sand: '#9c7a4c', blood: 1.4, wall: { stone: [96, 84, 74] }, step: [86, 76, 68], tread: 0x3e342c, coping: 0x6a5232,
      skyTop: 0x050812, skyHorizon: 0x1a2440, fog: 0x0c1020, fogNear: 22, fogFar: 50, hemi: [0x4a5a8a, 0x120c08, 0.5], sun: [0x9fb4e0, 0.45, [-6, 20, -10]],
      torches: 1.8, tiers: 4, fill: 0.85, banners: [0x1f3a2a, 0x8a2c1f], awning: null, columns: false, palms: 0 },
    { name: 'The Arena of Carthage', sub: 'Desert heat and burning sand on the African shore.',
      sand: '#d89a55', blood: 0.7, wall: { stone: [196, 150, 98] }, step: [186, 140, 92], tread: 0x8a6440, coping: 0x14868c,
      skyTop: 0x4a8ac0, skyHorizon: 0xf2cf92, fog: 0xe8c48a, fogNear: 30, fogFar: 72, hemi: [0xffe0b0, 0x6a4020, 0.95], sun: [0xfff0c8, 1.35, [10, 24, 2]],
      torches: 0, tiers: 3, fill: 0.7, banners: [0x14868c, 0xd4a63a], awning: [0x14868c, 0xf2ead8], columns: false, palms: 8 },
  ];
  const sandCache = new Map();
  let venueIndex = -1;
  function venueFor(arenaNo) { return VENUES[(Math.max(1, arenaNo) - 1) % VENUES.length]; }
  function disposeGroup(gr) { while (gr.children.length) { const c = gr.children.pop(); c.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); }); } }
  function buildDecor(v) {
    disposeGroup(decor);
    const topR = ARENA_R + 1.2 + (v.tiers - 1) * 1.3 + 0.6, topY = 2.3 + (v.tiers - 1) * 0.9;
    // banners hanging over the arena wall
    if (v.banners.length) {
      const n = 16;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + 0.1;
        const m = new THREE.Mesh(new THREE.PlaneGeometry(0.75, 1.5), new THREE.MeshStandardMaterial({ color: v.banners[i % v.banners.length], roughness: 1, side: THREE.DoubleSide }));
        m.position.set(Math.cos(a) * (ARENA_R + 0.3), 1.45, Math.sin(a) * (ARENA_R + 0.3));
        m.lookAt(0, 1.45, 0);
        const trim = new THREE.Mesh(new THREE.PlaneGeometry(0.75, 0.12), new THREE.MeshStandardMaterial({ color: 0xd4a63a, roughness: 0.6, metalness: 0.3, side: THREE.DoubleSide }));
        trim.position.set(0, -0.62, 0.01);
        m.add(trim);
        decor.add(m);
      }
    }
    // columns along the top of the stands
    if (v.columns) {
      const n = 40, mat = new THREE.MeshStandardMaterial({ color: 0xe6dccb, roughness: 0.7 });
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        const c = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 3.2, 10), mat.clone());
        c.position.set(Math.cos(a) * (topR + 0.5), topY + 1.4, Math.sin(a) * (topR + 0.5));
        decor.add(c);
      }
      const ring = new THREE.Mesh(new THREE.TorusGeometry(topR + 0.5, 0.25, 6, 96), new THREE.MeshStandardMaterial({ color: 0xe6dccb, roughness: 0.7 }));
      ring.rotation.x = Math.PI / 2; ring.position.y = topY + 3.05;
      decor.add(ring);
    }
    // the velarium: a striped awning over the stands, open over the sand
    if (v.awning) {
      const n = 24;
      for (let i = 0; i < n; i++) {
        const a0 = (i / n) * Math.PI * 2, a1 = ((i + 1) / n) * Math.PI * 2;
        // a strip of a cone: high at the outer columns, lower toward the open centre
        const geo = new THREE.CylinderGeometry(topR + 1, ARENA_R + 0.6, 1.4, 3, 1, true, a0, a1 - a0);
        const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: v.awning[i % 2], roughness: 1, side: THREE.FrontSide })); // the funnel's underside only
        m.position.y = topY + 2.6;
        decor.add(m);
      }
    }
    // palm trees beyond the walls
    for (let i = 0; i < v.palms; i++) {
      const a = (i / v.palms) * Math.PI * 2 + 0.4, r = topR + 4 + Math.random() * 3;
      const palm = new THREE.Group();
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.3, 7, 8), new THREE.MeshStandardMaterial({ color: 0x7a5a38, roughness: 1 }));
      trunk.position.y = 3.5; trunk.rotation.z = (Math.random() - 0.5) * 0.2;
      palm.add(trunk);
      for (let k = 0; k < 7; k++) {
        const leaf = new THREE.Mesh(new THREE.ConeGeometry(0.35, 3.2, 4), new THREE.MeshStandardMaterial({ color: 0x3f6b2a, roughness: 1 }));
        leaf.position.y = 7; leaf.rotation.set(1.9, (k / 7) * Math.PI * 2, 0); leaf.translateY(1.4);
        palm.add(leaf);
      }
      palm.position.set(Math.cos(a) * r, topY - 2, Math.sin(a) * r);
      decor.add(palm);
    }
  }
  function applyVenue(arenaNo) {
    const idx = (Math.max(1, arenaNo) - 1) % VENUES.length;
    if (idx === venueIndex) return null;
    venueIndex = idx;
    const v = VENUES[idx];
    if (!sandCache.has(idx)) sandCache.set(idx, sandTextures(v.sand, v.blood));
    const sd = sandCache.get(idx);
    floor.material.map = sd.map; floor.material.bumpMap = sd.bump; floor.material.needsUpdate = true;
    const wt = v.wall.wood ? woodTexture(1024, 128, v.wall.wood) : stoneTexture(1024, 128, 3, v.wall.stone);
    wt.repeat.set(v.wall.wood ? 14 : 10, 1);
    if (wall.material.map) wall.material.map.dispose();
    wall.material.map = wt; wall.material.needsUpdate = true;
    coping.material.color.set(v.coping);
    const st = stoneTexture(1024, 64, 1, v.step); st.repeat.set(14, 1);
    tierMeshes.forEach((t, k) => {
      const show = k < v.tiers;
      t.step.visible = show; t.tread.visible = show;
      if (t.step.material.map) t.step.material.map.dispose();
      t.step.material.map = k === 0 ? st : st.clone(); t.step.material.map.needsUpdate = true; t.step.material.color.set(0xffffff); t.step.material.needsUpdate = true;
      t.tread.material.color.set(v.tread);
    });
    sky.material.uniforms.top.value.set(v.skyTop);
    sky.material.uniforms.horizon.value.set(v.skyHorizon);
    scene.background.set(v.skyHorizon);
    scene.fog.color.set(v.fog); scene.fog.near = v.fogNear; scene.fog.far = v.fogFar;
    hemi.color.set(v.hemi[0]); hemi.groundColor.set(v.hemi[1]); hemi.intensity = v.hemi[2];
    sun.color.set(v.sun[0]); sun.intensity = v.sun[1]; sun.position.set(...v.sun[2]);
    torchPower = v.torches;
    for (const t of torches) { const on = v.torches > 0; t.light.visible = on; t.flame.visible = on; t.post.visible = true; }
    // the crowd: only the tiers in use, filled to the venue's crowd size
    seats.forEach((s, i) => {
      s.present = s.tier < v.tiers && s.fillRank < v.fill;
      if (!s.present) for (const m of Object.values(people)) m.setMatrixAt(i, ZERO);
      else { // parts a person never wears stay hidden
        if (!s.toga) people.toga.setMatrixAt(i, ZERO);
        if (s.style !== 'bun') people.bun.setMatrixAt(i, ZERO);
        if (s.style !== 'veil') people.veil.setMatrixAt(i, ZERO);
        if (s.style !== 'short') people.hair.setMatrixAt(i, ZERO);
        if (!s.beard) people.beard.setMatrixAt(i, ZERO);
      }
    });
    for (const m of Object.values(people)) m.instanceMatrix.needsUpdate = true;
    crowdTick = 0;
    buildDecor(v);
    clearStains(); // fresh sand for a new venue
    return v;
  }

  // ------------------------------------------------------------------ figures (paper miniatures)
  const loader = new THREE.TextureLoader();
  const texCache = new Map();
  // Crop the figure out of the card's art box (fractions of the card image).
  const CROP = { default: [0.25, 0.75, 0.235, 0.635], velox: [0.3, 0.86, 0.235, 0.635], debilis: [0.22, 0.86, 0.3, 0.635] };
  function cardTexture(key) {
    if (texCache.has(key)) return texCache.get(key);
    const src = FACES[key];
    const t = src ? loader.load(src) : null;
    if (t) {
      const [x0, x1, y0, y1] = CROP[key] || CROP.default;
      t.offset.set(x0, 1 - y1);
      t.repeat.set(x1 - x0, y1 - y0);
      t.encoding = THREE.sRGBEncoding;
    }
    texCache.set(key, t);
    return t;
  }

  // Each Gladiator's base has its own colour (also used on their name label).
  const BASE_COLORS = [0xb3261e, 0x2456b3, 0x1f8a4c, 0xd4a017, 0x7b3fa8, 0x14868c];
  const BASE_CSS = ['#b3261e', '#2456b3', '#1f8a4c', '#d4a017', '#7b3fa8', '#14868c'];
  function seatPosition(i, n) {
    const a = (i / n) * Math.PI * 2 - Math.PI / 2;
    const r = n <= 2 ? 3.2 : 4.6;
    return new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r);
  }

  function makeFigure(p, i, n) {
    const group = new THREE.Group();
    const home = seatPosition(i, n);
    group.position.copy(home);
    const W = 1.7, H = 2.05;
    const frame = new THREE.Mesh(new THREE.PlaneGeometry(W + 0.14, H + 0.14), new THREE.MeshStandardMaterial({ color: 0x241d33, roughness: 0.6 }));
    frame.position.y = H / 2 + 0.25;
    frame.castShadow = true;
    const art = new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, emissive: 0x000000 }));
    art.position.set(0, H / 2 + 0.25, 0.01);
    const back = new THREE.Mesh(new THREE.PlaneGeometry(W + 0.14, H + 0.14), new THREE.MeshStandardMaterial({ color: 0x5b3a1c, roughness: 0.9 }));
    back.position.set(0, H / 2 + 0.25, -0.01);
    back.rotation.y = Math.PI;
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.85, 0.22, 32), new THREE.MeshStandardMaterial({ color: BASE_COLORS[i % BASE_COLORS.length], roughness: 0.45, metalness: 0.25 }));
    base.position.y = 0.11;
    base.castShadow = true;
    base.receiveShadow = true;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.8, 0.04, 6, 32), new THREE.MeshStandardMaterial({ color: 0xd4a63a, metalness: 0.6, roughness: 0.4, emissive: 0x000000 }));
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.23;
    const card = new THREE.Group();
    card.add(frame, art, back);
    group.add(base, ring, card);
    scene.add(group);
    const hud = document.createElement('div');
    hud.className = 'hud';
    opts.huds.appendChild(hud);
    hud.style.setProperty('--pc', BASE_CSS[i % BASE_CSS.length]);
    const fig = { p, group, card, art, ring, home, hud, key: null, glad: undefined, fallen: false };
    setFigureGladiator(fig);
    return fig;
  }

  function setFigureGladiator(fig) {
    const glad = fig.p.glad || null;
    if (glad === fig.glad) return;
    fig.glad = glad;
    const key = glad ? glad.key : null;
    fig.key = key;
    const t = key ? cardTexture(key) : null;
    fig.art.material.map = t;
    fig.art.material.color.set(t ? 0xffffff : 0x7a6a55);
    fig.art.material.needsUpdate = true;
    fig.fallen = false;
    fig.card.rotation.set(0, 0, 0);
    fig.card.position.set(0, 0, 0);
    fig.art.material.color.set(0xffffff);
    fig.group.visible = true;
  }

  function syncFigures() {
    const g = state.game;
    if (!g) return;
    if (g.arena && g.arena !== state.venueArena) {
      state.venueArena = g.arena;
      const v = applyVenue(g.arena);
      if (v && state.enabled) banner(`ARENA ${g.arena} · ${esc(v.name.toUpperCase())}`, esc(v.sub), 'coin', Math.max(2500, 4000 * state.speed));
    }
    const n = g.players.length;
    g.players.forEach((p, i) => {
      let fig = state.figures.get(p);
      if (!fig) { fig = makeFigure(p, i, n); state.figures.set(p, fig); }
      setFigureGladiator(fig);
    });
    updateHuds();
  }

  // ------------------------------------------------------------------ HUD (DOM labels over figures)
  const tmpV = new THREE.Vector3();
  function project(v) {
    tmpV.copy(v).project(camera);
    const r = canvas.getBoundingClientRect();
    return { x: (tmpV.x * 0.5 + 0.5) * r.width, y: (-tmpV.y * 0.5 + 0.5) * r.height, behind: tmpV.z > 1 };
  }
  function updateHuds() {
    const g = state.game;
    if (!g) return;
    for (const fig of state.figures.values()) {
      const p = fig.p;
      if (!p.glad) { fig.hud.hidden = true; continue; }
      const gd = D.GLADIATORS[p.glad.key];
      const pct = Math.max(0, p.glad.vita / p.glad.max);
      const cls = pct > 0.6 ? 'hi' : pct > 0.3 ? 'mid' : 'lo';
      let laurels = '';
      for (let i = 0; i < g.laurelsToWin; i++) laurels += i < p.laurels ? '🌿' : '<span class="off">◯</span>';
      const html = `<div class="hn">${esc(p.name)} <span class="lr">${laurels}</span></div><div class="hg">${esc(gd.name)}${p.glad.alive ? '' : ' · <span class="dead">in Hades</span>'}</div><div class="hb"><i class="${cls}" style="width:${pct * 100}%"></i><b>${p.glad.vita}</b></div>`;
      if (fig.hud.dataset.h !== html) { fig.hud.innerHTML = html; fig.hud.dataset.h = html; }
      fig.hud.classList.toggle('active', g.active === p);
      fig.hud.classList.toggle('gone', !p.glad.alive);
    }
  }
  function placeHuds() {
    const items = [];
    for (const fig of state.figures.values()) {
      const top = fig.group.position.clone().add(new THREE.Vector3(0, fig.fallen ? 0.9 : 2.85, 0));
      const s = project(top);
      fig.hud.hidden = s.behind || !fig.p.glad;
      if (!fig.hud.hidden) items.push({ fig, x: s.x, y: s.y, w: fig.hud.offsetWidth || 130, h: fig.hud.offsetHeight || 52 });
    }
    items.sort((a, b) => b.y - a.y);
    const placed = [];
    for (const it of items) {
      let y = it.y;
      for (let guard = 0; guard < 8; guard++) {
        const hit = placed.find((p) => Math.abs(p.x - it.x) < (p.w + it.w) / 2 + 4 && Math.abs(p.y - y) < (p.h + it.h) / 2 + 2);
        if (!hit) break;
        y = hit.y - (hit.h + it.h) / 2 - 4;
      }
      placed.push({ x: it.x, y, w: it.w, h: it.h });
      it.fig.hud.style.transform = `translate(${it.x}px, ${y}px) translate(-50%, -100%)`;
    }
    for (const f of floats) placeFloat(f);
  }

  // Floating text over a figure ("−35", "DODGE", "SPARED!").
  // Floating texts follow their figure as the camera moves.
  const floats = [];
  function floatText(fig, text, cls) {
    const el = document.createElement('div');
    el.className = `float ${cls || ''}`;
    el.textContent = text;
    opts.huds.appendChild(el);
    const f = { el, fig };
    floats.push(f);
    placeFloat(f);
    setTimeout(() => { el.remove(); floats.splice(floats.indexOf(f), 1); }, 1600);
  }
  function placeFloat(f) {
    const s = project(f.fig.group.position.clone().add(new THREE.Vector3(0, f.fig.fallen ? 0.6 : 2.2, 0)));
    f.el.style.left = s.x + 'px';
    f.el.style.top = s.y + 'px';
  }

  function banner(text, sub, cls, ms) {
    const el = opts.banner;
    el.className = `banner show ${cls || ''}`;
    el.innerHTML = `<div class="bt">${text}</div>${sub ? `<div class="bs">${sub}</div>` : ''}`;
    clearTimeout(banner.t);
    banner.t = setTimeout(() => { el.className = 'banner'; }, ms || Math.max(900, 1500 * state.speed));
  }

  // ------------------------------------------------------------------ animation helpers
  const live = (gen) => gen === state.gen;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms * state.speed));
  const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
  function tween(ms, fn) {
    const dur = ms * state.speed * state.slow;
    if (dur < 16) { fn(1); return Promise.resolve(); }
    return new Promise((resolve) => {
      const t0 = performance.now();
      const step = (now) => {
        const t = Math.min(1, (now - t0) / dur);
        fn(t);
        if (t < 1) requestAnimationFrame(step); else resolve();
      };
      requestAnimationFrame(step);
    });
  }

  // Camera: slow orbit when idle; focuses on the action during attacks.
  const cam = { yaw: 0.6, dist: 17, height: 9, target: new THREE.Vector3(0, 1, 0), focus: null, auto: !reduceMotion, drag: null };
  function setFocus(a, b) {
    if (!a) { cam.focus = null; return; }
    const pa = a.group.position, pb = b ? b.group.position : pa;
    const mid = pa.clone().add(pb).multiplyScalar(0.5);
    const dir = pb.clone().sub(pa);
    const side = Math.atan2(dir.x, dir.z) + Math.PI / 2;
    // Camera stands inside the arena on the far side of the centre from the fight, above head height,
    // so no figure can block the view or fill the screen.
    const span = pa.distanceTo(pb);
    const away = mid.clone().setY(0);
    if (away.lengthSq() < 0.5) away.set(Math.sin(side), 0, Math.cos(side));
    away.normalize();
    const pos = mid.clone().setY(0).sub(away.multiplyScalar(5 + span * 0.6)).setY(6.5 + span * 0.3);
    cam.focus = { target: mid.setY(1.3), pos };
  }

  async function lunge(att, tgt, auto) {
    const from = att.home.clone(), to = tgt.group.position.clone();
    const dir = to.clone().sub(from);
    const len = dir.length();
    const stop = from.clone().add(dir.multiplyScalar(Math.max(0, (len - 1.6) / len)));
    await tween(auto ? 700 : 520, (t) => att.group.position.lerpVectors(from, stop, ease(t)));
  }
  async function retreat(att) {
    const from = att.group.position.clone();
    await tween(420, (t) => att.group.position.lerpVectors(from, att.home, ease(t)));
  }
  async function shake(fig, color) {
    const base = fig.home.clone();
    fig.art.material.emissive.set(color || 0x9a1a10);
    await tween(360, (t) => {
      const k = (1 - t) * 0.18;
      fig.group.position.set(base.x + (Math.random() - 0.5) * k, 0, base.z + (Math.random() - 0.5) * k);
      fig.art.material.emissiveIntensity = 1 - t;
    });
    fig.group.position.copy(base);
    fig.art.material.emissive.set(0x000000);
  }
  async function sidestep(fig) {
    const base = fig.home.clone();
    const side = new THREE.Vector3(-base.z, 0, base.x).normalize().multiplyScalar(0.9);
    await tween(220, (t) => fig.group.position.copy(base.clone().add(side.clone().multiplyScalar(Math.sin(t * Math.PI)))));
    fig.group.position.copy(base);
  }
  async function layDown(fig, instant) {
    fig.falling = true;
    const go = (t) => {
      fig.card.rotation.x = -Math.PI / 2 * ease(t);
      fig.card.position.set(0, 0.06 * t, 0);
      const g = 1 - 0.55 * t;
      fig.art.material.color.setRGB(g, g, g);
    };
    if (instant) go(1); else await tween(700, go);
    fig.fallen = true;
    fig.falling = false;
  }
  async function standUp(fig) {
    await tween(600, (t) => {
      fig.card.rotation.x = -Math.PI / 2 * (1 - ease(t));
      fig.card.position.set(0, 0.06 * (1 - t), 0);
      const g = 0.45 + 0.55 * t;
      fig.art.material.color.setRGB(g, g, g);
    });
    fig.fallen = false;
  }
  async function glow(fig, color, ms) {
    fig.ring.material.emissive.set(color);
    await tween(ms || 900, (t) => { fig.ring.material.emissiveIntensity = Math.sin(t * Math.PI) * 1.5; });
    fig.ring.material.emissive.set(0x000000);
  }

  // Sacred Coin: a gold coin that flips above the arena centre.
  const coin = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 0.08, 32), [
    new THREE.MeshStandardMaterial({ color: 0xb8892a, metalness: 0.5, roughness: 0.35, emissive: 0x5a3c08 }),
    new THREE.MeshStandardMaterial({ color: 0xf0c95c, metalness: 0.5, roughness: 0.3, emissive: 0x7a5a10 }),
    new THREE.MeshStandardMaterial({ color: 0xcfcfcf, metalness: 0.5, roughness: 0.3, emissive: 0x444444 }),
  ]);
  coin.visible = false;
  scene.add(coin);
  if (root.GLAD_COIN) { // the real coin's faces as discs on each side: Heads on top, Tails underneath
    for (const [src, up] of [[root.GLAD_COIN.heads, 1], [root.GLAD_COIN.tails, -1]]) {
      const t = loader.load(src);
      t.encoding = THREE.sRGBEncoding;
      const face = new THREE.Mesh(new THREE.CircleGeometry(0.53, 40), new THREE.MeshStandardMaterial({ map: t, metalness: 0.35, roughness: 0.4, emissive: 0x1a1004 }));
      face.rotation.x = -up * Math.PI / 2; // faces +y (Heads) or -y (Tails)
      face.position.y = up * 0.042;
      coin.add(face);
    }
  }

  // The Sacred Coin flips in slow motion: the camera moves in, the edges darken, and the coin lands
  // tilted toward the camera so the face that came up is easy to read.
  async function flipCoin(heads) {
    const yaw = Math.atan2(camera.position.x, camera.position.z);
    const toCam = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
    coin.visible = true;
    coin.rotation.order = 'YXZ';
    coin.rotation.set(0, yaw, 0);
    coin.scale.setScalar(1.5);
    const slow = !reduceMotion;
    if (slow) {
      state.slow = 2.2;
      document.body.classList.add('coinmo');
      cam.focus = { target: new THREE.Vector3(0, 2.6, 0), pos: toCam.clone().multiplyScalar(6.5).setY(4.4) };
      play('heartbeat');
    }
    const end = (heads ? 0 : Math.PI) + 0.6; // + tilt toward the camera
    const turns = 5 * Math.PI * 2;
    await tween(1100, (t) => {
      const e = ease(t);
      coin.position.set(0, 2.1 + Math.sin(t * Math.PI) * 1.5, 0); // rises, spins, settles in the air above the fighters
      coin.rotation.x = (turns + end) * e;
    });
    if (slow) play('heartbeat');
    await wait(slow ? 1000 : 350);
    state.slow = 1;
    document.body.classList.remove('coinmo');
    if (slow) cam.focus = null;
    coin.visible = false;
    coin.scale.setScalar(1);
  }

  // Stones and arrows falling from the stands.
  const missiles = [];
  async function volley(kind, targets) {
    const geo = kind === 'arrows' ? new THREE.CylinderGeometry(0.025, 0.025, 0.9, 5) : new THREE.DodecahedronGeometry(0.14);
    const mat = new THREE.MeshStandardMaterial({ color: kind === 'arrows' ? 0x2a1d10 : 0x8c8273, roughness: 1 });
    const shots = [];
    for (const fig of targets) {
      for (let k = 0; k < (kind === 'arrows' ? 5 : 4); k++) {
        const m = new THREE.Mesh(geo, mat);
        const a = Math.random() * Math.PI * 2;
        const from = new THREE.Vector3(Math.cos(a) * (ARENA_R + 3), 6 + Math.random() * 2, Math.sin(a) * (ARENA_R + 3));
        const to = fig.group.position.clone().add(new THREE.Vector3((Math.random() - 0.5) * 1.2, 0.4 + Math.random(), (Math.random() - 0.5) * 1.2));
        m.position.copy(from);
        scene.add(m);
        shots.push({ m, from, to, delay: Math.random() * 0.35 });
        missiles.push(m);
      }
    }
    await tween(900, (t) => {
      for (const s of shots) {
        const u = Math.max(0, Math.min(1, (t - s.delay) / (1 - s.delay)));
        s.m.position.lerpVectors(s.from, s.to, u);
        s.m.position.y += Math.sin(u * Math.PI) * 2.5;
        if (kind === 'arrows') s.m.lookAt(s.to);
        if (kind === 'arrows') s.m.rotateX(Math.PI / 2);
      }
    });
    setTimeout(() => { for (const s of shots) { scene.remove(s.m); } }, 600 * state.speed);
  }

  // Pack Hunt: two hound cut-outs charge across the sand.
  async function packHunt(att, tgt) {
    const keys = ['canis', att.p.glad.equipped.some((c) => c.key === 'cerberus') ? 'cerberus' : 'canis'];
    const dogs = keys.map((k, i) => {
      const t = cardTexture(k === 'cerberus' ? 'cerberus' : 'canis');
      const m = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 1.0), new THREE.MeshStandardMaterial({ map: t, side: THREE.DoubleSide }));
      if (t) { t.offset.set(0.1, 1 - 0.64); t.repeat.set(0.8, 0.41); }
      const side = i === 0 ? 1 : -1;
      const start = att.group.position.clone().add(new THREE.Vector3(side * 1.2, 0.6, side * 1.2));
      m.position.copy(start);
      scene.add(m);
      return { m, start };
    });
    banner('PACK HUNT!', `${esc(att.p.name)}'s hounds strike · +${D.RULES.packBonus} damage, armor ignored`, 'pack');
    play('growl'); cheer(0.6);
    const end = tgt.group.position.clone().setY(0.6);
    await tween(700, (t) => {
      for (const d of dogs) {
        d.m.position.lerpVectors(d.start, end, ease(t));
        d.m.position.y = 0.6 + Math.abs(Math.sin(t * Math.PI * 4)) * 0.35;
        d.m.lookAt(camera.position);
      }
    });
    for (const d of dogs) scene.remove(d.m);
  }


  // ------------------------------------------------------------------ sound: the shared GladSfx module (js/sfx.js)
  const SFX = root.GladSfx || { on: false, play() {}, strike() {}, excite() {}, toggle() { return 'unsupported'; } };
  function play(name, ...args) { SFX.play(name, ...args); }


  // ------------------------------------------------------------------ flying weapons, sparks and slow motion
  // The square of each card's illustration (fractions of the card image): the art box's full height,
  // centred horizontally. Shared by the flying weapon pictures and the attack summary tiles.
  const ART_SQUARE = { x: 0.2275, y: 0.235, w: 0.545, h: 0.40 };
  const iconCache = new Map();
  function weaponIcon(key) {
    if (iconCache.has(key)) return iconCache.get(key);
    const N = 256, B = 10;
    const c = document.createElement('canvas');
    c.width = c.height = N;
    const g = c.getContext('2d');
    const tex = new THREE.CanvasTexture(c);
    tex.encoding = THREE.sRGBEncoding;
    const frame = () => { g.lineWidth = B; g.strokeStyle = '#d4a63a'; g.strokeRect(B / 2, B / 2, N - B, N - B); g.lineWidth = 2; g.strokeStyle = '#241d33'; g.strokeRect(B + 1, B + 1, N - 2 * B - 2, N - 2 * B - 2); tex.needsUpdate = true; };
    g.fillStyle = '#2b2018'; g.fillRect(0, 0, N, N);
    if (FACES[key]) {
      const img = new Image();
      img.onload = () => {
        const W = img.naturalWidth, H = img.naturalHeight;
        g.drawImage(img, W * ART_SQUARE.x, H * ART_SQUARE.y, W * ART_SQUARE.w, H * ART_SQUARE.h, B, B, N - 2 * B, N - 2 * B);
        frame();
      };
      img.src = FACES[key];
    } else { // fists
      g.font = '140px serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('👊', N / 2, N / 2 + 8);
    }
    frame();
    iconCache.set(key, tex);
    return tex;
  }
  function strikeKeys(p) {
    const ws = p.glad.equipped.filter((c) => D.CARDS[c.key].type === 'weapon').map((c) => c.key);
    return ws.length ? ws : ['fists'];
  }
  // Blood: a spray of droplets from the wounded fighter, and stains left on the sand that stay for the rest
  // of the arena (cleared when the venue changes). Killing blows spray and stain more.
  const stains = new THREE.Group();
  scene.add(stains);
  const splatTex = [];
  function makeSplat() {
    const N = 128, c = document.createElement('canvas');
    c.width = c.height = N;
    const g = c.getContext('2d');
    const blob = (x, y, r, a) => { g.fillStyle = `rgba(110,10,8,${a})`; g.beginPath(); g.ellipse(x, y, r, r * (0.7 + Math.random() * 0.5), Math.random() * 3, 0, Math.PI * 2); g.fill(); };
    for (let i = 0; i < 7; i++) blob(N / 2 + (Math.random() - 0.5) * 30, N / 2 + (Math.random() - 0.5) * 30, 10 + Math.random() * 16, 0.55);
    for (let i = 0; i < 26; i++) { const a = Math.random() * Math.PI * 2, d = 25 + Math.random() * 35; blob(N / 2 + Math.cos(a) * d, N / 2 + Math.sin(a) * d, 1.5 + Math.random() * 4, 0.7); }
    const t = new THREE.CanvasTexture(c);
    t.encoding = THREE.sRGBEncoding;
    return t;
  }
  function stain(x, z, size) {
    if (!splatTex.length) for (let i = 0; i < 4; i++) splatTex.push(makeSplat());
    const m = new THREE.Mesh(new THREE.PlaneGeometry(size, size), new THREE.MeshStandardMaterial({ map: splatTex[(Math.random() * splatTex.length) | 0], transparent: true, depthWrite: false, roughness: 0.35, opacity: 0 }));
    m.rotation.set(-Math.PI / 2, 0, Math.random() * Math.PI * 2);
    m.position.set(x, 0.012 + stains.children.length * 0.0004, z);
    stains.add(m);
    tween(500, (t) => { m.material.opacity = 0.85 * t; }); // soaks in
    while (stains.children.length > 80) { const o = stains.children.shift(); o.geometry.dispose(); o.material.dispose(); }
  }
  function clearStains() { while (stains.children.length) { const o = stains.children.pop(); o.geometry.dispose(); o.material.dispose(); } }
  function bleed(fig, from, kill) {
    const pos = fig.group.position.clone().setY(1.3);
    const away = pos.clone().sub(from).setY(0).normalize(); // the spray flies on, away from the blow
    const count = kill ? 70 : 34;
    const geo = new THREE.BufferGeometry();
    const pts = new Float32Array(count * 3), vel = [];
    for (let i = 0; i < count; i++) {
      pts.set([pos.x, pos.y, pos.z], i * 3);
      vel.push(new THREE.Vector3(away.x * (1 + Math.random() * 2.5) + (Math.random() - 0.5) * 1.6, 0.6 + Math.random() * 2.2, away.z * (1 + Math.random() * 2.5) + (Math.random() - 0.5) * 1.6));
    }
    geo.setAttribute('position', new THREE.BufferAttribute(pts, 3));
    const mat = new THREE.PointsMaterial({ color: 0x8a0d08, size: kill ? 0.13 : 0.1, transparent: true });
    const p = new THREE.Points(geo, mat);
    scene.add(p);
    const landed = new Set();
    tween(kill ? 900 : 650, (t) => {
      const T = t * 1.1;
      for (let i = 0; i < count; i++) {
        const v = vel[i];
        const y = pos.y + v.y * T - 4.9 * T * T;
        pts[i * 3] = pos.x + v.x * T; pts[i * 3 + 2] = pos.z + v.z * T;
        pts[i * 3 + 1] = Math.max(0.02, y);
        if (y <= 0.02 && !landed.has(i)) { landed.add(i); if (i % (kill ? 6 : 9) === 0) stain(pts[i * 3], pts[i * 3 + 2], 0.25 + Math.random() * 0.35); }
      }
      geo.attributes.position.needsUpdate = true;
      mat.opacity = t < 0.75 ? 1 : 1 - (t - 0.75) * 4;
    }).then(() => { scene.remove(p); geo.dispose(); mat.dispose(); });
    // the pool under the fighter
    stain(pos.x + away.x * 0.5 + (Math.random() - 0.5) * 0.4, pos.z + away.z * 0.5 + (Math.random() - 0.5) * 0.4, kill ? 1.6 : 0.6 + Math.random() * 0.4);
  }

  function sparks(pos, color, count = 22) {
    const geo = new THREE.BufferGeometry();
    const pts = new Float32Array(count * 3), vel = [];
    for (let i = 0; i < count; i++) {
      pts.set([pos.x, pos.y, pos.z], i * 3);
      vel.push(new THREE.Vector3((Math.random() - 0.5) * 3, Math.random() * 2.5, (Math.random() - 0.5) * 3));
    }
    geo.setAttribute('position', new THREE.BufferAttribute(pts, 3));
    const mat = new THREE.PointsMaterial({ color, size: 0.12, transparent: true });
    const p = new THREE.Points(geo, mat);
    scene.add(p);
    tween(420, (t) => {
      for (let i = 0; i < count; i++) {
        const v = vel[i];
        pts[i * 3] = pos.x + v.x * t; pts[i * 3 + 1] = pos.y + v.y * t - 2.5 * t * t; pts[i * 3 + 2] = pos.z + v.z * t;
      }
      geo.attributes.position.needsUpdate = true;
      mat.opacity = 1 - t;
    }).then(() => { scene.remove(p); geo.dispose(); mat.dispose(); });
  }
  // The attacker's weapons fly at the target: they strike home on a hit, sail past on a miss.
  async function flyWeapons(att, tgt, { hit, heavy, kill }) {
    const keys = strikeKeys(att.p);
    const from = att.group.position.clone().setY(3.1); // above the fighters' heads, so nothing hides it
    const to = tgt.group.position.clone().setY(2.7);
    const sideDir = new THREE.Vector3().subVectors(to, from).cross(new THREE.Vector3(0, 1, 0)).normalize();
    const sprites = keys.map((k, i) => {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: weaponIcon(k), transparent: true }));
      sp.scale.setScalar(0.6);
      sp.position.copy(from);
      scene.add(sp);
      const off = (i - (keys.length - 1) / 2) * 1.2;
      const end = hit ? to.clone().add(sideDir.clone().multiplyScalar(off * 0.4)) : to.clone().add(sideDir.clone().multiplyScalar(1.8 + off)).setY(1.1);
      return { sp, start: from.clone().add(sideDir.clone().multiplyScalar(off)), end, spin: (i % 2 ? -1 : 1) * (kill ? 0.5 : 0.8), size: kill ? 2.1 : 1.7 };
    });
    play('whoosh', kill);
    await tween(kill ? 900 : 700, (t) => {
      for (const s of sprites) {
        s.sp.position.lerpVectors(s.start, s.end, ease(t));
        s.sp.position.y += Math.sin(t * Math.PI) * 0.9;
        s.sp.material.rotation = s.spin * t * Math.PI;
        s.sp.scale.setScalar(0.6 + (s.size - 0.6) * Math.min(1, t * 1.6)); // grows as it flies
      }
    });
    if (hit) {
      SFX.strike(keys, { hit: true, swing: false, heavy, kill, armored: state.game && state.game.totalDef(tgt.p) > 0 });
      sparks(to, kill ? 0xff5a3a : 0xffd37a, kill ? 40 : 22);
    } else play('swish');
    await tween(320, (t) => { for (const s of sprites) { s.sp.material.opacity = 1 - t; if (!hit) s.sp.position.y -= 0.02; } });
    for (const s of sprites) { scene.remove(s.sp); s.sp.material.dispose(); }
  }
  // Coin verdict: the face that landed and what it means, held long enough to read.
  const verdict = document.createElement('div');
  verdict.className = 'a3verdict';
  verdict.setAttribute('role', 'status');
  opts.huds.parentNode.appendChild(verdict);
  async function showVerdict(v, heads) {
    const face = root.GLAD_COIN ? (heads ? root.GLAD_COIN.heads : root.GLAD_COIN.tails) : null;
    verdict.className = `a3verdict ${v.tone}`;
    verdict.innerHTML = `${face ? `<span class="coinface" style="background-image:url('${esc(face)}')"></span>` : ''}
      <div class="vt"><span class="vi">${v.icon}</span>${esc(v.title)}</div><div class="vx">${esc(v.text)}</div>`;
    void verdict.offsetWidth;
    verdict.classList.add('show');
    await new Promise((r) => setTimeout(r, Math.max(2500, 4000 * state.speed))); // a few seconds to read
    verdict.classList.remove('show');
    await new Promise((r) => setTimeout(r, 250));
  }

  // Attack summary along the bottom: the attacker's weapons, the defender's armor and the result.
  const summary = document.createElement('div');
  summary.className = 'a3sum';
  summary.setAttribute('role', 'status');
  opts.huds.parentNode.appendChild(summary);
  let summaryTimer = null;
  function tile(key, name, stat, kind) {
    const art = FACES[key] ? `<span class="art" style="background-image:url('${esc(FACES[key])}')"></span>` : `<span class="art none">${kind === 'fists' ? '👊' : '—'}</span>`;
    return `<span class="tile ${kind}">${art}<span class="tn">${esc(name)}</span><span class="ts">${esc(stat)}</span></span>`;
  }
  function weaponTiles(p) {
    const ws = p.glad.equipped.filter((c) => D.CARDS[c.key].type === 'weapon');
    if (!ws.length) return tile(null, 'Fists', `ATK ${D.RULES.fists}`, 'fists');
    return ws.map((c) => { const d = D.CARDS[c.key]; return tile(c.key, d.name, d.beast ? `ATK D×${d.beast}` : `ATK ${d.atk}`, 'weapon'); }).join('');
  }
  function armorTiles(p) {
    const as = p.glad.equipped.filter((c) => D.CARDS[c.key].type === 'armor');
    if (!as.length) return tile(null, 'No armor', 'DEF 0', 'none');
    return as.map((c) => { const d = D.CARDS[c.key]; return tile(c.key, d.name, `DEF ${d.def}`, 'armor'); }).join('');
  }
  function showSummary(att, def, res) {
    const g = state.game;
    const totalDef = g.totalDef(def);
    const ag = D.GLADIATORS[att.glad.key], dg = D.GLADIATORS[def.glad.key];
    const resHTML = res.kind === 'miss'
      ? `<span class="res miss"><b>DODGED</b><small>rolled ${res.roll != null ? res.roll : '?'} · needed more than ${res.dodge}</small></span>`
      : res.kind === 'negated'
        ? `<span class="res heal"><b>0</b><small>Armor of Hephaestus negates the hit</small></span>`
        : `<span class="res ${res.lethal ? 'kill' : res.auto ? 'crit' : 'hit'}"><b>−${res.dmg}</b><small>${res.auto ? 'AUTO-HIT · armor ignored' : 'damage'}${res.lethal ? ' · falls!' : ''}</small></span>`;
    summary.innerHTML = `
      <div class="side"><div class="who">${esc(att.name)} <span>${esc(ag.name)}</span></div><div class="tiles">${weaponTiles(att)}</div><div class="tot">ATK ${esc(g.attackText(att))}</div></div>
      <div class="vs">⚔</div>
      <div class="side"><div class="who">${esc(def.name)} <span>${esc(dg.name)}</span></div><div class="tiles">${armorTiles(def)}</div><div class="tot">ARMOR ${totalDef}</div></div>
      ${resHTML}
      ${res.detail ? `<div class="detail">${esc(res.detail)}</div>` : ''}`;
    summary.classList.add('show');
    clearTimeout(summaryTimer);
    summaryTimer = setTimeout(hideSummary, Math.max(2500, 4200 * state.speed));
  }
  function hideSummary() { clearTimeout(summaryTimer); summary.classList.remove('show'); }

  // Slow motion for killing blows: time stretches, colours drain and the camera pushes in.
  function slowMo(on, att, tgt) {
    if (on) {
      state.slow = reduceMotion ? 1 : 2.6;
      document.body.classList.add('slowmo');
      if (att && tgt && !reduceMotion) {
        // Side-on view of the blow: both fighters in frame, camera on the arena-centre side of the line between them.
        const A = att.group.position.clone().setY(0), T = tgt.group.position.clone().setY(0);
        const mid = A.clone().lerp(T, 0.55);
        const line = T.clone().sub(A).normalize();
        let perp = new THREE.Vector3(-line.z, 0, line.x);
        if (mid.clone().add(perp).length() > mid.clone().sub(perp).length()) perp.negate();
        const span = A.distanceTo(T);
        cam.focus = { target: mid.clone().setY(1.4), pos: mid.clone().add(perp.multiplyScalar(4 + span * 0.7)).setY(2.6) };
      }
      play('heartbeat');
    } else {
      state.slow = 1;
      document.body.classList.remove('slowmo');
    }
  }

  // ------------------------------------------------------------------ hooking the engine
  function hookGame(g, gen) {
    const figOf = (p) => state.figures.get(p);
    const big = (flag) => !state.bigOnly || flag;
    let current = null; // the attack being acted out

    const oResolve = g.resolveAttack.bind(g);
    g.resolveAttack = async (a, t, opt) => {
      if (!live(gen)) return new Promise(() => {});
      if (!state.enabled) return oResolve(a, t, opt);
      const fa = figOf(a), ft = figOf(t);
      const final = !!(opt && opt.final);
      const prev = current; // a Furor Mortis counter-attack runs inside the killing blow
      const cur = { a: fa, t: ft, lunged: false, final, ap: a, tp: t };
      current = cur;
      hideSummary();
      setFocus(fa, ft);
      if (final) banner('FUROR MORTIS', `${esc(a.name)} strikes back with a dying breath`, 'crit');
      else if (!state.bigOnly && a.glad.alive && fa && ft) { await lunge(fa, ft, false); cur.lunged = true; }
      const res = await oResolve(a, t, opt);
      if (cur.lunged) await retreat(fa);
      if (!res.hit && big(false) && fa && ft) {
        const fly = flyWeapons(fa, ft, { hit: false });
        floatText(ft, 'DODGE', 'miss');
        showSummary(a, t, { kind: 'miss', roll: state.lastRoll && state.lastRoll.p === a ? state.lastRoll.v : null, dodge: g.dodgeVs(t, a, false) });
        await Promise.all([fly, sidestep(ft)]);
        if (!state.bigOnly) await wait(500);
      }
      if (res.hit && cur.negated) showSummary(a, t, { kind: 'negated' });
      current = prev;
      setFocus(prev ? prev.a : null, prev ? prev.t : null);
      return res;
    };

    const oDamage = g.takeDamage.bind(g);
    g.takeDamage = async (p, dmg, src) => {
      if (!live(gen)) return new Promise(() => {});
      if (!state.enabled) return oDamage(p, dmg, src);
      const fig = figOf(p);
      if (dmg <= 0 && src && src.killer && current && current.t === fig) current.negated = true;
      if (dmg > 0 && fig) {
        if (src && src.killer && current && current.t === fig && !src.hades) {
          const lethal = p.glad.vita - dmg <= 0;
          if (!current.lunged && big(lethal || current.auto) && !current.final && current.a && current.a.p.glad.alive) { await lunge(current.a, fig, current.auto); current.lunged = true; }
          if (lethal) slowMo(true, current.a, fig);
          if (current.a) await flyWeapons(current.a, fig, { hit: true, heavy: current.auto, kill: lethal });
          bleed(fig, current.a ? current.a.group.position : new THREE.Vector3(), lethal);
          if (current.auto) { floatText(fig, 'AUTO-HIT', 'crit'); cheer(0.55); play('roar', 0.6, 0.9); }
          floatText(fig, `−${dmg}`, lethal ? 'kill' : 'hit');
          showSummary(current.ap, p, { kind: 'hit', dmg, auto: current.auto, lethal, detail: current.dmgInfo && current.dmgInfo.detail });
          if (lethal) play('roar', 1.1, 2.2); cheer(1); play('applause', 2.5);
          await shake(fig);
          if (!lethal && !state.bigOnly) await wait(700); // a beat to read the summary
          if (lethal) { await wait(250); slowMo(false); }
        } else if (src && src.hades) {
          play('ghost');
          floatText(fig, `−${dmg}`, 'hades');
          await shake(fig, 0x4b2a7a);
        } else if (src && src.crowd) {
          floatText(fig, `−${dmg}`, 'hit');
          shake(fig, 0x7a5a2a);
        }
      }
      return oDamage(p, dmg, src);
    };

    const oCompute = g.computeDamage.bind(g);
    g.computeDamage = (a, t, auto) => { const r = oCompute(a, t, auto); if (current) { current.auto = auto; current.dmgInfo = r; } return r; };

    const oZero = g.reachZero.bind(g);
    g.reachZero = async (p, src) => {
      if (!live(gen)) return new Promise(() => {});
      state.zeroCtx = { p, killer: src && src.killer };
      if (!state.enabled) return oZero(p, src);
      const fig = figOf(p);
      await oZero(p, src);
      if (!fig) return;
      if (p.glad.alive) {
        floatText(fig, 'SPARED!', 'heal');
        play('roar', 0.9, 1.4); cheer(0.8); play('applause', 2);
        await glow(fig, 0xf0c95c);
      } else if (!fig.fallen) {
        floatText(fig, 'ELIMINATED', 'kill');
        play('thud');
        await layDown(fig);
      }
    };

    const oCrowd = g.crowdRestless.bind(g);
    g.crowdRestless = async () => {
      if (!live(gen)) return new Promise(() => {});
      if (!state.enabled) return oCrowd();
      const archers = g.turn === D.RULES.archerTurn;
      banner(archers ? "THE EMPEROR'S ARCHERS" : 'THE CROWD GROWS RESTLESS', archers ? 'Every living Gladiator loses 30 VITA' : 'Stones rain down: every living Gladiator loses 10 VITA', 'crowd');
      cam.focus = { target: new THREE.Vector3(0, 1, 0), yaw: cam.yaw, dist: 19, height: 11 };
      play('roar', 0.8, 1.2); cheer(0.7);
      play(archers ? 'arrows' : 'stones');
      await volley(archers ? 'arrows' : 'stones', g.living().map(figOf).filter(Boolean));
      const r = await oCrowd();
      cam.focus = null;
      return r;
    };
  }

  // ------------------------------------------------------------------ event helpers the page's io calls
  async function roll(p, v) {
    play('dice');
    state.lastRoll = { p, v };
    const fig = state.figures.get(p);
    if (fig && !state.bigOnly) floatText(fig, `🎲 ${v}`, 'roll');
    if (!state.bigOnly) await wait(250);
  }
  async function flip(label, heads) {
    banner('THE SACRED COIN', `${esc(label)}`, 'coin');
    play('coin');
    await flipCoin(heads);
    play('coinLand', heads); cheer(heads ? 0.7 : 0.4);
    if (!heads && /Emperor/.test(label)) play('boo');
    opts.banner.className = 'banner';
    await showVerdict(coinVerdict(label, heads, state.zeroCtx), heads);
  }
  async function card(kind, d, p) {
    if (kind === 'hades' && d.kind !== 'watch') banner(`👻 ${esc(d.name)}`, `${esc(p.name)} meddles from Hades`, 'hades');
    if (!state.bigOnly) await wait(kind === 'hades' ? 600 : 250);
  }
  async function pack(a, t) {
    const fa = state.figures.get(a), ft = state.figures.get(t);
    if (fa && ft) await packHunt(fa, ft);
  }
  async function arenaEnd(g) {
    const w = g.players.find((p) => p.glad && p.glad.alive);
    banner(w ? `${esc(w.name)} WINS ARENA ${g.arena}` : `NO WINNER IN ARENA ${g.arena}`, w ? `${esc(D.GLADIATORS[w.glad.key].name)} · ${'🌿'.repeat(w.laurels)}` : 'Nobody is left standing', 'win');
    if (w && state.figures.get(w)) glow(state.figures.get(w), 0xf0c95c, 1600);
    play('roar', 1.2, 2.4); cheer(1); play('chant'); play('applause', 3);
    play('fanfare');
    await wait(2600);
  }

  // ------------------------------------------------------------------ run
  function clearFigures() {
    for (const fig of state.figures.values()) { scene.remove(fig.group); fig.hud.remove(); }
    state.figures.clear();
    for (const f of floats.splice(0)) f.el.remove();
  }

  function attach(g) {
    state.gen += 1;
    hideSummary();
    verdict.classList.remove('show');
    slowMo(false);
    clearFigures();
    state.game = g;
    state.venueArena = 0;
    hookGame(g, state.gen);
    syncFigures();
  }

  // ------------------------------------------------------------------ render loop
  function resize() {
    const r = canvas.getBoundingClientRect();
    renderer.setSize(r.width, r.height, false);
    camera.aspect = r.width / Math.max(1, r.height);
    camera.updateProjectionMatrix();
  }
  root.addEventListener('resize', () => { if (state.enabled) resize(); });

  canvas.addEventListener('pointerdown', (e) => { cam.drag = { x: e.clientX, yaw: cam.yaw }; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointermove', (e) => { if (cam.drag) cam.yaw = cam.drag.yaw - (e.clientX - cam.drag.x) * 0.006; });
  canvas.addEventListener('pointerup', () => { cam.drag = null; });

  let last = performance.now();
  const curTarget = new THREE.Vector3(0, 1, 0);
  const curPos = new THREE.Vector3();
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (!state.enabled) { requestAnimationFrame(frame); return; } // nothing to draw while hidden
    if (cam.auto && !cam.drag && !cam.focus) cam.yaw += dt * 0.08;
    const f = cam.focus;
    const target = f ? f.target : cam.target;
    let want;
    if (f && f.pos) want = f.pos.clone();
    else {
      const yaw = f ? f.yaw : cam.yaw, dist = f ? f.dist : cam.dist, height = f ? f.height : cam.height;
      want = new THREE.Vector3(target.x + Math.sin(yaw) * dist, height, target.z + Math.cos(yaw) * dist);
    }
    const k = reduceMotion ? 1 : 1 - Math.pow(0.02, dt);
    curPos.lerp(want, k);
    curTarget.lerp(target, k);
    camera.position.copy(curPos);
    camera.lookAt(curTarget);
    camera.updateMatrixWorld();
    // Paper miniatures always turn to face the camera (stay upright).
    for (const fig of state.figures.values()) {
      const p = fig.group.position;
      fig.group.rotation.y = Math.atan2(camera.position.x - p.x, camera.position.z - p.z);
    }
    for (const t of torches) {
      const fl = 0.8 + Math.sin(now / 90 + t.seed) * 0.1 + Math.random() * 0.12;
      t.light.intensity = fl * torchPower;
      t.flame.scale.setScalar(0.85 + fl * 0.2);
    }
    animateCrowd(now, dt);
    placeHuds();
    renderer.render(scene, camera);
    requestAnimationFrame(frame);
  }
  curPos.set(Math.sin(cam.yaw) * cam.dist, cam.height, Math.cos(cam.yaw) * cam.dist);

  // ------------------------------------------------------------------ public API
  function toggleSound() { return SFX.toggle(); }
  resize();
  requestAnimationFrame(frame);
  return {
    attach,
    sync: syncFigures,
    setEnabled(on) {
      state.enabled = !!on;
      if (!on) slowMo(false); else resize();
    },
    get enabled() { return state.enabled; },
    setSpeed(v) { state.speed = v; },
    setBigOnly(v) { state.bigOnly = !!v; },
    toggleOrbit() { cam.auto = !cam.auto; return cam.auto; },
    get orbit() { return cam.auto; },
    get soundOn() { return SFX.on; },
    overview() { cam.focus = { target: new THREE.Vector3(0, 1, 0), yaw: cam.yaw, dist: 24, height: 15 }; }, // a wide view of the whole venue
    toggleSound,
    banner,
    cheer,
    roll, flip, card, pack, arenaEnd,
    resize,
    state,
  };
  }

  root.Arena3D = { create, coinVerdict };
})(window);
