# Архитектура «Кинокадра»

Статический фронтенд на HTML, CSS и JavaScript с ES-модулями публикуется на GitHub Pages. HTTP API работает на Render под Node.js 22+ и использует PostgreSQL в Neon. При локальном запуске Node.js-сервер также раздаёт публичные файлы игры. Настройка окружения, миграции и команды импорта описаны в [README.md](README.md).

## Фронтенд и правила

| Область | Файлы |
| --- | --- |
| Разметка и оформление | [index.html](index.html), [styles.css](styles.css) |
| Партия, таймер и обновление экрана | [game.js](game.js) |
| Расчёт времени, очков, урона и окончания партии | [rules.js](rules.js), [src/classic-mode.js](src/classic-mode.js), [src/endless-mode.js](src/endless-mode.js) |
| Инвентарь, определения и эффекты предметов | [src/inventory.js](src/inventory.js), [src/items.js](src/items.js), [src/item-effects.js](src/item-effects.js), [src/item-ui.js](src/item-ui.js) |
| Загрузка каталога и подготовка кадров | [src/movie-catalog.js](src/movie-catalog.js) |
| Проверка ответа по индексу названий каталога | [src/answer-validation.js](src/answer-validation.js) |
| Рейтинг и отправка результатов | [src/leaderboard.js](src/leaderboard.js), [src/results-api.js](src/results-api.js), [src/local-results.js](src/local-results.js) |

Браузер загружает каталог перед партией. Классика подготавливает 10 разных фильмов перед стартом, бесконечный режим держит до двух готовых кадров в буфере. Если кадр не загружается, клиент пробует другой кадр фильма или переходит к следующему фильму.

## API и хранение

Маршруты определены в [server/index.js](server/index.js).

| Маршрут | Назначение |
| --- | --- |
| `GET /api/movies` | Активные фильмы с кадрами и вариантами названий |
| `GET /api/leaderboard` | Рейтинг по режиму |
| `POST /api/results` | Проверка и сохранение итога партии |

Браузер проверяет ответы и рассчитывает очки. Сервер проверяет итоговые данные, включая допустимые границы для режима. Клиент сохраняет ожидающие отправки результаты локально и повторяет запросы, а идентификатор партии предотвращает дубли. При настроенном PostgreSQL используется [server/postgres-store.js](server/postgres-store.js), без подключения сервер хранит результаты в JSON через [server/store.js](server/store.js).

## Каталог

[server/catalog-cli.js](server/catalog-cli.js) запускает отдельный импорт из Kinopoisk Unofficial API. Фильмы и ссылки на кадры хранятся в таблицах `movies` и `movie_frames`. Во время партии браузер получает данные каталога через сервер игры и загружает изображения по ссылкам из каталога. Дополнительные варианты названий задаются по ID Кинопоиска в [server/answer-aliases.js](server/answer-aliases.js). [movies.js](movies.js) хранит прежний локальный каталог.

Изменения правил и предметов, влияющие на максимальные очки или HP, требуют сверки с ограничениями в [server/results.js](server/results.js) и расчётами `maxRunScore` и `maxRunHealth` в [rules.js](rules.js). Тесты запускаются командой `npm test`.
