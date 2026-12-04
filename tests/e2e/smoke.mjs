// Сквозная проверка в настоящем браузере: страница открывается, WebGL2-сцена рисуется, герой реагирует на тап.
import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';

const PORT = 4173;
const srv = spawn('npx', ['vite', 'preview', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'], { cwd: 'apps/web', stdio: 'ignore' });
const fail = (m) => { console.error('E2E FAIL:', m); srv.kill(); process.exit(1); };
try {
  for (let i = 0; i < 40; i++) { try { if ((await fetch(`http://127.0.0.1:${PORT}/`)).ok) break; } catch {} await new Promise((r) => setTimeout(r, 250)); }
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 844, height: 390 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(`http://127.0.0.1:${PORT}/`);
  await page.getByText('3D-демо').click();
  await page.waitForSelector('canvas[data-ready="1"]', { timeout: 30000 });
  const s0 = await page.evaluate(() => window.__legends.stats());
  if (!s0.webgl2) fail('нет WebGL2: ' + JSON.stringify(s0));
  await page.mouse.click(520, 250); // тап по земле
  await page.waitForTimeout(1500);
  const s1 = await page.evaluate(() => window.__legends.stats());
  console.log('before', JSON.stringify(s0)); console.log('after', JSON.stringify(s1));
  if (Math.hypot(s1.hero.x - s0.hero.x, s1.hero.y - s0.hero.y) < 0.5) fail('герой не сдвинулся');
  await page.screenshot({ path: 'e2e-3d.png' });
  await page.evaluate(() => window.__legends.setQuality('low'));
  await page.waitForTimeout(300);
  const s2 = await page.evaluate(() => window.__legends.stats());
  if (s2.shadows) fail('тени не выключились на low');
  if (errors.length) fail('ошибки в консоли: ' + errors.join(' | '));
  await browser.close(); srv.kill(); console.log('E2E OK');
} catch (e) { fail(String(e)); }
