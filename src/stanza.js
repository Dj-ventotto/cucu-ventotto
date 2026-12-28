// Una stanza: chi c'è, chi è collegato, timer e invio degli aggiornamenti.
// Le regole del gioco stanno tutte in gioco.js.

import { randomUUID } from 'node:crypto';
import * as G from './gioco.js';

const { ErroreGioco } = G;

export const TIMER_AMMESSI = [0, 15, 20, 30, 45, 60]; // secondi; 0 = senza timer
export const REAZIONI = ['👻', '😂', '💀', '🤫', '🫵', '🥶', '🤡', '🙏', '👏', '🍋'];

export const TEMPI = {
  scoperta: 9_000, // pausa per guardare le carte prima della mano dopo
  assente: 15_000, // chi è scollegato e di turno tiene in automatico
  richiesta: G.DURATA_RICHIESTA,
  attesaRichiesta: G.ATTESA_RICHIESTA,
  passaCapo: 20_000,
  fattoreAnimazioni: 1,
};

// Quanto durano sul telefono le animazioni: il tempo di turno parte dopo.
const ANIMAZIONE = {
  mano: 1300, fermo: 900, scambio: 1000, cucu: 2100, salta: 1700, pesca: 4500, pescaRe: 3300, scoperta: 2600, vitaPassata: 1800,
};

const MAX_STORICO = 80;
const MAX_MESSAGGI = 60;

export function pulisciTesto(v, max) {
  if (typeof v !== 'string') return '';
  // Via caratteri di controllo e invisibili che romperebbero l'impaginazione.
  const s = v.replace(/[\p{Cc}\p{Zl}\p{Zp}\u202a-\u202e\u2066-\u2069\u200b\u200e\u200f\ufeff]/gu, ' ')
    .replace(/\s+/g, ' ').trim();
  return [...s].slice(0, max).join('').trim();
}

export class Stanza {
  /** `invia(idPersona, evento, dati)` consegna un messaggio a una persona collegata. */
  /** `mazzo()` serve ai test, per dare carte note. */
  constructor({ codice, invia, tempi = {}, mazzo = () => undefined }) {
    this.codice = codice;
    this.invia = invia;
    this.mazzo = mazzo;
    this.tempi = { ...TEMPI, ...tempi };
    this.persone = []; // { id, token, nome, connesso, spettatore, uscito }
    this.capo = null;
    this.impostazioni = { vite: 3, timer: 30 };
    this.partita = null;
    this.idPartita = null; // distingue i turni di una partita da quelli della rivincita
    this.pronti = new Set();
    this.storico = [];
    this.messaggi = [];
    this.contatore = 0;
    this.turno = { chiave: null, inizio: 0 };
    this.scadenza = null; // istante in cui scatta la mossa automatica o la nuova mano
    this.timer = {};
    this.ultimaAttivita = Date.now();
  }

  /* ---------------------------------------------------------- persone */

  persona(id) { return this.persone.find((p) => p.id === id && !p.uscito); }
  get presenti() { return this.persone.filter((p) => !p.uscito); }
  get collegati() { return this.presenti.filter((p) => p.connesso); }
  get inCorso() { return Boolean(this.partita) && this.partita.fase !== 'finita'; }

  aggiungi(nomeGrezzo) {
    const base = pulisciTesto(nomeGrezzo, 14);
    if (!base) throw new ErroreGioco('Scrivi il tuo nome.');
    if (this.presenti.length >= G.MAX_GIOCATORI) throw new ErroreGioco('La stanza è piena (20 giocatori).');
    const usato = (n) => this.presenti.some((p) => p.nome.toLowerCase() === n.toLowerCase());
    let nome = base;
    for (let k = 2; usato(nome); k++) nome = `${[...base].slice(0, 11).join('')} ${k}`;
    const p = {
      id: randomUUID(),
      token: randomUUID(),
      nome,
      connesso: true,
      spettatore: Boolean(this.partita), // chi arriva a partita iniziata gioca dalla prossima
      uscito: false,
    };
    this.riprendi();
    this.persone.push(p);
    this.capo ??= p.id;
    if (!this.persona(this.capo)?.connesso) this.programmaCapo();
    this.diffondi();
    return p;
  }

  /** Se non c'era più nessuno il gioco era in pausa: il turno riparte da capo. */
  riprendi() {
    if (this.collegati.length > 0) return;
    this.turno.inizio = Date.now();
    this.turno.assenteDa = null;
  }

  collega(token) {
    const p = this.presenti.find((x) => x.token === token);
    if (!p) return null;
    this.riprendi();
    p.connesso = true;
    if (!this.persona(this.capo)?.connesso) this.programmaCapo();
    this.diffondi();
    return p;
  }

  scollega(id) {
    const p = this.persona(id);
    if (!p) return;
    p.connesso = false;
    if (id === this.capo) this.programmaCapo();
    this.controllaPronti();
    this.diffondi();
  }

  /** Se chi comanda sparisce, dopo un po' il ruolo passa al primo collegato. */
  programmaCapo() {
    clearTimeout(this.timer.capo);
    this.timer.capo = setTimeout(() => {
      if (this.persona(this.capo)?.connesso) return;
      const nuovo = this.collegati[0];
      if (nuovo) { this.capo = nuovo.id; this.diffondi(); }
    }, this.tempi.passaCapo);
    this.timer.capo.unref?.();
  }

  esci(id) {
    const p = this.persona(id);
    if (!p) return;
    const giocava = this.inCorso && !p.spettatore;
    let eventi = [];
    if (giocava) {
      eventi = [{ tipo: 'uscito', chi: id }, ...G.abbandona(this.partita, id)];
    }
    if (this.partita && !p.spettatore) p.uscito = true; // il nome serve ancora allo storico
    else this.persone = this.persone.filter((x) => x !== p);
    p.connesso = false;
    this.pronti.delete(id);
    if (this.capo === id) this.capo = (this.collegati[0] ?? this.presenti[0])?.id ?? null;
    this.controllaPronti();
    this.diffondi(eventi);
  }

  espelli(id, chi) {
    this.soloCapo(id);
    if (chi === id) throw new ErroreGioco('Non puoi togliere te stesso.');
    if (!this.persona(chi)) throw new ErroreGioco('Giocatore non trovato.');
    this.invia(chi, 'espulso', {});
    this.esci(chi);
  }

  soloCapo(id) {
    if (id !== this.capo) throw new ErroreGioco('Può farlo solo chi guida la stanza.');
  }

  /* ---------------------------------------------------------- partita */

  imposta(id, { vite, timer } = {}) {
    this.soloCapo(id);
    if (this.inCorso) throw new ErroreGioco('Le impostazioni si cambiano prima di iniziare.');
    if (vite !== undefined) {
      if (!Number.isInteger(vite) || vite < G.MIN_VITE || vite > G.MAX_VITE) {
        throw new ErroreGioco('Le vite devono essere da 1 a 10.');
      }
      this.impostazioni.vite = vite;
    }
    if (timer !== undefined) {
      if (!TIMER_AMMESSI.includes(timer)) throw new ErroreGioco('Timer non valido.');
      this.impostazioni.timer = timer;
    }
    this.diffondi();
  }

  /** L'ordine di `persone` è quello dei posti a tavola: chi segue siede alla destra. */
  scambiaPosti(id, a, b) {
    this.soloCapo(id);
    if (this.inCorso) throw new ErroreGioco('I posti si cambiano prima di iniziare.');
    const [i, j] = [a, b].map((x) => this.persone.findIndex((p) => p.id === x && !p.uscito));
    if (i < 0 || j < 0) throw new ErroreGioco('Giocatore non trovato.');
    [this.persone[i], this.persone[j]] = [this.persone[j], this.persone[i]];
    this.diffondi();
  }

  avvia(id) {
    this.soloCapo(id);
    if (this.partita) throw new ErroreGioco('La partita è già iniziata.');
    this.inizia();
  }

  rivincita(id) {
    if (!this.persona(id)) throw new ErroreGioco('Non sei in questa stanza.');
    if (this.partita?.fase !== 'finita') throw new ErroreGioco('La partita non è ancora finita.');
    this.inizia();
  }

  inizia() {
    const giocano = this.presenti;
    const partita = G.creaPartita({ ids: giocano.map((p) => p.id), vite: this.impostazioni.vite });
    this.persone = giocano;
    for (const p of giocano) p.spettatore = false;
    this.partita = partita;
    this.idPartita = randomUUID();
    this.pronti.clear();
    this.storico = [];
    this.diffondi([{ tipo: 'inizio', vite: this.impostazioni.vite }, ...G.nuovaMano(partita, { mazzo: this.mazzo() })]);
  }

  tornaInSala(id) {
    this.soloCapo(id);
    if (this.inCorso) throw new ErroreGioco('La partita è ancora in corso.');
    this.partita = null;
    this.persone = this.presenti;
    for (const p of this.persone) p.spettatore = false;
    this.storico = [];
    this.diffondi();
  }

  controllaPartita() {
    if (!this.partita) throw new ErroreGioco('La partita non è iniziata.');
    return this.partita;
  }

  mossa(id, tipo, turnoId, pesca) {
    const g = this.controllaPartita();
    // Un tocco in ritardo, riferito a un turno già passato, non deve valere.
    if (turnoId !== this.turno.chiave) throw new ErroreGioco('Il turno è già passato.');
    if (this.scadenza !== null && Date.now() > this.scadenza) throw new ErroreGioco('Tempo scaduto.');
    if (tipo !== 'tengo' && tipo !== 'cambio') throw new ErroreGioco('Mossa non valida.');
    this.diffondi(tipo === 'tengo' ? G.tengo(g, id) : G.cambio(g, id, { pesca }));
  }

  pronto(id) {
    if (this.partita?.fase !== 'scoperta') return;
    if (!(G.giocatore(this.partita, id)?.vite > 0)) return;
    this.pronti.add(id);
    if (!this.controllaPronti()) this.diffondi();
  }

  /** Se tutti i vivi collegati sono pronti non si aspetta oltre. */
  controllaPronti() {
    if (this.partita?.fase !== 'scoperta' || this.pronti.size === 0) return false;
    const attesi = G.vivi(this.partita).filter((p) => this.persona(p.id)?.connesso);
    if (!attesi.length || !attesi.every((p) => this.pronti.has(p.id))) return false;
    this.manoSuccessiva();
    return true;
  }

  manoSuccessiva() {
    if (this.partita?.fase !== 'scoperta') return;
    this.pronti.clear();
    this.diffondi(G.nuovaMano(this.partita, { mazzo: this.mazzo() }));
  }

  /* ------------------------------------------------------------ morto */

  accusa(id, vivo) {
    const g = this.controllaPartita();
    this.diffondi(G.miHaParlato(g, id, vivo, Date.now(), this.tempi.richiesta));
  }

  risposta(id, idRichiesta, conferma) {
    const g = this.controllaPartita();
    const eventi = G.rispondi(g, id, idRichiesta, conferma, Date.now(), this.tempi.attesaRichiesta);
    this.diffondi(eventi);
  }

  /* ------------------------------------------------------------- chat */

  eMorto(id) {
    const p = this.partita && G.giocatore(this.partita, id);
    return Boolean(p) && this.partita.fase !== 'finita' && p.vite === 0;
  }

  messaggio(id, testoGrezzo) {
    const testo = pulisciTesto(testoGrezzo, 140);
    if (!testo || !this.persona(id)) return;
    const m = { n: ++this.contatore, da: id, nome: this.persona(id).nome, testo, morto: this.eMorto(id) };
    this.messaggi.push(m);
    this.ultimaAttivita = Date.now();
    if (this.messaggi.length > MAX_MESSAGGI) this.messaggi.shift();
    for (const p of this.collegati) this.invia(p.id, 'messaggio', m);
  }

  reazione(id, emoji, a) {
    if (!REAZIONI.includes(emoji) || !this.persona(id)) return;
    const dati = { da: id, emoji, a: a !== id && this.persona(a) ? a : null };
    for (const p of this.collegati) this.invia(p.id, 'reazione', dati);
  }

  /* ----------------------------------------------- aggiornamenti e timer */

  diffondi(eventi = []) {
    this.ultimaAttivita = Date.now();
    const nuovi = eventi.map((e) => ({ n: ++this.contatore, ...e }));
    this.storico.push(...nuovi);
    if (this.storico.length > MAX_STORICO) this.storico.splice(0, this.storico.length - MAX_STORICO);
    this.pianifica(nuovi);
    for (const p of this.collegati) this.invia(p.id, 'stato', this.vista(p.id, nuovi));
  }

  /** Un errore dentro un timer non deve far cadere le altre stanze. */
  fra(ms, fn) {
    return setTimeout(() => {
      try { fn(); } catch (e) { console.error(`Errore nella stanza ${this.codice}:`, e); }
    }, Math.max(0, ms));
  }

  /** Decide quando scatta la prossima cosa automatica. */
  pianifica(eventi) {
    clearTimeout(this.timer.gioco);
    clearTimeout(this.timer.richiesta);
    const ora = Date.now();
    const g = this.partita;
    if (!g || g.fase === 'finita') { this.scadenza = null; return; }

    const animazioni = this.tempi.fattoreAnimazioni
      * eventi.reduce((ms, e) => ms + (ANIMAZIONE[e.tipo] ?? 0), 0);
    const chiave = `${this.idPartita}:${g.mano}:${g.fase}:${G.diTurno(g) ?? ''}`;
    if (chiave !== this.turno.chiave) this.turno = { chiave, inizio: ora + animazioni };

    if (g.richiesta) {
      const { scade } = g.richiesta;
      this.timer.richiesta = this.fra(scade - ora, () => {
        this.diffondi(G.scadiRichiesta(g, Math.max(Date.now(), scade), this.tempi.attesaRichiesta));
      });
    }

    // Se sono tutti scollegati la partita aspetta che qualcuno torni.
    if (this.collegati.length === 0) { this.scadenza = null; return; }

    if (g.fase === 'scoperta') {
      this.scadenza = this.turno.inizio + this.tempi.scoperta;
      this.timer.gioco = this.fra(this.scadenza - ora, () => this.manoSuccessiva());
      return;
    }

    const chi = this.persona(G.diTurno(g));
    const { timer } = this.impostazioni;
    let scade = timer ? this.turno.inizio + timer * 1000 : Infinity;
    if (chi.connesso) {
      this.turno.assenteDa = null;
    } else {
      this.turno.assenteDa ??= Math.max(ora, this.turno.inizio);
      scade = Math.min(scade, this.turno.assenteDa + this.tempi.assente);
    }
    this.scadenza = scade === Infinity ? null : scade;
    if (this.scadenza !== null) {
      this.timer.gioco = this.fra(this.scadenza - ora, () => {
        this.diffondi(G.tengo(g, chi.id, { automatico: true }));
      });
    }
  }

  /** Tutto e solo quello che la persona `id` può sapere. */
  vista(id, eventi = [], conStorico = false) {
    const ora = Date.now();
    return {
      codice: this.codice,
      io: id,
      capo: this.capo,
      impostazioni: this.impostazioni,
      persone: this.persone.map(({ id: pid, nome, connesso, spettatore, uscito }) => (
        { id: pid, nome, connesso, spettatore, uscito })),
      partita: this.partita && G.vistaPer(this.partita, id, ora),
      turnoId: this.turno.chiave,
      restano: this.scadenza === null ? null : Math.max(0, this.scadenza - ora),
      pronti: [...this.pronti],
      eventi,
      ...(conStorico && { storico: this.storico, messaggi: this.messaggi }),
    };
  }

  ferma() {
    for (const t of Object.values(this.timer)) clearTimeout(t);
  }

  /* ------------------------------------------------------ salvataggio */

  toJSON() {
    const { codice, persone, capo, impostazioni, partita, idPartita, storico, messaggi, contatore, turno, ultimaAttivita } = this;
    return { codice, persone, capo, impostazioni, partita, idPartita, storico, messaggi, contatore, turno, ultimaAttivita };
  }

  static daJSON(dati, { invia, tempi, mazzo }) {
    const s = new Stanza({ codice: dati.codice, invia, tempi, mazzo });
    Object.assign(s, dati);
    for (const p of s.persone) p.connesso = false;
    // I tempi salvati sono vecchi: si riparte da adesso.
    s.turno = { chiave: dati.turno.chiave, inizio: Date.now() };
    s.pianifica([]);
    return s;
  }
}
