/* Gladiator 3D Arena page: watch computer players fight a full game in the 3D arena. */
(function () {
  'use strict';
  const D = window.GLAD_DATA;
  const { Game } = window.GladiatorEngine;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const AI_NAMES = ['Spartacus', 'Crixus', 'Flamma', 'Priscus', 'Verus', 'Tetraites'];

  const arena = window.Arena3D.create({ canvas: $('scene'), huds: $('huds'), banner: $('banner') });
  let gen = 0;
  let speed = 1;

  function makeIO(myGen) {
    const live = () => myGen === gen;
    const never = () => new Promise(() => {});
    const wait = (ms) => new Promise((r) => setTimeout(r, ms * speed));
    return {
      log(msg, cls) {
        if (!live()) return;
        const li = document.createElement('li');
        if (cls) li.className = cls;
        li.innerHTML = msg;
        const t = $('ticker');
        t.appendChild(li);
        while (t.children.length > 4) t.removeChild(t.firstChild);
      },
      update() {
        if (!live()) return;
        arena.sync();
        const g = arena.state.game;
        const phase = { equip: 'Equip Phase', attack: 'Attack Phase', setup: 'Setup', arenaEnd: 'Arena over', over: 'Game over' }[g.phase] || '';
        const crowd = g.turn >= D.RULES.restlessTurn ? ' · 🪨 the crowd is restless' : '';
        $('status').innerHTML = `Arena <b>${g.arena}</b> · Turn <b>${g.turn}</b> · ${phase}${crowd}`;
      },
      delay(ms) { return live() ? wait(ms) : never(); },
      choose() { return never(); },
      humanEquip() { return never(); },
      showRoll(p, v) { return live() ? arena.roll(p, v) : never(); },
      showFlip(label, heads) { return live() ? arena.flip(label, heads) : never(); },
      showCard(kind, d, p) { return live() ? arena.card(kind, d, p) : never(); },
      showPack(a, t) { return live() ? arena.pack(a, t) : never(); },
      packFormed() {},
      arenaEnd(g) { return live() ? arena.arenaEnd(g) : never(); },
    };
  }

  function start() {
    gen += 1;
    const myGen = gen;
    $('ticker').innerHTML = '';
    $('end').hidden = true;
    const n = +$('players').value;
    const g = new Game({ players: Array.from({ length: n }, (_, i) => ({ name: AI_NAMES[i], ai: true })) }, makeIO(myGen));
    arena.attach(g);
    g.run().then((champ) => {
      if (myGen !== gen) return;
      arena.banner(`${esc(champ.name)} IS CHAMPION`, `Crowned after ${g.arena} arenas`, 'win');
      $('end').hidden = false;
      $('end-text').textContent = `${champ.name} won ${g.laurelsToWin} arenas and is crowned Champion of the Arena.`;
    });
  }

  $('speed').onchange = (e) => { speed = +e.target.value; arena.setSpeed(speed); };
  $('bigonly').onchange = (e) => arena.setBigOnly(e.target.checked);
  $('btn-start').onclick = start;
  $('btn-again').onclick = start;
  $('btn-orbit').onclick = () => $('btn-orbit').setAttribute('aria-pressed', String(arena.toggleOrbit()));
  $('btn-orbit').setAttribute('aria-pressed', String(arena.orbit));
  $('btn-sound').onclick = () => {
    const on = arena.toggleSound();
    if (on === 'unsupported') { $('btn-sound').textContent = 'No sound support'; return; }
    $('btn-sound').setAttribute('aria-pressed', String(on));
    $('btn-sound').textContent = on ? '🔊 Sound on' : '🔇 Sound off';
  };

  const syncSound = () => { const S = window.GladSfx; const on = !!S && (S.on || S.wanted); $('btn-sound').setAttribute('aria-pressed', String(on)); $('btn-sound').textContent = on ? '🔊 Sound on' : '🔇 Sound off'; };
  if (window.GladSfx) window.GladSfx.onChange(syncSound);
  syncSound();
  start();
  window.__arena = arena.state; // for testing
  window.__arenaApi = arena;
})();
