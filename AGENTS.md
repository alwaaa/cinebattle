# Кинокадр

Браузерная игра «угадай фильм по кадру». Фронтенд на HTML, CSS и JavaScript (ES-модули). Сервер на Node.js 22+, база PostgreSQL (Neon). Фронтенд публикуется на GitHub Pages, API — на Render.

Начинай с файлов, связанных с текущей задачей. Расширяй поиск по мере необходимости.

- Экраны и оформление — `index.html`, `styles.css`. Ход партии, таймер и обновление интерфейса — `game.js`.
- Правила и очки — `rules.js`. Режимы — `src/classic-mode.js`, `src/endless-mode.js`. Классика заканчивается после 10 раундов или при 0 HP, бесконечный режим — при 0 HP. Предметы и их эффекты — `src/items.js`, `src/inventory.js`, `src/item-ui.js`.
- Каталог и подготовка кадров к партии — `src/movie-catalog.js`, запрос `GET /api/movies`. Импорт из Кинопоиска в PostgreSQL запускается отдельно через `server/catalog-cli.js`. `movies.js` — прежний локальный каталог.
- Проверка ответов и допуск опечаток — `src/answer-validation.js`. Варианты названий по ID Кинопоиска — `server/answer-aliases.js`.
- Привязки фильмов к франшизам — `src/franchises.js`. Снимок каталога и предложения по привязкам — в [отчёте об аудите франшиз](data/franchise-analysis-neon.md).
- Рейтинг — `src/leaderboard.js`. Отправка результатов и повторные попытки — `src/results-api.js`. Маршруты API — `server/index.js`, проверка результатов — `server/results.js`, хранение — `server/postgres-store.js` и `server/store.js`.
- `npm start` запускает сервер на порту 8000 по умолчанию. `npm test` запускает тесты из `tests/`. Настройка окружения, миграции и импорт описаны в `README.md`.
