# Discord-бот «Арена»

Команды:
- `/arena-setup` (только админ): создаёт категорию «⚔️ АРЕНА», каналы (правила, новости, поиск-игры, общий-чат, результаты), 3 голосовых (Лобби, Команда 1, Команда 2 — по 3 места), роль «Арена-игрок» и сообщение с кнопкой роли и ссылкой на игру. Можно запускать повторно: дубли не создаются.
- `/arena-lfg [текст]`: зовёт всех с ролью на матч.

## Запуск (бесплатно, с телефона)

1. discord.com/developers/applications → New Application → вкладка **Bot** → Reset Token, скопируй токен.
2. Вкладка **OAuth2 → URL Generator**: scopes `bot` и `applications.commands`; права: Manage Channels, Manage Roles, Send Messages, Embed Links, View Channels. Открой ссылку и добавь бота на сервер.
3. Положи папку `discord-bot` в репозиторий (например, как подпапку `arena/discord-bot`).
4. Render → New → **Web Service** → репозиторий, Root Directory: `discord-bot`, Build: `npm install`, Start: `npm start`, тариф Free.
5. Environment: `DISCORD_TOKEN` = токен, `GAME_URL` = ссылка на игру на Render.
6. В Discord подними роль бота выше роли «Арена-игрок» (Настройки сервера → Роли), затем напиши `/arena-setup`.

Бесплатный Render засыпает без запросов. Чтобы бот не спал, добавь адрес сервиса в UptimeRobot (бесплатный пинг каждые 5 минут).
