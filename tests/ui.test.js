'use strict';
/* Экраны друзей, жалоб и чата комнаты в настоящем браузере. Нужен playwright (в CI ставится отдельно). */
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert');
const { chromium } = require('playwright');
const PORT = 4400 + Math.floor(Math.random() * 400), BASE = 'http://127.0.0.1:' + PORT;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'arena-ui-'));
for (const f of ['server.js', 'accounts.js', 'social.js']) fs.copyFileSync(path.join(__dirname, '..', f), path.join(tmp, f));
fs.cpSync(path.join(__dirname, '..', 'public'), path.join(tmp, 'public'), { recursive: true });
fs.symlinkSync(path.join(__dirname, '..', 'node_modules'), path.join(tmp, 'node_modules'));
const srv = spawn('node', ['server.js'], { cwd: tmp, env: { ...process.env, PORT: String(PORT) }, stdio: 'inherit' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const errors = [];

async function player(browser, name) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 780 } }), page = await ctx.newPage();
  page.on('pageerror', e => errors.push(name + ': ' + e.message));
  await page.addInitScript(() => { try { localStorage.setItem('mini-android:installed', JSON.stringify(['arena'])); localStorage.setItem('mini-android:device', JSON.stringify('one')); } catch (e) {} });
  await page.goto(BASE);
  await page.locator('#lock').dispatchEvent('pointerup'); // экран блокировки телефона
  try { await page.locator('button.ico', { hasText: 'Арена' }).first().dispatchEvent('click', {}, { timeout: 8000 }); } catch (e) { console.log('ОТЛАДКА ошибки страницы:', errors.join(' | '), '| иконок:', await page.locator('button.ico').count(), '| lock gone:', await page.locator('#lock.gone').count(), '| текст:', (await page.locator('body').innerText()).slice(0, 300).replace(/\n/g, ' / ')); throw e; }
  await page.locator('input[placeholder^="Имя"]').fill(name);
  await page.locator('input[type=password]').fill('secret-' + name);
  await page.getByRole('button', { name: 'Создать аккаунт' }).click();
  await page.getByText('Онлайн 3 на 3').first().waitFor({ timeout: 15000 });
  return page;
}
(async () => {
  for (let i = 0; i < 100; i++) { try { if ((await fetch(BASE + '/health')).ok) break; } catch (e) {} await sleep(100); }
  const browser = await chromium.launch();
  const a = await player(browser, 'Анна'), b = await player(browser, 'Борис'); globalThis.PG = { a, b };

  // друзья: Анна добавляет Бориса, Борис принимает
  await a.getByRole('button', { name: /Друзья и жалобы/ }).click();
  await a.getByPlaceholder('Имя игрока').fill('Борис'); await a.getByRole('button', { name: 'Добавить' }).click();
  await a.getByText('Ждут ответа').waitFor({ timeout: 8000 });
  await b.getByRole('button', { name: /Друзья и жалобы/ }).click();
  await b.getByText('Хотят дружить').waitFor({ timeout: 8000 });
  await b.getByRole('button', { name: 'Принять' }).click();
  await b.getByText('Друзья (1)').waitFor({ timeout: 8000 });
  // жалоба
  await b.getByRole('button', { name: 'Пожаловаться' }).click();
  await b.getByText('Жалоба на Анна').waitFor();
  await b.getByRole('button', { name: 'Отправить' }).click();
  await b.getByText('Жалоба отправлена').waitFor({ timeout: 8000 });
  await b.getByRole('button', { name: 'Назад' }).first().click();

  await a.getByRole('button', { name: 'Назад' }).first().click();
  // комната и чат
  await a.getByRole('button', { name: /Создать комнату/ }).click();
  await a.getByRole('button', { name: 'Создать комнату' }).click();
  await a.getByText(/^Комната /).waitFor({ timeout: 20000 });
  const code = (await a.getByText(/^Комната /).first().innerText()).replace('Комната ', '').trim();
  // Борис видит комнату друга в списке и заходит по коду
  await b.getByRole('button', { name: /Друзья и жалобы/ }).click();
  await b.getByText('комната ' + code).waitFor({ timeout: 8000 });
  await b.getByRole('button', { name: 'Назад' }).first().click();
  await b.getByRole('button', { name: /Создать комнату/ }).click();
  await b.getByPlaceholder('КОД').fill(code); await b.getByRole('button', { name: 'Войти по коду' }).click();
  await b.getByText('Чат комнаты').waitFor({ timeout: 15000 });
  await a.getByPlaceholder('Сообщение в комнату').fill('привет, Борис!'); await a.getByRole('button', { name: 'Отправить' }).click();
  await b.getByText('привет, Борис!').waitFor({ timeout: 8000 });
  await a.getByText('привет, Борис!').waitFor({ timeout: 8000 });
  assert.deepEqual(errors, [], 'ошибки на странице: ' + errors.join('; '));
  await browser.close();
  console.log('экраны друзей, жалоб и чата работают в браузере');
})().then(() => { srv.kill(); process.exit(0); }).catch(async e => { for (const k of ['a','b']) { try { console.error('ЭКРАН', k, (await globalThis.PG[k].locator('#screen, body').first().innerText()).slice(0, 400).replace(/\n/g, ' / ')); } catch (x) {} } console.error('ОШИБКА:', e.message); srv.kill(); process.exit(1); });
