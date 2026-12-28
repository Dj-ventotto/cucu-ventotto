// Motore del Cucù (col morto e salta cavallo).
//
// Nessuna rete e nessun timer qui dentro: solo regole. Lo stato è un oggetto
// JSON puro (si può salvare e ricaricare) e ogni funzione restituisce la lista
// degli eventi PUBBLICI accaduti. Negli eventi non finisce mai una carta coperta.

import { randomInt, randomUUID } from 'node:crypto';

export const SEMI = ['denari', 'coppe', 'spade', 'bastoni'];
export const DONNA = 8;
export const CAVALLO = 9;
export const RE = 10;

export const MIN_GIOCATORI = 2;
export const MAX_GIOCATORI = 20;
export const MIN_VITE = 1;
export const MAX_VITE = 10;

export const DURATA_RICHIESTA = 30_000;
export const ATTESA_RICHIESTA = 60_000;

/** Errore di regola: il messaggio è pensato per essere mostrato al giocatore. */
export class ErroreGioco extends Error {}

export function nuovoMazzo() {
  return SEMI.flatMap((seme) =>
    Array.from({ length: 10 }, (_, i) => ({ seme, valore: i + 1, mostrata: false })),
  );
}

/** Fisher-Yates. `caso(n)` restituisce un intero in [0, n). */
export function mescola(carte, caso = randomInt) {
  const m = [...carte];
  for (let i = m.length - 1; i > 0; i--) {
    const j = caso(i + 1);
    [m[i], m[j]] = [m[j], m[i]];
  }
  return m;
}

const faccia = (c) => ({ seme: c.seme, valore: c.valore });

/* ------------------------------------------------------------------ */
/* Avvio e distribuzione                                               */
/* ------------------------------------------------------------------ */

export function creaPartita({ ids, vite = 3, caso = randomInt }) {
  if (ids.length < MIN_GIOCATORI) throw new ErroreGioco('Servono almeno 2 giocatori.');
  if (ids.length > MAX_GIOCATORI) throw new ErroreGioco('Al massimo 20 giocatori.');
  if (new Set(ids).size !== ids.length) throw new Error('Id duplicati');
  if (!Number.isInteger(vite) || vite < MIN_VITE || vite > MAX_VITE) {
    throw new ErroreGioco('Le vite devono essere da 1 a 10.');
  }
  return {
    fase: 'pronta', // pronta → turno → scoperta → turno … → finita
    mano: 0,
    viteIniziali: vite,
    giocatori: ids.map((id) => ({ id, vite, carta: null, uscito: false })),
    // Il primo mazziere è a caso: si parte da chi lo precede, poi si ruota.
    mazziere: ids[caso(ids.length)],
    ripetiMazziere: false,
    ordine: [], // chi gioca la mano, dal primo di turno al mazziere
    turno: 0, // indice in `ordine`
    mazzo: [],
    scoperte: false,
    esito: null,
    vincitore: null,
    richiesta: null,
    attese: {}, // "morto>vivo" → istante da cui si può richiedere di nuovo
  };
}

export const giocatore = (g, id) => g.giocatori.find((p) => p.id === id);
export const vivi = (g) => g.giocatori.filter((p) => p.vite > 0);
export const diTurno = (g) => (g.fase === 'turno' ? g.ordine[g.turno] : null);

/** I vivi in ordine di posto, partendo da chi siede dopo `id` e finendo con `id`. */
function viviDopo(g, id) {
  const da = g.giocatori.findIndex((p) => p.id === id);
  const n = g.giocatori.length;
  const giro = [];
  for (let k = 1; k <= n; k++) {
    const p = g.giocatori[(da + k) % n];
    if (p.vite > 0) giro.push(p.id);
  }
  return giro;
}

/** Cavallo e Re stanno scoperti sul tavolo appena arrivano in mano a qualcuno. */
const inVista = (carta) => ({ ...carta, mostrata: bloccata(carta) });

/**
 * Distribuisce una nuova mano. `mazzo` serve ai test: le carte si danno
 * dall'inizio dell'array, una a testa seguendo l'ordine di gioco.
 */
export function nuovaMano(g, { mazzo, caso = randomInt } = {}) {
  if (g.fase === 'finita') throw new ErroreGioco('La partita è finita.');
  if (g.fase === 'turno') throw new ErroreGioco('La mano è ancora in corso.');

  const tieniMazziere = g.ripetiMazziere && giocatore(g, g.mazziere).vite > 0;
  if (!tieniMazziere) g.mazziere = viviDopo(g, g.mazziere)[0];
  g.ripetiMazziere = false;

  g.mano += 1;
  g.fase = 'turno';
  g.turno = 0;
  g.scoperte = false;
  g.esito = null;
  g.ordine = viviDopo(g, g.mazziere);
  g.mazzo = (mazzo ?? mescola(nuovoMazzo(), caso)).map((c) => ({ ...c, mostrata: false }));
  for (const p of g.giocatori) p.carta = null;
  for (const id of g.ordine) giocatore(g, id).carta = inVista(g.mazzo.shift());

  return [{ tipo: 'mano', mano: g.mano, mazziere: g.mazziere }, ...passaFermi(g)];
}

/* ------------------------------------------------------------------ */
/* Mosse                                                               */
/* ------------------------------------------------------------------ */

function controllaTurno(g, id) {
  if (g.fase !== 'turno') throw new ErroreGioco('Adesso non si può giocare.');
  if (diTurno(g) !== id) throw new ErroreGioco('Non è il tuo turno.');
}

export function tengo(g, id, { automatico = false } = {}) {
  controllaTurno(g, id);
  return [{ tipo: 'tengo', chi: id, automatico }, ...avanza(g)];
}

/** Cavallo e Re non si cambiano: né li si può prendere, né chi li ha può darli via. */
const bloccata = (carta) => carta.valore >= CAVALLO;

/** Chi non ha niente da scegliere: ha un Re, o un Cavallo. L'ultimo però col Cavallo può pescare. */
function fermo(g, k) {
  const { carta } = giocatore(g, g.ordine[k]);
  return bloccata(carta) && !(carta.valore === CAVALLO && k === g.ordine.length - 1);
}

/** Il turno salta da solo chi è fermo; se non resta nessuno si scoprono le carte. */
function passaFermi(g) {
  const eventi = [];
  while (g.turno < g.ordine.length && fermo(g, g.turno)) {
    const chi = diTurno(g);
    eventi.push({ tipo: 'fermo', chi, carta: faccia(giocatore(g, chi).carta) });
    g.turno += 1;
  }
  return g.turno >= g.ordine.length ? [...eventi, ...scopri(g)] : eventi;
}

/**
 * Da che punto del mazzo si pesca, contando da 1 (la carta in cima).
 * `scelta`: 'smezza' alza il mazzo più o meno a metà, un numero conta le carte.
 */
function puntoDiPesca(g, scelta, caso) {
  const n = g.mazzo.length;
  if (scelta === 'smezza') {
    // Nessuno taglia mai preciso: un punto a caso nella metà centrale.
    const da = Math.floor(n / 4);
    return da + 1 + caso(Math.max(1, n - 2 * da));
  }
  if (!Number.isInteger(scelta) || scelta < 1 || scelta > n) {
    throw new ErroreGioco(`Scegli una carta da 1 a ${n}.`);
  }
  return scelta;
}

/** `pesca` serve solo a chi non ha nessuno con cui scambiare: vedi puntoDiPesca. */
export function cambio(g, id, { pesca = 1, caso = randomInt } = {}) {
  controllaTurno(g, id);
  const io = giocatore(g, id);
  // Si pesca se dopo di me non c'è nessuno, o solo Cavalli. La scelta si controlla prima di toccare le carte.
  const siPesca = g.ordine.slice(g.turno + 1).every((x) => giocatore(g, x).carta.valore === CAVALLO);
  const punto = siPesca ? puntoDiPesca(g, pesca, caso) : null;
  const eventi = [];

  // Si prova con chi segue; ogni Cavallo fa saltare al giocatore dopo.
  for (let k = g.turno + 1; k < g.ordine.length; k++) {
    const altro = giocatore(g, g.ordine[k]);
    if (altro.carta.valore === RE) {
      altro.carta.mostrata = true;
      eventi.push({ tipo: 'cucu', chi: id, da: altro.id, carta: faccia(altro.carta) });
      return [...eventi, ...avanza(g)];
    }
    if (altro.carta.valore === CAVALLO) {
      altro.carta.mostrata = true;
      eventi.push({ tipo: 'salta', chi: id, da: altro.id, carta: faccia(altro.carta) });
      continue;
    }
    [io.carta, altro.carta] = [altro.carta, io.carta];
    eventi.push({ tipo: 'scambio', chi: id, con: altro.id });
    return [...eventi, ...avanza(g)];
  }

  // Nessuno dopo di me (sono il mazziere, o ho saltato oltre): si pesca.
  const [pescata] = g.mazzo.splice(punto - 1, 1);
  const come = pesca === 'smezza' ? { modo: 'smezza' } : { modo: 'conta', numero: punto };
  if (pescata.valore === RE) {
    eventi.push({ tipo: 'pescaRe', chi: id, ...come, carta: faccia(pescata) });
  } else {
    io.carta = inVista(pescata);
    eventi.push({ tipo: 'pesca', chi: id, ...come });
  }
  return [...eventi, ...avanza(g)];
}

function avanza(g) {
  g.turno += 1;
  return passaFermi(g);
}

/* ------------------------------------------------------------------ */
/* Fine della mano                                                     */
/* ------------------------------------------------------------------ */

function scopri(g) {
  const inMano = g.ordine.map((id) => giocatore(g, id));
  const minimo = Math.min(...inMano.map((p) => p.carta.valore));
  const perdenti = inMano.filter((p) => p.carta.valore === minimo);
  const carte = inMano.map((p) => ({ id: p.id, carta: faccia(p.carta) }));

  g.fase = 'scoperta';
  g.scoperte = true;

  const idPerdenti = perdenti.map((p) => p.id);
  const resterebbeQualcuno = g.giocatori.some(
    (p) => p.vite - (idPerdenti.includes(p.id) ? 1 : 0) > 0,
  );

  if (!resterebbeQualcuno) {
    g.ripetiMazziere = true;
    g.esito = { annullata: true, motivo: 'tutti', minimo, perdenti: idPerdenti, morti: [] };
    return [{ tipo: 'scoperta', carte, ...g.esito }];
  }

  for (const p of perdenti) p.vite -= 1;
  const morti = perdenti.filter((p) => p.vite === 0).map((p) => p.id);
  g.esito = { annullata: false, minimo, perdenti: idPerdenti, morti };
  return [{ tipo: 'scoperta', carte, ...g.esito }, ...dopoCambioVite(g)];
}

/** Da chiamare ogni volta che le vite cambiano. */
function dopoCambioVite(g) {
  const rimasti = vivi(g);
  if (rimasti.length === 1) {
    const eventi = annullaRichiesta(g, 'fine');
    g.fase = 'finita';
    g.vincitore = rimasti[0].id;
    return [...eventi, { tipo: 'vittoria', chi: g.vincitore }];
  }
  const r = g.richiesta;
  if (r && (giocatore(g, r.vivo).vite === 0 || giocatore(g, r.morto).uscito)) {
    return annullaRichiesta(g, 'decaduta');
  }
  return [];
}

/** Toglie dalla mano in corso chi ha appena perso l'ultima vita o se n'è andato. */
function togliDallaMano(g, id) {
  if (g.fase !== 'turno') return [];
  const i = g.ordine.indexOf(id);
  if (i < 0) return [];
  g.ordine.splice(i, 1);
  giocatore(g, id).carta = null;
  if (i < g.turno) g.turno -= 1;

  if (g.ordine.length < 2) {
    // Non c'è più nessuno con cui confrontarsi: si ridà, senza scoprire.
    g.fase = 'scoperta';
    g.esito = { annullata: true, motivo: 'pochi', perdenti: [], morti: [] };
    return [{ tipo: 'annullata', motivo: 'pochi' }];
  }
  return passaFermi(g);
}

/** Il giocatore lascia la partita per sempre. */
export function abbandona(g, id) {
  const p = giocatore(g, id);
  if (!p || p.uscito || g.fase === 'finita') return [];
  p.vite = 0;
  p.uscito = true;
  const eventi = dopoCambioVite(g);
  return g.fase === 'finita' ? eventi : [...eventi, ...togliDallaMano(g, id)];
}

/* ------------------------------------------------------------------ */
/* Il morto                                                            */
/* ------------------------------------------------------------------ */

const coppia = (morto, vivo) => `${morto}>${vivo}`;

/** Millisecondi da aspettare prima che `morto` possa richiamare in causa `vivo`. */
export const attesaResidua = (g, morto, vivo, ora) =>
  Math.max(0, (g.attese[coppia(morto, vivo)] ?? 0) - ora);

export function miHaParlato(g, idMorto, idVivo, ora, durata = DURATA_RICHIESTA) {
  if (g.fase === 'finita' || g.fase === 'pronta') throw new ErroreGioco('La partita non è in corso.');
  const morto = giocatore(g, idMorto);
  const vivo = giocatore(g, idVivo);
  if (!morto || morto.uscito || morto.vite > 0) throw new ErroreGioco('Solo un morto può farlo.');
  if (!vivo || vivo.vite === 0) throw new ErroreGioco('Devi scegliere un giocatore vivo.');
  if (g.richiesta) throw new ErroreGioco("C'è già una richiesta aperta: aspetta la risposta.");
  const attesa = attesaResidua(g, idMorto, idVivo, ora);
  if (attesa > 0) {
    throw new ErroreGioco(`Aspetta ancora ${Math.ceil(attesa / 1000)} secondi prima di richiamarlo.`);
  }
  g.richiesta = { id: randomUUID(), morto: idMorto, vivo: idVivo, scade: ora + durata };
  return [{ tipo: 'richiesta', morto: idMorto, vivo: idVivo }];
}

function chiudiRichiesta(g, ora, attesa) {
  const r = g.richiesta;
  g.richiesta = null;
  g.attese[coppia(r.morto, r.vivo)] = ora + attesa;
  return r;
}

export function rispondi(g, id, idRichiesta, conferma, ora, attesa = ATTESA_RICHIESTA) {
  const r = g.richiesta;
  if (!r || r.id !== idRichiesta) throw new ErroreGioco('Questa richiesta non è più aperta.');
  if (r.vivo !== id) throw new ErroreGioco('Può rispondere solo il giocatore chiamato in causa.');
  if (ora >= r.scade) throw new ErroreGioco('Tempo scaduto: la vita non passa.');
  chiudiRichiesta(g, ora, attesa);

  if (conferma !== true) return [{ tipo: 'negata', morto: r.morto, vivo: r.vivo }];

  const vivo = giocatore(g, r.vivo);
  const morto = giocatore(g, r.morto);
  vivo.vite -= 1;
  morto.vite += 1; // rientra dalla prossima mano: non è in `ordine`
  const eventi = [{ tipo: 'vitaPassata', da: vivo.id, a: morto.id, muore: vivo.vite === 0 }];
  if (vivo.vite === 0) eventi.push(...togliDallaMano(g, vivo.id));
  return eventi;
}

export function scadiRichiesta(g, ora, attesa = ATTESA_RICHIESTA) {
  if (!g.richiesta || ora < g.richiesta.scade) return [];
  const r = chiudiRichiesta(g, ora, attesa);
  return [{ tipo: 'scaduta', morto: r.morto, vivo: r.vivo }];
}

function annullaRichiesta(g, motivo) {
  if (!g.richiesta) return [];
  const { morto, vivo, scade } = g.richiesta;
  g.richiesta = null;
  g.attese[coppia(morto, vivo)] = scade + ATTESA_RICHIESTA;
  return [{ tipo: 'richiestaAnnullata', morto, vivo, motivo }];
}

/* ------------------------------------------------------------------ */
/* Cosa può vedere ciascuno                                            */
/* ------------------------------------------------------------------ */

/** Stato filtrato: di una carta coperta altrui si sa solo che esiste. */
export function vistaPer(g, id, ora) {
  return {
    fase: g.fase,
    mano: g.mano,
    mazziere: g.mazziere,
    diTurno: diTurno(g),
    // Chi non ha nessuno dopo di sé pesca invece di scambiare.
    ultimo: g.fase === 'turno' ? g.ordine.at(-1) : null,
    nelMazzo: g.mazzo.length, // quante, mai quali
    esito: g.esito,
    vincitore: g.vincitore,
    giocatori: g.giocatori
      .filter((p) => !p.uscito)
      .map((p) => {
        const visibile = p.carta && (p.id === id || p.carta.mostrata || g.scoperte);
        return {
          id: p.id,
          vite: p.vite,
          haCarta: Boolean(p.carta),
          inMano: g.ordine.includes(p.id),
          mostrata: Boolean(p.carta?.mostrata),
          carta: visibile ? faccia(p.carta) : null,
        };
      }),
    richiesta: g.richiesta && {
      id: g.richiesta.id,
      morto: g.richiesta.morto,
      vivo: g.richiesta.vivo,
      restano: Math.max(0, g.richiesta.scade - ora),
    },
    attese: Object.fromEntries(
      vivi(g)
        .map((p) => [p.id, attesaResidua(g, id, p.id, ora)])
        .filter(([, ms]) => ms > 0),
    ),
  };
}
