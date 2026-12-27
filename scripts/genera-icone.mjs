// Disegna le icone dell'app e la riggiola del bordo: `npm run icone`. Disegni originali di questo progetto.
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const ICONE = fileURLToPath(new URL('../public/icone/', import.meta.url));
mkdirSync(ICONE, { recursive: true });

const C = {
  carta: '#fbf4e2', ink: '#1c1d33', rosso: '#cc3a2b', giallo: '#f2b632', blu: '#2456a6', azzurro: '#8fb8dd',
  verde: '#2f7f55', chiaro: '#a9cf7a', pelle: '#f3cfa8', bruno: '#8a4f2a', bianco: '#ffffff', grigio: '#d9dde6',
};
const L = `stroke="${C.ink}" stroke-linejoin="round" stroke-linecap="round"`;
const raggi = (n, fn) => Array.from({ length: n }, (_, i) => fn((360 / n) * i)).join('');
const compatta = (s) => s.replace(/\n\s*/g, ' ').replace(/(\.\d*?)0+(?=[^\d])/g, '$1').replace(/> </g, '><');

const denaro = `
    <circle r="16" fill="${C.giallo}" ${L} stroke-width="1.8"/>
    <circle r="12.4" fill="none" stroke="${C.rosso}" stroke-width="1.6" stroke-dasharray="1.6 2.3"/>
    ${raggi(8, (a) => `<path d="M0 -10.5 L2.7 -4 L-2.7 -4 Z" transform="rotate(${a})" fill="${C.rosso}"/>`)}
    <circle r="4.6" fill="${C.carta}" ${L} stroke-width="1.3"/>`;

const riggiola = `
  <rect width="30" height="30" fill="${C.carta}"/>
  <path d="M0 0 H11 A11 11 0 0 1 0 11 Z M30 0 V11 A11 11 0 0 1 19 0 Z M30 30 H19 A11 11 0 0 1 30 19 Z M0 30 V19 A11 11 0 0 1 11 30 Z" fill="${C.blu}"/>
  ${raggi(4, (a) => `<path transform="translate(15 15) rotate(${a})" d="M0 0 C4.500 -4 4.500 -9 0 -13 C-4.500 -9 -4.500 -4 0 0 Z" fill="${C.giallo}" stroke="${C.blu}" stroke-width="1.200"/>`)}
  ${raggi(4, (a) => `<path transform="translate(15 15) rotate(${a + 45})" d="M0 0 C2.500 -3 2.500 -6.500 0 -9 C-2.500 -6.500 -2.500 -3 0 0 Z" fill="${C.verde}"/>`)}
  <circle cx="15" cy="15" r="2.700" fill="${C.rosso}"/>`;
writeFileSync(`${ICONE}riggiola.svg`, compatta(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 30 30">${riggiola}</svg>`));

// Il morto che fa cucù da dietro una carta. Raggio 0 = icona piena, che il telefono ritaglia da sé.
const icona = (raggio) => compatta(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
<rect width="512" height="512" rx="${raggio}" fill="#173a7a"/>
<g transform="translate(256 ${raggio ? 262 : 268}) scale(${raggio ? 1 : 0.84})">
  <path d="M-118 150 V-28 C-118 -108 -62 -160 0 -160 S118 -108 118 -28 V150 L78 116 L40 150 L0 116 L-40 150 L-78 116 Z" fill="#f4f7ff" stroke="${C.ink}" stroke-width="13" stroke-linejoin="round"/>
  <ellipse cx="-42" cy="-46" rx="17" ry="25" fill="${C.ink}"/><ellipse cx="42" cy="-46" rx="17" ry="25" fill="${C.ink}"/>
  <circle cx="-36" cy="-55" r="6" fill="#fff"/><circle cx="48" cy="-55" r="6" fill="#fff"/>
  <path d="M-62 -146 L-72 -216 L-32 -184 L0 -228 L32 -184 L72 -216 L62 -146 Q0 -168 -62 -146 Z" fill="${C.giallo}" stroke="${C.ink}" stroke-width="12" stroke-linejoin="round"/>
  <g transform="translate(6 82) rotate(-9)">
    <rect x="-108" y="-68" width="216" height="172" rx="16" fill="${C.carta}" stroke="${C.ink}" stroke-width="12"/>
    <g transform="translate(0 18) scale(3.700)">${denaro}</g>
  </g>
  <ellipse cx="-104" cy="66" rx="25" ry="19" fill="#f4f7ff" stroke="${C.ink}" stroke-width="11"/><ellipse cx="114" cy="34" rx="25" ry="19" fill="#f4f7ff" stroke="${C.ink}" stroke-width="11"/>
</g></svg>`);

writeFileSync(`${ICONE}icona.svg`, icona(112));
const png = (nome, lato, raggio) => sharp(Buffer.from(icona(raggio))).resize(lato, lato).png().toFile(ICONE + nome);
await png('icona-180.png', 180, 0);
