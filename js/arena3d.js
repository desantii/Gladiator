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
  function sandTextures() {
    const N = 1024;
    const c = document.createElement('canvas');
    c.width = c.height = N;
    const g = c.getContext('2d');
    g.fillStyle = '#b8935c';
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
    for (let i = 0; i < 9; i++) {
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
  const seats = [];
  for (let tier = 0; tier < TIERS; tier++) {
    const r = ARENA_R + 1.2 + tier * 1.3, y = 2.3 + tier * 0.9;
    const step = new THREE.Mesh(new THREE.CylinderGeometry(r + 0.6, r + 0.6, 0.35, 96, 1, true), new THREE.MeshStandardMaterial({ map: stepTex, color: 0xb0a08a, side: THREE.BackSide }));
    step.position.y = y - 0.35;
    scene.add(step);
    const tread = new THREE.Mesh(new THREE.RingGeometry(r - 0.7, r + 0.6, 96, 1), new THREE.MeshStandardMaterial({ color: 0x6e5a44, roughness: 1, side: THREE.DoubleSide }));
    tread.rotation.x = -Math.PI / 2;
    tread.position.y = y - 0.18;
    scene.add(tread);
    const count = 64 + tier * 16;
    for (let i = 0; i < count; i++) {
      if (Math.random() < 0.12) continue; // a few empty seats
      const a = (i / count) * Math.PI * 2 + tier * 0.1 + (Math.random() - 0.5) * 0.03;
      const rr = r + (Math.random() - 0.5) * 0.25;
      seats.push({ x: Math.cos(a) * rr, z: Math.sin(a) * rr, y: y - 0.2, rot: Math.atan2(-Math.cos(a), -Math.sin(a)), phase: Math.random() * 6, keen: 0.6 + Math.random() * 0.8, h: 0.9 + Math.random() * 0.2 });
    }
  }
  // Spectators: seated figures built from simple shapes (torso, sash, folded legs, head with hair,
  // arms with hands). Every part is one InstancedMesh, so hundreds of people cost a few draw calls.
  const TUNICS = [0x8a2c1f, 0xb8892a, 0x3f6f9e, 0xe8dcc4, 0x6d4a2a, 0x6d2018, 0x4e6577, 0xd4c3a0, 0x5c6b3a, 0x7a3b5e, 0xf2ead8, 0x9a5a2a];
  const SASHES = [0xf2ead8, 0xe8dcc4, 0x8a2c1f, 0x7a3b5e, 0xd4a63a, 0x3f6f9e];
  const SKIN = [0xf1c8a0, 0xdcae84, 0xc08a5e, 0x9a6640, 0x70482c, 0xe6b98f, 0xb57d55];
  const HAIR = [0x1c140e, 0x2e1f14, 0x4a3020, 0x6b4a2e, 0x8a8178, 0xb59a6a, 0x120c08];
  const part = (geo, x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) => {
    const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));
    geo.applyMatrix4(m);
    return geo;
  };
  // seated pose, facing +z (towards the arena), origin on the seat
  const torsoGeo = part(new THREE.CylinderGeometry(0.115, 0.16, 0.42, 10), 0, 0.31, 0);
  const shoulderGeo = part(new THREE.SphereGeometry(0.13, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), 0, 0.5, 0, 0, 0, 0, 1.25, 0.45, 0.85);
  const sashGeo = part(new THREE.BoxGeometry(0.06, 0.5, 0.25), 0.01, 0.33, 0.012, 0, 0, 0.62);
  const thighGeo = part(new THREE.BoxGeometry(0.3, 0.12, 0.34), 0, 0.07, 0.15);
  const shinGeo = part(new THREE.BoxGeometry(0.24, 0.32, 0.1), 0, -0.1, 0.3);
  const headGeo = part(new THREE.SphereGeometry(0.095, 12, 10), 0, 0.66, 0.01, 0, 0, 0, 1, 1.15, 1);
  const hairGeo = part(new THREE.SphereGeometry(0.1, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), 0, 0.68, -0.008, -0.25, 0, 0, 1.02, 1.1, 1.05);
  const armGeo = part(new THREE.CylinderGeometry(0.032, 0.028, 0.32, 6), 0, -0.16, 0); // hangs from the shoulder pivot
  const handGeo = part(new THREE.SphereGeometry(0.036, 8, 6), 0, -0.34, 0);
  const N = seats.length;
  const mat = () => new THREE.MeshStandardMaterial({ roughness: 0.95 });
  const people = {
    torso: new THREE.InstancedMesh(torsoGeo, mat(), N), shoulders: new THREE.InstancedMesh(shoulderGeo, mat(), N),
    sash: new THREE.InstancedMesh(sashGeo, mat(), N), thighs: new THREE.InstancedMesh(thighGeo, mat(), N),
    shins: new THREE.InstancedMesh(shinGeo, mat(), N), head: new THREE.InstancedMesh(headGeo, mat(), N),
    hair: new THREE.InstancedMesh(hairGeo, mat(), N),
    armL: new THREE.InstancedMesh(armGeo, mat(), N), armR: new THREE.InstancedMesh(armGeo, mat(), N),
    handL: new THREE.InstancedMesh(handGeo, mat(), N), handR: new THREE.InstancedMesh(handGeo, mat(), N),
  };
  const pick = (arr) => arr[(Math.random() * arr.length) | 0];
  const col = new THREE.Color();
  seats.forEach((s, i) => {
    const tunic = pick(TUNICS), skin = pick(SKIN);
    let sash = pick(SASHES); if (sash === tunic) sash = 0xf2ead8;
    for (const k of ['torso', 'shoulders', 'thighs']) people[k].setColorAt(i, col.set(tunic));
    people.sash.setColorAt(i, col.set(sash));
    for (const k of ['shins', 'head', 'armL', 'armR', 'handL', 'handR']) people[k].setColorAt(i, col.set(skin));
    people.hair.setColorAt(i, col.set(Math.random() < 0.15 ? 0x8a8178 : pick(HAIR)));
    s.broad = 0.92 + Math.random() * 0.18;
  });
  for (const m of Object.values(people)) { m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.castShadow = false; scene.add(m); }
  const BODY_PARTS = ['torso', 'shoulders', 'sash', 'thighs', 'shins', 'head', 'hair'];
  const dummy = new THREE.Object3D();
  const limb = new THREE.Object3D();
  const limbMatrix = new THREE.Matrix4();
  let crowdExcite = 0; // 0 calm … 1 on their feet
  function cheer(level) { crowdExcite = Math.max(crowdExcite, level); }
  let crowdTick = 0;
  function animateCrowd(now, dt) {
    crowdExcite = Math.max(0, crowdExcite - dt * 0.3);
    if (crowdExcite < 0.02 && (crowdTick++ % 3)) return; // calm crowd: update every third frame
    const e = crowdExcite;
    seats.forEach((s, i) => {
      const sway = reduceMotion ? 0 : Math.sin(now / 1100 + s.phase) * 0.035;
      const rise = reduceMotion ? 0 : Math.min(1, e * 1.7 * s.keen); // 0 seated … 1 standing
      const jump = reduceMotion ? 0 : e * s.keen * Math.max(0, Math.sin(now / 150 + s.phase)) * 0.18;
      dummy.position.set(s.x, s.y + rise * 0.16 + jump, s.z);
      dummy.rotation.set(-rise * 0.08, s.rot + sway, sway * 0.4);
      dummy.scale.set(s.broad, s.h, s.broad);
      dummy.updateMatrix();
      for (const k of BODY_PARTS) people[k].setMatrixAt(i, dummy.matrix);
      // arms: hands resting on the lap when calm; thrown up in a V and waving when cheering
      const raise = reduceMotion ? 0 : Math.min(1, Math.max(0, (e * s.keen - 0.25) * 2.5));
      const wave = raise * Math.sin(now / 120 + s.phase) * 0.3;
      for (const [arm, hand, side] of [[people.armL, people.handL, -1], [people.armR, people.handR, 1]]) {
        limb.position.set(0.15 * side, 0.49, 0.01);
        // calm: forward onto the lap (x), slightly in; cheering: up and out (z)
        limb.rotation.set(-0.75 * (1 - raise), 0, side * (0.08 + raise * (Math.PI - 0.5) + wave * side));
        limb.updateMatrix();
        limbMatrix.multiplyMatrices(dummy.matrix, limb.matrix);
        arm.setMatrixAt(i, limbMatrix);
        hand.setMatrixAt(i, limbMatrix);
      }
    });
    for (const m of Object.values(people)) m.instanceMatrix.needsUpdate = true;
  }

  // Light: dusk sky plus flickering torches.
  scene.add(new THREE.HemisphereLight(0x8a7055, 0x1a120c, 0.55));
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
    torches.push({ light, flame, seed: Math.random() * 10 });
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

  function banner(text, sub, cls) {
    const el = opts.banner;
    el.className = `banner show ${cls || ''}`;
    el.innerHTML = `<div class="bt">${text}</div>${sub ? `<div class="bs">${sub}</div>` : ''}`;
    clearTimeout(banner.t);
    banner.t = setTimeout(() => { el.className = 'banner'; }, Math.max(900, 1500 * state.speed));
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


  // ------------------------------------------------------------------ sound (synthesised with Web Audio, off until the viewer turns it on)
  const audio = { ctx: null, on: false, master: null, noise: null, murmur: null };
  function audioStart() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    if (!audio.ctx) {
      const ctx = new AC();
      audio.ctx = ctx;
      audio.master = ctx.createGain();
      audio.master.gain.value = 0.55;
      audio.master.connect(ctx.destination);
      const buf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      audio.noise = buf;
    }
    audio.ctx.resume();
    return true;
  }
  function noise(dest, { type = 'bandpass', freq = 1000, q = 1, gain = 0.5, attack = 0.01, decay = 0.3, at = 0, sweep } = {}) {
    const ctx = audio.ctx, t = ctx.currentTime + at;
    const src = ctx.createBufferSource();
    src.buffer = audio.noise;
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq, t);
    if (sweep) f.frequency.exponentialRampToValueAtTime(sweep, t + attack + decay);
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
    src.connect(f).connect(g).connect(dest || audio.master);
    src.start(t, Math.random());
    src.stop(t + attack + decay + 0.05);
  }
  function tone(freq, { type = 'sine', gain = 0.3, attack = 0.005, decay = 0.4, at = 0, to } = {}) {
    const ctx = audio.ctx, t = ctx.currentTime + at;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (to) o.frequency.exponentialRampToValueAtTime(to, t + attack + decay);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
    o.connect(g).connect(audio.master);
    o.start(t);
    o.stop(t + attack + decay + 0.05);
  }
  const sfx = {
    whoosh(slow) { noise(null, { freq: 500, sweep: 2400, q: 2, gain: 0.25, attack: 0.08, decay: slow ? 0.6 : 0.25 }); },
    steel(heavy) { // a clang: a short bright noise burst plus inharmonic metallic partials
      noise(null, { type: 'highpass', freq: 2500, gain: 0.5, attack: 0.002, decay: 0.07 });
      for (const f of [523, 1311, 2203, 3144]) tone(f * (0.97 + Math.random() * 0.06), { type: 'triangle', gain: heavy ? 0.16 : 0.1, decay: heavy ? 1.1 : 0.55 });
    },
    thud() { tone(130, { to: 38, gain: 0.6, decay: 0.55 }); noise(null, { type: 'lowpass', freq: 400, gain: 0.35, decay: 0.3 }); },
    swish() { noise(null, { freq: 1800, sweep: 700, q: 1.5, gain: 0.18, attack: 0.04, decay: 0.2 }); },
    coin() { for (let i = 0; i < 6; i++) tone(2600 + Math.random() * 500, { gain: 0.09, decay: 0.08, at: i * 0.14 }); },
    coinLand(heads) { tone(heads ? 3135 : 2349, { gain: 0.22, decay: 1.2 }); tone(heads ? 4186 : 2793, { gain: 0.12, decay: 1.0, at: 0.02 }); },
    roar(level = 1, dur = 1.6) { // the crowd: two bands of noise swelling and fading
      noise(null, { freq: 650, q: 0.7, gain: 0.35 * level, attack: 0.35, decay: dur });
      noise(null, { freq: 1500, q: 0.9, gain: 0.18 * level, attack: 0.3, decay: dur * 0.9 });
    },
    boo() { tone(180, { type: 'sawtooth', to: 120, gain: 0.05, attack: 0.3, decay: 1.2 }); noise(null, { freq: 400, q: 1.2, gain: 0.25, attack: 0.3, decay: 1.2 }); },
    stones() { for (let i = 0; i < 14; i++) noise(null, { type: 'highpass', freq: 1800 + Math.random() * 1500, gain: 0.3, attack: 0.002, decay: 0.04, at: 0.25 + Math.random() * 0.8 }); },
    arrows() { for (let i = 0; i < 8; i++) noise(null, { freq: 3000, sweep: 900, q: 3, gain: 0.15, attack: 0.03, decay: 0.18, at: Math.random() * 0.6 }); for (let i = 0; i < 6; i++) tone(220, { to: 90, gain: 0.25, decay: 0.08, at: 0.7 + Math.random() * 0.3 }); },
    growl() { for (const at of [0, 0.25]) tone(95, { type: 'sawtooth', to: 70, gain: 0.18, attack: 0.03, decay: 0.35, at }); tone(320, { type: 'square', to: 190, gain: 0.08, decay: 0.12, at: 0.55 }); tone(300, { type: 'square', to: 180, gain: 0.08, decay: 0.12, at: 0.75 }); },
    heartbeat() { tone(60, { gain: 0.5, decay: 0.15 }); tone(55, { gain: 0.4, decay: 0.18, at: 0.22 }); },
    fanfare() { [[392, 0], [523, 0.18], [659, 0.36], [784, 0.54]].forEach(([f, at]) => { tone(f, { type: 'sawtooth', gain: 0.07, attack: 0.03, decay: at === 0.54 ? 1.1 : 0.22, at }); tone(f / 2, { type: 'triangle', gain: 0.06, decay: 0.3, at }); }); },
    ghost() { tone(440, { type: 'sine', to: 220, gain: 0.08, attack: 0.2, decay: 1.0 }); tone(466, { type: 'sine', to: 233, gain: 0.06, attack: 0.25, decay: 1.0 }); },
  };
  function play(name, ...args) { if (audio.on && audio.ctx) { try { sfx[name](...args); } catch (e) { /* audio is optional */ } } }
  function setMurmur(on) { // the crowd's constant background murmur while sound is on
    if (!audio.ctx) return;
    if (on && !audio.murmur) {
      const ctx = audio.ctx;
      const src = ctx.createBufferSource();
      src.buffer = audio.noise; src.loop = true;
      const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 520; f.Q.value = 0.6;
      const g = ctx.createGain(); g.gain.value = 0.045;
      const lfo = ctx.createOscillator(); lfo.frequency.value = 0.13;
      const lg = ctx.createGain(); lg.gain.value = 0.02;
      lfo.connect(lg).connect(g.gain);
      src.connect(f).connect(g).connect(audio.master);
      src.start(); lfo.start();
      audio.murmur = { src, lfo };
    } else if (!on && audio.murmur) {
      audio.murmur.src.stop(); audio.murmur.lfo.stop(); audio.murmur = null;
    }
  }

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
    if (hit) { play('steel', heavy || kill); sparks(to, kill ? 0xff5a3a : 0xffd37a, kill ? 40 : 22); }
    else play('swish');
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
          if (current.auto) { floatText(fig, 'AUTO-HIT', 'crit'); cheer(0.55); }
          floatText(fig, `−${dmg}`, lethal ? 'kill' : 'hit');
          showSummary(current.ap, p, { kind: 'hit', dmg, auto: current.auto, lethal, detail: current.dmgInfo && current.dmgInfo.detail });
          if (lethal) play('roar', 1.1, 2.2); cheer(1);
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
        play('roar', 0.9, 1.4); cheer(0.8);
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
    play('roar', 1.2, 2.4); cheer(1);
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
      t.light.intensity = fl;
      t.flame.scale.setScalar(0.85 + fl * 0.2);
    }
    animateCrowd(now, dt);
    placeHuds();
    renderer.render(scene, camera);
    requestAnimationFrame(frame);
  }
  curPos.set(Math.sin(cam.yaw) * cam.dist, cam.height, Math.cos(cam.yaw) * cam.dist);

  // ------------------------------------------------------------------ public API
  function toggleSound() {
    if (!audio.on) {
      if (!audioStart()) return 'unsupported';
      audio.on = true; setMurmur(true); play('roar', 0.7, 1.2);
    } else { audio.on = false; setMurmur(false); }
    return audio.on;
  }
  resize();
  requestAnimationFrame(frame);
  return {
    attach,
    sync: syncFigures,
    setEnabled(on) {
      state.enabled = !!on;
      if (!on) { slowMo(false); setMurmur(false); } else { resize(); if (audio.on) setMurmur(true); }
    },
    get enabled() { return state.enabled; },
    setSpeed(v) { state.speed = v; },
    setBigOnly(v) { state.bigOnly = !!v; },
    toggleOrbit() { cam.auto = !cam.auto; return cam.auto; },
    get orbit() { return cam.auto; },
    get soundOn() { return audio.on; },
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
