# Cucù by Ventotto

Il Cucù **col morto** e **salta cavallo**, con le carte napoletane. Da 2 a 20 giocatori, ognuno dal suo telefono, senza registrarsi.

## Avvio in locale

Serve [Node.js](https://nodejs.org) 20 o più recente.

```bash
npm install
```
```bash
npm start
```

Il terminale mostra due indirizzi: `http://localhost:3000` per questo computer e uno tipo `http://192.168.1.20:3000` per i telefoni sulla stessa rete Wi-Fi. Se crei la stanza dal computer, il QR usa già l'indirizzo giusto per i telefoni.

È un sito: si apre il link e si gioca, non c'è nulla da installare. In locale, senza HTTPS, il telefono non permette di tenere lo schermo acceso.

### Provare da soli

Crea una stanza e aggiungi giocatori finti con il suo codice:

```bash
npm run bot -- ABCD 4
```

## Test

```bash
npm test
```
```bash
npm run partita -- 5
```

Il primo comando controlla regole (scambi, Re, Cavallo, mazziere, parità, passaggio di vita) e server (segretezza delle carte, rientro, timer, dati non validi). Il secondo gioca 10 partite intere con telefoni simulati e racconta la prima.

## Pubblicazione

Serve un servizio che tenga acceso un programma Node e accetti **WebSocket in ingresso**. L'hosting web e cloud di Hostinger [non li accetta](https://www.hostinger.com/support/hostinger-node-js-limits-for-web-and-cloud-plans/), quindi lì resta solo il dominio, che punta altrove.

### Con Render

1. Metti questa cartella in un repository GitHub.
2. Su [render.com](https://render.com): **New → Blueprint**, scegli il repository. `render.yaml` contiene già tutto.
3. Quando il servizio è attivo, apri **Settings → Custom Domains**: per `morto.marcocinquantasei.com` Render indica un indirizzo tipo `cucu-ventotto.onrender.com`.
4. Nel pannello DNS di Hostinger, dominio `marcocinquantasei.com`, aggiungi un record: tipo **CNAME**, nome **morto**, destinazione l'indirizzo indicato da Render. Non creare il sottodominio dalla sezione "Sottodomini": punterebbe all'hosting di Hostinger.
5. Torna su Render e premi **Verify**. Il certificato HTTPS arriva da solo.

Il [piano gratuito](https://render.com/docs/free) si addormenta dopo 15 minuti senza attività e impiega circa un minuto a svegliarsi. Può anche riavviarsi in qualsiasi momento, e in quel caso le partite in corso si perdono. Per una serata importante conviene il piano a pagamento.

### Con un server proprio (VPS)

Crea un record DNS **A** con nome `morto` che punta all'IP del server, poi sul server, con Docker installato:

```bash
docker compose up -d --build
```

Caddy si occupa di HTTPS. Le partite sopravvivono ai riavvii. Per un altro dominio: `DOMINIO=gioco.esempio.it docker compose up -d --build`.

Il gioco deve girare in **un solo processo**: le stanze stanno in memoria.

| Variabile | Predefinito | Uso |
|---|---|---|
| `PORT` | `3000` | Porta del server |
| `FILE_DATI` | `dati/stanze.json` | Dove salvare le partite in corso; vuota per non salvarle |

## Scelte dove le regole lasciavano spazio

- **Cavallo e Re** sono scoperti per tutti appena si danno le carte, e anche se un Cavallo arriva pescando.
- **Chi ha un Cavallo o un Re** non sceglie niente: il turno passa da solo. Fa eccezione il mazziere col Cavallo, che può tenere o pescare.
- **Pescare dal mazzo** (il mazziere, o chi salta oltre un mazziere col Cavallo): si smezza, e il taglio cade a caso nella metà centrale, oppure si conta da 1 a quante carte restano. In 20 giocatori ne restano 20.
- **Re pescato saltando oltre il mazziere**: vale come per il mazziere, si resta con la propria carta.
- **Il mazziere che pesca** vede la carta per qualche secondo prima che si scoprano tutte, ma non può ripensarci.
- **Mano annullata**: si rigioca con lo stesso mazziere.
- **Chi cede l'ultima vita a metà mano** esce subito. Se era il mazziere, l'ultimo rimasto pesca dal mazzo; se in mano resta uno solo, si ridanno le carte.
- **Richiesta del morto**: 30 secondi per rispondere, poi 60 di attesa prima di richiamare in causa la stessa persona.
- **Tempo scaduto**: si tiene. Chi è scollegato tiene dopo 15 secondi, anche con il timer spento, per non fermare il tavolo.
- **Chi arriva a partita iniziata** guarda e gioca dalla successiva.
- **Provocare a voce**: si fa dal vivo o in chiamata; l'app ha messaggi e reazioni, non l'audio.

## Com'è fatto

| | |
|---|---|
| `src/gioco.js` | Le regole, senza rete né timer |
| `src/stanza.js` | Giocatori, posti, timer, cosa può vedere ciascuno |
| `src/server.js` | HTTP, Socket.IO, salvataggio |
| `public/` | L'app |
| `scripts/` | Bot, simulazione, preparazione di carte e icone |

## Fonti e licenze

- **Carte**: scansioni di *Trocche100*, [Wikimedia Commons, Category:Naples deck](https://commons.wikimedia.org/wiki/Category:Naples_deck), indicate come pubblico dominio. Ridimensionate, scaldate nei colori e senza il marchio del fabbricante, che compariva su tre carte (`scripts/prepara-carte.mjs`).
- **Disegno**: Claude Design, a partire dalle carte. Icone, raggi e striscia escono da `scripts/genera-icone.mjs`.
- **Caratteri**: Gravitas One (titoli) e Besley (testi), SIL Open Font License (testi in `public/fonts`).
- **QR**: qrcode-generator di Kazuhiko Arase, licenza MIT.
