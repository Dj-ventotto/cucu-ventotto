// Parole, icone e piccoli aiuti per costruire la pagina.

export const VALORI = ['', 'Asso', 'Due', 'Tre', 'Quattro', 'Cinque', 'Sei', 'Sette', 'Donna', 'Cavallo', 'Re'];
/** Nome lungo e corto, per i cartigli sul tavolo. */
export const NOMI_CARTE = [[], ['Asso', 'A'], ['Due', '2'], ['Tre', '3'], ['Quattro', '4'], ['Cinque', '5'], ['Sei', '6'], ['Sette', '7'], ['Donna', 'Don.'], ['Cavallo', 'Cav.'], ['Re', 'Re']];
export const nomeCarta = (c) => `${VALORI[c.valore]} di ${c.seme}`;
export const immagine = (c) => `/carte/${c.seme}-${c.valore}.webp`;

export const FRASI_MORTO = ['Psst… che carta hai?', 'Ti vedo pallido', 'Io la cambierei', 'Fa freddo di qua', 'Rispondimi…', 'Uuuuuh!'];
export const FRASI_VIVI = ['Cucù!', 'Tocca a te!', 'Che fortuna…', 'Mannaggia!', 'Bella mano'];
export const REAZIONI = ['👻', '😂', '💀', '🤫', '🫵', '🥶', '🤡', '🙏', '👏', '🍋'];

/** Crea un elemento. I testi passano sempre da textContent: niente HTML dagli altri giocatori. */
export function el(tag, attributi = {}, ...figli) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attributi)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k in e && k !== 'list') e[k] = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...figli.flat().filter((f) => f !== null && f !== undefined && f !== false));
  return e;
}

const CUORE = 'M12 21.500C4 14.500 2 11 2 7.500 2 4.500 4.300 2 7 2c2 0 3.800 1 5 3.300C13.200 3 15 2 17 2c2.700 0 5 2.500 5 5.500 0 3.500-2 7-10 14z';
const SVG = {
  cuore: `<path d="${CUORE}" fill="#c92d24" stroke="#14100b" stroke-width="2.200"/>`,
  vuoto: `<path d="${CUORE}" fill="#fdf5e4" stroke="#14100b" stroke-width="2.200"/>`,
  fantasma: '<path d="M3 26V12C3 5.500 7 1.500 12 1.500S21 5.500 21 12v14l-3-2.800-3 2.800-3-2.800L9 26l-3-2.800z" fill="#fdf5e4" stroke="#14100b" stroke-width="1.200" stroke-linejoin="round"/><path d="M17.500 7.500v14M19.300 10v12" stroke="#14100b" stroke-width=".8"/><ellipse cx="8.500" cy="10.500" rx="1.800" ry="2.600" fill="#14100b"/><ellipse cx="14.500" cy="10.500" rx="1.800" ry="2.600" fill="#14100b"/><ellipse cx="11.500" cy="17" rx="1.900" ry="2.400" fill="#14100b"/>',
  menu: '<path d="M3 5h18M3 12h18M3 19h18" stroke="currentColor" stroke-width="3"/>',
  chat: '<path d="M2.500 4h19v13H12l-5 4.500V17H2.500z" fill="none" stroke="currentColor" stroke-width="2.400" stroke-linejoin="round"/><path d="M6.500 8.500h11M6.500 12.500h7" stroke="currentColor" stroke-width="1.600"/>',
};
export function icona(nome) {
  const t = document.createElement('template');
  t.innerHTML = `<svg viewBox="0 0 24 ${nome === 'fantasma' ? 28 : 24}" aria-hidden="true">${SVG[nome]}</svg>`;
  return t.content.firstChild;
}

/** Il sole che conta il tempo: 24 raggi che si spengono. Con `testo` ha i secondi al centro. */
export function sole(testo = false) {
  const raggi = Array.from({ length: 24 }, (_, i) => {
    const t = -Math.PI / 2 + (i / 24) * 2 * Math.PI;
    const p = (r, d) => `${(r * Math.cos(t + d)).toFixed(1)} ${(r * Math.sin(t + d)).toFixed(1)}`;
    return `<path d="M${p(27, -0.115)}L${p(41, 0)}L${p(27, 0.115)}Z"/>`;
  }).join('');
  const t = document.createElement('template');
  t.innerHTML = `<svg class="sole" viewBox="-46 -46 92 92" aria-hidden="true"><circle r="45" fill="#fdf5e4"/><circle r="43" fill="#14100b"/>${raggi}${testo ? '<circle r="25" fill="#fdf5e4"/><text y="7" text-anchor="middle" font-size="20" font-weight="800"></text>' : ''}</svg>`;
  const svg = t.content.firstChild;
  const punte = [...svg.querySelectorAll('path')];
  return {
    el: svg,
    segna(quota, scritta = '') {
      const accesi = Math.ceil(quota * 24);
      punte.forEach((p, i) => p.classList.toggle('spento', i < 24 - accesi));
      if (testo) svg.querySelector('text').textContent = scritta;
    },
  };
}

const elenco = (v) => (v.length < 2 ? v.join('') : `${v.slice(0, -1).join(', ')} e ${v.at(-1)}`);

/** Racconta un evento pubblico in una riga. `n` traduce un id nel nome. */
export function racconta(e, n) {
  switch (e.tipo) {
    case 'inizio': return `Si comincia con ${e.vite} ${e.vite === 1 ? 'vita' : 'vite'} a testa.`;
    case 'mano': return `Mano ${e.mano} · mazziere ${n(e.mazziere)}`;
    case 'tengo': return e.automatico ? `${n(e.chi)} non risponde: tiene.` : `${n(e.chi)} tiene.`;
    case 'fermo': return `${n(e.chi)} ha il ${VALORI[e.carta.valore]}: passa.`;
    case 'scambio': return `${n(e.chi)} cambia con ${n(e.con)}.`;
    case 'cucu': return `Cucù! ${n(e.da)} mostra il ${nomeCarta(e.carta)}: ${n(e.chi)} resta con la sua.`;
    case 'salta': return `Salta cavallo! ${n(e.da)} mostra il ${nomeCarta(e.carta)}.`;
    case 'pesca': return e.modo === 'smezza' ? `${n(e.chi)} smezza il mazzo e pesca.` : `${n(e.chi)} prende la ${e.numero}ª carta del mazzo.`;
    case 'pescaRe': return `${n(e.chi)} trova il ${nomeCarta(e.carta)}: tiene la sua.`;
    case 'scoperta': {
      if (e.annullata) return 'Resterebbero tutti senza vite: la mano non vale, si rigioca.';
      const chi = `${elenco(e.perdenti.map(n))} ${e.perdenti.length > 1 ? 'perdono' : 'perde'} una vita (${VALORI[e.minimo]}).`;
      return e.morti.length ? `${chi} ${elenco(e.morti.map(n))} ${e.morti.length > 1 ? 'sono morti' : 'è tra i morti'}.` : chi;
    }
    case 'annullata': return 'È rimasto uno solo in mano: si ridanno le carte.';
    case 'richiesta': return `${n(e.morto)}, dall'aldilà: «${n(e.vivo)} mi ha parlato!»`;
    case 'vitaPassata': return `${n(e.da)} confessa e cede una vita a ${n(e.a)}${e.muore ? ', e finisce tra i morti' : ''}.`;
    case 'negata': return `${n(e.vivo)} nega di aver parlato con ${n(e.morto)}.`;
    case 'scaduta': return `${n(e.vivo)} non ha risposto: la vita non passa.`;
    case 'richiestaAnnullata': return `La richiesta di ${n(e.morto)} è annullata.`;
    case 'uscito': return `${n(e.chi)} ha lasciato il tavolo.`;
    case 'vittoria': return `${n(e.chi)} vince la partita!`;
    default: return '';
  }
}
