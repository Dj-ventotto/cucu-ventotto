// Dalle scansioni originali (Wikimedia Commons, pubblico dominio) alle immagini del gioco.
//   node scripts/prepara-carte.mjs <cartella con denari-1.jpg … bastoni-10.jpg, dorso.jpg>
import sharp from 'sharp';
import { mkdirSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const origine = process.argv[2];
const uscita = fileURLToPath(new URL('../public/carte/', import.meta.url));
mkdirSync(uscita, { recursive: true });
const [L, H] = [360, 594];
const angoli = Buffer.from(`<svg width="${L}" height="${H}"><rect width="${L}" height="${H}" rx="26" fill="#fff"/></svg>`);

// Le scansioni portano il marchio del fabbricante: si copre, il disegno tradizionale resta.
const ritocco = (dentro) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 660 1090" preserveAspectRatio="none" WH>${dentro}</svg>`;
const RITOCCHI = {
  'denari-1': ritocco(`<path d="M250 600H424V632H250zM312 934H355V966H312z" fill="#fff"/>
    <path d="M122 851A212 212 0 0 0 515 901" fill="none" stroke="#f7cb12" stroke-width="35" stroke-linecap="round"/>`),
  'denari-4': ritocco('<path d="M236 408H436V616H236z" fill="#fff"/>'),
  'coppe-4': ritocco('<path d="M236 408H440V616H236z" fill="#fff"/>'),
};
// Avorio al posto del bianco da scanner, colori un po' meno accesi.
const avorio = { input: { create: { width: L, height: H, channels: 3, background: '#fdf6e3' } }, blend: 'multiply' };

for (const f of readdirSync(origine).filter((x) => x.endsWith('.jpg'))) {
  const { width: w, height: h } = await sharp(join(origine, f)).metadata();
  const m = Math.round(w * 0.012); // via l'orlo della scansione
  const r = RITOCCHI[f.replace('.jpg', '')]?.replace('WH', `width="${w}" height="${h}"`);
  const pulita = await sharp(join(origine, f)).composite(r ? [{ input: Buffer.from(r) }] : []).png().toBuffer();
  await sharp(pulita)
    .extract({ left: m, top: m, width: w - 2 * m, height: h - 2 * m })
    .resize(L, H, { fit: 'fill' })
    .modulate({ saturation: 0.86 })
    .composite([avorio, { input: angoli, blend: 'dest-in' }])
    .webp({ quality: 80 })
    .toFile(join(uscita, f.replace('.jpg', '.webp')));
}
