import { io } from '/socket.io/socket.io.esm.min.js';
import qrcode from '/vendor/qrcode.mjs';
import { Tavolo, pausa } from '/tavolo.js';
import { suona, sblocca, suoniAccesi, accendiSuoni } from '/suoni.js';
import { el, icona, immagine, nomeCarta, racconta, sole, VALORI, FRASI_MORTO, FRASI_VIVI, REAZIONI } from '/testi.js';

const $ = (id) => document.getElementById(id);
const TIMER = [0, 15, 20, 30, 45, 60];
const GUARDA = 2600; // quanto resta in vista la carta appena pescata

let S = null; // lo stato che si vede adesso
let storico = [];
let messaggi = [];
let nonLetti = 0;
let coda = []; // aggiornamenti ancora da raccontare
let occupato = false;
let epoca = 0; // cambia a ogni rientro: le animazioni di prima non devono più toccare nulla
let sceltoPosto = null;
let retiLocali = [];
let sessione = leggi('cucu.sessione');

function leggi(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }
function scrivi(k, v) { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); }

/* ================================================================ rete */

const socket = io();

async function chiedi(evento, dati = {}) {
  if (S && !seduto) { avvisa('Sto rientrando al tavolo, un attimo…'); return null; }
  try {
    const r = await socket.timeout(6000).emitWithAck(evento, dati);
    if (r.errore) avvisa(r.errore);
    return r.errore ? null : r;
  } catch {
    avvisa('Il server non risponde. Riprova.');
    return null;
  }
}

function entrato(r) {
  if (!r) return;
  seduto = true;
  $('rete').hidden = true;
  sessione = { codice: r.codice, token: r.token };
  scrivi('cucu.sessione', sessione);
  history.replaceState(null, '', `/s/${r.codice}`);
}

const codiceInvito = () => location.pathname.match(/^\/s\/([a-z]{4})$/i)?.[1].toUpperCase() ?? null;

let seduto = false; // il server sa che questa connessione occupa il nostro posto

socket.on('connect', () => {
  const invito = codiceInvito();
  // Con un invito per un'altra stanza non si torna da soli in quella vecchia.
  if (sessione && (!invito || invito === sessione.codice)) { rientra(); return; }
  $('rete').hidden = true;
  if (!S) mostraIngresso();
});

/** Riprende il posto. L'avviso resta finché il server non conferma, altrimenti il tavolo sembrerebbe vivo. */
async function rientra() {
  const connessione = socket.id;
  const chiave = sessione;
  for (let k = 0; ; k++) {
    let r = null;
    try { r = await socket.timeout(6000).emitWithAck('rientra', chiave); } catch { /* si riprova */ }
    if (socket.id !== connessione || sessione !== chiave) return;
    if (r?.perso) {
      dimentica();
      const postoPerso = r.motivo === 'posto';
      if (postoPerso) history.replaceState(null, '', `/s/${chiave.codice}`);
      mostraIngresso();
      avvisa(postoPerso ? 'Il tuo posto non c’è più: puoi rientrare con il nome.' : `La stanza ${chiave.codice} non c’è più: creane una nuova.`, 6000);
      return;
    }
    if (r && !r.errore) { entrato(r); return; }
    $('rete').hidden = false;
    if (!S && k === 0) mostraIngresso();
    await pausa(Math.min(5000, 700 * 2 ** k));
    if (socket.id !== connessione || sessione !== chiave) return;
  }
}

socket.on('disconnect', (motivo) => {
  seduto = false;
  if (S) $('rete').hidden = false;
  // Se a chiudere è stato il server, Socket.IO non riprova da solo.
  if (motivo === 'io server disconnect') socket.connect();
});
socket.on('connect_error', () => { $('rete').hidden = false; if (!S) mostraIngresso(); });
socket.on('rete', ({ indirizzi }) => { retiLocali = indirizzi; if (S) disegna(); });
socket.on('sostituito', () => {
  dimentica();
  mostraIngresso();
  avvisa('Hai aperto il gioco da un’altra parte: qui la partita è chiusa.', 6000);
});
socket.on('espulso', () => { dimentica(); mostraIngresso(); avvisa('Chi guida la stanza ti ha tolto dal tavolo.', 6000); });

// Al ritorno da telefono bloccato la connessione può essere morta senza saperlo.
document.addEventListener('visibilitychange', async () => {
  if (document.hidden) return;
  tieniAcceso();
  if (!socket.connected) { socket.connect(); return; }
  try { await socket.timeout(2500).emitWithAck('eco', {}); } catch { socket.disconnect().connect(); }
});

function dimentica() {
  sessione = null;
  seduto = false;
  $('rete').hidden = true;
  scrivi('cucu.sessione', null);
  interrompi();
  S = null;
  coda = [];
  storico = [];
  messaggi = [];
  nonLetti = 0;
  sceltoPosto = null;
  history.replaceState(null, '', '/');
}

/* ======================================================= aggiornamenti */

/** Butta via l'animazione in corso: quello che raccontava è superato. */
function interrompi() {
  epoca += 1;
  occupato = false;
  tavolo.zittisci();
  $('svelo').hidden = true;
}

socket.on('stato', (s) => {
  s.ricevuto = performance.now();
  if ($('pesca').open && $('pesca').dataset.turno !== s.turnoId) $('pesca').close(); // il tempo è scaduto: la scelta non vale più
  if (s.storico) {
    // Ingresso o rientro: si parte da qui, senza rivedere le animazioni.
    storico = s.storico;
    messaggi = s.messaggi;
    coda = [];
    interrompi();
    S = s;
    disegna();
    return;
  }
  storico.push(...s.eventi);
  storico = storico.slice(-80);
  coda.push(s);
  avanti();
});

async function avanti() {
  if (occupato) return;
  occupato = true;
  while (coda.length) {
    const s = coda.shift();
    // Se si resta indietro, o lo schermo è spento, si va al sodo.
    const svelto = document.hidden || coda.length > 3;
    const mia = epoca;
    if (S && !svelto) {
      try { await anima(s, () => epoca !== mia); } catch (e) { console.error(e); }
    }
    if (epoca !== mia) return; // è arrivato uno stato intero, più nuovo: i comandi sono già suoi
    const prima = S;
    S = s;
    disegna();
    if (S.partita?.diTurno === S.io && prima?.turnoId !== S.turnoId) suona('turno');
  }
  occupato = false;
  if (S) disegna(); // riaccende i comandi
}

/** Racconta gli eventi partendo da quello che si vede ora (S) verso il nuovo stato (s). */
async function anima(s, superata) {
  for (const e of s.eventi) {
    if (superata()) return;
    if (e.tipo !== 'pescaRe') $('ultima').textContent = racconta(e, nome); // il Re si annuncia quando si vede
    switch (e.tipo) {
      case 'mano':
        chiudiPannelli();
        S = { ...s, partita: appenaDate(s) };
        disegna();
        suona('carta');
        $('annuncio').replaceChildren(`Mano\u00a0${s.partita.mano}`);
        await tavolo.distribuisci(s.partita.giocatori.filter((p) => p.haCarta).map((p) => p.id));
        break;
      case 'tengo': await pausa(350); break;
      case 'fermo':
        $('annuncio').classList.remove('mio');
        $('annuncio').replaceChildren(e.chi === s.io ? 'Passi' : `${nome(e.chi)} passa`, el('small', {}, `ha${e.chi === s.io ? 'i' : ''} il ${VALORI[e.carta.valore]}`));
        adattaAnnuncio();
        await pausa(800);
        break;
      case 'scambio':
        suona('carta');
        if ([e.chi, e.con].includes(s.io)) await copriMia();
        await tavolo.scambia(e.chi, e.con);
        break;
      case 'cucu':
        mostraScoperta(e.da, e.carta);
        suona('cucu');
        await tavolo.grida('Cucù!', e.carta, 1900);
        break;
      case 'salta':
        mostraScoperta(e.da, e.carta);
        suona('salta');
        await tavolo.grida('Salta cavallo!', e.carta, 1500);
        break;
      case 'pesca': {
        suona('carta');
        await manoAlMazzo(e, s.io);
        if (superata()) return;
        if (e.chi === s.io) await copriMia();
        await tavolo.vola('mazzo', e.chi);
        if (superata()) return;
        // Chi pesca guarda la sua carta; se è il cartaro, gli altri aspettano prima che si scopra tutto.
        const carta = s.partita.giocatori.find((p) => p.id === e.chi)?.carta;
        if (e.chi === s.io && carta) await svela(carta);
        else if (s.partita.fase !== 'turno') {
          $('annuncio').replaceChildren(nome(e.chi), el('small', {}, 'guarda la carta pescata…'));
          adattaAnnuncio();
          await pausa(GUARDA);
        }
        break;
      }
      case 'pescaRe':
        await manoAlMazzo(e, s.io);
        if (superata()) return;
        $('ultima').textContent = racconta(e, nome);
        suona('cucu');
        await tavolo.grida('Un Re!', e.carta, 1700);
        break;
      case 'scoperta':
        $('annuncio').classList.remove('mio');
        $('annuncio').replaceChildren('Giù le carte!');
        for (const { id, carta } of e.carte) mostraScoperta(id, carta, false);
        suona('carta');
        await pausa(1100);
        if (superata()) return;
        for (const { id, carta } of e.carte) mostraScoperta(id, carta, e.perdenti.includes(id));
        tavolo.perde(e.perdenti);
        if (e.perdenti.includes(s.io) && !e.annullata) suona('perde');
        await pausa(1000);
        break;
      case 'richiesta': suona('morto'); break;
      case 'vitaPassata': suona('vita'); await tavolo.cuore(e.da, e.a); break;
      case 'vittoria': await pausa(1200); if (!superata()) suona('vittoria'); break;
      default:
    }
  }
}

/** La mano com'era appena distribuita: se nessuno può scegliere, `s` racconta già la fine. */
function appenaDate(s) {
  const fine = s.eventi.find((e) => e.tipo === 'scoperta' && !e.annullata);
  return {
    ...s.partita, fase: 'turno', esito: null, diTurno: null,
    giocatori: s.partita.giocatori.map((p) => (fine?.perdenti.includes(p.id) ? { ...p, vite: p.vite + 1 } : p)),
  };
}

async function manoAlMazzo(e, io) {
  const mio = e.chi === io;
  $('annuncio').replaceChildren(e.modo === 'smezza'
    ? (mio ? 'Smezzi' : `${nome(e.chi)} smezza`)
    : (mio ? 'Conti' : `${nome(e.chi)} conta`));
  adattaAnnuncio();
  await tavolo.preparaMazzo(e);
}

function mostraScoperta(id, faccia, bassa) {
  tavolo.mostraCarta(id, { faccia, bassa });
  if (id === S.io) miaCarta()?.classList.toggle('bassa', Boolean(bassa));
}

const miaCarta = () => $('plancia').querySelector('.mia');

/** La mia carta si copre prima di lasciare la mano. */
async function copriMia() {
  miaCarta()?.classList.remove('girata');
  await pausa(300);
}

/** «Hai pescato»: la carta a tutto schermo, solo per chi pesca. */
async function svela(carta) {
  const box = $('svelo');
  const c = el('div', { className: 'cartina' }, el('div', { className: 'gira' }, el('img', { src: '/carte/dorso.webp', alt: '' }), el('img', { src: immagine(carta), alt: '' })));
  box.replaceChildren(el('p', { className: 'svelo-titolo' }, 'Hai pescato'), c, el('p', { className: 'svelo-nome' }, nomeCarta(carta)));
  box.hidden = false;
  c.getBoundingClientRect();
  c.classList.add('girata');
  await pausa(GUARDA);
  if (box.contains(c)) box.hidden = true;
}

/* ============================================================= disegno */

const persona = (id) => S?.persone.find((p) => p.id === id);
const nome = (id) => persona(id)?.nome ?? 'Qualcuno';
const giocatore = (id) => S?.partita?.giocatori.find((p) => p.id === id);
const sonoCapo = () => S.capo === S.io;
const inCorso = () => Boolean(S.partita) && S.partita.fase !== 'finita';
const sonoMorto = () => inCorso() && giocatore(S.io)?.vite === 0;

const tavolo = new Tavolo($('tavolo'), { alTocco: apriPersona, mia: miaCarta, conMazzo: true });
tavolo.alCambio = () => adattaAnnuncio();
const tavoloSala = new Tavolo($('tavoloSala'), { alTocco: toccaPosto });

function schermata(quale) {
  for (const id of ['ingresso', 'sala', 'partita']) $(id).hidden = id !== quale;
  if (quale !== 'partita') $('fine').hidden = true;
  document.querySelector('meta[name=theme-color]').content = quale === 'ingresso' ? '#c92d24' : '#fdf5e4';
}

function disegna() {
  if (!S) return;
  for (const b of document.querySelectorAll('[data-apri=chat]')) {
    b.querySelector('.conta')?.remove();
    if (nonLetti) b.append(el('span', { className: 'conta' }, String(Math.min(99, nonLetti))));
  }
  if (S.partita) disegnaPartita(); else disegnaSala();
}

/* -------------------------------------------------------------- ingresso */

function mostraIngresso() {
  schermata('ingresso');
  chiudiPannelli();
  const invito = codiceInvito();
  $('nome').value ||= localStorage.getItem('cucu.nome') ?? '';
  $('invito').hidden = !invito;
  $('altra').hidden = !invito;
  if (invito) {
    $('invito').replaceChildren('Ti aspettano nella stanza ', el('b', {}, invito));
    $('codice').value = invito;
  }
  for (const e of $('modulo').querySelectorAll('.oppure, label[for=codice], #crea')) e.hidden = Boolean(invito);
  $('codice').hidden = Boolean(invito);
  $('entra').classList.toggle('limone', Boolean(invito));
  $('entra').classList.toggle('calce', !invito);
  $('entra').style.flex = invito ? '1' : '';
  $('entra').textContent = invito ? 'Siediti al tavolo' : 'Entra';
}

$('altra').onclick = () => { history.replaceState(null, '', '/'); $('codice').value = ''; mostraIngresso(); };

$('modulo').onsubmit = async (e) => {
  e.preventDefault();
  const n = $('nome').value.trim();
  if (!n) { $('nome').focus(); return; }
  localStorage.setItem('cucu.nome', n);
  const codice = $('codice').value.trim().toUpperCase();
  // Invio dalla tastiera nel campo del codice vuol dire «entra», non «crea».
  const entra = e.submitter === $('entra') || (codice.length === 4 && document.activeElement === $('codice'));
  if (entra && codice.length !== 4) { avvisa('Il codice ha 4 lettere.'); $('codice').focus(); return; }
  for (const b of [$('crea'), $('entra')]) b.disabled = true;
  entrato(await (entra ? chiedi('entra', { codice, nome: n }) : chiedi('crea', { nome: n })));
  for (const b of [$('crea'), $('entra')]) b.disabled = false;
};

/* ----------------------------------------------------------------- sala */

const base = () => (/^(localhost|127\.)/.test(location.hostname) && retiLocali[0]) || location.origin;
const link = () => `${base()}/s/${S.codice}`;

function disegnaSala() {
  schermata('sala');
  $('codiceGrande').textContent = S.codice;
  if ($('qr').dataset.link !== link()) {
    $('qr').dataset.link = link();
    const q = qrcode(0, 'M');
    q.addData(link());
    q.make();
    $('qr').innerHTML = q.createSvgTag({ cellSize: 4, margin: 0, scalable: true });
  }
  $('avvisoRete').hidden = base() === location.origin;
  $('avvisoRete').textContent = `Il QR porta a ${base()}: funziona per chi è sulla tua stessa rete Wi-Fi.`;

  const presenti = S.persone.filter((p) => !p.uscito);
  if (!presenti.some((p) => p.id === sceltoPosto)) sceltoPosto = null;
  tavoloSala.mostra(presenti.map((p) => ({
    id: p.id, nome: p.nome, tinta: tinta(p.id), vite: null, assente: !p.connesso, scelto: p.id === sceltoPosto, carta: null,
  })), S.io);

  $('aiutoPosti').textContent = presenti.length < 2 ? 'Appena entrano gli amici li vedi qui.'
    : !sonoCapo() ? `Tu sei in basso e si gira verso destra. I posti li sistema ${nome(S.capo)}.`
      : sceltoPosto ? `Adesso tocca con chi scambiare ${nome(sceltoPosto)}.`
        : 'Mettili come siete seduti davvero: tocca due giocatori per scambiarli. Si gira verso destra.';

  const { vite, timer } = S.impostazioni;
  const t = TIMER.indexOf(timer);
  const passo = (etichetta, testo, meno, piu) => el('div', { className: 'regolazione' },
    el('span', {}, etichetta),
    el('div', { className: 'passo' },
      sonoCapo() && el('button', { type: 'button', disabled: !meno, onclick: () => chiedi('imposta', meno), 'aria-label': `${etichetta}: meno` }, '−'),
      el('output', {}, testo),
      sonoCapo() && el('button', { type: 'button', disabled: !piu, onclick: () => chiedi('imposta', piu), 'aria-label': `${etichetta}: più` }, '+')));
  const cuori = el('div', { className: 'cuori', 'aria-hidden': 'true' }, ...Array.from({ length: vite }, () => icona('cuore')));
  $('regolazioni').replaceChildren(
    el('h3', {}, 'Regole della partita'),
    el('div', {}, passo('Vite a testa', String(vite), vite > 1 && { vite: vite - 1 }, vite < 10 && { vite: vite + 1 }), cuori),
    passo('Tempo per turno', timer ? `${timer} s` : 'Libero', t > 0 && { timer: TIMER[t - 1] }, t < TIMER.length - 1 && { timer: TIMER[t + 1] }),
  );
  $('avvia').disabled = !sonoCapo() || presenti.length < 2;
  $('avvia').textContent = !sonoCapo() ? `Aspettiamo ${nome(S.capo)}…` : presenti.length < 2 ? 'Servono almeno 2 giocatori' : 'Inizia la partita';
}

function toccaPosto(id) {
  if (!S || !sonoCapo()) { if (S) apriPersona(id); return; }
  if (S.persone.filter((p) => !p.uscito).length < 2) return;
  if (!sceltoPosto) sceltoPosto = id;
  else {
    if (sceltoPosto !== id) chiedi('posti', { a: sceltoPosto, b: id });
    else if (id !== S.io) apriPersona(id); // secondo tocco sullo stesso: le sue opzioni
    sceltoPosto = null;
  }
  disegna();
}

$('avvia').onclick = () => chiedi('avvia');
$('condividi').onclick = async () => {
  const dati = { title: 'Cucù by Ventotto', text: `Ti aspetto al tavolo! Stanza ${S.codice}`, url: link() };
  if (navigator.share) { navigator.share(dati).catch(() => {}); return; }
  try { await navigator.clipboard.writeText(dati.url); avvisa('Link copiato.'); } catch { avvisa(dati.url, 9000); }
};

/* -------------------------------------------------------------- partita */

/** Colori tutti diversi, che non cambiano se ci si scambia di posto. */
const tinta = (id) => S.persone.map((p) => p.id).sort().indexOf(id);

function disegnaPartita() {
  schermata('partita');
  tieniAcceso();
  const g = S.partita;
  const io = giocatore(S.io);
  $('titoloMano').textContent = `Mano ${g.mano} · ${S.codice}`;

  const visibili = g.giocatori.filter((p) => persona(p.id) && !persona(p.id).uscito);
  tavolo.mostra(visibili.map((p) => ({
    id: p.id,
    nome: nome(p.id),
    tinta: tinta(p.id),
    vite: p.vite,
    massimo: S.impostazioni.vite,
    perde: g.fase !== 'turno' && g.esito?.perdenti.includes(p.id),
    morto: p.vite === 0,
    assente: !persona(p.id).connesso,
    mazziere: p.id === g.mazziere,
    turno: p.id === g.diTurno,
    carta: p.haCarta ? {
      faccia: p.carta,
      bassa: g.fase !== 'turno' && g.esito?.perdenti.includes(p.id),
    } : null,
  })), S.io);
  if (!$('ultima').textContent || !occupato) {
    const e = storico.at(-1);
    $('ultima').textContent = e ? racconta(e, nome) : '';
  }

  const a = $('annuncio');
  a.classList.toggle('mio', g.diTurno === S.io);
  a.replaceChildren(...annuncio(g));
  adattaAnnuncio();
  tavolo.mostraMazzo(g.fase === 'turno');

  disegnaPlancia(g, io);
  disegnaRichiesta(g);
  disegnaFine(g);
}

/** Un nome lungo rimpicciolisce il titolo, invece di finire sotto le carte. */
function adattaAnnuncio() {
  const a = $('annuncio');
  a.style.fontSize = '';
  if (!a.clientWidth) return;
  for (let px = parseFloat(getComputedStyle(a).fontSize); px > 12 && a.scrollWidth > a.clientWidth + 1; px -= 1) a.style.fontSize = `${px - 1}px`;
}

function annuncio(g) {
  if (g.fase === 'turno') {
    if (!g.diTurno) return [];
    return [g.diTurno === S.io ? 'Tocca a\u00a0te!' : `Tocca a ${nome(g.diTurno)}`, el('small', { id: 'secondi' })];
  }
  const { esito } = g;
  if (esito?.motivo === 'pochi') return ['Si ridanno le carte', el('small', {}, 'In mano è rimasto uno solo')];
  if (esito?.annullata) return ['Mano nulla!', el('small', {}, 'Resterebbero tutti senza vite')];
  const p = esito?.perdenti ?? [];
  if (p.includes(S.io)) return [esito.morti.includes(S.io) ? 'Sei morto!' : 'Perdi una vita', el('small', {}, p.length > 1 ? `insieme ad altri ${p.length - 1}` : 'La tua era la più bassa')];
  return p.length > 2 ? [`Perdono una vita in ${p.length}`] : [`${p.map(nome).join(' e ')} ${p.length > 1 ? 'perdono' : 'perde'} una vita`];
}

/** Con chi scambierei: il prossimo in mano, seguendo i posti e saltando i Cavalli già scoperti. */
function prossimo(g) {
  if (g.ultimo === S.io) return null;
  const i = g.giocatori.findIndex((p) => p.id === S.io);
  for (let k = 1; k < g.giocatori.length; k++) {
    const p = g.giocatori[(i + k) % g.giocatori.length];
    if (p.inMano && p.carta?.valore !== 9) return p.id;
    if (p.id === g.ultimo) return null; // solo Cavalli fino al mazziere: si pesca
  }
  return null;
}

function disegnaPlancia(g, io) {
  const plancia = $('plancia');
  const mioTurno = g.diTurno === S.io && !occupato;
  const pronto = S.pronti.includes(S.io);
  const firma = JSON.stringify([g.fase, io?.vite === 0, io?.haCarta, io?.inMano, io?.carta, g.diTurno, mioTurno, pronto, S.turnoId, Boolean(g.richiesta), prossimo(g), giocatore(prossimo(g))?.carta?.valore]);
  if (plancia.dataset.firma === firma && plancia.querySelector('.mia')?.classList.contains('girata') !== false) return;
  plancia.dataset.firma = firma;
  plancia.classList.toggle('morta', io?.vite === 0);

  if (!io) {
    plancia.replaceChildren(icona('fantasma'), el('div', { className: 'comandi' },
      el('p', { className: 'nome-carta' }, 'Stai guardando'), el('p', {}, 'La partita era già iniziata: giochi dalla prossima.')));
    plancia.classList.add('morta');
    return;
  }
  if (io.vite === 0) {
    plancia.replaceChildren(icona('fantasma'), el('div', { className: 'comandi' },
      el('p', { className: 'nome-carta' }, 'Sei il morto. Falli parlare!'),
      el('button', { className: 'tasto corallo', type: 'button', disabled: Boolean(g.richiesta) || g.fase === 'finita', onclick: apriAccusa }, 'Mi ha parlato'),
      el('button', { className: 'collegamento', type: 'button', onclick: apriChat }, 'Provoca i vivi')));
    return;
  }

  const comandi = el('div', { className: 'comandi' });
  if (g.fase === 'scoperta') {
    if (io.carta) comandi.append(el('p', { className: 'nome-carta' }, nomeCarta(io.carta)));
    comandi.append(el('button', { className: 'tasto limone', type: 'button', disabled: pronto, onclick: () => chiedi('pronto') }, pronto ? 'Aspettiamo gli altri…' : 'Prossima mano'));
  } else if (!io.haCarta) {
    comandi.append(el('p', { className: 'nome-carta' }, 'Sei tornato in vita!'), el('p', {}, 'Ricevi la carta dalla prossima mano.'));
  } else if (io.carta.valore === 10 || (io.carta.valore === 9 && g.ultimo !== S.io)) {
    // Niente da scegliere: il turno passa da solo.
    comandi.append(el('p', { className: 'nome-carta' }, nomeCarta(io.carta)), el('p', {}, `Il ${VALORI[io.carta.valore]} non si cambia: il tuo turno passa da solo.`));
  } else {
    const con = prossimo(g);
    const dove = !con ? 'smezzi o conti' : giocatore(con).carta?.valore === 10 ? `${nome(con)} ha il Re!` : `con ${nome(con)}`;
    comandi.append(
      el('p', { className: 'nome-carta' }, nomeCarta(io.carta)),
      el('button', { className: 'tasto limone', type: 'button', disabled: !mioTurno, onclick: () => (con ? gioca('cambio') : apriPesca()) }, con ? 'Cambio' : 'Pesca', el('small', {}, dove)),
      el('button', { className: 'tasto calce', type: 'button', disabled: !mioTurno, onclick: () => gioca('tengo') }, 'Tengo'),
    );
  }

  const vecchia = plancia.querySelector('.mia');
  if (io.carta) {
    const src = immagine(io.carta);
    const uguale = vecchia?.dataset.src === src;
    const c = uguale ? vecchia : el('div', { className: 'cartina mia' }, el('div', { className: 'gira' },
      el('img', { src: '/carte/dorso.webp', alt: '' }), el('img', { className: 'fronte', src, alt: nomeCarta(io.carta) })));
    c.dataset.src = src;
    c.classList.toggle('bassa', g.fase !== 'turno' && Boolean(g.esito?.perdenti.includes(S.io)));
    plancia.replaceChildren(c, comandi);
    if (!c.classList.contains('girata')) { c.getBoundingClientRect(); c.classList.add('girata'); }
  } else plancia.replaceChildren(comandi);
}

/** Il cartaro sceglie come pescare: smezza, oppure conta fino alla carta che vuole. */
function apriPesca() {
  const quante = S.partita.nelMazzo;
  const mia = giocatore(S.io).carta;
  $('pesca').dataset.turno = S.turnoId;
  orologio = sole(true);
  const dorsi = Array.from({ length: quante }, (_, k) => {
    const c = el('img', { src: '/carte/dorso.webp', alt: '', draggable: false });
    c.style.zIndex = quante - k; // la prima è quella in cima
    return c;
  });
  const cursore = el('input', { type: 'range', min: 1, max: quante, 'aria-label': 'Quante carte conti' });
  const numero = el('output');
  const meno = el('button', { className: 'quadro', type: 'button', 'aria-label': 'Una carta in meno', onclick: () => segna(+cursore.value - 1) }, '−');
  const piu = el('button', { className: 'quadro', type: 'button', 'aria-label': 'Una carta in più', onclick: () => segna(+cursore.value + 1) }, '+');
  const prendi = el('button', { className: 'tasto limone', type: 'button', onclick: () => pesca(+cursore.value) });
  const APERTO = 62; // gradi del ventaglio, con un varco intorno alla carta scelta
  const VARCO = 8;
  function segna(n) {
    cursore.value = n;
    const v = +cursore.value - 1;
    dorsi.forEach((c, k) => {
      const gradi = -APERTO / 2 + (k < v ? 0 : k === v ? VARCO * 0.8 : VARCO) + (k / Math.max(1, quante - 1)) * (APERTO - VARCO);
      c.style.transform = `rotate(${gradi.toFixed(2)}deg) translateY(${-(150 + (k === v ? 44 : k < v ? -8 : 0))}px)`;
      c.classList.toggle('presa', k === v);
    });
    numero.textContent = v + 1;
    meno.disabled = v <= 0;
    piu.disabled = v >= quante - 1;
    prendi.textContent = `Prendo la ${v + 1}ª carta`;
  }
  cursore.addEventListener('input', () => segna(+cursore.value));
  const pesca = (scelta) => { $('pesca').close(); gioca('cambio', scelta); };
  dorsi.forEach((c, k) => { c.style.transform = `translate(${-k * 0.35}px, ${-170 + k * 0.5}px)`; });
  apriPannello('pesca',
    el('section', {},
      el('div', { className: 'pesca-testa' },
        el('img', { src: immagine(mia), alt: nomeCarta(mia) }),
        el('div', {}, el('h2', {}, 'Come peschi?'), el('p', {}, `La tua carta: ${nomeCarta(mia)}. Nel mazzo ce ne sono ${quante}.`)),
        orologio.el),
      el('button', { className: 'tasto calce', type: 'button', onclick: () => pesca('smezza') }, 'Smezza il mazzo')),
    el('div', { className: 'striscia' }),
    el('p', { className: 'pesca-oppure' }, 'oppure conta le carte'),
    el('div', { className: 'steso' }, el('div', {}, ...dorsi), cursore),
    el('div', { className: 'pesca-numero' }, meno, numero, piu),
    prendi,
    el('button', { className: 'collegamento', type: 'button', 'data-chiudi': true }, 'Ci ripenso'));
  segnaTempo();
  dorsi[0].getBoundingClientRect(); // il mazzo parte chiuso e si apre
  segna(1);
}

async function gioca(tipo, pesca) {
  for (const b of $('plancia').querySelectorAll('button')) b.disabled = true;
  const r = await chiedi('mossa', { tipo, pesca, turnoId: S.turnoId });
  if (!r) { delete $('plancia').dataset.firma; disegna(); }
}

/* ---------------------------------------------------- richiesta del morto */

function disegnaRichiesta(g) {
  const r = g.richiesta;
  const mia = r?.vivo === S.io;
  const box = $('richiesta');
  if (!mia) { box.hidden = true; box.dataset.id = ''; return; }
  if (box.dataset.id === r.id) return;
  box.dataset.id = r.id;
  chiudiPannelli(); // i pannelli coprirebbero la domanda
  const risposta = (conferma) => async () => {
    for (const b of box.querySelectorAll('button')) b.disabled = true;
    if (await chiedi('risposta', { id: r.id, conferma })) box.hidden = true;
    else { box.dataset.id = ''; if (S) disegna(); }
  };
  const barra = el('i');
  box.replaceChildren(
    el('p', { className: 'chi' }, icona('fantasma'), `${nome(r.morto)} dice che gli hai parlato`),
    el('p', { id: 'testoRichiesta' }, 'Confermi di aver parlato col morto e di cedergli una vita?'),
    el('div', { className: 'due' },
      el('button', { className: 'tasto corallo', type: 'button', onclick: risposta(true) }, 'Confermo'),
      el('button', { className: 'tasto calce', type: 'button', onclick: risposta(false) }, 'Nego')),
    el('div', { className: 'tempo' }, barra),
  );
  box.hidden = false;
  box.focus({ preventScroll: true });
  const resta = Math.max(0, r.restano - (performance.now() - S.ricevuto));
  barra.animate([{ transform: `scaleX(${Math.min(1, resta / 30000)})` }, { transform: 'scaleX(0)' }], { duration: resta, fill: 'forwards' });
}

/** Secondi da aspettare prima di poter richiamare in causa `id`. */
const attesaPer = (id) => Math.ceil(((S.partita?.attese[id] ?? 0) - (performance.now() - S.ricevuto)) / 1000);

function apriAccusa() {
  const g = S.partita;
  const vivi = g.giocatori.filter((p) => p.vite > 0);
  apriPannello('persona',
    el('h2', {}, 'Chi ti ha parlato?'),
    el('p', {}, 'Riceverà la domanda sul suo telefono. La vita passa solo se confessa.'),
    el('div', { className: 'scelte' }, ...vivi.map((p) => {
      const attesa = attesaPer(p.id);
      return el('button', {
        className: 'tasto calce', type: 'button', disabled: attesa > 0, 'data-attesa': p.id,
        onclick: () => { $('persona').close(); chiedi('accusa', { vivo: p.id }); },
      }, nome(p.id), el('small', {}, attesa > 0 ? `tra ${attesa} s` : ''));
    })),
    el('button', { className: 'collegamento', type: 'button', 'data-chiudi': true }, 'Nessuno, per ora'));
}

/** Tocco su un giocatore: reazioni mirate e, per chi guida, la possibilità di toglierlo. */
function apriPersona(id) {
  if (!S || id === S.io) { if (S?.partita) apriChat(); return; }
  const p = giocatore(id);
  const attesa = attesaPer(id);
  apriPannello('persona',
    el('h2', {}, nome(id)),
    persona(id).connesso ? null : el('p', {}, 'È scollegato: se tocca a lui, tiene in automatico.'),
    el('div', { className: 'reazioni' }, ...REAZIONI.map((r) => el('button', {
      type: 'button', 'aria-label': `Lancia ${r}`, onclick: () => { $('persona').close(); chiedi('reazione', { emoji: r, a: id }); },
    }, r))),
    sonoMorto() && p?.vite > 0 && el('button', {
      className: 'tasto corallo', type: 'button', disabled: Boolean(S.partita.richiesta) || attesa > 0, 'data-attesa': id,
      onclick: () => { $('persona').close(); chiedi('accusa', { vivo: id }); },
    }, 'Mi ha parlato', el('small', {}, attesa > 0 ? `tra ${attesa} s` : '')),
    sonoCapo() && el('button', {
      className: 'collegamento', type: 'button',
      onclick: () => conferma(`Togliere ${nome(id)} dal tavolo?`, 'Non potrà rientrare al suo posto.', 'Togli', () => chiedi('espelli', { chi: id })),
    }, `Togli ${nome(id)} dal tavolo`),
    el('button', { className: 'collegamento', type: 'button', 'data-chiudi': true }, 'Chiudi'));
}

/* ----------------------------------------------------------------- fine */

function disegnaFine(g) {
  const finita = g.fase === 'finita' && !occupato;
  $('inSala').hidden = !sonoCapo();
  const firma = finita ? S.turnoId : '';
  if ($('fine').dataset.firma === firma && $('fine').hidden === !finita) return;
  $('fine').dataset.firma = firma;
  $('fine').hidden = !finita;
  if (!finita) { $('coriandoli').replaceChildren(); return; }
  chiudiPannelli();
  const mio = g.vincitore === S.io;
  $('vincitore').textContent = mio ? 'Hai vinto!' : nome(g.vincitore);
  const v = giocatore(g.vincitore)?.vite ?? 1;
  $('fineSotto').textContent = `${mio ? 'Ti restavano' : 'Vince con'} ${v} ${v === 1 ? 'vita' : 'vite'} dopo ${g.mano} ${g.mano === 1 ? 'mano' : 'mani'}.`.replace('Ti restavano 1 vita', 'Ti restava 1 vita');
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  $('coriandoli').replaceChildren(...Array.from({ length: 22 }, (_, i) => {
    const c = el('img', { src: `/carte/${['denari', 'coppe', 'spade', 'bastoni'][i % 4]}-${1 + ((i * 7) % 10)}.webp`, alt: '' });
    c.style.left = `${Math.random() * 96}%`;
    c.animate([{ transform: 'translateY(-10vh) rotate(0)' }, { transform: `translateY(115vh) rotate(${Math.random() * 900 - 450}deg)` }],
      { duration: 3200 + Math.random() * 3000, delay: Math.random() * 1800, iterations: 3, fill: 'both' });
    return c;
  }));
}
$('rivincita').onclick = () => chiedi('rivincita');
$('inSala').onclick = () => chiedi('tornaInSala');

/* ============================================================ pannelli */

function chiudiPannelli() { for (const d of document.querySelectorAll('dialog[open]')) d.close(); }

function apriPannello(id, ...contenuto) {
  // La domanda del morto ha il tempo contato: niente può coprirla.
  if (!$('richiesta').hidden && !$('partita').hidden) { avvisa('Prima rispondi al morto!'); return; }
  chiudiPannelli();
  if (contenuto.length) $(id).firstElementChild.replaceChildren(...contenuto.filter(Boolean));
  $(id).showModal();
}

function conferma(titolo, testo, si, fai) {
  apriPannello('persona', el('h2', {}, titolo), el('p', {}, testo),
    el('button', { className: 'tasto corallo', type: 'button', onclick: () => { $('persona').close(); fai(); } }, si),
    el('button', { className: 'tasto calce', type: 'button', 'data-chiudi': true }, 'Annulla'));
}

function esci() {
  conferma('Lasci il tavolo?', S?.partita && inCorso() && giocatore(S.io)?.vite > 0
    ? 'La partita va avanti senza di te e perdi le tue vite. Se ti serve solo una pausa, chiudi la pagina: il posto resta tuo.'
    : 'Per rientrare ti servirà il codice della stanza.', 'Esci', async () => {
    // Senza la conferma del server il posto è ancora nostro: non si butta via la chiave per rientrare.
    try {
      const r = await socket.timeout(6000).emitWithAck('esci', {});
      if (r.errore) { avvisa(seduto ? r.errore : 'Sto rientrando al tavolo: riprova tra un attimo.'); return; }
    } catch { avvisa('Senza rete non riesco a farti uscire. Riprova.'); return; }
    dimentica();
    mostraIngresso();
  });
}

const APRI = {
  menu() {
    apriPannello('menu',
      el('h2', {}, `Stanza ${S.codice}`),
      el('div', { className: 'scelte' },
        el('button', { className: 'tasto calce', type: 'button', 'data-apri': 'regole' }, 'Come si gioca'),
        S.partita && el('button', { className: 'tasto calce', type: 'button', 'data-apri': 'storico' }, 'Ultime mosse'),
        el('button', { className: 'tasto calce', type: 'button', onclick: () => { accendiSuoni(!suoniAccesi()); APRI.menu(); suona('turno'); } }, 'Suoni e vibrazione', el('small', {}, suoniAccesi() ? 'accesi' : 'spenti')),
        el('button', { className: 'tasto calce', type: 'button', onclick: () => $('condividi').click() }, 'Invita qualcuno')),
      el('button', { className: 'collegamento', type: 'button', 'data-esci': true }, 'Esci dalla stanza'),
      el('button', { className: 'collegamento', type: 'button', 'data-chiudi': true }, 'Torna al gioco'));
  },
  async regole() {
    if (!$('testoRegole').firstChild) {
      try {
        const pagina = new DOMParser().parseFromString(await (await fetch('/regole')).text(), 'text/html');
        $('testoRegole').replaceChildren(...pagina.getElementById('regole').children);
      } catch { avvisa('Regole non disponibili senza rete.'); return; }
    }
    apriPannello('regole');
    $('regole').scrollTop = 0;
  },
  storico() {
    $('listaStorico').replaceChildren(...storico.map((e) => [e, racconta(e, nome)]).filter(([, t]) => t)
      .map(([e, t]) => el('li', { className: e.tipo === 'mano' ? 'mano' : '' }, t)));
    apriPannello('storico');
    $('listaStorico').scrollTop = 1e6;
  },
  chat: apriChat,
};

document.addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (b?.dataset.apri) APRI[b.dataset.apri]();
  else if (b?.hasAttribute('data-esci')) esci();
  else if (b?.hasAttribute('data-chiudi')) b.closest('dialog').close();
  else if (e.target.nodeName === 'DIALOG') e.target.close(); // tocco fuori dal foglio
});
document.addEventListener('pointerdown', sblocca, { passive: true });

/* ------------------------------------------------------------ messaggi */

function apriChat() {
  nonLetti = 0;
  const morto = sonoMorto();
  const ciSonoMorti = inCorso() && S.partita.giocatori.some((p) => p.vite === 0);
  $('testo').placeholder = morto ? 'Provoca i vivi…' : ciSonoMorti ? 'Non al morto!' : 'Scrivi al tavolo…';
  $('frasi').replaceChildren(...(morto ? FRASI_MORTO : FRASI_VIVI).map((f) => el('button', { type: 'button', onclick: () => manda(f) }, f)));
  $('reazioni').replaceChildren(...REAZIONI.map((r) => el('button', { type: 'button', 'aria-label': `Reazione ${r}`, onclick: () => { $('chat').close(); chiedi('reazione', { emoji: r }); } }, r)));
  disegnaMessaggi();
  apriPannello('chat');
  $('messaggi').scrollTop = 1e6;
  disegna();
}

function disegnaMessaggi() {
  $('messaggi').replaceChildren(...(messaggi.length
    ? messaggi.map((m) => el('li', { className: m.morto ? 'morto' : '' }, el('b', {}, m.morto && icona('fantasma'), `${m.nome}: `), m.testo))
    : [el('li', { className: 'vuoto' }, 'Ancora silenzio di tomba.')]));
}

async function manda(testo) {
  $('chat').close();
  await chiedi('messaggio', { testo });
}
$('scrivi').onsubmit = (e) => {
  e.preventDefault();
  const t = $('testo').value.trim();
  if (!t) return;
  $('testo').value = '';
  chiedi('messaggio', { testo: t });
};

socket.on('messaggio', (m) => {
  messaggi.push(m);
  messaggi = messaggi.slice(-60);
  if ($('chat').open) { disegnaMessaggi(); $('messaggi').scrollTop = 1e6; } else if (m.da !== S?.io) nonLetti += 1;
  if (m.morto && m.da !== S?.io) suona('morto');
  (S?.partita ? tavolo : tavoloSala).fumetto(m.da, m.testo, m.morto);
  if (!occupato) disegna();
});
socket.on('reazione', ({ da, a, emoji }) => (S?.partita ? tavolo : tavoloSala).faccina(da, a, emoji));

/* =============================================================== varie */

function avvisa(testo, ms = 3200) {
  const p = el('p', {}, testo);
  $('avvisi').append(p);
  setTimeout(() => p.remove(), ms);
}

// Con il pannello aperto, l'attesa per ciascun vivo scorre e il tasto si riaccende da solo.
setInterval(() => {
  if (!S?.partita || !$('persona').open) return;
  for (const b of $('persona').querySelectorAll('[data-attesa]')) {
    const attesa = attesaPer(b.dataset.attesa);
    b.disabled = attesa > 0 || Boolean(S.partita.richiesta);
    b.querySelector('small').textContent = attesa > 0 ? `tra ${attesa} s` : '';
  }
}, 500);

// Conto alla rovescia: il sole dietro a chi è di turno, i secondi al centro e nel pannello del cartaro.
let orologio = null;
function segnaTempo() {
  if (!S?.partita || S.partita.fase !== 'turno' || !S.partita.diTurno) return;
  const pieno = S.impostazioni.timer || 15;
  const resta = S.restano === null ? null : Math.max(0, S.restano - (performance.now() - S.ricevuto)) / 1000;
  const quota = resta === null ? 1 : Math.min(1, resta / pieno);
  const testo = resta === null ? '' : `${Math.min(pieno, Math.ceil(resta))} s`;
  tavolo.quota(S.partita.diTurno, quota);
  if ($('secondi')) $('secondi').textContent = testo;
  if ($('pesca').open) orologio?.segna(quota, testo);
}
setInterval(segnaTempo, 200);

let blocco = null;
async function tieniAcceso() {
  if (!S?.partita || document.hidden || (blocco && !blocco.released)) return;
  try { blocco = await navigator.wakeLock?.request('screen'); } catch { blocco = null; }
}

for (const b of document.querySelectorAll('.icona')) b.prepend(icona(b.dataset.apri));
