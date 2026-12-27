import { creaServer, indirizziLocali } from './server.js';

const porta = Number(process.env.PORT) || 3000;
const fileDati = process.env.FILE_DATI ?? 'dati/stanze.json'; // stringa vuota = non salvare

const { http, spegni } = creaServer({ fileDati: fileDati || null });

http.on('error', (e) => {
  console.error(e.code === 'EADDRINUSE' ? `La porta ${porta} è occupata: prova PORT=3001 npm start` : e);
  process.exit(1);
});

http.listen(porta, '0.0.0.0', () => {
  console.log(`\n  Cucù è pronto\n\n  Su questo computer:  http://localhost:${porta}`);
  for (const u of indirizziLocali(porta)) console.log(`  Dai telefoni (Wi-Fi): ${u}`);
  console.log('');
});

for (const segnale of ['SIGINT', 'SIGTERM']) {
  process.once(segnale, async () => {
    setTimeout(() => process.exit(0), 3000).unref();
    await spegni();
    process.exit(0);
  });
}
