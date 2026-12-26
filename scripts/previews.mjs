// Renders one PNG per example into public/examples. Run it after adding or changing an example:
//   npm i --no-save playwright sharp && node scripts/previews.mjs [id …]
import { createRequire } from 'node:module';
import { readdirSync, rmSync } from 'node:fs';
import { createServer } from 'vite';

const need = createRequire(import.meta.url), { chromium } = need('playwright'), sharp = need('sharp');
const W = 400, H = 300, dir = new URL('../public/examples/', import.meta.url).pathname;
const server = await createServer({ server: { port: 5199 }, logLevel: 'error' }); await server.listen();
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ deviceScaleFactor: 2 }); page.on('pageerror', (e) => console.error(e.message));
await page.goto('http://localhost:5199/scripts/previews.html'); await page.waitForFunction(() => window.ids);
const all = await page.evaluate(() => window.ids), only = process.argv.slice(2);
for (const id of only.length ? only : all) {
  const url = await page.evaluate((q) => window.render(q), id);
  const model = await sharp(Buffer.from(url.split(',')[1], 'base64')).trim({ background: '#00000000', threshold: 1 }).png().toBuffer();
  const { size } = await sharp(model).resize(W - 16, H - 16, { fit: 'contain', background: '#00000000' }).extend({ top: 8, bottom: 8, left: 8, right: 8, background: '#00000000' })
    .png({ palette: true, colours: 64, effort: 10, dither: 0.6 }).toFile(`${dir}${id}.png`);
  console.log(id, `${Math.round(size / 1024)} KB`);
}
for (const f of readdirSync(dir)) if (!all.includes(f.replace(/\.png$/, ''))) rmSync(dir + f); // examples that no longer exist
await browser.close(); await server.close();
