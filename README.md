# Кинокадр

Статическая браузерная игра на HTML, CSS и JavaScript без зависимостей.

- `dist/index.html` — структура экранов.
- `dist/styles.css` — оформление.
- `dist/game.js` — управление раундами, таймером и интерфейсом.
- `dist/rules.js` — чистые функции правил, расчёта очков и проверки ответов.
- `dist/movies.js` — база 10 фильмов и вариантов названий.
- `dist/images/` — изображения.
- `tests/rules.test.js` — тесты правил (npm test).

## Правила
Каждый раунд длится 10 секунд. До 1 секунды включительно — 5000 очков; затем линейное уменьшение до 1 очка при 9,9 секундах. С 9,9 до 10 секунд — 1 очко. Ошибка или истечение времени: -20 HP. Игра завершается при 0 HP или после 10 раундов. Порядок фильмов случайный.

Для локального запуска обслуживайте каталог dist любым HTTP-сервером, например python -m http.server 8000 --directory dist.

## Источники изображений
Кадры использованы в закрытом тестовом прототипе. Права на изображения принадлежат правообладателям; перед публичным или коммерческим запуском необходимо проверить условия использования и при необходимости заменить изображения на лицензированные.

- Матрица: https://www.listal.com/viewimage/5678899
- Криминальное чтиво: https://kz.kinoafisha.info/articles/nu-a-seychas-ya-poydu-domoy-i-upadu-s-serdechnym-pristupom-repliki-iz-tarantino-kotorye-my-obozhaem_id111666_a15920448/
- Интерстеллар: https://garagemca.org/event/screening-interstellar
- Бойцовский клуб: https://nofilmschool.com/fight-club-the-things-you-own-end-up-owning-you-line
- Форрест Гамп: https://larepublica.pe/cine-series/2020/09/28/forrest-gump-la-historia-detras-de-la-escena-que-tom-hanks-financio-con-su-dinero
- Властелин колец: https://tribune.net.ph/2026/01/09/middleearth-at-25-lord-of-rings-legacy
- Шоу Трумана: https://www.pinterest.com/pin/the-truman-show-1998--613263674281683407/
- Тёмный рыцарь: https://fandomwire.com/despite-his-method-acting-heath-ledgers-ill-timed-joke-on-the-dark-knight-saved-the-cast-from-a-tense-situation-on-set/
- Назад в будущее: https://aubtu.biz/1980s-romance-movies
- Начало: https://www.bluscreens.net/inception.html
