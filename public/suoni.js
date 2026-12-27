// Suoni sintetizzati al momento (nessun file) e vibrazione.

let ctx = null;
let acceso = localStorage.getItem('cucu.suoni') !== 'no';

export const suoniAccesi = () => acceso;
export function accendiSuoni(si) {
  acceso = si;
  localStorage.setItem('cucu.suoni', si ? 'si' : 'no');
}

// I telefoni permettono l'audio solo dopo un tocco.
export function sblocca() {
  ctx ??= new (window.AudioContext || window.webkitAudioContext)();
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
}

function nota(freq, da, durata, { tipo = 'sine', volume = 0.25, fine = freq } = {}) {
  const t = ctx.currentTime + da;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = tipo;
  o.frequency.setValueAtTime(freq, t);
  o.frequency.exponentialRampToValueAtTime(fine, t + durata);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(volume, t + 0.015);
  g.gain.exponentialRampToValueAtTime(0.0001, t + durata);
  o.connect(g).connect(ctx.destination);
  o.start(t);
  o.stop(t + durata + 0.02);
}

function colpo(da, freq, volume = 0.5, durata = 0.07) {
  const t = ctx.currentTime + da;
  const n = Math.floor(ctx.sampleRate * durata);
  const b = ctx.createBuffer(1, n, ctx.sampleRate);
  const d = b.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 3;
  const s = ctx.createBufferSource();
  const f = ctx.createBiquadFilter();
  const g = ctx.createGain();
  s.buffer = b;
  f.type = 'bandpass';
  f.frequency.value = freq;
  f.Q.value = 3;
  g.gain.value = volume;
  s.connect(f).connect(g).connect(ctx.destination);
  s.start(t);
}

const SUONI = {
  carta: () => colpo(0, 2600, 0.35, 0.05),
  turno: () => { nota(660, 0, 0.12, { volume: 0.16 }); nota(990, 0.1, 0.2, { volume: 0.16 }); },
  // Il cuculo: terza discendente, due volte.
  cucu: () => { for (const d of [0, 0.62]) { nota(784, d, 0.2, { volume: 0.4, tipo: 'triangle' }); nota(622, d + 0.25, 0.32, { volume: 0.4, tipo: 'triangle' }); } },
  // Galoppo: tre zoccoli e una pausa.
  salta: () => { for (let g = 0; g < 4; g++) [0, 0.09, 0.18].forEach((d, i) => colpo(g * 0.34 + d, i === 2 ? 620 : 900, 1.4)); },
  perde: () => nota(330, 0, 0.5, { tipo: 'triangle', fine: 110, volume: 0.3 }),
  morto: () => { nota(420, 0, 1.1, { fine: 250, volume: 0.16 }); nota(428, 0.05, 1.1, { fine: 244, volume: 0.16 }); },
  vita: () => [523, 659, 784].forEach((f, i) => nota(f, i * 0.1, 0.25, { volume: 0.2 })),
  vittoria: () => [523, 659, 784, 1047, 784, 1047].forEach((f, i) => nota(f, i * 0.14, 0.32, { tipo: 'triangle', volume: 0.3 })),
};
const VIBRAZIONI = {
  turno: [60], cucu: [120, 70, 260], salta: [40, 50, 40, 50, 40, 130, 40, 50, 40, 50, 40], perde: [220], morto: [80, 60, 80], vittoria: [80, 60, 80, 60, 300],
};

export function suona(nome) {
  if (!acceso || document.hidden) return;
  try { navigator.vibrate?.(VIBRAZIONI[nome] ?? 0); } catch { /* non supportata */ }
  if (ctx?.state === 'running') SUONI[nome]?.();
}
