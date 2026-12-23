# Кинокадр

Статическая браузерная игра на HTML, CSS и JavaScript без зависимостей.

- `index.html` — структура экранов.
- `styles.css` — оформление.
- `game.js` — управление раундами, таймером и интерфейсом.
- `rules.js` — чистые функции правил, расчёта очков и проверки ответов.
- `movies.js` — каталог фильмов с кадрами и вариантами названий.
- `images/` — изображения.
- `tests/rules.test.js` — тесты правил (npm test).

## Правила
Каждый раунд длится 15 секунд. До 1,5 секунды включительно начисляется 5000 очков, затем награда линейно уменьшается до 1 очка при 14,85 секунды. С 14,85 до 15 секунд начисляется 1 очко. Ошибка или истечение времени отнимает 20 HP. Игра завершается при 0 HP или после 10 раундов. Для каждой партии случайно выбираются 10 разных фильмов и по одному кадру из каждого. Исход раунда сопровождается коротким звуковым сигналом.

Для локального запуска обслуживайте корень проекта любым HTTP-сервером, например python -m http.server 8000.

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

