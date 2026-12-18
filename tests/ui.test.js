'use strict';
/* Экраны друзей, жалоб и чата комнаты в настоящем браузере. Нужен playwright (в CI ставится отдельно). */
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert');
const { chromium } = require('playwright');
const PORT = 4400 + Math.floor(Math.random() * 400), BASE = 'http://127.0.0.1:' + PORT;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'arena-ui-'));
for (const f of ['server.js', 'accounts.js', 'social.js']) fs.copyFileSync(path.join(__dirname, '..', f), path.join(tmp, f));
fs.cpSync(path.join(__dirname, '..', 'public'), path.join(tmp, 'public'), { recursive: true });
fs.symlinkSync(path.join(__dirname, '..', 'node_modules'), path.join(tmp, 'node_modules'));
const srv = spawn('node', ['server.js'], { cwd: tmp, env: { ...process.env, FOUNDERS_LIMIT: '0', PORT: String(PORT), DRAFT_MS: '1000' }, stdio: 'inherit' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const errors = [];

async function player(browser, name) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 780 } }), page = await ctx.newPage();
  page.on('pageerror', e => errors.push(name + ': ' + e.message));
  await page.addInitScript(() => { try { localStorage.setItem('mini-android:installed', JSON.stringify(['arena'])); localStorage.setItem('mini-android:device', JSON.stringify('one')); } catch (e) {} });
  await page.goto(BASE);
  await page.locator('input[placeholder^="Имя"]').fill(name);
  await page.locator('input[type=password]').fill('secret-' + name);
  await page.getByRole('button', { name: 'Создать аккаунт' }).click();
  await page.getByText('ИГРАТЬ').first().waitFor({ timeout: 15000 });
  return page;
}
(async () => {
  for (let i = 0; i < 100; i++) { try { if ((await fetch(BASE + '/health')).ok) break; } catch (e) {} await sleep(100); }
  const browser = await chromium.launch();
  const a = await player(browser, 'Анна'), b = await player(browser, 'Борис'); globalThis.PG = { a, b };

  // смена пароля кнопкой на главном экране
  await b.getByRole('button', { name: /Пароль/ }).first().click();
  await b.getByPlaceholder('Старый пароль').fill('secret-Борис'); await b.getByPlaceholder(/Новый пароль/).fill('novyj-parol-1');
  await b.getByRole('button', { name: 'Сменить пароль' }).click(); await b.getByText('Пароль изменён').waitFor({ timeout: 8000 });
  await b.getByRole('button', { name: 'Назад' }).click(); await b.getByText('ИГРАТЬ').first().waitFor({ timeout: 8000 });

  // колесо удачи в ивентах: одна попытка в день
  await b.getByRole('button', { name: /Ивенты/ }).first().click();
  await b.getByText('Колесо удачи').waitFor({ timeout: 8000 }); await b.getByText(/Герой дня:/).waitFor({ timeout: 3000 }); await b.getByText(/Босс недели: /).waitFor({ timeout: 5000 });
  await b.getByRole('button', { name: /Крутить/ }).click();
  await b.getByText(/🎉 (\+\d+ 💎|Новый герой)/).waitFor({ timeout: 8000 });
  await b.getByRole('button', { name: /Крутить/ }).click(); // повторно не сработает
  assert.equal(await b.getByText(/🎉 (\+\d+ 💎|Новый герой)/).count(), 1);
  await b.evaluate(() => { const x = [...document.querySelectorAll('button')].find(e => e.textContent === '✕'); x && x.click(); });

  // друзья: Анна добавляет Бориса, Борис принимает
  await a.getByRole('button', { name: /Друзья/ }).click();
  await a.getByPlaceholder('Имя игрока').fill('Борис'); await a.getByRole('button', { name: 'Добавить' }).click();
  await a.getByText('Ждут ответа').waitFor({ timeout: 8000 });
  await b.getByRole('button', { name: /Друзья/ }).click();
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
  await a.getByRole('button', { name: 'ИГРАТЬ' }).click(); await a.getByRole('button', { name: /Онлайн/ }).click();
  await a.getByRole('button', { name: 'Создать комнату' }).click();
  await a.getByText(/^Комната /).waitFor({ timeout: 20000 });
  const code = (await a.getByText(/^Комната /).first().innerText()).replace('Комната ', '').split(' ')[0].trim();
  // Борис видит комнату друга в списке и заходит по коду
  await b.getByRole('button', { name: /Друзья/ }).click();
  await b.getByText('комната ' + code).waitFor({ timeout: 8000 });
  await b.getByRole('button', { name: 'Назад' }).first().click();
  await b.getByRole('button', { name: 'ИГРАТЬ' }).click(); await b.getByRole('button', { name: /Онлайн/ }).click();
  await b.getByPlaceholder('КОД').fill(code); await b.getByRole('button', { name: 'Войти по коду' }).click();
  await b.getByText('Чат комнаты').waitFor({ timeout: 15000 });
  await a.getByPlaceholder('Сообщение в комнату').fill('привет, Борис!'); await a.getByRole('button', { name: 'Отправить' }).click();
  await b.getByText('привет, Борис!').waitFor({ timeout: 8000 });
  await a.getByText('привет, Борис!').waitFor({ timeout: 8000 });
  // бой: игра повёрнута на 90°, поэтому чат — панель внутри игры у левого края (системная клавиатура вертикальная и закрывает правый), без prompt()
  a.on('dialog', d => { if (d.type() === 'prompt') errors.push('prompt в бою: ' + d.message()); d.accept(); });
  await a.getByRole('button', { name: 'Начать бой' }).click();
  await a.getByRole('button', { name: 'Чат' }).waitFor({ timeout: 20000 });
  await a.getByRole('button', { name: 'Чат' }).click();
  const inp = a.getByPlaceholder('Своё сообщение'); await inp.waitFor({ timeout: 5000 });
  await a.waitForFunction(() => document.activeElement && document.activeElement.placeholder === 'Своё сообщение', null, { timeout: 3000 }).catch(() => { throw new Error('поле ввода не получило фокус (клавиатура не откроется сама)'); });
  const bx = await inp.boundingBox(); assert(bx.y < 780 / 2, 'панель у физического верха экрана (в повёрнутой игре это левый край), у клавиатуры её нет: y=' + bx.y);
  await sleep(1500); // сервер не принимает сообщения чаще раза в 1.2 с
  await inp.fill('держим мид'); await inp.press('Enter');
  await b.getByText('держим мид').waitFor({ timeout: 8000 });
  await sleep(1500); await a.getByRole('button', { name: 'Чат' }).click(); await a.getByRole('button', { name: 'Атакуем!' }).click();
  await b.getByText('Атакуем!').waitFor({ timeout: 8000 });
  // 3D-режим: если WebGL доступен, сцена рисуется в отдельном холсте, иначе бой идёт в 2D; в любом случае без ошибок
  await sleep(1500); const m3 = await a.evaluate(() => { const c = [...document.querySelectorAll('canvas')]; return c.length; });
  assert(m3 >= 1, 'холст боя есть');
  // настройки управления в меню паузы
  await a.getByRole('button', { name: 'Пауза' }).click();
  await a.getByRole('button', { name: /Раскладка: обычная/ }).click(); await a.getByRole('button', { name: /Раскладка: для левши/ }).waitFor({ timeout: 3000 });
  await a.getByRole('button', { name: /Размер кнопок: 100%/ }).click(); await a.getByRole('button', { name: /Размер кнопок: 110%/ }).waitFor({ timeout: 3000 });
  await a.getByRole('button', { name: /Лёгкая графика: выкл/ }).click(); await a.getByRole('button', { name: /Лёгкая графика: вкл/ }).waitFor({ timeout: 3000 });
  await a.getByRole('button', { name: /Вибрация: вкл/ }).waitFor({ timeout: 3000 });
  await a.getByRole('button', { name: /3D-режим: вкл/ }).click(); await a.getByRole('button', { name: /3D-режим: выкл/ }).waitFor({ timeout: 3000 }); await a.getByRole('button', { name: /3D-режим: выкл/ }).click(); await a.getByRole('button', { name: /3D-режим: вкл/ }).waitFor({ timeout: 3000 });
  await a.getByRole('button', { name: 'Продолжить' }).click();
  // лавка: без лимита покупок, предметы покупаются повторно
  await a.evaluate(() => { const o = [...document.querySelectorAll('button')].find(x => x.textContent === 'Лавка'); o && o.click(); });
  await a.getByText(/без лимита/).waitFor({ timeout: 5000 });
  assert.deepEqual(errors, [], 'ошибки на странице: ' + errors.join('; '));
  await browser.close();
  console.log('экраны друзей, жалоб и чата работают в браузере');
})().then(() => { srv.kill(); process.exit(0); }).catch(async e => { for (const k of ['a','b']) { try { console.error('ЭКРАН', k, (await globalThis.PG[k].locator('#screen, body').first().innerText()).slice(0, 400).replace(/\n/g, ' / ')); } catch (x) {} } console.error('ОШИБКА:', e.message); srv.kill(); process.exit(1); });
