// Сквозная проверка в настоящем браузере: страница открывается, WebGL2-сцена рисуется, герой реагирует на тап.
import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';

const PORT = 4173;
const srv = spawn('npx', ['vite', 'preview', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'], { cwd: 'apps/web', stdio: 'ignore', detached: true });
const stop = () => { try { process.kill(-srv.pid); } catch { srv.kill(); } };
const fail = (m) => { console.error('E2E FAIL:', m); stop(); process.exit(1); };
try {
  for (let i = 0; i < 40; i++) { try { if ((await fetch(`http://127.0.0.1:${PORT}/`)).ok) break; } catch {} await new Promise((r) => setTimeout(r, 250)); }
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 844, height: 390 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(`http://127.0.0.1:${PORT}/`);
  await page.getByText('Играть (5 на 5 с ботами)').click();
  await page.waitForSelector('canvas[data-ready="1"]', { timeout: 30000 });
  const s0 = await page.evaluate(() => window.__legends.stats());
  if (!s0.webgl2) fail('нет WebGL2: ' + JSON.stringify(s0));
  // клавиатура: W 1 секунду — герой уходит от базы
  await page.keyboard.down('w'); await page.waitForTimeout(1000); await page.keyboard.up('w');
  const s1 = await page.evaluate(() => window.__legends.stats());
  console.log('before', JSON.stringify({ ...s0, minions: s0.minions.length })); console.log('after W', JSON.stringify({ ...s1, minions: s1.minions.length }));
  if (Math.hypot(s1.hero.x - s0.hero.x, s1.hero.y - s0.hero.y) < 1) fail('герой не сдвинулся от клавиши W');
  if (s1.hero.x >= s0.hero.x - 0.5 && s1.hero.y <= s0.hero.y + 0.5) fail('W должен вести вверх по экрану (x уменьшается, y растёт)');
  if (s1.minions.length < 18) fail('миньоны не появились: ' + s1.minions.length);
  // бой: прокачка и применение умения, HUD виден
  await page.waitForSelector('[data-testid=skill-0]');
  const learned = await page.evaluate(() => window.__legends.command({ type: 'learn', seq: 1, slot: 0 }));
  if (!learned) fail('learn не сработал');
  await page.keyboard.press('1'); await page.waitForTimeout(300);
  const sc = await page.evaluate(() => window.__legends.stats());
  console.log('me', JSON.stringify({ lvl: sc.me.level, hp: Math.round(sc.me.hp), cd0: sc.me.abilities[0].cd, rank0: sc.me.abilities[0].rank, units: sc.units.length }));
  if (sc.me.abilities[0].rank !== 1) fail('ранг умения не вырос');
  if (!(sc.me.abilities[0].cd > 0)) fail('умение не ушло на перезарядку после нажатия 1');
  if (sc.units.length < 10 + 18 + 2 + 8) fail('в матче не хватает юнитов: ' + sc.units.length);
  // тап по земле
  await page.mouse.click(520, 250); await page.waitForTimeout(1200);
  const s3 = await page.evaluate(() => window.__legends.stats());
  if (Math.hypot(s3.hero.x - s1.hero.x, s3.hero.y - s1.hero.y) < 0.5) fail('герой не пошёл на тап');
  // миникарта: есть и нарисована (не пустая)
  const mm = await page.evaluate(() => { const c = document.querySelector('[data-testid=minimap]'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; const set = new Set(); for (let i = 0; i < d.length; i += 4) set.add(d[i] + ',' + d[i + 1] + ',' + d[i + 2]); return set.size; });
  if (mm < 4) fail('миникарта пустая: ' + mm);
  // картинка 3D не пустая: число различных цветов на скриншоте
  const shot = await page.screenshot({ path: 'e2e-3d.png' });
  const colorsN = await page.evaluate(async (b64) => { const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode(); const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const x = c.getContext('2d'); x.drawImage(img, 0, 0); const d = x.getImageData(0, 0, c.width, c.height).data; const set = new Set(); for (let i = 0; i < d.length; i += 40) set.add((d[i] >> 4) + ',' + (d[i + 1] >> 4) + ',' + (d[i + 2] >> 4)); return set.size; }, shot.toString('base64'));
  console.log('цветов на кадре:', colorsN, 'миникарта:', mm);
  if (colorsN < 15) fail('кадр почти пустой: ' + colorsN);
  await page.evaluate(() => window.__legends.setQuality('low'));
  await page.waitForTimeout(300);
  const s2 = await page.evaluate(() => window.__legends.stats());
  if (s2.shadows) fail('тени не выключились на low');
  if (errors.length) fail('ошибки в консоли: ' + errors.join(' | '));
  await browser.close(); stop(); console.log('E2E OK');
} catch (e) { fail(String(e)); }
