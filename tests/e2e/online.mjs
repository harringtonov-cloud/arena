// Сквозная проверка сетевой игры: настоящий игровой сервер + два браузера в одном матче.
import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';

const SPORT = 2599, WPORT = 4174;
const game = spawn('npx', ['tsx', 'apps/game-server/src/index.ts'], { env: { ...process.env, PORT: String(SPORT), QUEUE_WAIT_MS: '3000' }, stdio: 'inherit', detached: true });
const web = spawn('npx', ['vite', 'preview', '--host', '127.0.0.1', '--port', String(WPORT), '--strictPort'], { cwd: 'apps/web', stdio: 'inherit', detached: true });
const kill = (c) => { try { process.kill(-c.pid); } catch { c.kill(); } };
const stop = () => { kill(game); kill(web); };
const fail = (m) => { console.error('ONLINE E2E FAIL:', m); stop(); process.exit(1); };
const waitHttp = async (u) => { for (let i = 0; i < 80; i++) { try { if ((await fetch(u)).ok) return; } catch {} await new Promise((r) => setTimeout(r, 250)); } throw new Error('не поднялся ' + u); };
try {
  await waitHttp(`http://127.0.0.1:${SPORT}/health`); await waitHttp(`http://127.0.0.1:${WPORT}/`);
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const errors = [];
  const open = async (nick) => {
    const page = await browser.newPage({ viewport: { width: 844, height: 390 } });
    page.on('pageerror', (e) => errors.push(nick + ': ' + String(e)));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(nick + ': ' + m.text()); });
    await page.addInitScript((n) => localStorage.setItem('nick', n), nick);
    await page.goto(`http://127.0.0.1:${WPORT}/?server=ws://127.0.0.1:${SPORT}`);
    await page.getByText('Онлайн', { exact: true }).click();
    await page.waitForSelector('[data-testid=queue-btn]', { timeout: 30000 }); // лобби подключено
    return page;
  };
  const A = await open('Альфа'); const B = await open('Бета');
  await A.getByTestId('hero-gron').click(); await B.getByTestId('hero-kaira').click();
  await Promise.all([A.getByTestId('queue-btn').click(), B.getByTestId('queue-btn').click()]);
  const qs = await A.getByTestId('queue-status').textContent();
  console.log('очередь:', qs);
  await Promise.all([A, B].map((p) => p.waitForSelector('canvas[data-ready="1"]', { timeout: 60000 })));
  const st = (p) => p.evaluate(() => window.__legends.stats());
  let a = await st(A);
  if (!a.online || a.net !== 'ok') fail('A не в онлайн-режиме: ' + JSON.stringify({ online: a.online, net: a.net }));
  for (let i = 0; i < 40 && a.humans < 2; i++) { await A.waitForTimeout(250); a = await st(A); }
  if (a.humans !== 2) fail('A не видит второго игрока, humans=' + a.humans);
  const b = await st(B);
  if (b.humans !== 2) fail('B не видит второго игрока, humans=' + b.humans);
  if (a.me.heroName !== 'Грон') fail('A играет не выбранным героем: ' + a.me.heroName);
  if ((await st(B)).me.heroName !== 'Кайра') fail('B играет не выбранным героем');
  if (a.units.length < 10 + 18 + 2 + 8) fail('мало юнитов у A: ' + a.units.length);

  // авторитетное движение: A жмёт W, позиция меняется и совпадает с позицией героя A в снимках B
  const p0 = a.hero;
  await A.keyboard.down('w'); await A.waitForTimeout(1500); await A.keyboard.up('w');
  await A.waitForTimeout(500);
  const a1 = await st(A);
  if (Math.hypot(a1.hero.x - p0.x, a1.hero.y - p0.y) < 2) fail('герой A не сдвинулся');
  const b1 = await st(B);
  const aHeroId = (await A.evaluate(() => window.__legends.stats().units.find((u) => u.kind === 'hero' && Math.abs(u.x - window.__legends.stats().hero.x) < 0.01 && Math.abs(u.y - window.__legends.stats().hero.y) < 0.01)?.id));
  const seenByB = b1.units.find((u) => u.id === aHeroId);
  console.log('A hero', JSON.stringify(a1.hero), 'как видит B', JSON.stringify(seenByB));
  if (!seenByB || Math.hypot(seenByB.x - a1.hero.x, seenByB.y - a1.hero.y) > 4) fail('B видит героя A не там, где A: ' + JSON.stringify(seenByB));

  // авторитетное умение: прокачка и каст идут через сервер, результат приходит снимком
  await A.evaluate(() => window.__legends.command({ type: 'learn', seq: 0, slot: 0 }));
  await A.waitForTimeout(800);
  let m = (await st(A)).me;
  if (m.abilities[0].rank !== 1) fail('сервер не принял прокачку: rank=' + m.abilities[0].rank);
  await A.keyboard.press('1'); await A.waitForTimeout(800);
  m = (await st(A)).me;
  console.log('cd0 после каста', m.abilities[0].cd.toFixed(2));
  if (!(m.abilities[0].cd > 0)) fail('умение не ушло на перезарядку по данным сервера');

  await A.screenshot({ path: 'e2e-online.png' });
  if (errors.length) fail('ошибки в консоли: ' + errors.join(' | '));
  await browser.close(); stop(); console.log('ONLINE E2E OK');
} catch (e) { fail(String(e)); }
