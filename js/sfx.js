/* Gladiator: sound effects, synthesised with Web Audio (no sound files).
 * Shared by the 2D game and the 3D arena. Browsers only allow sound after the viewer interacts with the page,
 * so it starts on the first click or key press when the viewer's preference is on (the default).
 *
 * GladSfx.play(name, ...args)   one-off effects: roar, boo, applause, chant, coin, coinLand, thud, dice, ...
 * GladSfx.strike(keys, opts)    the sound of an attack with these weapon keys: { hit, armored, heavy, kill }
 * GladSfx.excite(level)         the crowd's background murmur swells (0..1) and settles back
 */
(function (root) {
  'use strict';
  const KEY = 'gladiator-sound';
  let pref = true;
  try { pref = localStorage.getItem(KEY) !== 'off'; } catch (e) { /* storage unavailable */ }
  const A = { ctx: null, master: null, noise: null, bed: null, bedGain: null, on: false };
  const listeners = new Set();

  function start() {
    const AC = root.AudioContext || root.webkitAudioContext;
    if (!AC) return false;
    if (!A.ctx) {
      const ctx = new AC();
      A.ctx = ctx;
      const comp = ctx.createDynamicsCompressor(); // keeps big moments from clipping
      comp.threshold.value = -14; comp.ratio.value = 4;
      A.master = ctx.createGain();
      A.master.gain.value = 0.7;
      A.master.connect(comp).connect(ctx.destination);
      const buf = ctx.createBuffer(2, ctx.sampleRate * 3, ctx.sampleRate);
      for (let ch = 0; ch < 2; ch++) { const d = buf.getChannelData(ch); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
      A.noise = buf;
    }
    if (A.ctx.state === 'suspended') A.ctx.resume();
    return true;
  }

  // ------------------------------------------------------------ building blocks
  const now = () => A.ctx.currentTime;
  function env(g, t, gain, attack, decay, hold = 0) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(gain, 0.0002), t + attack);
    if (hold) g.gain.setValueAtTime(Math.max(gain, 0.0002), t + attack + hold);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + hold + decay);
  }
  function pan(node, p) {
    if (!A.ctx.createStereoPanner) return node;
    const s = A.ctx.createStereoPanner(); s.pan.value = p; node.connect(s); return s;
  }
  function noise({ type = 'bandpass', freq = 1000, q = 1, gain = 0.5, attack = 0.01, decay = 0.3, hold = 0, at = 0, sweep, p = 0, dest } = {}) {
    const t = now() + at;
    const src = A.ctx.createBufferSource();
    src.buffer = A.noise; src.loop = true;
    const f = A.ctx.createBiquadFilter();
    f.type = type; f.frequency.setValueAtTime(freq, t); f.Q.value = q;
    if (sweep) f.frequency.exponentialRampToValueAtTime(sweep, t + attack + hold + decay);
    const g = A.ctx.createGain();
    env(g, t, gain, attack, decay, hold);
    pan(src.connect(f).connect(g), p).connect(dest || A.master);
    src.start(t, Math.random() * 2);
    src.stop(t + attack + hold + decay + 0.05);
  }
  function tone(freq, { type = 'sine', gain = 0.3, attack = 0.005, decay = 0.4, hold = 0, at = 0, to, p = 0, vib = 0, filter, dest } = {}) {
    const t = now() + at;
    const o = A.ctx.createOscillator();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (to) o.frequency.exponentialRampToValueAtTime(to, t + attack + hold + decay);
    if (vib) { const l = A.ctx.createOscillator(), lg = A.ctx.createGain(); l.frequency.value = 4 + Math.random() * 3; lg.gain.value = vib; l.connect(lg).connect(o.frequency); l.start(t); l.stop(t + attack + hold + decay + 0.05); }
    const g = A.ctx.createGain();
    env(g, t, gain, attack, decay, hold);
    let n = o;
    if (filter) { const f = A.ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = filter; f.Q.value = 1.2; n = n.connect(f); }
    pan(n.connect(g), p).connect(dest || A.master);
    o.start(t); o.stop(t + attack + hold + decay + 0.05);
  }
  const rnd = (a, b) => a + Math.random() * (b - a);

  // A crowd of voices: detuned sawtooth "throats" through vowel formants, plus breath noise, spread in stereo.
  function voices({ n = 14, low = 140, high = 330, gain = 0.03, attack = 0.3, hold = 0.6, decay = 1.2, at = 0, fall = 1, vowel = [700, 1150] } = {}) {
    for (let i = 0; i < n; i++) {
      const f = rnd(low, high), a = at + rnd(0, 0.25);
      for (const form of vowel) tone(f, { type: 'sawtooth', gain: gain / vowel.length, attack, hold: hold * rnd(0.7, 1.2), decay, at: a, to: f * fall, vib: f * 0.02, filter: form * rnd(0.9, 1.1), p: rnd(-0.9, 0.9) });
    }
  }

  // ------------------------------------------------------------ the crowd's background murmur
  function bedStart() {
    if (A.bed || !A.ctx) return;
    const out = A.ctx.createGain();
    out.gain.value = 0.0001;
    out.connect(A.master);
    const srcs = [];
    for (const [freq, q, g, p] of [[420, 0.8, 0.5, -0.6], [800, 1, 0.35, 0.6], [1500, 1.2, 0.15, 0]]) {
      const s = A.ctx.createBufferSource(); s.buffer = A.noise; s.loop = true;
      const f = A.ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
      const gg = A.ctx.createGain(); gg.gain.value = g;
      // a slow wobble, so it sounds like a mass of people rather than a hiss
      const l = A.ctx.createOscillator(), lg = A.ctx.createGain(); l.frequency.value = rnd(0.15, 0.4); lg.gain.value = g * 0.4; l.connect(lg).connect(gg.gain); l.start();
      pan(s.connect(f).connect(gg), p).connect(out);
      s.start(0, Math.random() * 2);
      srcs.push(s, l);
    }
    A.bed = srcs; A.bedGain = out;
    out.gain.exponentialRampToValueAtTime(0.09, now() + 1.5);
  }
  function bedStop() {
    if (!A.bed) return;
    const g = A.bedGain, srcs = A.bed;
    g.gain.cancelScheduledValues(now());
    g.gain.setValueAtTime(Math.max(g.gain.value, 0.0001), now());
    g.gain.exponentialRampToValueAtTime(0.0001, now() + 0.4);
    setTimeout(() => srcs.forEach((s) => { try { s.stop(); } catch (e) { /* already stopped */ } }), 500);
    A.bed = null; A.bedGain = null;
  }
  function excite(level = 0.5) {
    if (!A.on || !A.bedGain) return;
    const g = A.bedGain.gain, t = now();
    g.cancelScheduledValues(t);
    g.setValueAtTime(Math.max(g.value, 0.0001), t);
    g.exponentialRampToValueAtTime(0.09 + level * 0.35, t + 0.4);
    g.exponentialRampToValueAtTime(0.09, t + 0.4 + 1.5 + level * 2.5);
  }

  // ------------------------------------------------------------ effects
  const sfx = {
    // crowd
    roar(level = 1, dur = 1.6) {
      noise({ freq: 600, q: 0.6, gain: 0.3 * level, attack: 0.35, hold: dur * 0.3, decay: dur, p: -0.4 });
      noise({ freq: 1300, q: 0.8, gain: 0.18 * level, attack: 0.3, hold: dur * 0.3, decay: dur * 0.9, p: 0.4 });
      voices({ n: Math.round(10 + level * 10), gain: 0.032 * level, attack: 0.3, hold: dur * 0.4, decay: dur, vowel: [750, 1200] });
      excite(Math.min(1, level));
    },
    boo() {
      voices({ n: 16, low: 100, high: 190, gain: 0.04, attack: 0.35, hold: 0.8, decay: 1, fall: 0.8, vowel: [400, 800] });
      noise({ freq: 400, q: 1, gain: 0.15, attack: 0.35, hold: 0.6, decay: 1 });
    },
    gasp() { // a sharp intake of breath from thousands
      noise({ type: 'highpass', freq: 1800, gain: 0.25, attack: 0.15, decay: 0.45, sweep: 3500 });
      voices({ n: 10, low: 220, high: 420, gain: 0.02, attack: 0.08, hold: 0.1, decay: 0.4, fall: 1.3, vowel: [800, 1300] });
    },
    applause(dur = 2.2, level = 1) {
      const n = Math.round(90 * dur * level);
      for (let i = 0; i < n; i++) {
        const at = Math.pow(Math.random(), 0.8) * dur;
        noise({ type: 'bandpass', freq: rnd(1200, 3200), q: 1.5, gain: rnd(0.05, 0.14) * level * (1 - at / (dur * 1.1)), attack: 0.001, decay: rnd(0.02, 0.05), at, p: rnd(-0.9, 0.9) });
      }
    },
    chant() { // three rhythmic shouts
      for (let k = 0; k < 3; k++) voices({ n: 12, low: 150, high: 260, gain: 0.04, attack: 0.03, hold: 0.12, decay: 0.25, at: k * 0.5, vowel: [650, 1100] });
      for (let k = 0; k < 3; k++) for (let i = 0; i < 20; i++) noise({ freq: rnd(1500, 3000), q: 1.5, gain: 0.07, attack: 0.001, decay: 0.03, at: k * 0.5 + 0.22 + rnd(0, 0.06), p: rnd(-0.8, 0.8) });
    },
    // arena
    whoosh(slow) { noise({ freq: 450, sweep: 2600, q: 2.5, gain: 0.22, attack: 0.08, decay: slow ? 0.55 : 0.22 }); },
    swish() { noise({ freq: 2000, sweep: 600, q: 1.8, gain: 0.16, attack: 0.04, decay: 0.22 }); },
    thud() { tone(120, { to: 36, gain: 0.6, decay: 0.55 }); noise({ type: 'lowpass', freq: 350, gain: 0.35, decay: 0.35 }); },
    dice() { for (let i = 0; i < 5; i++) { const at = i * rnd(0.05, 0.09); tone(rnd(900, 1500), { type: 'square', gain: 0.04, decay: 0.025, at }); noise({ type: 'highpass', freq: 2500, gain: 0.12, attack: 0.001, decay: 0.02, at }); } },
    coin() { for (let i = 0; i < 7; i++) tone(rnd(2600, 3200), { gain: 0.08, decay: 0.07, at: i * 0.13, p: Math.sin(i) * 0.5 }); },
    coinLand(heads) { tone(heads ? 3135 : 2349, { gain: 0.2, decay: 1.3 }); tone(heads ? 4186 : 2793, { gain: 0.1, decay: 1.0, at: 0.02 }); tone(heads ? 1568 : 1175, { gain: 0.08, decay: 0.8 }); },
    stones() { for (let i = 0; i < 18; i++) { const at = 0.2 + Math.random() * 0.9; noise({ type: 'bandpass', freq: rnd(1500, 3500), q: 2, gain: 0.25, attack: 0.002, decay: 0.05, at, p: rnd(-0.9, 0.9) }); tone(rnd(200, 400), { to: 80, gain: 0.12, decay: 0.08, at }); } },
    arrows() { for (let i = 0; i < 10; i++) noise({ freq: 3200, sweep: 900, q: 3, gain: 0.14, attack: 0.03, decay: 0.2, at: Math.random() * 0.6, p: rnd(-0.9, 0.9) }); for (let i = 0; i < 7; i++) tone(240, { to: 90, gain: 0.22, decay: 0.07, at: 0.7 + Math.random() * 0.35 }); },
    growl() { for (const at of [0, 0.25]) tone(95, { type: 'sawtooth', to: 70, gain: 0.16, attack: 0.03, decay: 0.35, at, filter: 500 }); sfx.bark(0.55); sfx.bark(0.75); },
    bark(at = 0) { tone(rnd(420, 520), { type: 'sawtooth', to: 230, gain: 0.14, attack: 0.01, decay: 0.12, at, filter: 900 }); noise({ freq: 900, q: 1.5, gain: 0.15, attack: 0.005, decay: 0.1, at }); },
    heartbeat() { tone(60, { gain: 0.5, decay: 0.15 }); tone(55, { gain: 0.4, decay: 0.18, at: 0.22 }); },
    fanfare() { [[392, 0], [523, 0.18], [659, 0.36], [784, 0.54]].forEach(([f, at]) => { tone(f, { type: 'sawtooth', gain: 0.06, attack: 0.03, decay: at === 0.54 ? 1.2 : 0.22, at, filter: 1400 }); tone(f / 2, { type: 'triangle', gain: 0.06, decay: 0.3, at }); }); },
    ghost() { tone(440, { to: 220, gain: 0.07, attack: 0.2, decay: 1.0, vib: 8 }); tone(466, { to: 233, gain: 0.05, attack: 0.25, decay: 1.0, vib: 6 }); noise({ type: 'lowpass', freq: 300, gain: 0.12, attack: 0.4, decay: 1 }); },
  };

  // ------------------------------------------------------------ weapon sounds
  const KIND = {
    pugio: 'blade', gladius: 'blade', sica: 'blade', spatha: 'blade', ensis: 'blade',
    pilum: 'thrust', tridens: 'thrust', hasta: 'thrust',
    clava: 'club', flagrum: 'whip', rete: 'net', fulgur: 'thunder',
    leo: 'lion', ursus: 'bear', canis: 'dog', cerberus: 'dog3', fists: 'fist',
  };
  const swing = {
    blade(heavy) { noise({ freq: 600, sweep: 3000, q: 3, gain: 0.2, attack: 0.06, decay: heavy ? 0.3 : 0.18 }); },
    thrust() { noise({ freq: 900, sweep: 2200, q: 4, gain: 0.18, attack: 0.03, decay: 0.12 }); },
    club() { noise({ freq: 250, sweep: 900, q: 2, gain: 0.3, attack: 0.1, decay: 0.3 }); },
    whip() { noise({ freq: 700, sweep: 2500, q: 2, gain: 0.12, attack: 0.15, decay: 0.1 }); },
    net() { noise({ freq: 1200, sweep: 500, q: 0.8, gain: 0.16, attack: 0.15, decay: 0.45 }); },
    thunder() { noise({ type: 'lowpass', freq: 200, gain: 0.3, attack: 0.2, decay: 0.3 }); },
    lion() { tone(110, { type: 'sawtooth', to: 75, gain: 0.2, attack: 0.15, hold: 0.3, decay: 0.6, filter: 450, vib: 6 }); noise({ freq: 300, q: 1, gain: 0.2, attack: 0.15, hold: 0.3, decay: 0.6 }); },
    bear() { tone(80, { type: 'sawtooth', to: 60, gain: 0.2, attack: 0.1, hold: 0.2, decay: 0.5, filter: 350, vib: 10 }); },
    dog() { sfx.bark(0); },
    dog3() { sfx.bark(0); sfx.bark(0.12); sfx.bark(0.24); },
    fist() { noise({ freq: 500, sweep: 1200, q: 1.5, gain: 0.12, attack: 0.04, decay: 0.1 }); },
  };
  const impact = {
    blade(heavy) { // clang: a bright crack plus inharmonic metallic partials
      noise({ type: 'highpass', freq: 2500, gain: 0.45, attack: 0.002, decay: 0.07 });
      for (const f of [523, 1311, 2203, 3144, 4410]) tone(f * rnd(0.97, 1.03), { type: 'triangle', gain: heavy ? 0.13 : 0.08, decay: heavy ? 1.2 : 0.6, p: rnd(-0.3, 0.3) });
    },
    thrust() { tone(180, { to: 60, gain: 0.35, decay: 0.2 }); noise({ freq: 1500, q: 2, gain: 0.25, attack: 0.002, decay: 0.08 }); },
    club() { tone(90, { to: 35, gain: 0.7, decay: 0.5 }); noise({ type: 'lowpass', freq: 700, gain: 0.5, attack: 0.002, decay: 0.25 }); for (let i = 0; i < 4; i++) noise({ type: 'bandpass', freq: rnd(1500, 3000), q: 3, gain: 0.12, attack: 0.001, decay: 0.03, at: 0.02 + i * 0.02 }); },
    whip() { noise({ type: 'highpass', freq: 3000, gain: 0.6, attack: 0.001, decay: 0.04 }); tone(1800, { to: 600, gain: 0.15, decay: 0.05 }); },
    net() { for (let i = 0; i < 12; i++) noise({ freq: rnd(2000, 4000), q: 2, gain: 0.05, attack: 0.002, decay: 0.04, at: i * 0.03 }); tone(200, { to: 80, gain: 0.2, decay: 0.2 }); },
    thunder() { noise({ type: 'highpass', freq: 1500, gain: 0.5, attack: 0.002, decay: 0.15 }); noise({ type: 'lowpass', freq: 160, gain: 0.6, attack: 0.05, decay: 1.6 }); tone(55, { to: 30, gain: 0.4, decay: 1.4 }); },
    lion() { tone(140, { to: 60, gain: 0.4, decay: 0.3 }); noise({ freq: 500, q: 1, gain: 0.3, decay: 0.2 }); },
    bear() { tone(110, { to: 40, gain: 0.5, decay: 0.35 }); noise({ type: 'lowpass', freq: 500, gain: 0.35, decay: 0.25 }); },
    dog() { tone(260, { type: 'sawtooth', to: 140, gain: 0.12, decay: 0.15, filter: 700 }); noise({ freq: 1200, q: 1, gain: 0.2, decay: 0.1 }); },
    dog3() { impact.dog(); },
    fist() { tone(140, { to: 50, gain: 0.5, decay: 0.18 }); noise({ type: 'lowpass', freq: 900, gain: 0.35, attack: 0.002, decay: 0.08 }); },
  };
  function armorBlock() { // the dull knock of metal and leather taking part of the blow
    tone(380, { type: 'triangle', to: 300, gain: 0.12, decay: 0.25 });
    noise({ type: 'bandpass', freq: 900, q: 2, gain: 0.2, attack: 0.002, decay: 0.09 });
  }
  function strike(keys, { hit = true, armored = false, heavy = false, kill = false, swing: withSwing = true } = {}) {
    if (!A.on) return;
    const kinds = [...new Set((keys && keys.length ? keys : ['fists']).map((k) => KIND[k] || 'blade'))];
    kinds.forEach((k, i) => setTimeout(() => {
      try {
        if (withSwing) swing[k](heavy || kill);
        const delay = !withSwing ? 0 : k === 'net' || k === 'lion' || k === 'bear' ? 260 : 110;
        if (hit) setTimeout(() => { try { impact[k](heavy || kill); if (armored && i === 0) armorBlock(); } catch (e) { /* optional */ } }, delay);
      } catch (e) { /* optional */ }
    }, i * 120));
    if (hit && kill) setTimeout(() => sfx.gasp(), 150);
  }

  // ------------------------------------------------------------ public
  function setOn(on) {
    if (on) {
      if (!start()) return 'unsupported';
      A.on = true; bedStart();
    } else { A.on = false; bedStop(); }
    pref = !!on;
    try { localStorage.setItem(KEY, on ? 'on' : 'off'); } catch (e) { /* storage unavailable */ }
    listeners.forEach((fn) => fn(A.on));
    return A.on;
  }
  // start on the first interaction if the viewer wants sound
  const unlock = (e) => {
    root.removeEventListener('pointerdown', unlock, true);
    root.removeEventListener('keydown', unlock, true);
    // a click on a sound button is handled by that button
    if (e && e.target && e.target.closest && e.target.closest('[data-sound-toggle]')) return;
    if (pref && !A.on) setOn(true);
  };
  root.addEventListener('pointerdown', unlock, true);
  root.addEventListener('keydown', unlock, true);

  root.GladSfx = {
    get on() { return A.on; },
    get wanted() { return pref; },
    setOn,
    toggle() { return setOn(!A.on); },
    onChange(fn) { listeners.add(fn); },
    play(name, ...args) { if (A.on && A.ctx && sfx[name]) { try { sfx[name](...args); } catch (e) { /* audio is optional */ } } },
    strike,
    excite,
  };
})(window);
