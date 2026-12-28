// Il tavolo: piano inclinato, posti in cerchio, carte e animazioni. Non conosce la rete.
// Disegno di Claude Design; qui è adattato a ogni schermo e da 2 a 20 giocatori.
import { el, icona, immagine, nomeCarta, sole, NOMI_CARTE } from '/testi.js';

const CARTA = '#fdf5e4';
const INK = '#14100b';
const GIALLO = '#f5dc3a';
const TINTE = ['#c92d24', '#2c4fae', '#1f5a2a', GIALLO, '#822211', '#1d3a8a'];
const CALMO = matchMedia('(prefers-reduced-motion: reduce)');
export const pausa = (ms) => new Promise((ok) => { setTimeout(ok, ms); });

/** Fine dell'animazione, ma senza fidarsi: a schermo spento il browser può non finirla mai. */
const finita = (animazione, durata) => Promise.race([animazione.finished.catch(() => {}), pausa(durata + 120)]);
const f = (v) => v.toFixed(1);
const fra = (min, v, max) => Math.max(min, Math.min(max, v));

/* Il piano è inclinato di 38 gradi e visto da 900 px: gli stessi numeri stanno nel CSS (.scena, .piano). */
const P = 900;
const SIN = Math.sin((38 * Math.PI) / 180);
const COS = Math.cos((38 * Math.PI) / 180);

const POTENZA = 2 / 2.5; // 1 = ellisse; un po' meno riempie meglio lo schermo in verticale
const punto = (a, b, t) => {
  const c = Math.cos(t);
  const s = Math.sin(t);
  return [a * Math.sign(c) * Math.abs(c) ** POTENZA, b * Math.sign(s) * Math.abs(s) ** POTENZA];
};

/** `n` punti equidistanti lungo il bordo, dal basso verso destra (senso di gioco). */
function giro(n, a, b) {
  const K = 1440;
  const punti = Array.from({ length: K + 1 }, (_, i) => punto(a, b, Math.PI / 2 - (i / K) * 2 * Math.PI));
  const lunghezza = [0];
  for (let i = 1; i <= K; i++) lunghezza.push(lunghezza[i - 1] + Math.hypot(punti[i][0] - punti[i - 1][0], punti[i][1] - punti[i - 1][1]));
  let i = 0;
  return Array.from({ length: n }, (_, k) => {
    while (lunghezza[i] < (k / n) * lunghezza[K] - 1e-6) i++;
    return punti[i];
  });
}

const FANTASMA = '<g transform="translate(-14 -16) scale(1.17)"><path d="M3 26V12C3 5.500 7 1.500 12 1.500S21 5.500 21 12v14l-3-2.800-3 2.800-3-2.800L9 26l-3-2.800z" fill="#fdf5e4"/><path d="M17.500 7.500v14M19.300 10v12" stroke="#14100b" stroke-width=".8"/><ellipse cx="8.500" cy="10.500" rx="1.800" ry="2.600" fill="#14100b"/><ellipse cx="14.500" cy="10.500" rx="1.800" ry="2.600" fill="#14100b"/><ellipse cx="11.500" cy="17" rx="1.900" ry="2.400" fill="#14100b"/></g>';
const TRATTEGGIO = Array.from({ length: 6 }, (_, i) => {
  const u = 8 + i * 2.2;
  const v = Math.sqrt(19.5 * 19.5 - u * u);
  return `M${f(u)} ${f(v)}V${f(v - 5 - i * 1.6)}`;
}).join('');

/** Il gettone del giocatore: iniziale, oppure il fantasma. */
function gettone(p) {
  const tinta = p.morto ? INK : p.assente ? CARTA : TINTE[p.tinta % TINTE.length];
  const t = document.createElement('template');
  t.innerHTML = `<svg class="tondo" viewBox="-25 -25 50 50" aria-hidden="true"><circle class="orlo" r="24" fill="${CARTA}" stroke="${INK}" stroke-width="1.5"${p.assente ? ' stroke-dasharray="4 3"' : ''}/><circle class="fondo" color="${tinta}" r="20.5" fill="${tinta}" stroke="${INK}" stroke-width="2"/>${p.morto ? FANTASMA : `${p.assente ? '' : `<path d="${TRATTEGGIO}" stroke="${INK}" fill="none"/>`}<text y="7.500" text-anchor="middle" font-size="21" fill="${p.assente || tinta === GIALLO ? INK : CARTA}"></text>`}</svg>`;
  const svg = t.content.firstChild;
  if (!p.morto) svg.querySelector('text').textContent = [...p.nome][0].toUpperCase();
  return svg;
}

const dorso = (classe = '') => el('img', { className: classe, src: '/carte/dorso.webp', alt: '', draggable: false });

export class Tavolo {
  /** `mia()` restituisce la carta in grande nella plancia: lì partono e arrivano le mie carte. */
  constructor(radice, { alTocco, mia = () => null, conMazzo = false }) {
    this.radice = radice;
    this.alTocco = alTocco;
    this.miaCarta = mia;
    this.posti = new Map(); // id → { el, x, y } sullo schermo, { X, Y } sul piano
    this.carte = new Map(); // id → { el, fronte, cartiglio, X, Y, r }
    this.ordine = '';
    const t = document.createElement('template');
    t.innerHTML = `<svg class="piatto" aria-hidden="true"><path class="terra" fill="#e6d7b8"/><path class="fianco" fill="#822211" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/><path class="righe" stroke="${INK}" fill="none"/><path class="orlo" fill="${CARTA}" stroke="${INK}" stroke-width="2"/><path class="anello" fill="${INK}"/><path class="petali" fill="${GIALLO}"/><path class="panno" fill="#c92d24" stroke="${CARTA}" stroke-width="1.5"/><path class="raggi" fill="#ab231b"/><path class="ombra" fill="#822211"/></svg>`;
    this.piatto = t.content.firstChild;
    this.piano = el('div', { className: 'piano' }); // carte posate
    this.aria = el('div', { className: 'piano' }); // carte in volo, sopra a tutto
    this.scena = el('div', { className: 'scena' }, this.piano);
    this.volo = el('div', { className: 'scena volo' }, this.aria);
    this.sole = sole();
    this.sole.el.classList.add('sole-turno');
    this.mazzo = conMazzo ? Array.from({ length: 10 }, (_, i) => {
      const c = dorso('dorso-mazzo');
      c.style.transform = `translate3d(${(i % 3) * 0.6}px, ${(i % 2) * 0.5}px, ${i * 2}px)`;
      return c;
    }) : [];
    this.piano.append(...this.mazzo);
    radice.prepend(this.piatto, this.scena, this.sole.el);
    radice.append(this.volo);
    new ResizeObserver(() => this.disponi()).observe(radice);
  }

  mostraMazzo(si) {
    this.radice.classList.toggle('senza-mazzo', !si);
  }

  /**
   * @param {Array} giocatori in ordine di posto: { id, nome, tinta, vite, massimo, morto, assente, mazziere, turno, scelto, perde, carta: null | {faccia, bassa} }
   */
  mostra(giocatori, io) {
    const i = Math.max(0, giocatori.findIndex((p) => p.id === io));
    const giroMio = [...giocatori.slice(i), ...giocatori.slice(0, i)];
    const chiave = giroMio.map((p) => p.id).join();
    this.io = giroMio[0]?.id === io ? io : null;

    for (const [id, v] of this.posti) if (!giroMio.some((p) => p.id === id)) { v.el.remove(); this.posti.delete(id); }
    for (const id of [...this.carte.keys()]) if (!giroMio.some((p) => p.id === id)) this.mostraCarta(id, null);
    giroMio.forEach((p) => {
      if (!this.posti.has(p.id)) {
        const b = el('button', { className: 'posto', type: 'button', onclick: () => this.alTocco?.(p.id) });
        this.radice.append(b);
        this.posti.set(p.id, { el: b, x: 0, y: 0, X: 0, Y: 0 });
      }
      this.riempi(this.posti.get(p.id).el, p);
      this.mostraCarta(p.id, p.carta);
    });
    if (chiave !== this.ordine) {
      this.ordine = chiave;
      this.ids = giroMio.map((p) => p.id);
      this.disponi();
    }
    this.turno = giroMio.find((p) => p.turno)?.id ?? null;
    this.posaSole();
  }

  riempi(b, p) {
    const firma = JSON.stringify([p.nome, p.vite, p.massimo, p.morto, p.assente, p.mazziere, p.tinta]);
    if (b.dataset.firma !== firma) {
      b.dataset.firma = firma;
      const massimo = Math.max(p.massimo ?? 0, p.vite ?? 0);
      const vite = p.vite === null || p.morto ? null
        : el('span', { className: `vite${massimo <= 4 ? ' cuori-tutti' : ''}` },
          ...(massimo <= 4 ? Array.from({ length: massimo }, (_, k) => icona(k < p.vite ? 'cuore' : 'vuoto')) : [icona('cuore')]),
          el('b', {}, String(p.vite)));
      const fascia = p.mazziere ? 'Mazziere' : p.assente && !p.morto ? 'scollegato' : null;
      b.replaceChildren(
        gettone(p),
        el('span', { className: 'targa' },
          el('span', { className: 'nome' }, p.nome),
          vite,
          p.morto && el('span', { className: 'e-morto' }, 'morto'),
          fascia && el('span', { className: `fascia ${p.mazziere ? 'verde' : ''}` }, fascia)),
        p.mazziere ? el('span', { className: 'bollo' }, 'M') : '',
      );
      const stato = p.morto ? 'morto' : p.vite === null ? '' : `${p.vite} ${p.vite === 1 ? 'vita' : 'vite'}`;
      b.setAttribute('aria-label', [p.nome, stato, p.mazziere && 'mazziere', p.assente && 'scollegato'].filter(Boolean).join(', '));
    }
    b.classList.toggle('turno', Boolean(p.turno));
    b.classList.toggle('morto', Boolean(p.morto));
    b.classList.toggle('assente', Boolean(p.assente));
    b.classList.toggle('scelto', Boolean(p.scelto));
    b.classList.toggle('perdente', Boolean(p.perde));
  }

  /** La mia carta sta in grande nella plancia, non sul tavolo. */
  mostraCarta(id, carta) {
    let c = this.carte.get(id);
    if (!carta || id === this.io) { c?.el.remove(); c?.cartiglio.remove(); this.carte.delete(id); return; }
    if (!c) {
      const fronte = el('img', { alt: '', draggable: false });
      const e = el('div', { className: 'carta' }, el('i'), el('div', { className: 'gira' }, dorso(), fronte));
      const cartiglio = el('p', { className: 'cartiglio', hidden: true });
      this.piano.append(e);
      this.radice.append(cartiglio);
      c = { el: e, fronte, cartiglio, X: 0, Y: 0, r: 0 };
      this.carte.set(id, c);
      if (this.ids) this.posaCarta(id);
    }
    if (carta.faccia) { c.fronte.src = immagine(carta.faccia); c.fronte.alt = nomeCarta(carta.faccia); }
    else { c.fronte.removeAttribute('src'); c.fronte.alt = ''; } // nessuna traccia della mano prima
    c.el.classList.toggle('girata', Boolean(carta.faccia));
    c.el.classList.toggle('bassa', Boolean(carta.bassa));
    c.cartiglio.hidden = !carta.faccia;
    c.cartiglio.classList.toggle('basso', Boolean(carta.bassa));
    if (carta.faccia) c.cartiglio.replaceChildren(...NOMI_CARTE[carta.faccia.valore].map((t, k) => el('span', { className: k ? 'corto' : 'lungo' }, t)));
  }

  /* ----------------------------------------------------- prospettiva */

  /** Dal piano del tavolo allo schermo: x, y e ingrandimento. */
  vedi(X, Y, Z = 0) {
    const k = P / (P - (Y * SIN + Z * COS));
    return [this.cx + X * k, this.cy + (Y * COS - Z * SIN) * k, k];
  }

  /** Il contrario, per un punto dello schermo sul piano. */
  daSchermo(x, y) {
    const dy = y - this.cy;
    const Y = (dy * P) / (COS * P + dy * SIN);
    return [(x - this.cx) / (P / (P - Y * SIN)), Y, P / (P - Y * SIN)];
  }

  disponi() {
    const { clientWidth: W, clientHeight: H } = this.radice;
    if (!W || !H || !this.ids?.length) return;
    const n = this.ids.length;
    const [alto, basso] = n > 8 ? [18, 38] : [30, 50]; // sopra spuntano i gettoni, sotto le targhe
    const altezza = (B) => (2 * B * COS * P * P) / (P * P - B * B * SIN * SIN);
    let [B, su] = [40, 600];
    while (su - B > 0.5) { const m = (B + su) / 2; if (altezza(m) < H - alto - basso) B = m; else su = m; }
    const A = Math.min(W / 2 - 25, B * 1.5);
    this.cx = W / 2;
    this.cy = alto + (B * COS * P) / (P + B * SIN);
    this.A = A;
    this.B = B;
    const u = fra(0.62, B / 274, 1);
    const posti = giro(n, A - 25, B - 24);
    const visti = posti.map(([X, Y]) => this.vedi(X, Y));

    // Posti larghi finché le targhe non si toccano; altrimenti anello compatto, col gettone più grande che ci sta.
    const libero = (w, h) => visti.every(([x, y], i) => visti.every(([v, z], j) => j <= i || Math.abs(x - v) >= w || Math.abs(y - z) >= h));
    const fitto = n > 8 || !libero(82, 76);
    let tondo = 50;
    if (fitto) for (tondo = 42; tondo > 24 && !libero(tondo + 18, tondo + 13); tondo -= 1);
    const carta = Math.round(fitto ? fra(22, tondo * 0.86, 40) : 52 * u);
    this.fitto = fitto;
    this.tondo = tondo;
    this.carta = carta;
    this.fianco = fitto ? tondo / 2 + carta / 2 + 14 : 36 + carta / 2; // dal posto alla sua carta, di lato
    this.radice.classList.toggle('fitto', fitto);
    this.radice.classList.toggle('stretto', fitto && tondo < 36); // niente iniziale: nel gettone vanno le vite
    const s = this.radice.style;
    s.setProperty('--tondo', `${tondo}px`);
    s.setProperty('--largo', `${fitto ? tondo + 24 : 80}px`);
    s.setProperty('--carta', `${carta}px`);
    s.setProperty('--mazzo', `${Math.round(60 * u)}px`);
    s.setProperty('--sole', `${Math.round(tondo * 1.84)}px`);

    this.ids.forEach((id, k) => {
      const p = this.posti.get(id);
      [p.X, p.Y] = posti[k];
      [p.x, p.y] = visti[k];
      const meta = (fitto ? tondo + 24 : 80) / 2;
      p.el.style.left = `${f(fra(meta + 2, p.x, W - meta - 2))}px`;
      p.el.style.top = `${f(p.y - tondo / 2)}px`;
      this.posaCarta(id);
    });
    for (const nodo of [this.scena, this.volo]) { nodo.style.left = `${this.cx}px`; nodo.style.top = `${f(this.cy)}px`; }
    this.disegnaPiatto(A, B, u);
    this.posaSole();

    const centro = this.radice.querySelector('.centro');
    if (centro) {
      // Il testo si allarga fin dove arrivano le carte alla sua altezza.
      const lati = posti.map(([X, Y]) => this.davanti(X, Y)).filter(([X, Y]) => Math.abs(X) > 20 && Y > -B * 0.3 && Y < B * 0.6);
      const dentro = Math.min(A - 60, ...lati.map(([X]) => Math.abs(X) - carta / 2));
      s.setProperty('--centro', `${Math.round(fra(96, (dentro - 6) * 2, 190))}px`);
      s.setProperty('--titolo', `${Math.round(fra(17, 27 * u * (fitto ? 0.85 : 1), 27))}px`);
      centro.style.setProperty('--sotto-mazzo', `${f(this.vedi(0, 52 * u)[1] + 26 * u)}px`);
      centro.style.setProperty('--mezzo', `${f(this.cy + 20 * u)}px`);
    }
    this.alCambio?.();
  }

  disegnaPiatto(A, B, u) {
    const pt = (X, Y, Z) => { const [x, y] = this.vedi(X, Y, Z); return `${f(x)} ${f(y)}`; };
    const contorno = (a, b, z) => `M${giro(160, a, b).map(([x, y]) => pt(x, y, z)).join('L')}Z`;
    const Z = -26 * u;
    const bordo = giro(160, A, B);
    let fianco = '';
    let righe = '';
    let raggi = '';
    let petali = '';
    bordo.forEach(([x, y], i) => {
      const [v, w] = bordo[(i + 1) % 160];
      if (y > -40) fianco += `M${pt(x, y, 0)}L${pt(v, w, 0)}L${pt(v, w, Z)}L${pt(x, y, Z)}Z`;
    });
    for (const [x, y] of giro(Math.round((A + B) * 0.95), A, B)) if (y > -40) righe += `M${pt(x, y, Z * 0.27)}L${pt(x, y, Z)}`;
    for (let i = 0; i < 88; i++) {
      const t = (i / 88) * 2 * Math.PI;
      const p = (d, r) => pt(...punto((A - 30) * r, (B - 30) * r, t + d));
      raggi += `M${p(0, 0.16)}L${p(-0.011, 0.99)}L${p(0.011, 0.99)}Z`;
    }
    const M = 2 * Math.round(((A + B) / 444) * 50);
    const G = giro(M, A - 15, B - 15);
    G.forEach(([x, y], i) => {
      const [x0, y0] = G[(i + M - 1) % M];
      const [x1, y1] = G[(i + 1) % M];
      const d = Math.hypot(x1 - x0, y1 - y0);
      const [tx, ty] = [(x1 - x0) / d, (y1 - y0) / d];
      const q = (a, b) => pt(x + tx * a - ty * b, y + ty * a + tx * b);
      petali += i % 2 ? `M${q(-2.2, 0)}L${q(0, -2.2)}L${q(2.2, 0)}L${q(0, 2.2)}Z` : `M${q(0, -10)}Q${q(5.5, 0)} ${q(0, 10)}Q${q(-5.5, 0)} ${q(0, -10)}Z`;
    });
    const disegni = {
      terra: contorno(A + 6, B + 10, -58 * u), fianco, righe, raggi, petali,
      orlo: contorno(A, B), anello: contorno(A - 3, B - 3), panno: contorno(A - 29, B - 29),
      ombra: this.mazzo.length ? `M${pt(-28 * u, -42 * u)}L${pt(46 * u, -34 * u)}L${pt(46 * u, 70 * u)}L${pt(-24 * u, 70 * u)}Z` : '',
    };
    for (const [classe, d] of Object.entries(disegni)) this.piatto.querySelector(`.${classe}`).setAttribute('d', d);
  }

  posaSole() {
    const p = this.posti.get(this.turno);
    this.sole.el.classList.toggle('acceso', Boolean(p));
    if (!p) return;
    this.sole.el.style.left = `${f(p.x)}px`;
    this.sole.el.style.top = `${f(p.y)}px`;
  }

  /** Dove va la carta di chi siede in (X, Y): davanti a lui, verso il centro. */
  davanti(X, Y) {
    const k = P / (P - Y * SIN);
    const ch = this.carta * 1.65;
    const { fitto, tondo } = this;
    // Di lato basta scostarsi; sopra e sotto si passa oltre la targa o il gettone.
    const lato = fra(0, (Math.abs(X) / (this.A - 25) - 0.5) / 0.28, 1);
    const giu = (fitto ? tondo / 2 + 15 : 58) / (COS * k) + ch / 2;
    const su = (tondo / 2 + 5) / (COS * k) + ch / 2;
    const dy = Y > this.B * 0.3 ? 26 : Y < -this.B * 0.3 ? 14 : 0;
    const X1 = X - Math.sign(X) * this.fianco;
    const Y1 = Y + (fitto ? 4 : dy * (this.carta / 52));
    const X2 = X * 0.9;
    const Y2 = Y > 0 ? Y - su : Y + giu;
    return [X1 * lato + X2 * (1 - lato), Y1 * lato + Y2 * (1 - lato), lato];
  }

  posaCarta(id) {
    const c = this.carte.get(id);
    const p = this.posti.get(id);
    if (!c || !p || !this.carta) return;
    const [X, Y, lato] = this.davanti(p.X, p.Y);
    [c.X, c.Y] = [X, Y];
    // mai perfettamente dritta
    c.r = [3, 5, -4, -3, 4, -5][this.ids.indexOf(id) % 6];
    c.el.style.transform = this.posa(c);
    const [x, y] = this.vedi(X, Y + (this.carta * 1.65) / 2);
    c.cartiglio.style.left = `${f(x - Math.sign(X) * lato * (this.fitto ? 3 : 9))}px`; // via dalla targa
    c.cartiglio.style.top = `${f(y)}px`;
  }

  posa({ X, Y, Z = 1, r = 0, s = 1, alza = 0 }) {
    return `translate3d(${f(X)}px, ${f(Y)}px, ${Z}px) rotateX(${alza}deg) rotate(${r}deg) scale(${s.toFixed(3)})`;
  }

  quota(id, q) { if (id === this.turno) this.sole.segna(q); }

  /* ----------------------------------------------------- animazioni */

  dove(id) {
    if (id === 'mazzo') return { X: 0, Y: 0, Z: 20, r: 0 };
    const mia = id === this.io && this.miaCarta();
    if (mia) {
      const r = mia.getBoundingClientRect();
      const t = this.radice.getBoundingClientRect();
      const [X, Y, k] = this.daSchermo(r.left - t.left + r.width / 2, r.top - t.top + r.height / 2);
      return { X, Y, r: 0, alza: -38, s: r.width / (this.carta * k) };
    }
    const c = this.carte.get(id) ?? this.posti.get(id);
    return c ? { X: c.X, Y: c.Y, r: c.r ?? 0 } : { X: 0, Y: 0 };
  }

  async vola(da, a, { durata = 680, ritardo = 0 } = {}) {
    if (CALMO.matches || !this.carta) return;
    const p = this.dove(da);
    const q = this.dove(a);
    const v = el('div', { className: 'carta volante' }, dorso());
    this.aria.append(v);
    const mezzo = { X: (p.X + q.X) / 2, Y: (p.Y + q.Y) / 2, Z: 70, r: (q.r ?? 0) - 90, s: ((p.s ?? 1) + (q.s ?? 1)) / 2, alza: ((p.alza ?? 0) + (q.alza ?? 0)) / 2 };
    await finita(v.animate([{ transform: this.posa(p) }, { transform: this.posa(mezzo) }, { transform: this.posa(q) }],
      { duration: durata, delay: ritardo, fill: 'backwards', easing: 'cubic-bezier(.4,.1,.35,1)' }), durata + ritardo);
    v.remove();
  }

  /** L'elemento che mostra la carta di `id`, sul tavolo o nella plancia. */
  nodo(id) { return (id === this.io ? this.miaCarta() : this.carte.get(id)?.el) ?? null; }

  async scambia(a, b) {
    const carte = [a, b].map((id) => this.nodo(id)).filter(Boolean);
    const voli = [this.vola(a, b), this.vola(b, a)];
    carte.forEach((c) => { c.style.visibility = 'hidden'; });
    await Promise.all(voli);
    carte.forEach((c) => { c.style.visibility = ''; });
  }

  async distribuisci(ids) {
    if (CALMO.matches) return;
    const passo = Math.min(100, 700 / ids.length);
    await Promise.all(ids.map(async (id, k) => {
      const nodo = this.nodo(id);
      if (!nodo) return;
      const cartiglio = this.carte.get(id)?.cartiglio;
      const scoperta = nodo.classList.contains('girata');
      nodo.classList.remove('girata');
      nodo.style.visibility = 'hidden';
      if (cartiglio) cartiglio.style.visibility = 'hidden';
      await this.vola('mazzo', id, { durata: 520, ritardo: k * passo });
      nodo.style.visibility = '';
      if (cartiglio) cartiglio.style.visibility = '';
      if (scoperta) { nodo.getBoundingClientRect(); nodo.classList.add('girata'); }
    }));
  }

  /** Il cartaro mette mano al mazzo: lo divide in due, oppure conta le carte una a una. */
  async preparaMazzo({ modo, numero }) {
    if (CALMO.matches || !this.mazzo.length || !this.carta) return;
    const w = this.mazzo[0].offsetWidth;
    const base = (c) => c.style.transform;
    if (modo === 'smezza') {
      const durata = 1050;
      await Promise.all(this.mazzo.map((c, i) => {
        const v = i >= 5 ? -1 : 1; // la metà di sopra va a sinistra
        const via = `translate3d(${v * w * 0.62}px, ${v * 8}px, ${i * 2 + (v < 0 ? 16 : 0)}px) rotate(${v * 7}deg)`;
        return finita(c.animate([{ transform: base(c) }, { transform: via, offset: 0.4 }, { transform: via, offset: 0.7 }, { transform: base(c) }],
          { duration: durata, easing: 'ease-in-out' }), durata);
      }));
      return;
    }
    // Tante carte si contano più in fretta: in tutto mai più di un secondo.
    const conto = el('b', { className: 'conto' }, '1');
    this.conto = conto;
    [conto.style.left, conto.style.top] = [`${f(this.cx + w * 0.5)}px`, `${f(this.vedi(0, -w * 0.8)[1])}px`];
    this.radice.append(conto);
    const cima = this.mazzo.at(-1);
    const passo = Math.min(160, 850 / numero);
    for (let k = 1; k <= numero && conto.isConnected; k++) {
      conto.textContent = String(k);
      cima.animate([{ transform: base(cima) }, { transform: `translate3d(${w * 0.4}px, -6px, 34px) rotate(8deg)` }], { duration: passo });
      await pausa(passo);
    }
    await pausa(200);
    conto.remove();
  }

  /** Una vita che passa di mano: un cuore attraversa il tavolo. */
  async cuore(da, a) {
    const [p, q] = [this.posti.get(da), this.posti.get(a)];
    if (CALMO.matches || !p || !q) return;
    const h = el('span', { className: 'cuore-volante' }, icona('cuore'));
    this.radice.append(h);
    const pos = (x, y, s) => ({ transform: `translate(${f(x - 20)}px, ${f(y - 20)}px) scale(${s})` });
    await finita(h.animate([pos(p.x, p.y, 0.5), { ...pos((p.x + q.x) / 2, (p.y + q.y) / 2 - 40, 1.7), offset: 0.5 }, pos(q.x, q.y, 0.7)], { duration: 1100, easing: 'ease-in-out' }), 1100);
    h.remove();
  }

  perde(ids) {
    for (const id of ids) {
      const p = this.posti.get(id)?.el;
      p?.classList.add('perde');
      setTimeout(() => p?.classList.remove('perde'), 1100);
    }
  }

  /** «Cucù!», «Salta cavallo!» e «Un Re!»: uno striscione attraversa il tavolo. */
  async grida(testo, carta, durata) {
    const g = this.radice.querySelector('.grido');
    const img = el('img', { src: immagine(carta), alt: '' });
    const parola = el('strong', { className: testo.length > 6 ? 'insegna-testo lungo' : 'insegna-testo' }, el('span', {}, testo));
    const banda = el('div', { className: 'banda' }, img, parola);
    g.replaceChildren(banda);
    if (!CALMO.matches) {
      const salta = testo.startsWith('Salta');
      banda.animate([{ clipPath: 'inset(50% 0)' }, { clipPath: 'inset(-60px 0)' }], { duration: 200, easing: 'ease-out' });
      img.animate(salta
        ? [{ transform: 'translate(-260px,40px) rotate(-18deg)' }, { transform: 'translate(-50px,-60px) rotate(6deg)', offset: 0.55 }, { transform: 'none' }]
        : [{ transform: 'translateY(90px) scale(.7)' }, { transform: 'translateY(-16px) scale(1.04)', offset: 0.7 }, { transform: 'none' }],
      { duration: salta ? 620 : 420, easing: 'ease-out' });
      parola.animate([{ transform: 'scale(1.8) rotate(-7deg)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 320, delay: 160, fill: 'backwards', easing: 'ease-out' });
    }
    await pausa(durata);
    if (g.firstChild === banda) g.replaceChildren(); // nel frattempo può esserci un altro grido
  }

  /** Toglie subito gridi e carte in volo. */
  zittisci() {
    this.radice.querySelector('.grido')?.replaceChildren();
    this.aria.replaceChildren();
    this.conto?.remove();
    for (const h of this.radice.querySelectorAll('.cuore-volante')) h.remove();
    for (const c of this.carte.values()) { c.el.style.visibility = ''; c.cartiglio.style.visibility = ''; }
  }

  fumetto(id, testo, morto) {
    const p = this.posti.get(id);
    if (!p) return;
    p.fumetto?.remove();
    const nuvola = el('p', { className: `fumetto${morto ? ' morto' : ''}` }, testo.length > 70 ? `${testo.slice(0, 68)}…` : testo);
    p.fumetto = nuvola;
    this.radice.append(nuvola);
    const W = this.radice.clientWidth;
    nuvola.style.left = `${Math.max(8, Math.min(W - nuvola.offsetWidth - 8, p.x - nuvola.offsetWidth / 2))}px`;
    nuvola.style.top = `${p.y > this.cy ? p.y - this.tondo / 2 - nuvola.offsetHeight - 8 : p.y + this.tondo / 2 + 24}px`;
    setTimeout(() => nuvola.remove(), 4200);
  }

  faccina(da, a, emoji) {
    const p = this.posti.get(da);
    if (!p) return;
    const q = a && this.posti.get(a);
    const e = el('span', { className: 'faccina' }, emoji);
    this.radice.append(e);
    const pos = (x, y, s) => `translate(${x - 17}px, ${y - 17}px) scale(${s})`;
    const tappe = q
      ? [{ transform: pos(p.x, p.y, 0.5) }, { transform: pos((p.x + q.x) / 2, (p.y + q.y) / 2 - 50, 1.5) }, { transform: pos(q.x, q.y, 1.2), offset: 0.7 }, { transform: pos(q.x, q.y, 1.9), opacity: 0 }]
      : [{ transform: pos(p.x, p.y, 0.4) }, { transform: pos(p.x, p.y - 34, 1.4), offset: 0.3 }, { transform: pos(p.x, p.y - 56, 1.2), opacity: 0 }];
    const durata = q ? 1500 : 1800;
    finita(e.animate(tappe, { duration: durata, easing: 'ease-out' }), durata).then(() => e.remove());
  }
}
