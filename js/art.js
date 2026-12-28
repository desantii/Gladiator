/* Card images: finished card faces (name, art, text and stats printed on the image), keyed by the
 * card keys in data.js. Gladiator, weapon, armor, special and legendary cards. Cards without an entry
 * fall back to the in-game card frame. */
(function (root) {
  root.GLAD_CARD_FACES = {
    amazonia: 'art/web/amazonia.webp?v=4',
    aqua: 'art/web/aqua.webp?v=4',
    bestia: 'art/web/bestia.webp?v=4',
    canis: 'art/web/canis.webp?v=4',
    cassis: 'art/web/cassis.webp?v=4',
    cerberus: 'art/web/cerberus.webp?v=4',
    clava: 'art/web/clava.webp?v=4',
    debilis: 'art/web/debilis.webp?v=4',
    ensis: 'art/web/ensis.webp?v=4',
    flagrum: 'art/web/flagrum.webp?v=4',
    fortuna: 'art/web/fortuna.webp?v=4',
    fulgur: 'art/web/fulgur.webp?v=4',
    furor: 'art/web/furor.webp?v=4',
    galea: 'art/web/galea.webp?v=4',
    gladius: 'art/web/gladius.webp?v=4',
    harena: 'art/web/harena.webp?v=4',
    hasta: 'art/web/hasta.webp?v=4',
    hephaesti: 'art/web/hephaesti.webp?v=4',
    interceptio: 'art/web/interceptio.webp?v=4',
    invictus: 'art/web/invictus.webp?v=4',
    leo: 'art/web/leo.webp?v=4',
    manica: 'art/web/manica.webp?v=4',
    ocreae: 'art/web/ocreae.webp?v=4',
    parma: 'art/web/parma.webp?v=4',
    pilum: 'art/web/pilum.webp?v=4',
    pugio: 'art/web/pugio.webp?v=4',
    rete: 'art/web/rete.webp?v=4',
    retiarius: 'art/web/retiarius.webp?v=4',
    scutum: 'art/web/scutum.webp?v=4',
    segmentata: 'art/web/segmentata.webp?v=4',
    sica: 'art/web/sica.webp?v=4',
    spatha: 'art/web/spatha.webp?v=4',
    squamata: 'art/web/squamata.webp?v=4',
    subarmalis: 'art/web/subarmalis.webp?v=4',
    talaria: 'art/web/talaria.webp?v=4',
    tridens: 'art/web/tridens.webp?v=4',
    ursus: 'art/web/ursus.webp?v=4',
    velox: 'art/web/velox.webp?v=4',
    volumen: 'art/web/volumen.webp?v=4',
    vulgaris: 'art/web/vulgaris.webp?v=4',
  };
  // The Sacred Coin: photos of the real coin, front (Heads) and back (Tails).
  root.GLAD_COIN = { heads: 'art/web/coin-heads.webp?v=1', tails: 'art/web/coin-tails.webp?v=1' };
  // Deck backs (the user's card-back art).
  root.GLAD_BACKS = { equip: 'art/web/back-equipment.webp?v=1', attack: 'art/web/back-attack.webp?v=2', hades: 'art/web/back-hades.webp?v=2', glad: 'art/web/back-gladiator.webp?v=1' };
  root.GLAD_ART = root.GLAD_ART || {};
})(typeof window !== 'undefined' ? window : globalThis);
