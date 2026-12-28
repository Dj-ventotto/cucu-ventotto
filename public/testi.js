// Parole, icone e piccoli aiuti per costruire la pagina.

export const VALORI = ['', 'Asso', 'Due', 'Tre', 'Quattro', 'Cinque', 'Sei', 'Sette', 'Donna', 'Cavallo', 'Re'];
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

const SVG = {
  cuore: '<path d="M12 21C4 14.500 2 11 2 7.500 2 4.500 4.300 2.500 7 2.500c2 0 3.800 1 5 3 1.200-2 3-3 5-3 2.700 0 5 2 5 5 0 3.500-2 7-10 13.500z" fill="#ff5a45" stroke="#17203c" stroke-width="1.600"/>',
  fantasma: '<path d="M3 26V12C3 5.500 7 1.500 12 1.500S21 5.500 21 12v14l-3-2.800-3 2.800-3-2.800L9 26l-3-2.800z" fill="currentColor" stroke="#17203c" stroke-width="1.400" stroke-linejoin="round"/><ellipse cx="8.700" cy="10.500" rx="1.700" ry="2.500" fill="#17203c"/><ellipse cx="15.300" cy="10.500" rx="1.700" ry="2.500" fill="#17203c"/><ellipse cx="12" cy="16.500" rx="1.900" ry="2.300" fill="#17203c"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16" stroke="currentColor" stroke-width="2.600" stroke-linecap="round"/>',
  chat: '<path d="M4 4h16a1.500 1.500 0 0 1 1.500 1.500v10A1.500 1.500 0 0 1 20 17h-8l-5 4v-4H4a1.500 1.500 0 0 1-1.500-1.500v-10A1.500 1.500 0 0 1 4 4z" fill="none" stroke="currentColor" stroke-width="2.400" stroke-linejoin="round"/>',
};
export function icona(nome) {
  const t = document.createElement('template');
  t.innerHTML = `<svg viewBox="0 0 24 ${nome === 'fantasma' ? 28 : 24}" aria-hidden="true">${SVG[nome]}</svg>`;
  return t.content.firstChild;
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
