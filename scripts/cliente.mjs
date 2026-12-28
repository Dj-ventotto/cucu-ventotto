// Un telefono finto: si collega come farebbe l'app. Usato da test, simulazione e bot.
import { io } from 'socket.io-client';

export class Cliente {
  constructor(url, nome) {
    this.nome = nome;
    this.stato = null;
    this.eventi = [];
    this.messaggi = [];
    this.stati = []; // tutto ciò che il server ha rivelato a questo telefono
    this.quando = null; // callback a ogni nuovo stato
    this.socket = io(url, { transports: ['websocket'], reconnection: false });
    this.socket.on('stato', (s) => {
      this.stato = s;
      this.stati.push(s);
      this.eventi.push(...s.eventi);
      this.quando?.(s);
    });
    this.socket.on('messaggio', (m) => this.messaggi.push(m));
    this.socket.on('sostituito', () => { this.sostituito = true; });
    this.socket.on('espulso', () => { this.espulso = true; });
  }

  /** Invia un comando; se il server risponde con un errore lo lancia. */
  async chiedi(evento, dati = {}) {
    const r = await this.socket.timeout(5000).emitWithAck(evento, dati);
    if (r.errore) throw new Error(r.errore);
    return r;
  }

  async crea() { return this.sessione = await this.chiedi('crea', { nome: this.nome }); }
  async entra(codice) { return this.sessione = await this.chiedi('entra', { codice, nome: this.nome }); }

  get id() { return this.stato?.io; }
  get io() { return this.stato?.partita?.giocatori.find((p) => p.id === this.id); }
  get tocca() { return this.stato?.partita?.diTurno === this.id; }
  gioca(tipo, pesca) { return this.chiedi('mossa', { tipo, pesca, turnoId: this.stato.turnoId }); }
  chiudi() { this.socket.disconnect(); }

  /** Aspetta che una condizione sullo stato diventi vera. */
  async aspetta(cond, ms = 5000) {
    const fine = Date.now() + ms;
    while (!cond(this)) {
      if (Date.now() > fine) throw new Error(`${this.nome}: attesa scaduta (${cond})`);
      await new Promise((ok) => { setTimeout(ok, 5); });
    }
  }
}
