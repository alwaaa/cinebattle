# Кинокадр

Статическая браузерная игра на HTML, CSS и JavaScript без зависимостей.

- `index.html` — структура экранов.
- `styles.css` — оформление.
- `game.js` — управление раундами, таймером и интерфейсом.
- `rules.js` — чистые функции правил, расчёта очков и проверки ответов.
- `movies.js` — каталог 20 фильмов с кадрами и вариантами названий.
- `images/` — изображения.
- `tests/rules.test.js` — тесты правил (npm test).

## Правила
Каждый раунд длится 10 секунд. До 1 секунды включительно начисляется 5000 очков, затем награда линейно уменьшается до 1 очка при 9,9 секундах. С 9,9 до 10 секунд начисляется 1 очко. Ошибка или истечение времени отнимает 20 HP. Игра завершается при 0 HP или после 10 раундов. Для каждой партии случайно выбираются 10 разных фильмов и по одному кадру из каждого. Исход раунда сопровождается коротким звуковым сигналом.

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

Кадры добавленных фильмов взяты из Wikimedia Commons. Сведения о происхождении и условиях использования указаны на страницах файлов.

- Путешествие на Луну. [Селенит](https://commons.wikimedia.org/wiki/File:Trip_to_the_Moon_Selenite_on_Shell.jpg), [памятник](https://commons.wikimedia.org/wiki/File:Trip_to_the_Moon_Statue_Color.jpg).
- Кабинет доктора Калигари. [Кадр](https://commons.wikimedia.org/wiki/File:CABINETOFDRCALIGARI-05.jpg).
- Носферату. Симфония ужаса. [Гроб](https://commons.wikimedia.org/wiki/File:Nosferatu.jpg), [арка](https://commons.wikimedia.org/wiki/File:Nosferatu_(1922)_-_Count_Orlok_Standing_In_A_Wooden_Doorway_(Greyscale).png).
- Шерлок-младший. [Кинозал](https://commons.wikimedia.org/wiki/File:Silent_film_theater_in_Sherlock_Jr.,_1924,_with_Buster_Keaton.png).
- Золотая лихорадка. [Кадр 1](https://commons.wikimedia.org/wiki/File:The_gold_rush_00.jpg), [кадр 2](https://commons.wikimedia.org/wiki/File:The_gold_rush_01.jpg), [кадр 3](https://commons.wikimedia.org/wiki/File:The_gold_rush_02.jpg).
- Броненосец «Потёмкин». [Сапоги](https://commons.wikimedia.org/wiki/File:Odessastepsboots.jpg), [лестница](https://commons.wikimedia.org/wiki/File:Potemkinmarch.jpg).
- Метрополис. [Статуя Хель](https://commons.wikimedia.org/wiki/File:Metropolis_(1927)_-_Hel.jpg).
- Человек с киноаппаратом. [Киноаппарат](https://commons.wikimedia.org/wiki/File:Man_with_a_Movie_Camera_by_Dziga_Vertov.jpg).
- Карнавал душ. [Мост](https://commons.wikimedia.org/wiki/File:COS_01.JPG), [клавиши](https://commons.wikimedia.org/wiki/File:COS_07.JPG), [павильон](https://commons.wikimedia.org/wiki/File:COS_10.JPG).
- Ночь живых мертвецов. [Кадр 1](https://commons.wikimedia.org/wiki/File:Night_of_the_Living_Dead-1.jpg), [кадр 2](https://commons.wikimedia.org/wiki/File:Nightofthelivingdead_screenshot.jpg).
