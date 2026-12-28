// Il tavolo: posti in cerchio, carte e animazioni. Non conosce la rete.
import { el, icona, immagine, nomeCarta } from '/testi.js';

const TINTE = ['#c23a2a', '#22704a', '#8a4b1f', '#6b3f8f', '#0f6f86', '#a3352f', '#4d6420', '#9a3b6b', '#2f5fb3', '#7a5a10'];
const CALMO = matchMedia('(prefers-reduced-motion: reduce)');
export const pausa = (ms) => new Promise((ok) => { setTimeout(ok, ms); });

/** Fine dell'animazione, ma senza fidarsi: a schermo spento il browser può non finirla mai. */
const finita = (animazione, durata) => Promise.race([animazione.finished.catch(() => {}), pausa(durata + 120)]);

const ESPONENTE = 2.5; // 2 = ellisse; un po' di più riempie meglio lo schermo in verticale
function punto(a, b, t) {
  const c = Math.cos(t);
  const s = Math.sin(t);
  return [a * Math.sign(c) * Math.abs(c) ** (2 / ESPONENTE), b * Math.sign(s) * Math.abs(s) ** (2 / ESPONENTE)];
}

/** `n` punti equidistanti lungo il bordo, dal basso verso destra (senso di gioco). */
function giro(n, a, b) {
  const K = 720;
  const punti = Array.from({ length: K + 1 }, (_, i) => punto(a, b, Math.PI / 2 - (i / K) * 2 * Math.PI));
  const lunghezza = [0];
  for (let i = 1; i <= K; i++) lunghezza.push(lunghezza[i - 1] + Math.hypot(punti[i][0] - punti[i - 1][0], punti[i][1] - punti[i - 1][1]));
  return Array.from({ length: n }, (_, k) => punti[lunghezza.findIndex((l) => l >= (k / n) * lunghezza[K] - 1e-6)]);
}

export class Tavolo {
  constructor(radice, { alTocco }) {
    this.radice = radice;
    this.alTocco = alTocco;
    this.posti = new Map(); // id → { el, x, y }
    this.carte = new Map(); // id → { el, x, y }
    this.ordine = '';
    this.piatto = this.disegnaPiatto();
    radice.prepend(this.piatto);
    new ResizeObserver(() => this.disponi()).observe(radice);
  }

  disegnaPiatto() {
    const t = document.createElement('template');
    const id = `r-${this.radice.id}`;
    t.innerHTML = `<svg class="piatto" aria-hidden="true"><defs><pattern id="${id}" width="20" height="20" patternUnits="userSpaceOnUse"><image href="/icone/riggiola.svg" width="20" height="20"/></pattern></defs>
      <path class="fondo"/><path class="bordo" stroke-width="24"/><path class="riggiole" stroke="url(#${id})" stroke-width="19"/><path class="filo"/></svg>`;
    return t.content.firstChild;
  }

  /**
   * @param {Array} giocatori in ordine di posto: { id, nome, tinta, vite, morto, assente, mazziere, turno, scelto, carta: null | {coperta, faccia, bassa} }
   */
  mostra(giocatori, io) {
    const i = Math.max(0, giocatori.findIndex((p) => p.id === io));
    const giroMio = [...giocatori.slice(i), ...giocatori.slice(0, i)];
    const chiave = giroMio.map((p) => p.id).join();
    const n = giroMio.length;

    for (const mappa of [this.posti, this.carte]) {
      for (const [id, v] of mappa) if (!giroMio.some((p) => p.id === id)) { v.el.remove(); mappa.delete(id); }
    }
    giroMio.forEach((p, k) => {
      if (!this.posti.has(p.id)) {
        const b = el('button', { className: 'posto', type: 'button', onclick: () => this.alTocco?.(p.id) });
        this.radice.append(b);
        this.posti.set(p.id, { el: b, x: 0, y: 0 });
      }
      this.riempi(this.posti.get(p.id).el, p, n);
      this.mostraCarta(p.id, p.carta);
    });
    if (chiave !== this.ordine) {
      this.ordine = chiave;
      this.ids = giroMio.map((p) => p.id);
      this.disponi();
    }
  }

  riempi(b, p, n) {
    const firma = JSON.stringify([p.nome, p.vite, p.morto, p.mazziere, n > 10, p.tinta]);
    if (b.dataset.firma !== firma) {
      b.dataset.firma = firma;
      const cuori = p.vite === null ? [] : p.vite > 0 && p.vite <= 4 && n <= 10
        ? Array.from({ length: p.vite }, () => icona('cuore'))
        : p.vite > 0 ? [icona('cuore'), String(p.vite)] : [];
      const tondo = el('span', { className: 'tondo' }, p.morto ? icona('fantasma') : [...p.nome][0].toUpperCase());
      tondo.style.setProperty('--tinta', TINTE[p.tinta % TINTE.length]);
      b.replaceChildren(
        p.mazziere ? el('span', { className: 'mazziere', title: 'Mazziere' }, 'M') : '',
        tondo,
        el('span', { className: 'nome' }, p.nome),
        el('span', { className: 'vite' }, ...cuori),
      );
      const stato = p.morto ? 'morto' : p.vite === null ? '' : `${p.vite} ${p.vite === 1 ? 'vita' : 'vite'}`;
      b.setAttribute('aria-label', [p.nome, stato, p.mazziere && 'mazziere'].filter(Boolean).join(', '));
    }
    b.classList.toggle('turno', Boolean(p.turno));
    b.classList.toggle('morto', Boolean(p.morto));
    b.classList.toggle('assente', Boolean(p.assente));
    b.classList.toggle('scelto', Boolean(p.scelto));
  }

  mostraCarta(id, carta) {
    let c = this.carte.get(id);
    if (!carta) { c?.el.remove(); this.carte.delete(id); return; }
    if (!c) {
      const fronte = el('img', { className: 'fronte', alt: '', draggable: false });
      const e = el('div', { className: 'cartina' }, el('div', { className: 'gira' }, el('img', { src: '/carte/dorso.webp', alt: '', draggable: false }), fronte));
      this.radice.append(e);
      c = { el: e, fronte, x: 0, y: 0 };
      this.carte.set(id, c);
      if (this.ids) this.posaCarta(id);
    }
    if (carta.faccia) { c.fronte.src = immagine(carta.faccia); c.fronte.alt = nomeCarta(carta.faccia); }
    else { c.fronte.removeAttribute('src'); c.fronte.alt = ''; } // nessuna traccia della mano prima
    c.el.classList.toggle('girata', Boolean(carta.faccia));
    c.el.classList.toggle('bassa', Boolean(carta.bassa));
  }

  disponi() {
    const { clientWidth: W, clientHeight: H } = this.radice;
    if (!W || !H || !this.ids?.length) return;
    const n = this.ids.length;
    const giroStretto = Math.min(1, ((W + H) * 1.62) / (n * 70)); // quanto spazio tocca a ciascuno
    // Tavolo affollato: cuori accanto al tondo invece che sotto, nomi corti, carte più piccole.
    const fitto = giroStretto < 0.95;
    this.radice.classList.toggle('fitto', fitto);
    const spazio = ((W + H) * 1.62) / n;
    const tondo = Math.round(fitto ? Math.max(26, Math.min(40, spazio * 0.62)) : 46);
    this.passo = { tondo, carta: Math.round(fitto ? Math.max(20, Math.min(36, spazio * 0.5)) : n <= 6 ? 46 : 38) };
    const s = this.radice.style;
    s.setProperty('--tondo', `${tondo}px`);
    s.setProperty('--largo', `${Math.round(fitto ? Math.max(44, Math.min(74, spazio * 1.04)) : 78)}px`);
    s.setProperty('--testo', `${fitto ? 11 : 13}px`);
    s.setProperty('--carta', `${this.passo.carta}px`);

    // Spazio sopra per il tondo, sotto per nome e cuori.
    const a = W / 2 - (fitto ? Math.max(26, spazio * 0.54) : 40);
    const sopra = tondo / 2 + 12;
    const sotto = fitto ? 30 : 48;
    const b = (H - sopra - sotto) / 2;
    this.cx = W / 2;
    this.cy = sopra + b;
    this.a = a;
    this.b = b;
    giro(n, a, b).forEach(([x, y], k) => {
      const p = this.posti.get(this.ids[k]);
      Object.assign(p, { x: this.cx + x, y: this.cy + y });
      p.el.style.left = `${p.x}px`;
      p.el.style.top = `${p.y}px`;
      this.posaCarta(this.ids[k]);
    });
    const contorno = (r) => `M${Array.from({ length: 121 }, (_, i) => punto(a + r, b + r, (i / 120) * 2 * Math.PI)).map(([x, y]) => `${(this.cx + x).toFixed(1)} ${(this.cy + y).toFixed(1)}`).join('L')}Z`;
    this.piatto.querySelector('.fondo').setAttribute('d', contorno(0));
    this.piatto.querySelector('.bordo').setAttribute('d', contorno(0));
    this.piatto.querySelector('.riggiole').setAttribute('d', contorno(0));
    this.piatto.querySelector('.filo').setAttribute('d', contorno(-18));
    const centro = this.radice.querySelector('.centro');
    if (centro) centro.style.top = `${this.cy}px`;
  }

  /** La carta sta davanti al giocatore, verso il centro. */
  posaCarta(id) {
    const c = this.carte.get(id);
    const p = this.posti.get(id);
    if (!c || !p || !this.passo) return;
    const dx = this.cx - p.x;
    const dy = this.cy - p.y;
    const d = Math.hypot(dx, dy) || 1;
    // Di lato basta scostarsi di mezzo posto, sopra e sotto serve più spazio (nome e cuori).
    const versoGiu = dy > 0;
    const via = this.passo.tondo / 2 + this.passo.carta * (0.62 + 0.3 * Math.abs(dy / d)) + (versoGiu ? (this.radice.classList.contains('fitto') ? 14 : 26) * Math.abs(dy / d) : 2) + 4;
    c.x = p.x + (dx / d) * via;
    c.y = p.y + (dy / d) * via;
    c.el.style.left = `${c.x}px`;
    c.el.style.top = `${c.y}px`;
  }

  quota(id, q) {
    this.posti.get(id)?.el.querySelector('.tondo')?.style.setProperty('--quota', q);
  }

  /* ----------------------------------------------------- animazioni */

  dove(id) {
    const m = this.radice.querySelector('.mazzo');
    if (id === 'mazzo' && m) {
      const r = m.getBoundingClientRect();
      const t = this.radice.getBoundingClientRect();
      return { x: r.left - t.left + r.width / 2, y: r.top - t.top + r.height / 2 };
    }
    return this.carte.get(id) ?? this.posti.get(id) ?? { x: this.cx, y: this.cy };
  }

  async vola(da, a, { durata = 620, curva = 26 } = {}) {
    if (CALMO.matches || !this.passo) return;
    const p = this.dove(da);
    const q = this.dove(a);
    const w = this.passo.carta;
    const v = el('div', { className: 'volante' }, el('img', { src: '/carte/dorso.webp', alt: '' }));
    v.style.width = `${w}px`;
    this.radice.append(v);
    const d = Math.hypot(q.x - p.x, q.y - p.y) || 1;
    const mx = (p.x + q.x) / 2 - ((q.y - p.y) / d) * curva;
    const my = (p.y + q.y) / 2 + ((q.x - p.x) / d) * curva;
    const pos = (x, y, r, s) => `translate(${x - w / 2}px, ${y - w * 0.825}px) rotate(${r}deg) scale(${s})`;
    await finita(v.animate(
      [{ transform: pos(p.x, p.y, 0, 1) }, { transform: pos(mx, my, 8, 1.18) }, { transform: pos(q.x, q.y, 0, 1) }],
      { duration: durata, easing: 'cubic-bezier(.45,.05,.4,1)' },
    ), durata);
    v.remove();
  }

  /** Il cartaro mette mano al mazzo: lo divide in due, oppure conta le carte una a una. */
  async preparaMazzo({ modo, numero }) {
    const m = this.radice.querySelector('.mazzo');
    if (CALMO.matches || !m || m.hidden) return;
    const { x, y } = this.dove('mazzo');
    const w = m.offsetWidth;
    const sopra = el('div', { className: 'volante' }, el('img', { src: '/carte/dorso.webp', alt: '' }));
    sopra.style.width = `${w}px`;
    sopra.style.left = `${x - w / 2}px`;
    sopra.style.top = `${y - m.offsetHeight / 2}px`;
    this.radice.append(sopra);
    if (modo === 'smezza') {
      const durata = 1000;
      const verso = (k) => [{ transform: 'none' }, { transform: `translate(${k * w * 0.72}px, ${k * 6}px) rotate(${k * 7}deg)`, offset: 0.4 },
        { transform: `translate(${k * w * 0.72}px, ${k * 6}px) rotate(${k * 7}deg)`, offset: 0.7 }, { transform: 'none' }];
      m.animate(verso(1), { duration: durata, easing: 'ease-in-out' });
      await finita(sopra.animate(verso(-1), { duration: durata, easing: 'ease-in-out' }), durata);
    } else {
      // Tante carte si contano più in fretta: in tutto mai più di un secondo.
      const conto = el('b', { className: 'conto' }, '1');
      sopra.append(conto);
      const passo = Math.min(160, 850 / numero);
      for (let k = 1; k <= numero && sopra.isConnected; k++) {
        conto.textContent = String(k);
        sopra.firstChild.animate([{ transform: 'none' }, { transform: `translate(${w * 0.35}px, -5px) rotate(6deg)` }], { duration: passo });
        await pausa(passo);
      }
      await pausa(200);
    }
    sopra.remove();
  }

  async scambia(a, b) {
    const carte = [a, b].map((id) => this.carte.get(id)?.el).filter(Boolean);
    carte.forEach((c) => { c.style.visibility = 'hidden'; });
    await Promise.all([this.vola(a, b), this.vola(b, a)]);
    carte.forEach((c) => { c.style.visibility = ''; });
  }

  async distribuisci(ids) {
    const carte = ids.map((id) => this.carte.get(id)?.el).filter(Boolean);
    carte.forEach((c) => { c.style.visibility = 'hidden'; });
    const passo = Math.min(90, 700 / ids.length);
    await Promise.all(ids.map(async (id, k) => {
      await pausa(k * passo);
      await this.vola('mazzo', id, { durata: 380, curva: 12 });
      const c = this.carte.get(id)?.el;
      if (c) c.style.visibility = '';
    }));
  }

  perde(ids) {
    for (const id of ids) {
      const p = this.posti.get(id)?.el;
      p?.classList.add('perde');
      setTimeout(() => p?.classList.remove('perde'), 1100);
    }
  }

  /** «Cucù!» e «Salta cavallo!» a tutto tavolo. */
  async grida(testo, carta, durata) {
    const g = this.radice.querySelector('.grido');
    const img = el('img', { src: immagine(carta), alt: '' });
    const strong = el('strong', { className: testo.length > 6 ? 'lungo' : '' }, testo);
    g.replaceChildren(img, strong);
    if (!CALMO.matches) {
      const salta = testo.startsWith('Salta');
      img.animate(salta
        ? [{ transform: 'translate(-260px,40px) rotate(-18deg)' }, { transform: 'translate(-60px,-70px) rotate(6deg)', offset: 0.55 }, { transform: 'none' }]
        : [{ transform: 'scale(.2) rotate(-25deg)', opacity: 0 }, { transform: 'scale(1.15) rotate(5deg)', opacity: 1, offset: 0.7 }, { transform: 'none' }],
      { duration: salta ? 620 : 380, easing: 'ease-out' });
      strong.animate([{ transform: 'rotate(-5deg) scale(0)' }, { transform: 'rotate(-5deg) scale(1.25)', offset: 0.7 }, { transform: 'rotate(-5deg) scale(1)' }],
        { duration: 360, delay: 160, fill: 'backwards', easing: 'ease-out' });
    }
    await pausa(durata);
    if (g.firstChild === img) g.replaceChildren(); // nel frattempo può esserci un altro grido
  }

  /** Toglie subito gridi e carte in volo. */
  zittisci() {
    this.radice.querySelector('.grido')?.replaceChildren();
    for (const v of this.radice.querySelectorAll('.volante')) v.remove();
  }

  fumetto(id, testo, morto) {
    const p = this.posti.get(id);
    if (!p) return;
    p.fumetto?.remove();
    const f = el('p', { className: `fumetto${morto ? ' morto' : ''}` }, testo.length > 70 ? `${testo.slice(0, 68)}…` : testo);
    p.fumetto = f;
    this.radice.append(f);
    const W = this.radice.clientWidth;
    f.style.left = `${Math.max(8, Math.min(W - f.offsetWidth - 8, p.x - f.offsetWidth / 2))}px`;
    f.style.top = `${p.y > this.cy ? p.y - this.passo.tondo / 2 - f.offsetHeight - 8 : p.y + 46}px`;
    setTimeout(() => f.remove(), 4200);
  }

  faccina(da, a, emoji) {
    const p = this.posti.get(da);
    if (!p) return;
    const q = a && this.posti.get(a);
    const f = el('span', { className: 'faccina' }, emoji);
    this.radice.append(f);
    const pos = (x, y, s) => `translate(${x - 17}px, ${y - 17}px) scale(${s})`;
    const tappe = q
      ? [{ transform: pos(p.x, p.y, 0.5) }, { transform: pos((p.x + q.x) / 2, (p.y + q.y) / 2 - 50, 1.5) }, { transform: pos(q.x, q.y, 1.2), offset: 0.7 }, { transform: pos(q.x, q.y, 1.9), opacity: 0 }]
      : [{ transform: pos(p.x, p.y, 0.4) }, { transform: pos(p.x, p.y - 34, 1.4), offset: 0.3 }, { transform: pos(p.x, p.y - 56, 1.2), opacity: 0 }];
    const durata = q ? 1500 : 1800;
    finita(f.animate(tappe, { duration: durata, easing: 'ease-out' }), durata).then(() => f.remove());
  }
}
