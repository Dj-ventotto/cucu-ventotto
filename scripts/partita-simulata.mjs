// Gioca partite intere con telefoni finti contro un server vero e racconta la prima.
//   npm run partita            → 4 giocatori
//   npm run partita -- 3       → 3 giocatori
import assert from 'node:assert/strict';
import { creaServer } from '../src/server.js';
import { Cliente } from './cliente.mjs';

const quanti = Number(process.argv[2]) || 4;
const NOMI = ['', 'Asso', 'Due', 'Tre', 'Quattro', 'Cinque', 'Sei', 'Sette', 'Donna', 'Cavallo', 'Re'];
const PERSONE = ['Ciro', 'Nunzia', 'Totò', 'Assunta', 'Gennaro', 'Titina', 'Pasquale', 'Concetta'];

const server = creaServer({
  raffica: Infinity, // questi telefoni giocano molto più in fretta di una persona
  tempi: { scoperta: 20, assente: 200, richiesta: 60, attesaRichiesta: 60, passaCapo: 50, fattoreAnimazioni: 0 },
});
await new Promise((ok) => { server.http.listen(0, '127.0.0.1', ok); });
const url = `http://127.0.0.1:${server.http.address().port}`;

const c = Array.from({ length: quanti }, (_, i) => new Cliente(url, PERSONE[i] ?? `Giocatore ${i + 1}`));
const { codice } = await c[0].crea();
for (const x of c.slice(1)) await x.entra(codice);
await c[0].chiedi('imposta', { vite: 3, timer: 0 });

const nome = (id) => c.find((x) => x.id === id).nome;
const carta = (k) => `${NOMI[k.valore]} di ${k.seme}`;
const RACCONTO = {
  mano: (e) => `\n— Mano ${e.mano}, mazziere ${nome(e.mazziere)}`,
  tengo: (e) => `${nome(e.chi)} tiene${e.automatico ? ' (automatico)' : ''}`,
  fermo: (e) => `${nome(e.chi)} ha ${carta(e.carta)}: passa`,
  scambio: (e) => `${nome(e.chi)} cambia con ${nome(e.con)}`,
  cucu: (e) => `${nome(e.da)} mostra ${carta(e.carta)}: CUCÙ! ${nome(e.chi)} resta con la sua`,
  salta: (e) => `${nome(e.da)} mostra ${carta(e.carta)}: SALTA CAVALLO!`,
  pesca: (e) => `${nome(e.chi)} ${e.modo === 'smezza' ? 'smezza il mazzo e pesca' : `prende la ${e.numero}ª carta del mazzo`}`,
  pescaRe: (e) => `${nome(e.chi)} pesca ${carta(e.carta)}: tiene la sua`,
  scoperta: (e) => `Si scopre: ${e.carte.map((k) => `${nome(k.id)} ${carta(k.carta)}`).join(', ')}\n  → ${
    e.annullata ? 'mano annullata, si rigioca' : `perde una vita: ${e.perdenti.map(nome).join(', ')}`}`,
  annullata: () => 'Mano annullata: resta uno solo, si ridà',
  richiesta: (e) => `👻 ${nome(e.morto)}: «${nome(e.vivo)} mi ha parlato!»`,
  vitaPassata: (e) => `👻 ${nome(e.da)} confessa e cede una vita a ${nome(e.a)}`,
  negata: (e) => `👻 ${nome(e.vivo)} nega`,
  scaduta: (e) => `👻 ${nome(e.vivo)} non risponde: niente vita`,
  richiestaAnnullata: () => '👻 richiesta annullata',
  vittoria: (e) => `\n🏆 Vince ${nome(e.chi)}`,
};

const visti = {};
function gioca(x) {
  let risposta = null;
  x.quando = (s) => {
    const g = s.partita;
    if (!g || g.fase === 'finita') return;
    // Ogni telefono controlla di non sapere troppo.
    if (g.fase === 'turno') {
      for (const p of g.giocatori) assert.ok(p.id === x.id || !p.carta || p.carta.valore >= 9, 'carta trapelata!');
    }
    if (x.tocca) {
      const pesca = Math.random() < 0.5 ? 'smezza' : 1 + Math.floor(Math.random() * g.nelMazzo);
      x.gioca(x.io.carta.valore <= 5 ? 'cambio' : 'tengo', pesca).catch(() => {});
    }
    if (g.richiesta?.vivo === x.id && g.richiesta.id !== risposta) {
      risposta = g.richiesta.id;
      const caso = Math.random();
      if (caso < 0.7) x.chiedi('risposta', { id: risposta, conferma: caso < 0.35 }).catch(() => {});
    }
    if (x.io?.vite === 0 && !g.richiesta && Math.random() < 0.15) {
      const vivi = g.giocatori.filter((p) => p.vite > 0 && !g.attese[p.id]);
      if (vivi.length) x.chiedi('accusa', { vivo: vivi[0].id }).catch(() => {});
    }
  };
}
c.forEach(gioca);

const PARTITE = 10;
for (let k = 0; k < PARTITE; k++) {
  c.forEach((x) => { x.eventi.length = 0; });
  await c[0].chiedi(k === 0 ? 'avvia' : 'rivincita');
  await c[0].aspetta(() => c[0].eventi.some((e) => e.tipo === 'vittoria'), 15_000);
  for (const e of c[0].eventi) {
    visti[e.tipo] = (visti[e.tipo] ?? 0) + 1;
    if (k === 0 && RACCONTO[e.tipo]) console.log(RACCONTO[e.tipo](e));
  }
  const vivi = c[0].stato.partita.giocatori.filter((p) => p.vite > 0);
  assert.equal(vivi.length, 1);
  assert.equal(vivi[0].id, c[0].stato.partita.vincitore);
}
console.log(`\n✔ ${PARTITE} partite complete con ${quanti} giocatori, nessuna carta trapelata.`);
console.log('  Eventi visti:', Object.entries(visti).map(([t, n]) => `${t} ${n}`).join(', '));
c.forEach((x) => x.chiudi());
await server.spegni();
process.exit(0);
