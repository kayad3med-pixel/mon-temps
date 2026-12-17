// Fabrique les .wav des sonneries pour l'application Android : node make-sounds.js <dossier res/raw>
const fs = require('fs'), vm = require('vm'), path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', 'sounds.js'), 'utf8');
const SOUNDS = vm.runInNewContext(src + ';SOUNDS');
const out = process.argv[2]; if (!out) { console.error('usage: node make-sounds.js <dossier>'); process.exit(1); }
fs.mkdirSync(out, { recursive: true });
const SR = 32000, LO = 0.0001;
const wave = { sine: (p) => Math.sin(2 * Math.PI * p), triangle: (p) => 4 * Math.abs(p - Math.floor(p + 0.5)) - 1,
  square: (p) => (p - Math.floor(p) < 0.5 ? 1 : -1), sawtooth: (p) => 2 * (p - Math.floor(p + 0.5)) };
for (const [id, s] of Object.entries(SOUNDS)) {
  const total = Math.max(...s.notes.map((n) => n.t + n.d)) + 0.1, buf = new Float32Array(Math.ceil(total * SR));
  for (const n of s.notes) {
    const a = n.a || 0.02, w = wave[n.w || 'sine'], i0 = Math.floor(n.t * SR), len = Math.floor(n.d * SR);
    for (let i = 0; i < len && i0 + i < buf.length; i++) {
      const x = i / SR;
      const env = x < a ? LO * Math.pow(n.g / LO, x / a) : n.g * Math.pow(LO / n.g, (x - a) / (n.d - a));
      buf[i0 + i] += env * w(n.f * x);
    }
  }
  let peak = 0; for (const v of buf) peak = Math.max(peak, Math.abs(v)); const k = peak ? 0.9 / peak : 1;
  const pcm = Buffer.alloc(buf.length * 2); buf.forEach((v, i) => pcm.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v * k)) * 32767), i * 2));
  const h = Buffer.alloc(44); h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(SR, 24); h.writeUInt32LE(SR * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
  fs.writeFileSync(path.join(out, 'mt_' + id + '.wav'), Buffer.concat([h, pcm]));
  console.log('mt_' + id + '.wav', total.toFixed(1) + ' s', (44 + pcm.length) / 1000 | 0, 'Ko');
}
