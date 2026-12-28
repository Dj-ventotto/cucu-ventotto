import { createServer } from 'node:http';
import { randomInt } from 'node:crypto';
import { readFileSync, writeFileSync, renameSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { networkInterfaces } from 'node:os';
import express from 'express';
import { Server } from 'socket.io';
import { Stanza } from './stanza.js';
import { ErroreGioco } from './gioco.js';

const PUBBLICA = join(dirname(fileURLToPath(import.meta.url)), '..', 'public');

// Solo consonanti, senza lettere confondibili: nessun codice forma una parola.
const LETTERE = 'BCDFGHJKLMNPQRSTVWXZ';
const MAX_STANZE = 2000;
const VITA_STANZA_VUOTA = 60 * 60_000;
const VITA_SALA_VUOTA = 10 * 60_000; // partita mai iniziata e nessuno collegato

export function indirizziLocali(porta) {
  return Object.values(networkInterfaces()).flat()
    .filter((i) => i && i.family === 'IPv4' && !i.internal)
    .map((i) => `http://${i.address}:${porta}`);
}

/**
 * Crea il server senza metterlo in ascolto.
 * @param {{ tempi?: object, fileDati?: string|null, raffica?: number }} opzioni
 * `raffica`: quanti comandi di fila accetta da un telefono prima di frenarlo.
 */
export function creaServer({ tempi, fileDati = null, raffica = 30, mazzo } = {}) {
  // Il salvataggio contiene carte e gettoni: non deve mai finire tra i file serviti.
  if (fileDati && resolve(fileDati).startsWith(PUBBLICA + sep)) {
    throw new Error('FILE_DATI non può stare dentro la cartella public.');
  }

  const app = express();
  const http = createServer(app);
  const io = new Server(http, {
    maxHttpBufferSize: 10_000,
    pingInterval: 10_000,
    pingTimeout: 10_000,
  });

  const stanze = new Map(); // codice → Stanza
  const prese = new Map(); // id persona → socket attivo
  const invia = (id, evento, dati) => prese.get(id)?.emit(evento, dati);

  /* ------------------------------------------------------------- HTTP */

  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.set({
      'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; connect-src 'self' ws: wss:; "
        + "object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'same-origin',
    });
    next();
  });
  app.get('/salute', (req, res) => res.json({ ok: true, stanze: stanze.size }));
  // Link d'invito: /s/BCDF apre l'app, che legge il codice dall'indirizzo.
  app.get('/s/:codice', (req, res) => res.set('Cache-Control', 'no-cache').sendFile(join(PUBBLICA, 'index.html')));
  app.get('/regole', (req, res) => res.set('Cache-Control', 'no-cache').sendFile(join(PUBBLICA, 'regole.html')));
  app.use(express.static(PUBBLICA, {
    setHeaders(res, percorso) {
      const fisso = /[\\/](carte|fonts|icone)[\\/]/.test(percorso);
      res.set('Cache-Control', fisso ? 'public, max-age=604800' : 'no-cache');
    },
  }));
  app.use((req, res) => res.status(404).type('text').send('Pagina non trovata'));

  /* ----------------------------------------------------------- stanze */

  function nuovoCodice() {
    for (;;) {
      const c = Array.from({ length: 4 }, () => LETTERE[randomInt(LETTERE.length)]).join('');
      if (!stanze.has(c)) return c;
    }
  }

  function chiudi(stanza) {
    stanza.ferma();
    stanze.delete(stanza.codice);
  }

  const pulizia = setInterval(() => {
    for (const s of stanze.values()) {
      const limite = Date.now() - (s.partita ? VITA_STANZA_VUOTA : VITA_SALA_VUOTA);
      if (s.presenti.length === 0 || (s.collegati.length === 0 && s.ultimaAttivita < limite)) chiudi(s);
    }
    salva();
  }, 3_000);
  pulizia.unref();

  /* ------------------------------------------- salvataggio su disco */

  let spento = false;
  let salvato = '';
  function salva() {
    if (!fileDati) return;
    const firma = [...stanze.values()].map((s) => s.codice + s.ultimaAttivita).join();
    if (firma === salvato) return;
    try {
      mkdirSync(dirname(fileDati), { recursive: true });
      writeFileSync(`${fileDati}.tmp`, JSON.stringify([...stanze.values()]), { mode: 0o600 });
      renameSync(`${fileDati}.tmp`, fileDati);
      salvato = firma;
    } catch (e) {
      console.error('Salvataggio non riuscito:', e.message);
    }
  }

  if (fileDati) {
    try {
      for (const d of JSON.parse(readFileSync(fileDati, 'utf8'))) {
        stanze.set(d.codice, Stanza.daJSON(d, { invia, tempi, mazzo }));
      }
      if (stanze.size) console.log(`Riprese ${stanze.size} stanze.`);
    } catch (e) {
      if (e.code !== 'ENOENT') console.error('Salvataggio illeggibile, si riparte da zero:', e.message);
    }
  }

  /* -------------------------------------------------------- Socket.IO */

  io.on('connection', (socket) => {
    let stanza = null;
    let io_ = null; // la persona dietro questo socket

    // Da localhost il QR non servirebbe a nessuno: si suggerisce l'indirizzo di rete.
    if (/^(localhost|127\.)/.test(socket.handshake.headers.host ?? '')) {
      socket.emit('rete', { indirizzi: indirizziLocali(http.address()?.port) });
    }

    let gettoni = raffica;
    let ultimo = Date.now();
    function troppoVeloce(costo) {
      const ora = Date.now();
      gettoni = Math.min(raffica, gettoni + (ora - ultimo) / 200);
      ultimo = ora;
      if (gettoni < costo) return true;
      gettoni -= costo;
      return false;
    }

    function entra(s, persona) {
      if (io_ && io_.id !== persona.id) lascia();
      const vecchio = prese.get(persona.id);
      prese.set(persona.id, socket);
      stanza = s;
      io_ = persona;
      if (vecchio && vecchio !== socket) {
        vecchio.emit('sostituito');
        vecchio.disconnect(true);
      }
      socket.emit('stato', s.vista(persona.id, [], true));
      return { codice: s.codice, token: persona.token, id: persona.id };
    }

    /** Uscita volontaria dalla stanza corrente. */
    function lascia() {
      if (!io_) return;
      const [s, p] = [stanza, io_];
      stanza = null;
      io_ = null;
      if (prese.get(p.id) === socket) prese.delete(p.id);
      s.esci(p.id);
      if (s.presenti.length === 0) chiudi(s);
    }

    /** Registra un comando: argomenti sempre oggetto, risposta sempre {ok} o {errore}. */
    function comando(nome, fn, { serveStanza = true, costo = 1 } = {}) {
      socket.on(nome, (dati, rispondi) => {
        if (typeof dati === 'function') [dati, rispondi] = [{}, dati];
        const ack = typeof rispondi === 'function' ? rispondi : () => {};
        if (troppoVeloce(costo)) return ack({ errore: 'Piano piano! Riprova tra un attimo.' });
        if (serveStanza && !stanza?.persona(io_?.id)) return ack({ errore: 'Non sei in una stanza.' });
        try {
          const r = fn(dati && typeof dati === 'object' ? dati : {});
          ack({ ok: true, ...r });
        } catch (e) {
          if (!(e instanceof ErroreGioco)) console.error(`Errore in "${nome}":`, e);
          ack({ errore: e instanceof ErroreGioco ? e.message : 'Qualcosa è andato storto.' });
        }
      });
    }

    const trova = (codice) => stanze.get(String(codice ?? '').toUpperCase().trim());
    const fuori = { serveStanza: false, costo: 3 };

    comando('crea', ({ nome }) => {
      if (stanze.size >= MAX_STANZE) {
        // Si fa posto togliendo la sala abbandonata da più tempo.
        const vecchia = [...stanze.values()]
          .filter((x) => !x.partita && x.collegati.length === 0)
          .sort((x, y) => x.ultimaAttivita - y.ultimaAttivita)[0];
        if (vecchia) chiudi(vecchia);
      }
      if (stanze.size >= MAX_STANZE) throw new ErroreGioco('Troppe stanze aperte, riprova più tardi.');
      const s = new Stanza({ codice: nuovoCodice(), invia, tempi, mazzo });
      const p = s.aggiungi(nome);
      stanze.set(s.codice, s);
      return entra(s, p);
    }, fuori);

    comando('entra', ({ codice, nome }) => {
      const s = trova(codice);
      if (!s) throw new ErroreGioco('Stanza non trovata: controlla il codice.');
      return entra(s, s.aggiungi(nome));
    }, fuori);

    comando('rientra', ({ codice, token }) => {
      const s = trova(codice);
      const p = typeof token === 'string' && s?.collega(token);
      if (!p) return { perso: true, motivo: s ? 'posto' : 'stanza' };
      return entra(s, p);
    }, fuori);

    comando('esci', () => lascia());
    comando('imposta', ({ vite, timer }) => stanza.imposta(io_.id, { vite, timer }));
    comando('posti', ({ a, b }) => stanza.scambiaPosti(io_.id, a, b));
    comando('avvia', () => stanza.avvia(io_.id));
    comando('rivincita', () => stanza.rivincita(io_.id));
    comando('tornaInSala', () => stanza.tornaInSala(io_.id));
    comando('espelli', ({ chi }) => stanza.espelli(io_.id, chi));
    comando('mossa', ({ tipo, turnoId, pesca }) => stanza.mossa(io_.id, tipo, turnoId, pesca));
    comando('pronto', () => stanza.pronto(io_.id));
    comando('accusa', ({ vivo }) => stanza.accusa(io_.id, vivo));
    comando('risposta', ({ id, conferma }) => stanza.risposta(io_.id, id, conferma));
    comando('messaggio', ({ testo }) => stanza.messaggio(io_.id, testo), { costo: 4 });
    comando('reazione', ({ emoji, a }) => stanza.reazione(io_.id, emoji, a), { costo: 2 });
    comando('eco', () => {}, { serveStanza: false, costo: 0 });

    socket.on('disconnect', () => {
      // Se è già rientrato con un altro socket, questo addio non conta.
      // Allo spegnimento lo stato è già salvato: gli addii non devono più cambiarlo.
      if (spento || !io_ || prese.get(io_.id) !== socket) return;
      prese.delete(io_.id);
      stanza.scollega(io_.id);
    });
  });

  async function spegni() {
    spento = true;
    clearInterval(pulizia);
    salva();
    for (const s of stanze.values()) s.ferma();
    await new Promise((ok) => { io.close(ok); });
  }

  return { http, io, stanze, spegni, salva };
}
