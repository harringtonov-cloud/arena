# Arena Legends — правила для разработки
- Монорепозиторий npm workspaces: apps/* и packages/*. Не складывать игру в один файл.
- Сервер авторитетен: клиент шлёт только команды (`packages/shared/src/commands.ts`), результат считает сервер.
- Все данные из сети проходят `parseClientCommand` и лимитер (`RateLimiter`).
- Характеристики и способности героев — только в `packages/game-data`.
- Версии библиотек закреплены на основе `npm view` (см. docs/ARCHITECTURE.md). Node >= 22.12.
- Проверка: `npm run check` (typecheck + vitest + build). CI: .github/workflows/ci.yml.
- Не заявлять готовность без зелёного CI. Заглушки без логики не добавлять.
- Секретные ключи не попадают во фронтенд. Только оригинальный контент.
- Развёртывание: `render.yaml`, `.env.example`, docs/DEPLOYMENT.md. Переменные окружения — только в настройках хостинга.
