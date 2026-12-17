'use strict';
/* Sonneries de Mon Temps : synthétisées (aucun fichier audio dans la version web).
   Chaque note : f = fréquence (Hz), t = départ (s), d = durée (s), g = volume 0-1, w = forme d'onde, a = attaque (s).
   Les mêmes définitions servent à fabriquer les fichiers .wav de l'application Android (android-build/make-sounds.js). */
const SOUNDS = (() => {
  const seq = (freqs, step, d, g, w) => freqs.map((f, i) => ({ f, t: i * step, d, g, w: w || 'sine' }));
  const bell = (f, t0) => [{ f, t: t0, d: 2.2, g: 0.42 }, { f: f * 2.76, t: t0, d: 1.4, g: 0.2 }, { f: f * 5.4, t: t0, d: 0.8, g: 0.1 }];
  const beeps = [];
  [0, 1.1].forEach((b) => [0, 0.25, 0.5].forEach((o) => beeps.push({ f: 1000, t: b + o, d: 0.16, g: 0.45 })));
  return {
    carillon: { name: 'Carillon', notes: seq([880, 1174.66, 1567.98, 1174.66, 880, 1174.66, 1567.98], 0.28, 0.55, 0.4) },
    cloche: { name: 'Cloche', notes: [...bell(660, 0), ...bell(660, 1.3)] },
    bip: { name: 'Bip-bip', notes: beeps },
    alarme: { name: 'Alarme', notes: seq([880, 660, 880, 660, 880, 660, 880, 660], 0.22, 0.2, 0.22, 'square') },
    harpe: { name: 'Harpe', notes: seq([523.25, 659.25, 783.99, 1046.5, 1318.5, 1046.5, 783.99], 0.16, 1.1, 0.4, 'triangle') },
    zen: { name: 'Bol tibétain', notes: [{ f: 330, t: 0, d: 3.6, g: 0.4, a: 0.12 }, { f: 332, t: 0, d: 3.6, g: 0.3, a: 0.12 },
      { f: 660, t: 0, d: 2.6, g: 0.14, a: 0.12 }, { f: 990, t: 0, d: 1.6, g: 0.07, a: 0.12 }] },
  };
})();
