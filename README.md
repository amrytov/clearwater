# clearwater-wallpaper

Живые обои для Windows из демо [Clearwater](https://github.com/Aureliengmz/clearwater)
(Aurélien Gimazane / Lumaris, MIT) — тот же WebGL2-рендер в одном HTML-файле,
пересобранный под бесконечный показ на рабочем столе, плюс вторая сцена.

![Clearwater - Cyprus](docs/cyprus.jpg)

## Две сцены

| Сцена | Вид | Файл |
| --- | --- | --- |
| **Clearwater** | оригинальный ракурс сверху: изумрудная толща, галька на дне сквозь воду | `wallpaper/clearwater.html` |
| **Clearwater - Cyprus** | тихий день на Кипре: низкое солнце в кадре, дальний мыс, прозрачная отмель, галечный пляж и слабый прибой | `wallpaper/cyprus.html` |

Обе — один самодостаточный HTML (текстуры вклеены base64), открываются прямо из файла.

## Установка на любую Windows-машину

Скачать [Clearwater-Wallpaper.zip](https://github.com/amrytov/clearwater/releases/latest/download/Clearwater-Wallpaper.zip),
распаковать и запустить `install.cmd`.

Скрипт найдёт Lively Wallpaper (или поставит его, ~210 МБ), положит обе сцены в
библиотеку, включит ту, что нужна, и настроит автозапуск. Нужен Windows 10/11 x64,
WebGL2-видеокарта и WebView2 Runtime (в Windows 11 уже есть).

```
install.cmd                  # сцена Cyprus
install.cmd -Scene classic   # оригинальный вид
```

## Как это сделано

`src` сборки — два скрипта, которые патчат апстрим текстовыми заменами (так проще
обновляться за апстримом):

```
make_wallpaper.mjs   repo/index.html    -> wallpaper/clearwater.html
make_cyprus.mjs      clearwater.html    -> wallpaper/cyprus.html
```

Что меняет `make_wallpaper.mjs` (режим обоев):

- нет ввода мышью: окно-обои всё равно не получает события как обычное окно;
- вода живёт сама — каждые 1–3,5 с случайная капля, круги не замирают;
- убрана подсказка, добавлен `?fps` (по умолчанию 60), `?q`, `?nocredit`, `?interactive`.

Что меняет `make_cyprus.mjs` (сцена):

- солнце 12° и 17° по азимуту — диск и дорожка в кадре;
- камера: наклон −0,21 рад, высота 1,05 м;
- рельеф дна поднимается к зрителю, линия уреза ~2,2 м впереди;
- сухая галька: ветка шейдера по знаку высоты дна, нормал-мапа, мокрaя полоса,
  тонкая плёнка воды, медленная пена;
- урез воды рвётся между камнями: к высоте пляжа добавлено ±3,5 см шума по текстуре,
  поэтому вода отступает вокруг отдельных камушков, а не по гладкой кривой;
- низкое солнце почти не светит в воду — освещённость дна и рассеяние подняты
  множителями, иначе подводная часть уходит в тёмно-синий.

## Текстуры

`tex/pebbles.jpg` и `tex/pebbles_nor.jpg` — Poly Haven, ассет
[`ganges_river_pebbles`](https://polyhaven.com/a/ganges_river_pebbles), CC0.
Альбедо 2048², нормал-мапа 1024². Заменить: положить свою карту с тем же именем
и пересобрать — скрипт вклеит её в HTML.

## Сборка с нуля

```powershell
git clone --depth 1 https://github.com/Aureliengmz/clearwater.git repo
node make_wallpaper.mjs          # -> wallpaper/clearwater.html
node make_cyprus.mjs             # -> wallpaper/cyprus.html
powershell -ExecutionPolicy Bypass -File make_dist.ps1   # -> dist/*.zip
```

## Параметры URL

| Параметр | Действие |
| --- | --- |
| `?fps=30` | лимит кадров (по умолчанию 60, `0` — без лимита) |
| `?q=0.7` | фиксированный масштаб рендера 0.42–1.0 |
| `?nocredit` | спрятать плашку с автором |
| `?interactive` | вернуть мышь (drag + клик по воде) |
| `?t=5` | замершее время (скриншоты) |
| `?debug` | fps, разрешение, качество |

## Лицензии

Код — MIT, Aurélien Gimazane (Lumaris), см. [LICENSE](LICENSE).
Текстуры — CC0 (Poly Haven), см. [THIRD-PARTY.txt](packaging/THIRD-PARTY.txt).
