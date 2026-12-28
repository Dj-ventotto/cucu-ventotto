// Disegna l'icona del sito, i raggi e la striscia di petali: `npm run icone`. Disegno di Claude Design per questo gioco.
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const ICONE = fileURLToPath(new URL('../public/icone/', import.meta.url));
mkdirSync(ICONE, { recursive: true });

const C = { carta: '#fdf5e4', ink: '#14100b', rosso: '#c92d24', scuro: '#ab231b', giallo: '#f5dc3a' };
const L = `stroke="${C.ink}" stroke-linejoin="round" stroke-linecap="round"`;
const raggi = (n, fn) => Array.from({ length: n }, (_, i) => fn((360 / n) * i)).join('');
const compatta = (s) => s.replace(/\n\s*/g, ' ').replace(/(\.\d*?)0+(?=[^\d])/g, '$1').replace(/> </g, '><');

const denaro = `
    <circle r="16" fill="${C.giallo}" ${L} stroke-width="1.8"/>
    <circle r="12.4" fill="none" stroke="${C.rosso}" stroke-width="1.6" stroke-dasharray="1.6 2.3"/>
    ${raggi(8, (a) => `<path d="M0 -10.5 L2.7 -4 L-2.7 -4 Z" transform="rotate(${a})" fill="${C.rosso}"/>`)}
    <circle r="4.6" fill="${C.carta}" ${L} stroke-width="1.3"/>`;

// Raggi rossi: sfondo di ingresso, pesca, gridi e vittoria.
const raggio = (da, a, w) => raggi(72, (g) => {
  const p = (d, r) => { const t = (g * Math.PI) / 180 + d; return `${(r * Math.cos(t)).toFixed(1)} ${(r * Math.sin(t)).toFixed(1)}`; };
  return `M${p(0, da)}L${p(-w, a)}L${p(w, a)}Z`;
});
writeFileSync(`${ICONE}raggi.svg`, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-700 -700 1400 1400"><path d="${raggio(40, 1000, 0.016)}" fill="${C.scuro}"/></svg>`);
writeFileSync(`${ICONE}striscia.svg`, compatta(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 26" width="20" height="26">
  <rect width="20" height="26" fill="${C.ink}"/>
  <path d="M0 4Q6 13 0 22M20 4Q14 13 20 22M7.500 13L10 10.500L12.500 13L10 15.500Z" fill="${C.giallo}"/>
  <path d="M0 1.500H20M0 24.500H20" stroke="${C.carta}" stroke-width="1.500"/></svg>`));

// Il morto che fa cucù da dietro una carta. Raggio 0 = icona piena, che il telefono ritaglia da sé.
const icona = (raggio0) => compatta(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
<rect width="512" height="512" rx="${raggio0}" fill="${C.rosso}"/>
<path transform="translate(256 262)" d="${raggio(60, 420, 0.022)}" fill="${C.scuro}" clip-path="url(#c)"/><clipPath id="c"><rect x="-256" y="-262" width="512" height="512" rx="${raggio0}"/></clipPath>
<g transform="translate(256 ${raggio0 ? 262 : 268}) scale(${raggio0 ? 1 : 0.84})">
  <path d="M-118 150 V-28 C-118 -108 -62 -160 0 -160 S118 -108 118 -28 V150 L78 116 L40 150 L0 116 L-40 150 L-78 116 Z" fill="${C.carta}" stroke="${C.ink}" stroke-width="13" stroke-linejoin="round"/>
  <ellipse cx="-42" cy="-46" rx="17" ry="25" fill="${C.ink}"/><ellipse cx="42" cy="-46" rx="17" ry="25" fill="${C.ink}"/>
  <circle cx="-36" cy="-55" r="6" fill="#fff"/><circle cx="48" cy="-55" r="6" fill="#fff"/>
  <path d="M-62 -146 L-72 -216 L-32 -184 L0 -228 L32 -184 L72 -216 L62 -146 Q0 -168 -62 -146 Z" fill="${C.giallo}" stroke="${C.ink}" stroke-width="12" stroke-linejoin="round"/>
  <g transform="translate(6 82) rotate(-9)">
    <rect x="-108" y="-68" width="216" height="172" rx="16" fill="${C.carta}" stroke="${C.ink}" stroke-width="12"/>
    <g transform="translate(0 18) scale(3.700)">${denaro}</g>
  </g>
  <ellipse cx="-104" cy="66" rx="25" ry="19" fill="${C.carta}" stroke="${C.ink}" stroke-width="11"/><ellipse cx="114" cy="34" rx="25" ry="19" fill="${C.carta}" stroke="${C.ink}" stroke-width="11"/>
</g></svg>`);

writeFileSync(`${ICONE}cucu.svg`, icona(112));
const png = (nome, lato, raggio) => sharp(Buffer.from(icona(raggio))).resize(lato, lato).png().toFile(ICONE + nome);
await png('cucu-180.png', 180, 0);
