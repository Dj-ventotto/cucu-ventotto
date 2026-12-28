import test from 'node:test';
import assert from 'node:assert/strict';
import {
  creaPartita, nuovaMano, tengo, cambio, diTurno, giocatore, vivi, vistaPer, nuovoMazzo, mescola,
  miHaParlato, rispondi, scadiRichiesta, abbandona, RE, CAVALLO, DONNA, ErroreGioco,
} from '../src/gioco.js';

const SEMI = ['denari', 'coppe', 'spade', 'bastoni'];
const mazzoDi = (...valori) => valori.map((valore, i) => ({ seme: SEMI[i % 4], valore }));

/**
 * Partita con A, B, C… dove l'ULTIMO è mazziere, quindi A è il primo di turno.
 * Le carte seguono l'ordine dei posti; quelle in più sono il mazzo da cui si pesca.
 */
function tavolo(n, valori, vite = 3) {
  const ids = [...'ABCDEFGHIJKLMNOPQRST'].slice(0, n);
  const g = creaPartita({ ids, vite, caso: () => 0 });
  g.mazziere = ids.at(-2) ?? ids[0]; // ruotando tocca all'ultimo
  nuovaMano(g, { mazzo: mazzoDi(...valori) });
  assert.equal(g.mazziere, ids.at(-1));
  return g;
}
/** Finisce la mano in corso e ne dà una senza Cavalli né Re. */
function nuovaManoPulita(g) {
  while (g.fase === 'turno') tengo(g, diTurno(g));
  nuovaMano(g, { mazzo: mazzoDi(3, 4, 5, 6, 7) });
}
const val = (g, id) => giocatore(g, id).carta.valore;
const vite = (g) => Object.fromEntries(g.giocatori.map((p) => [p.id, p.vite]));
const tipi = (eventi) => eventi.map((e) => e.tipo);

/* ---------------------------------------------------------------- mazzo */

test('il mazzo ha 40 carte diverse, 4 per valore, e mescolare le conserva', () => {
  const m = mescola(nuovoMazzo());
  assert.equal(m.length, 40);
  assert.equal(new Set(m.map((c) => c.seme + c.valore)).size, 40);
  for (let v = 1; v <= 10; v++) assert.equal(m.filter((c) => c.valore === v).length, 4);
});

test('da 2 a 20 giocatori e da 1 a 10 vite', () => {
  const ids = (n) => Array.from({ length: n }, (_, i) => `g${i}`);
  assert.throws(() => creaPartita({ ids: ids(1) }), ErroreGioco);
  assert.throws(() => creaPartita({ ids: ids(21) }), ErroreGioco);
  assert.throws(() => creaPartita({ ids: ids(3), vite: 0 }), ErroreGioco);
  assert.throws(() => creaPartita({ ids: ids(3), vite: 11 }), ErroreGioco);
  const g = creaPartita({ ids: ids(20), vite: 10 });
  nuovaMano(g);
  assert.equal(g.ordine.length, 20);
  assert.equal(g.mazzo.length, 20);
});

test('Cavallo e Re sono scoperti per tutti appena si danno le carte, le altre no', () => {
  const g = tavolo(5, [2, CAVALLO, RE, DONNA, 7]);
  const visti = vistaPer(g, 'A', 0).giocatori.map((p) => p.carta?.valore ?? null);
  assert.deepEqual(visti, [2, CAVALLO, RE, null, null]);
  nuovaManoPulita(g);
  assert.deepEqual(vistaPer(g, 'A', 0).giocatori.filter((p) => p.carta && p.id !== 'A').map((p) => p.id), []);
});

test('un Cavallo pescato a metà mano si scopre a tutti', () => {
  // A salta B (Cavallo) e pesca: è il caso in cui dopo l'ultimo Cavallo non c'è nessuno.
  const g = tavolo(2, [2, CAVALLO, CAVALLO]);
  assert.deepEqual(tipi(cambio(g, 'A')), ['salta', 'pesca']);
  assert.equal(diTurno(g), 'B');
  assert.equal(vistaPer(g, 'B', 0).giocatori.find((p) => p.id === 'A').carta.valore, CAVALLO);
});

/* --------------------------------------------------------------- scambi */

test('si parte da chi segue il mazziere e il mazziere è ultimo', () => {
  const g = tavolo(4, [2, 3, 4, 5]);
  assert.equal(diTurno(g), 'A');
  assert.deepEqual(g.ordine, ['A', 'B', 'C', 'D']);
});

test('Tengo: la carta resta e il turno passa', () => {
  const g = tavolo(3, [2, 3, 4]);
  assert.deepEqual(tipi(tengo(g, 'A')), ['tengo']);
  assert.equal(val(g, 'A'), 2);
  assert.equal(diTurno(g), 'B');
});

test('Cambio: scambio obbligatorio con il successivo', () => {
  const g = tavolo(3, [2, 7, 4]);
  assert.deepEqual(cambio(g, 'A'), [{ tipo: 'scambio', chi: 'A', con: 'B' }]);
  assert.equal(val(g, 'A'), 7);
  assert.equal(val(g, 'B'), 2);
});

test('si scambia con il successivo VIVO, saltando i morti', () => {
  const g = creaPartita({ ids: ['A', 'B', 'C', 'D'], caso: () => 0 });
  giocatore(g, 'B').vite = 0;
  g.mazziere = 'C';
  nuovaMano(g, { mazzo: mazzoDi(2, 5, 6) }); // A, C, D
  assert.equal(giocatore(g, 'B').carta, null);
  assert.deepEqual(cambio(g, 'A'), [{ tipo: 'scambio', chi: 'A', con: 'C' }]);
});

test('non si gioca fuori turno né due volte', () => {
  const g = tavolo(3, [2, 3, 4]);
  assert.throws(() => tengo(g, 'B'), /turno/);
  assert.throws(() => cambio(g, 'C'), /turno/);
  tengo(g, 'A');
  assert.throws(() => cambio(g, 'A'), /turno/);
});

/* ------------------------------------------------------------------- Re */

test('Re: Cucù! blocca lo scambio e viene mostrato', () => {
  const g = tavolo(3, [2, RE, 4]);
  const e = cambio(g, 'A');
  const carta = { seme: 'coppe', valore: RE };
  assert.deepEqual(e, [{ tipo: 'cucu', chi: 'A', da: 'B', carta }, { tipo: 'fermo', chi: 'B', carta }]);
  assert.equal(val(g, 'A'), 2);
  assert.equal(val(g, 'B'), RE);
  assert.equal(giocatore(g, 'B').carta.mostrata, true);
  assert.equal(diTurno(g), 'C', 'chi ha il Re non ha niente da scegliere');
});

test('Re del mazziere: blocca anche lui', () => {
  const g = tavolo(2, [2, RE]);
  assert.deepEqual(tipi(cambio(g, 'A')), ['cucu', 'fermo', 'scoperta']);
  assert.equal(val(g, 'A'), 2);
});

/* -------------------------------------------------------------- Cavallo */

test('Salta cavallo: lo scambio passa al giocatore dopo', () => {
  const g = tavolo(4, [2, CAVALLO, 7, 5]);
  assert.deepEqual(tipi(cambio(g, 'A')), ['salta', 'scambio', 'fermo']);
  assert.equal(val(g, 'A'), 7);
  assert.equal(val(g, 'B'), CAVALLO);
  assert.equal(val(g, 'C'), 2);
  assert.equal(giocatore(g, 'B').carta.mostrata, true);
  assert.equal(diTurno(g), 'C', 'chi ha il Cavallo passa da solo');
});

test('più Cavalli di fila', () => {
  const g = tavolo(5, [1, CAVALLO, CAVALLO, CAVALLO, 6]);
  assert.deepEqual(tipi(cambio(g, 'A')), ['salta', 'salta', 'salta', 'scambio', 'fermo', 'fermo', 'fermo']);
  assert.equal(val(g, 'A'), 6);
  assert.equal(val(g, 'E'), 1);
});

test('Cavallo e poi Re: si salta e poi Cucù', () => {
  const g = tavolo(4, [2, CAVALLO, RE, 5]);
  assert.deepEqual(tipi(cambio(g, 'A')), ['salta', 'cucu', 'fermo', 'fermo']);
  assert.equal(val(g, 'A'), 2);
});

test('Cavallo del mazziere: si salta oltre e si pesca dal mazzo', () => {
  const g = tavolo(3, [6, 2, CAVALLO, 7]);
  tengo(g, 'A');
  assert.deepEqual(tipi(cambio(g, 'B')), ['salta', 'pesca']);
  assert.equal(val(g, 'B'), 7);
  assert.equal(val(g, 'C'), CAVALLO);
  assert.equal(diTurno(g), 'C', 'il mazziere gioca ancora');
});

test('saltando oltre il mazziere, se si pesca un Re si tiene la propria carta', () => {
  const g = tavolo(2, [2, CAVALLO, RE]);
  assert.deepEqual(tipi(cambio(g, 'A')), ['salta', 'pescaRe']);
  assert.equal(val(g, 'A'), 2);
});

/* ------------------------------------------------ Cavallo e Re: si passa */

test('chi ha un Cavallo o un Re passa da solo, anche appena date le carte', () => {
  const g = tavolo(5, [RE, CAVALLO, 4, RE, 6]);
  assert.equal(diTurno(g), 'C');
  assert.throws(() => tengo(g, 'A'), /turno/);
  assert.deepEqual(tipi(tengo(g, 'C')), ['tengo', 'fermo']);
  assert.equal(diTurno(g), 'E');
});

test('il mazziere col Cavallo può tenere o pescare', () => {
  let g = tavolo(2, [5, CAVALLO, 3]);
  tengo(g, 'A');
  assert.equal(diTurno(g), 'B');
  assert.deepEqual(tipi(cambio(g, 'B', { pesca: 'smezza' })), ['pesca', 'scoperta']);
  assert.equal(val(g, 'B'), 3);
  g = tavolo(2, [5, CAVALLO, RE]);
  tengo(g, 'A');
  assert.deepEqual(tipi(cambio(g, 'B')), ['pescaRe', 'scoperta']);
  assert.equal(val(g, 'B'), CAVALLO);
  g = tavolo(2, [5, CAVALLO, 3]);
  tengo(g, 'A');
  assert.deepEqual(tipi(tengo(g, 'B')), ['tengo', 'scoperta']);
});

test('il mazziere col Re passa da solo e si scoprono le carte', () => {
  const g = tavolo(2, [5, RE]);
  assert.deepEqual(tipi(tengo(g, 'A')), ['tengo', 'fermo', 'scoperta']);
  assert.deepEqual(vite(g), { A: 2, B: 3 });
});

test('se nessuno può scegliere la mano finisce appena date le carte', () => {
  const g = creaPartita({ ids: ['A', 'B'], vite: 1, caso: () => 0 });
  const e = nuovaMano(g, { mazzo: mazzoDi(CAVALLO, RE) });
  assert.deepEqual(tipi(e), ['mano', 'fermo', 'fermo', 'scoperta', 'vittoria']);
  assert.equal(g.vincitore, g.mazziere);
});

test('se chi era di turno muore, chi segue col Re passa da solo', () => {
  const g = conMorto(1, [5, RE, 7]);
  miHaParlato(g, 'A', 'B', 0);
  assert.deepEqual(tipi(rispondi(g, 'B', g.richiesta.id, true, 1)), ['vitaPassata', 'fermo']);
  assert.equal(diTurno(g), 'D');
});

/* ------------------------------------------------------------- mazziere */

test('il mazziere conta le carte e prende quella scelta', () => {
  const g = tavolo(2, [5, 3, 1, 2, 7, 4]);
  tengo(g, 'A');
  const e = cambio(g, 'B', { pesca: 3 });
  assert.deepEqual(e[0], { tipo: 'pesca', chi: 'B', modo: 'conta', numero: 3 });
  assert.equal(val(g, 'B'), 7);
  assert.deepEqual(g.mazzo.map((c) => c.valore), [1, 2, 4]);
});

test('in 20 il mazziere sceglie da 1 a 20, e una scelta sbagliata non cambia nulla', () => {
  const g = tavolo(20, Array.from({ length: 40 }, (_, i) => (i === 39 ? 7 : 2)));
  while (diTurno(g) !== 'T') tengo(g, diTurno(g));
  assert.equal(vistaPer(g, 'T', 0).nelMazzo, 20);
  for (const pesca of [0, 21, -1, 1.5, '3', null, {}, 'altro', NaN]) {
    assert.throws(() => cambio(g, 'T', { pesca }), /da 1 a 20/);
  }
  assert.equal(diTurno(g), 'T');
  assert.equal(g.mazzo.length, 20);
  cambio(g, 'T', { pesca: 20 });
  assert.equal(val(g, 'T'), 7, 'la ventesima è l’ultima del mazzo');
});

test('chi smezza trova una carta della metà centrale, senza dire quale', () => {
  const trovate = new Set();
  for (let k = 0; k < 20; k++) {
    const g = tavolo(2, [5, 3, ...Array(20).fill(6)]);
    g.mazzo.forEach((c, i) => { c.posto = i + 1; });
    tengo(g, 'A');
    const e = cambio(g, 'B', { pesca: 'smezza', caso: (n) => k % n });
    assert.deepEqual(e[0], { tipo: 'pesca', chi: 'B', modo: 'smezza' });
    trovate.add(giocatore(g, 'B').carta.posto);
  }
  assert.deepEqual([...trovate].sort((a, b) => a - b), [6, 7, 8, 9, 10, 11, 12, 13, 14, 15]);
});

test('il mazziere tiene: si scoprono le carte', () => {
  const g = tavolo(2, [5, 3]);
  tengo(g, 'A');
  assert.deepEqual(tipi(tengo(g, 'B')), ['tengo', 'scoperta']);
  assert.deepEqual(vite(g), { A: 3, B: 2 });
});

test('il mazziere pesca dal mazzo', () => {
  const g = tavolo(2, [5, 3, 8]);
  tengo(g, 'A');
  assert.deepEqual(tipi(cambio(g, 'B')), ['pesca', 'scoperta']);
  assert.equal(val(g, 'B'), DONNA);
  assert.deepEqual(vite(g), { A: 2, B: 3 });
});

test('il mazziere pesca un Re: tiene la carta che aveva', () => {
  const g = tavolo(2, [5, 3, RE]);
  tengo(g, 'A');
  const e = cambio(g, 'B');
  assert.deepEqual(tipi(e), ['pescaRe', 'scoperta']);
  assert.equal(e[0].carta.valore, RE);
  assert.equal(val(g, 'B'), 3);
  assert.deepEqual(vite(g), { A: 3, B: 2 });
});

test('il mazziere ruota tra i vivi', () => {
  const g = tavolo(4, [5, 6, 7, 1], 1);
  for (const id of 'ABCD') tengo(g, id); // muore D, il mazziere
  nuovaMano(g, { mazzo: mazzoDi(2, 3, 4) });
  assert.equal(g.mazziere, 'A');
  assert.deepEqual(g.ordine, ['B', 'C', 'A']);
});

/* ------------------------------------------------ parità, morte, fine */

test('parità: perdono tutti quelli con il valore più basso', () => {
  const g = tavolo(4, [2, 5, 2, 7]);
  for (const id of 'ABCD') tengo(g, id);
  assert.deepEqual(vite(g), { A: 2, B: 3, C: 2, D: 3 });
});

test('l’Asso è la carta più bassa', () => {
  const g = tavolo(3, [2, 1, 3]);
  for (const id of 'ABC') tengo(g, id);
  assert.deepEqual(vite(g), { A: 3, B: 2, C: 3 });
});

test('se resterebbero tutti senza vite la mano si annulla e si rigioca', () => {
  const g = tavolo(3, [4, 4, 4], 1);
  tengo(g, 'A'); tengo(g, 'B');
  const e = tengo(g, 'C').at(-1);
  assert.equal(e.annullata, true);
  assert.deepEqual(vite(g), { A: 1, B: 1, C: 1 });
  nuovaMano(g);
  assert.equal(g.mazziere, 'C', 'si rigioca con lo stesso mazziere');
  assert.equal(g.fase, 'turno');
});

test('parità di tutti ma con vite di scorta: la perdono tutti', () => {
  const g = tavolo(2, [4, 4], 2);
  tengo(g, 'A'); tengo(g, 'B');
  assert.deepEqual(vite(g), { A: 1, B: 1 });
});

test('vince l’ultimo vivo e poi non si gioca più', () => {
  const g = tavolo(2, [4, 7], 1);
  tengo(g, 'A');
  assert.deepEqual(tipi(tengo(g, 'B')), ['tengo', 'scoperta', 'vittoria']);
  assert.equal(g.vincitore, 'B');
  assert.throws(() => nuovaMano(g), ErroreGioco);
});

/* -------------------------------------------------------------- il morto */

/** A è morto, gli altri vivi con `v` vite, mano in corso (B primo, D mazziere). */
function conMorto(v = 3, valori = [5, 6, 7]) {
  const g = creaPartita({ ids: ['A', 'B', 'C', 'D'], vite: v, caso: () => 0 });
  giocatore(g, 'A').vite = 0;
  g.mazziere = 'C';
  nuovaMano(g, { mazzo: mazzoDi(...valori, 8, 8, 8) });
  return g;
}

test('il vivo conferma: una vita passa e il morto rientra dalla mano dopo', () => {
  const g = conMorto();
  miHaParlato(g, 'A', 'C', 1000);
  const e = rispondi(g, 'C', g.richiesta.id, true, 2000);
  assert.deepEqual(e, [{ tipo: 'vitaPassata', da: 'C', a: 'A', muore: false }]);
  assert.deepEqual(vite(g), { A: 1, B: 3, C: 2, D: 3 });
  assert.equal(giocatore(g, 'A').carta, null);
  assert.ok(!g.ordine.includes('A'));
  for (const id of 'BCD') tengo(g, id);
  nuovaMano(g);
  assert.ok(g.ordine.includes('A'));
});

test('il vivo nega: non succede nulla', () => {
  const g = conMorto();
  miHaParlato(g, 'A', 'C', 1000);
  assert.deepEqual(tipi(rispondi(g, 'C', g.richiesta.id, false, 2000)), ['negata']);
  assert.deepEqual(vite(g), { A: 0, B: 3, C: 3, D: 3 });
});

test('solo un vero `true` vale come conferma', () => {
  const g = conMorto();
  miHaParlato(g, 'A', 'C', 1000);
  rispondi(g, 'C', g.richiesta.id, 'false', 2000);
  assert.equal(giocatore(g, 'A').vite, 0);
});

test('risponde solo il giocatore chiamato in causa', () => {
  const g = conMorto();
  miHaParlato(g, 'A', 'C', 1000);
  for (const intruso of ['A', 'B', 'D']) {
    assert.throws(() => rispondi(g, intruso, g.richiesta.id, true, 2000), /chiamato in causa/);
  }
  assert.deepEqual(vite(g), { A: 0, B: 3, C: 3, D: 3 });
  assert.ok(g.richiesta);
});

test('senza risposta la vita non passa', () => {
  const g = conMorto();
  miHaParlato(g, 'A', 'C', 1000);
  const { id, scade } = g.richiesta;
  assert.deepEqual(scadiRichiesta(g, scade - 1), []);
  assert.throws(() => rispondi(g, 'C', id, true, scade), /scaduto/);
  assert.deepEqual(tipi(scadiRichiesta(g, scade)), ['scaduta']);
  assert.throws(() => rispondi(g, 'C', id, true, scade), /non è più aperta/);
  assert.deepEqual(vite(g), { A: 0, B: 3, C: 3, D: 3 });
});

test('una sola richiesta per volta, e attesa per lo stesso giocatore', () => {
  const g = conMorto();
  miHaParlato(g, 'A', 'C', 1000);
  assert.throws(() => miHaParlato(g, 'A', 'B', 1000), /già una richiesta/);
  rispondi(g, 'C', g.richiesta.id, false, 2000);
  assert.throws(() => miHaParlato(g, 'A', 'C', 3000), /Aspetta/);
  miHaParlato(g, 'A', 'B', 3000); // un altro giocatore sì
  rispondi(g, 'B', g.richiesta.id, false, 4000);
  miHaParlato(g, 'A', 'C', 2000 + 60_000);
});

test('un vivo non può fare il morto, e un morto non può essere accusato', () => {
  const g = conMorto();
  giocatore(g, 'B').vite = 0;
  assert.throws(() => miHaParlato(g, 'C', 'D', 0), /Solo un morto/);
  assert.throws(() => miHaParlato(g, 'A', 'B', 0), /vivo/);
  assert.throws(() => miHaParlato(g, 'A', 'A', 0), /vivo/);
  assert.throws(() => miHaParlato(g, 'A', 'Z', 0), /vivo/);
});

test('chi cede l’ultima vita muore ed esce dalla mano; se era di turno si va avanti', () => {
  const g = conMorto(1);
  miHaParlato(g, 'A', 'B', 0);
  rispondi(g, 'B', g.richiesta.id, true, 1);
  assert.deepEqual(vite(g), { A: 1, B: 0, C: 1, D: 1 });
  assert.equal(giocatore(g, 'B').carta, null);
  assert.equal(diTurno(g), 'C');
  // e adesso B può a sua volta provocare
  miHaParlato(g, 'B', 'C', 2);
});

test('muore chi ha già giocato: il turno non salta nessuno', () => {
  const g = conMorto(1);
  tengo(g, 'B');
  miHaParlato(g, 'A', 'B', 0);
  rispondi(g, 'B', g.richiesta.id, true, 1);
  assert.equal(diTurno(g), 'C');
});

test('se muore il mazziere, l’ultimo rimasto pesca dal mazzo', () => {
  const g = conMorto(1);
  miHaParlato(g, 'A', 'D', 0);
  rispondi(g, 'D', g.richiesta.id, true, 1);
  tengo(g, 'B');
  assert.deepEqual(tipi(cambio(g, 'C')).slice(0, 2), ['pesca', 'scoperta']);
});

test('se muore il mazziere mentre è di turno, si scoprono le carte', () => {
  const g = conMorto(1);
  tengo(g, 'B'); tengo(g, 'C');
  miHaParlato(g, 'A', 'D', 0);
  const e = rispondi(g, 'D', g.richiesta.id, true, 1);
  assert.deepEqual(tipi(e), ['vitaPassata', 'scoperta']);
  assert.deepEqual(vite(g), { A: 1, B: 0, C: 1, D: 0 });
  assert.equal(g.fase, 'scoperta');
});

test('se nella mano resta uno solo, si ridà senza scoprire', () => {
  const g = creaPartita({ ids: ['A', 'B', 'C'], vite: 1, caso: () => 0 });
  giocatore(g, 'A').vite = 0;
  g.mazziere = 'B';
  nuovaMano(g, { mazzo: mazzoDi(2, 5) });
  miHaParlato(g, 'A', 'B', 0);
  const e = rispondi(g, 'B', g.richiesta.id, true, 1);
  assert.deepEqual(tipi(e), ['vitaPassata', 'annullata']);
  assert.equal(vistaPer(g, 'A', 1).giocatori.find((p) => p.id === 'C').carta, null);
  nuovaMano(g);
  assert.deepEqual([...g.ordine].sort(), ['A', 'C']);
});

test('fine partita: la richiesta aperta si annulla e la vita non passa più', () => {
  const g = creaPartita({ ids: ['A', 'B', 'C'], vite: 1, caso: () => 0 });
  giocatore(g, 'A').vite = 0;
  g.mazziere = 'B';
  nuovaMano(g, { mazzo: mazzoDi(2, 5) });
  miHaParlato(g, 'A', 'C', 0);
  const { id } = g.richiesta;
  tengo(g, 'B');
  assert.deepEqual(tipi(tengo(g, 'C')), ['tengo', 'scoperta', 'richiestaAnnullata', 'vittoria']);
  assert.equal(g.richiesta, null);
  assert.throws(() => rispondi(g, 'C', id, true, 1), ErroreGioco);
  assert.throws(() => miHaParlato(g, 'A', 'C', 1e9), ErroreGioco);
});

test('se il vivo chiamato in causa muore, la richiesta decade', () => {
  const g = conMorto(1, [2, 6, 7]);
  miHaParlato(g, 'A', 'B', 0);
  tengo(g, 'B'); tengo(g, 'C');
  assert.deepEqual(tipi(tengo(g, 'D')), ['tengo', 'scoperta', 'richiestaAnnullata']);
  assert.equal(g.richiesta, null);
  assert.ok(g.attese['A>B'] > 0, 'anche una richiesta decaduta fa scattare l’attesa');
});

/* ------------------------------------------------------------ abbandoni */

test('chi abbandona esce dalla mano; se resta un solo vivo la partita finisce', () => {
  const g = tavolo(3, [2, 3, 4]);
  assert.deepEqual(abbandona(g, 'A'), []);
  assert.equal(diTurno(g), 'B');
  assert.deepEqual(tipi(abbandona(g, 'C')), ['vittoria']);
  assert.equal(g.vincitore, 'B');
});

test('chi ha abbandonato non può farsi ridare vite', () => {
  const g = tavolo(4, [2, 3, 4, 5]);
  abbandona(g, 'A');
  assert.throws(() => miHaParlato(g, 'A', 'B', 0), /Solo un morto/);
});

/* -------------------------------------------------------------- segreti */

test('ognuno vede solo la propria carta finché non si scoprono, più Cavalli e Re', () => {
  const g = tavolo(4, [2, CAVALLO, 7, 5]);
  const viste = (id) => Object.fromEntries(
    vistaPer(g, id, 0).giocatori.map((p) => [p.id, p.carta?.valore ?? null]));
  assert.deepEqual(viste('A'), { A: 2, B: CAVALLO, C: null, D: null });
  assert.deepEqual(viste('spettatore'), { A: null, B: CAVALLO, C: null, D: null });
  cambio(g, 'A'); // salta B, scambia con C
  assert.deepEqual(viste('D'), { A: null, B: CAVALLO, C: null, D: 5 });
  for (const id of 'CD') tengo(g, id); // B ha il Cavallo: passa da solo
  assert.deepEqual(viste('spettatore'), { A: 7, B: CAVALLO, C: 2, D: 5 });
});

test('gli eventi di scambio e pesca non rivelano carte', () => {
  const g = tavolo(3, [2, 7, 4, 6]);
  for (const e of [...cambio(g, 'A'), ...tengo(g, 'B')]) assert.ok(!('carta' in e));
  assert.ok(!('carta' in cambio(g, 'C')[0]));
  const testo = JSON.stringify(vistaPer(tavolo(3, [2, 7, 4]), 'A', 0));
  assert.ok(!testo.includes('mazzo'));
});

/* -------------------------------------------------- partite a caso */

test('2000 partite casuali con morti che chiedono vite: sempre un vincitore', () => {
  let seme = 42;
  const caso = (n) => { seme = (seme * 1103515245 + 12345) % 2147483648; return Math.floor((seme / 2147483648) * n); };
  for (let k = 0; k < 2000; k++) {
    const n = 2 + caso(19);
    const ids = Array.from({ length: n }, (_, i) => `g${i}`);
    const g = creaPartita({ ids, vite: 1 + caso(4), caso });
    const totale = n * g.viteIniziali;
    let ora = 0;
    let passi = 0;
    while (g.fase !== 'finita') {
      assert.ok(++passi < 20_000, 'partita infinita');
      ora += 1000;
      if (g.fase !== 'turno') { nuovaMano(g, { caso }); if (g.fase !== 'turno') continue; } // tutti fermi
      const inGioco = g.ordine.length;
      assert.ok(inGioco >= 2);
      const morti = g.giocatori.filter((p) => p.vite === 0 && !p.uscito);
      if (morti.length && !g.richiesta && caso(12) === 0) {
        const v = vivi(g)[caso(vivi(g).length)];
        try { miHaParlato(g, morti[caso(morti.length)].id, v.id, ora); } catch (e) { assert.ok(e instanceof ErroreGioco); }
      }
      const prima = g.giocatori.reduce((s, p) => s + p.vite, 0);
      if (g.richiesta && caso(3) === 0) {
        rispondi(g, g.richiesta.vivo, g.richiesta.id, caso(4) === 0, ora);
        const persi = g.fase === 'scoperta' || g.fase === 'finita' ? g.esito.perdenti.length : 0;
        assert.equal(g.giocatori.reduce((s, p) => s + p.vite, 0), g.esito?.annullata ? prima : prima - persi);
      }
      scadiRichiesta(g, ora);
      if (g.fase === 'turno') {
        const id = diTurno(g);
        assert.ok(val(g, id) < CAVALLO || (val(g, id) === CAVALLO && id === g.ordine.at(-1)), 'tocca a chi è fermo');
        if (caso(2)) tengo(g, id);
        else cambio(g, id, { pesca: caso(2) ? 'smezza' : 1 + caso(g.mazzo.length), caso });
      }
      assert.ok(g.giocatori.every((p) => p.vite >= 0));
      assert.ok(g.giocatori.reduce((s, p) => s + p.vite, 0) <= totale);
    }
    assert.equal(vivi(g).length, 1);
    assert.equal(vivi(g)[0].id, g.vincitore);
    assert.equal(g.richiesta, null);
  }
});
