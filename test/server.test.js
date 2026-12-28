import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { creaServer } from '../src/server.js';
import { Cliente } from '../scripts/cliente.mjs';
import { mescola, nuovoMazzo } from '../src/gioco.js';

const VELOCI = {
  scoperta: 30, assente: 60, richiesta: 150, attesaRichiesta: 250, passaCapo: 50, fattoreAnimazioni: 0,
};

/** Senza Cavalli né Re: chi li ha passa da solo, e la mano potrebbe finire prima che il test giochi. */
const senzaFigure = () => mescola(nuovoMazzo().filter((c) => c.valore < 9));

async function accendi(t, { tempi = {}, fileDati = null, mazzo = senzaFigure } = {}) {
  const s = creaServer({ tempi: { ...VELOCI, ...tempi }, fileDati, mazzo });
  await new Promise((ok) => { s.http.listen(0, '127.0.0.1', ok); });
  const url = `http://127.0.0.1:${s.http.address().port}`;
  const clienti = [];
  const nuovo = (nome) => { const c = new Cliente(url, nome); clienti.push(c); return c; };
  t.after(async () => { clienti.forEach((c) => c.chiudi()); await s.spegni(); });
  return { ...s, url, nuovo };
}

async function tavolo(ctx, nomi, impostazioni = { timer: 0 }) {
  const c = nomi.map(ctx.nuovo);
  const { codice } = await c[0].crea();
  for (const x of c.slice(1)) await x.entra(codice);
  await c[0].chiedi('imposta', impostazioni);
  return { c, codice, stanza: ctx.stanze.get(codice) };
}
const pausa = (ms) => new Promise((ok) => { setTimeout(ok, ms); });
/** Mette sul server le carte volute, senza toccare le regole. */
function trucca(stanza, valori) {
  const g = stanza.partita;
  g.ordine.forEach((id, i) => {
    g.giocatori.find((p) => p.id === id).carta = { seme: 'coppe', valore: valori[i], mostrata: false };
  });
}
/** Aspetta che tocchi a `x`, poi gioca. */
const fai = async (x, tipo) => { await x.aspetta(() => x.tocca); return x.gioca(tipo); };
const inOrdine = (stanza, c) => stanza.partita.ordine.map((id) => c.find((x) => x.id === id));

test('creare, entrare, codice sbagliato, nomi uguali, solo il capo avvia', async (t) => {
  const ctx = await accendi(t);
  const { c: [a, b], codice } = await tavolo(ctx, ['Ciro', 'ciro']);
  assert.match(codice, /^[A-Z]{4}$/);
  await a.aspetta(() => a.stato.persone.length === 2);
  assert.deepEqual(a.stato.persone.map((p) => p.nome), ['Ciro', 'ciro 2']);
  await assert.rejects(ctx.nuovo('X').entra('ZZZZZ'), /non trovata/);
  await assert.rejects(ctx.nuovo('   ').entra(codice), /nome/);
  await assert.rejects(b.chiedi('avvia'), /solo chi guida/);
  await assert.rejects(b.chiedi('imposta', { vite: 9 }), /solo chi guida/);
  await assert.rejects(a.chiedi('imposta', { vite: 99 }), /da 1 a 10/);
  await assert.rejects(a.chiedi('mossa', { tipo: 'tengo' }), /non è iniziata/);
});

test('i posti a tavola decidono l’ordine di gioco', async (t) => {
  const ctx = await accendi(t);
  const { c, stanza } = await tavolo(ctx, ['A', 'B', 'C', 'D']);
  const [a, b, , d] = c;
  await assert.rejects(b.chiedi('posti', { a: b.id, b: d.id }), /solo chi guida/);
  await assert.rejects(a.chiedi('posti', { a: a.id, b: 'boh' }), /non trovato/);
  await a.chiedi('posti', { a: b.id, b: d.id });
  assert.deepEqual(stanza.presenti.map((p) => p.nome), ['A', 'D', 'C', 'B']);
  await a.chiedi('avvia');
  const giro = stanza.partita.ordine.map((id) => stanza.persona(id).nome).join('');
  assert.ok('ADCBADCB'.includes(giro), giro);
  await assert.rejects(a.chiedi('posti', { a: b.id, b: d.id }), /prima di iniziare/);
});

test('da soli non si inizia; il ventunesimo non entra', async (t) => {
  const ctx = await accendi(t);
  const { c, codice } = await tavolo(ctx, ['P1']);
  await assert.rejects(c[0].chiedi('avvia'), /almeno 2/);
  for (let i = 2; i <= 20; i++) await ctx.nuovo(`P${i}`).entra(codice);
  await assert.rejects(ctx.nuovo('P21').entra(codice), /piena/);
  await c[0].chiedi('avvia');
  assert.equal(c[0].stato.partita.giocatori.length, 20);
});

test('nessun telefono riceve mai una carta coperta altrui', async (t) => {
  const ctx = await accendi(t, { tempi: { scoperta: 60_000 } });
  const { c, stanza } = await tavolo(ctx, ['A', 'B', 'C']);
  await c[0].chiedi('avvia');
  trucca(stanza, [2, 7, 5]);
  const [primo, secondo, terzo] = inOrdine(stanza, c);
  await fai(primo, 'cambio');
  await terzo.aspetta(() => terzo.eventi.some((e) => e.tipo === 'scambio'));
  const vede = (x) => x.stato.partita.giocatori.filter((p) => p.carta).map((p) => p.id);
  assert.deepEqual(vede(terzo), [terzo.id]);
  await fai(secondo, 'tengo');
  for (const x of c) {
    for (const s of x.stati.filter((y) => y.partita?.fase === 'turno')) {
      // Delle carte altrui si vedono solo Cavalli e Re, scoperti per regola.
      for (const p of s.partita.giocatori) if (p.id !== x.id && p.carta) assert.ok(p.carta.valore >= 9);
      assert.ok(!JSON.stringify(s.eventi).includes('"carta"'));
      assert.ok(!JSON.stringify(s).includes('token'));
    }
  }
  await fai(terzo, 'tengo');
  await primo.aspetta(() => primo.stato.partita.fase === 'scoperta');
  assert.equal(vede(primo).length, 3);
});

test('fuori turno, doppio tocco e tocco in ritardo sono rifiutati', async (t) => {
  const ctx = await accendi(t);
  const { c, stanza } = await tavolo(ctx, ['A', 'B', 'C']);
  await c[0].chiedi('avvia');
  const [primo, secondo] = inOrdine(stanza, c);
  await secondo.aspetta(() => secondo.stato.partita);
  await assert.rejects(secondo.gioca('cambio'), /turno/);
  const vecchio = primo.stato.turnoId;
  await fai(primo, 'tengo');
  await assert.rejects(primo.chiedi('mossa', { tipo: 'cambio', turnoId: vecchio }), /già passato/);
});

test('chi perde la connessione rientra al suo posto con la sua carta', async (t) => {
  const ctx = await accendi(t, { tempi: { assente: 60_000 } });
  const { c, stanza } = await tavolo(ctx, ['A', 'B', 'C']);
  await c[0].chiedi('avvia');
  const via = c[1];
  await via.aspetta(() => via.io?.haCarta);
  const { id, io, sessione } = via;
  via.chiudi();
  await c[0].aspetta(() => c[0].stato.persone.find((p) => p.id === id).connesso === false);
  const torna = ctx.nuovo('B');
  await torna.chiedi('rientra', sessione);
  assert.equal(torna.id, id);
  assert.deepEqual(torna.io.carta, io.carta);
  assert.ok(torna.stato.storico.length > 0);
  assert.equal(stanza.presenti.length, 3);
  const senzaPosto = await ctx.nuovo('Z').chiedi('rientra', { ...sessione, token: 'falso' });
  assert.deepEqual([senzaPosto.perso, senzaPosto.motivo], [true, 'posto']);
  const senzaStanza = await ctx.nuovo('Z').chiedi('rientra', { ...sessione, codice: 'QQQQ' });
  assert.deepEqual([senzaStanza.perso, senzaStanza.motivo], [true, 'stanza']);
});

test('stesso giocatore su due telefoni: resta solo l’ultimo', async (t) => {
  const ctx = await accendi(t);
  const { c, stanza } = await tavolo(ctx, ['A', 'B']);
  const doppio = ctx.nuovo('B');
  await doppio.chiedi('rientra', c[1].sessione);
  await c[1].aspetta(() => c[1].sostituito && c[1].socket.disconnected);
  await pausa(30);
  assert.equal(stanza.collegati.length, 2);
});

test('una mossa o una conferma della partita prima non vale nella rivincita', async (t) => {
  const ctx = await accendi(t);
  const { c, stanza } = await tavolo(ctx, ['A', 'B'], { timer: 0, vite: 1 });
  await c[0].chiedi('avvia');
  trucca(stanza, [2, 5]);
  const [x, y] = inOrdine(stanza, c);
  await x.aspetta(() => x.tocca);
  const vecchio = x.stato.turnoId;
  await fai(x, 'tengo');
  await fai(y, 'tengo');
  await x.aspetta(() => x.stato.partita.fase === 'finita');
  await x.chiedi('rivincita');
  for (const z of c) {
    await assert.rejects(z.chiedi('mossa', { tipo: 'cambio', turnoId: vecchio }), /già passato/);
  }
});

test('capo assente e nessuno collegato: chi arriva dopo può comunque iniziare', async (t) => {
  const ctx = await accendi(t);
  const a = ctx.nuovo('A');
  const { codice } = await a.crea();
  a.chiudi();
  await pausa(120); // il passaggio di consegne scatta a vuoto
  const b = ctx.nuovo('B');
  await b.entra(codice);
  await b.aspetta(() => b.stato.capo === b.id);
});

test('dopo una pausa di tutti, chi era di turno non viene saltato al rientro', async (t) => {
  const ctx = await accendi(t, { tempi: { assente: 200 } });
  const { c, stanza } = await tavolo(ctx, ['A', 'B']);
  await c[0].chiedi('avvia');
  const [primo, secondo] = inOrdine(stanza, c);
  await secondo.aspetta(() => secondo.io?.haCarta);
  primo.chiudi();
  await pausa(40);
  secondo.chiudi();
  await pausa(300);
  await ctx.nuovo('S').chiedi('rientra', secondo.sessione);
  await pausa(60);
  assert.equal(stanza.partita.ordine[stanza.partita.turno], primo.id);
});

test('il salvataggio non può stare tra i file pubblici', () => {
  assert.throws(() => creaServer({ fileDati: 'public/stanze.json' }), /public/);
});

test('timer scaduto: Tengo automatico', async (t) => {
  const ctx = await accendi(t);
  const { c, stanza } = await tavolo(ctx, ['A', 'B', 'C']);
  stanza.impostazioni.timer = 0.05;
  await c[0].chiedi('avvia');
  await c[0].aspetta(() => c[0].eventi.some((e) => e.tipo === 'tengo' && e.automatico));
});

test('timer spento: chi è collegato ha tutto il tempo, chi è assente no', async (t) => {
  const ctx = await accendi(t);
  const { c, stanza } = await tavolo(ctx, ['A', 'B', 'C']);
  await c[0].chiedi('avvia');
  const [primo, secondo] = inOrdine(stanza, c);
  await pausa(120);
  assert.equal(stanza.partita.ordine[stanza.partita.turno], primo.id);
  assert.equal(primo.stato.restano, null);
  primo.chiudi();
  await secondo.aspetta(() => secondo.tocca);
});

test('se escono tutti la partita aspetta', async (t) => {
  const ctx = await accendi(t);
  const { c, stanza } = await tavolo(ctx, ['A', 'B']);
  await c[0].chiedi('avvia');
  const turno = stanza.partita.turno;
  c.forEach((x) => x.chiudi());
  await pausa(150);
  assert.equal(stanza.partita.turno, turno);
  assert.equal(stanza.partita.mano, 1);
});

test('se il capo sparisce, il comando passa a un altro', async (t) => {
  const ctx = await accendi(t);
  const { c } = await tavolo(ctx, ['A', 'B']);
  c[0].chiudi();
  await c[1].aspetta(() => c[1].stato.capo === c[1].id);
  await c[1].chiedi('avvia');
});

test('chi arriva a partita iniziata guarda e gioca la rivincita', async (t) => {
  const ctx = await accendi(t);
  const { c, codice, stanza } = await tavolo(ctx, ['A', 'B'], { timer: 0, vite: 1 });
  await c[0].chiedi('avvia');
  const s = ctx.nuovo('Tardi');
  await s.entra(codice);
  assert.equal(s.io, undefined);
  await assert.rejects(s.chiedi('accusa', { vivo: c[0].id }), /Solo un morto/);
  trucca(stanza, [2, 5]);
  const [x, y] = inOrdine(stanza, c);
  await fai(x, 'tengo');
  await fai(y, 'tengo');
  await s.aspetta(() => s.stato.partita.fase === 'finita');
  assert.equal(s.stato.partita.vincitore, y.id);
  await c[1].chiedi('rivincita');
  await s.aspetta(() => s.io?.haCarta);
  assert.equal(stanza.partita.giocatori.length, 3);
});

test('il morto: solo il chiamato in causa conferma, poi si rientra', async (t) => {
  const ctx = await accendi(t);
  const { c, stanza } = await tavolo(ctx, ['A', 'B', 'C', 'D'], { timer: 0, vite: 1 });
  await c[0].chiedi('avvia');
  trucca(stanza, [1, 5, 6, 7]);
  const [morto, v1, v2, v3] = inOrdine(stanza, c);
  for (const x of [morto, v1, v2, v3]) await fai(x, 'tengo');
  await v1.aspetta(() => v1.stato.partita.mano === 2);
  assert.equal(morto.io.haCarta, false);

  await assert.rejects(v1.chiedi('accusa', { vivo: v2.id }), /Solo un morto/);
  await morto.chiedi('accusa', { vivo: v1.id });
  await v1.aspetta(() => v1.stato.partita.richiesta);
  const { id } = v1.stato.partita.richiesta;
  for (const x of [morto, v2, v3]) {
    await assert.rejects(x.chiedi('risposta', { id, conferma: true }), /chiamato in causa/);
  }
  await assert.rejects(morto.chiedi('accusa', { vivo: v2.id }), /già una richiesta/);
  await v1.chiedi('risposta', { id, conferma: true });
  await morto.aspetta(() => morto.io.vite === 1 && v1.io.vite === 0);
  assert.equal(morto.io.haCarta, false);

  // Scade senza risposta; poi serve l'attesa.
  await v1.chiedi('accusa', { vivo: v2.id });
  await v1.aspetta(() => v1.eventi.some((e) => e.tipo === 'scaduta'));
  assert.equal(v2.io.vite, 1);
  await assert.rejects(v1.chiedi('accusa', { vivo: v2.id }), /Aspetta/);
});

test('uscire a partita in corso: si va avanti, e in due vince l’altro', async (t) => {
  const ctx = await accendi(t);
  const { c } = await tavolo(ctx, ['A', 'B', 'C']);
  await c[0].chiedi('avvia');
  await c[0].chiedi('espelli', { chi: c[2].id });
  await c[2].aspetta(() => c[2].espulso);
  await assert.rejects(c[2].chiedi('pronto'), /Non sei/);
  await c[1].chiedi('esci');
  await c[0].aspetta(() => c[0].stato.partita.fase === 'finita');
  assert.equal(c[0].stato.partita.vincitore, c[0].id);
});

test('messaggi e reazioni: ripuliti, limitati, col segno del morto', async (t) => {
  const ctx = await accendi(t);
  const { c: [a, b] } = await tavolo(ctx, ['A', 'B']);
  await a.chiedi('messaggio', { testo: `  ciao\n\u202e${'x'.repeat(300)}` });
  await b.aspetta(() => b.messaggi.length === 1);
  assert.equal(b.messaggi[0].testo.length, 140);
  assert.equal(b.messaggi[0].morto, false);
  await a.chiedi('messaggio', { testo: { brutto: 1 } });
  await assert.rejects((async () => {
    for (let i = 0; i < 30; i++) await a.chiedi('messaggio', { testo: 'spam' });
  })(), /Piano/);
});

test('dati assurdi non fanno cadere il server', async (t) => {
  const ctx = await accendi(t);
  const { c: [a] } = await tavolo(ctx, ['A', 'B']);
  a.socket.emit('avvia', null);
  a.socket.emit('mossa');
  a.socket.emit('accusa', 'boh', 3);
  await a.chiedi('risposta', { id: null }).catch(() => {});
  await a.chiedi('espelli', { chi: { toString: null } }).catch(() => {});
  await ctx.nuovo('X').chiedi('entra', { codice: { a: 1 }, nome: 5 }).catch(() => {});
  await a.chiedi('eco');
});

test('riavvio del server: la partita riprende da dove era', async (t) => {
  const fileDati = join(mkdtempSync(join(tmpdir(), 'cucu-')), 'stanze.json');
  const prima = creaServer({ tempi: VELOCI, fileDati });
  await new Promise((ok) => { prima.http.listen(0, '127.0.0.1', ok); });
  const url = `http://127.0.0.1:${prima.http.address().port}`;
  const [a, b] = [new Cliente(url, 'A'), new Cliente(url, 'B')];
  const { codice } = await a.crea();
  await b.entra(codice);
  await a.chiedi('imposta', { timer: 0 });
  await a.chiedi('avvia');
  await a.aspetta(() => a.io?.haCarta);
  const carta = a.io.carta;
  await prima.spegni();

  const ctx = await accendi(t, { fileDati });
  const a2 = ctx.nuovo('A');
  await a2.chiedi('rientra', a.sessione);
  assert.deepEqual(a2.io.carta, carta);
  assert.equal(a2.stato.partita.mano, 1);
});

test('partita completa fino al vincitore con 3 giocatori', async (t) => {
  const ctx = await accendi(t, { mazzo: () => undefined }); // mazzo vero
  const { c } = await tavolo(ctx, ['Ciro', 'Nunzia', 'Totò']);
  for (const x of c) {
    x.quando = () => { if (x.tocca) x.gioca(x.io.carta.valore < 5 ? 'cambio' : 'tengo').catch(() => {}); };
  }
  await c[0].chiedi('avvia');
  await c[0].aspetta(() => c[0].stato.partita?.fase === 'finita', 20_000);
  const { giocatori, vincitore } = c[0].stato.partita;
  assert.deepEqual(giocatori.filter((p) => p.vite > 0).map((p) => p.id), [vincitore]);
});

test('spegnendo il server la mano non va avanti dopo il salvataggio', async (t) => {
  const fileDati = join(mkdtempSync(join(tmpdir(), 'cucu-')), 'stanze.json');
  const ctx = await accendi(t, { fileDati, tempi: { scoperta: 60_000 } });
  const { c, codice, stanza } = await tavolo(ctx, ['A', 'B', 'C']);
  await c[0].chiedi('avvia');
  trucca(stanza, [2, 5, 7]);
  for (const x of inOrdine(stanza, c)) await fai(x, 'tengo');
  // Manca solo il primo, che è anche il primo a cadere quando si chiude: non deve partire la mano nuova.
  await c[1].chiedi('pronto');
  await c[2].chiedi('pronto');
  await ctx.spegni();
  await pausa(50);
  assert.equal(stanza.partita.mano, 1);
  assert.equal(stanza.partita.fase, 'scoperta');
  const salvata = JSON.parse(readFileSync(fileDati, 'utf8')).find((x) => x.codice === codice);
  assert.equal(salvata.partita.mano, 1);
});
