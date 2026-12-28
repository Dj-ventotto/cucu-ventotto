// Aggiunge giocatori finti a una stanza vera, per provare il gioco da soli.
//   npm run bot -- BCDF 3                         → 3 bot nella stanza BCDF in locale
//   npm run bot -- BCDF 3 https://mio-sito.it     → su un altro server
import { Cliente } from './cliente.mjs';

const [codice, quanti = '2', url = 'http://localhost:3000'] = process.argv.slice(2);
if (!codice) {
  console.error('Uso: npm run bot -- CODICE [quanti] [indirizzo]');
  process.exit(1);
}
const NOMI = ['Ciro', 'Nunzia', 'Totò', 'Assunta', 'Gennaro', 'Titina', 'Pasquale', 'Concetta', 'Eduardo',
  'Filumena', 'Sasà', 'Carmela', 'Peppino', 'Rosaria', 'Vincenzo', 'Lucia', 'Mimmo', 'Imma', 'Tonino'];
const FRASI = ['Psst… che carta hai?', 'Ti vedo pallido…', 'Fa freddo di qua', 'Io quella carta la cambierei', 'Uuuuuh!'];
const pausa = (min, max) => new Promise((ok) => { setTimeout(ok, min + Math.random() * (max - min)); });
const aCaso = (v) => v[Math.floor(Math.random() * v.length)];

for (const nome of NOMI.slice(0, Number(quanti))) {
  const b = new Cliente(url, nome);
  await b.entra(codice);
  let turno = null;
  let mano = null;
  let richiesta = null;
  b.quando = async (s) => {
    const g = s.partita;
    if (!g) return;
    if (b.tocca && turno !== s.turnoId) {
      turno = s.turnoId;
      await pausa(1800, 3500);
      if (b.tocca) b.gioca(b.io.carta.valore <= 5 ? 'cambio' : 'tengo', Math.random() < 0.5 ? 'smezza' : 1 + Math.floor(Math.random() * b.stato.partita.nelMazzo)).catch(() => {});
    }
    const r = g.richiesta;
    if (r?.vivo === b.id && r.id !== richiesta) {
      richiesta = r.id;
      await pausa(2500, 6000);
      b.chiedi('risposta', { id: r.id, conferma: Math.random() < 0.6 }).catch(() => {});
    }
    if (g.mano !== mano && b.io?.vite === 0 && g.fase === 'turno') {
      mano = g.mano;
      await pausa(1000, 5000);
      b.chiedi('messaggio', { testo: aCaso(FRASI) }).catch(() => {});
    }
  };
  b.quando(b.stato);
  b.socket.on('disconnect', () => { console.log(`${nome} è uscito.`); });
  console.log(`${nome} è entrato in ${codice.toUpperCase()}.`);
}
console.log('Ctrl+C per farli uscire.');
