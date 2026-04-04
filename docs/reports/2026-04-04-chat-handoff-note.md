# 2026-04-04 — handoff / памятка для продолжения чата

## Главная цель проекта

Довести связку `Yandex Smart Home + backend + Node-RED` до стабильного hosted-состояния,
где одновременно корректно работают:

- discovery устройств;
- управление `Yandex -> Node-RED`;
- быстрые обновления состояния `Node-RED -> Yandex` через `callback/state`;
- owner-aware логика для реального пользователя Яндекса;
- дальнейший переход к полноценному `multi-user hosted`.

---

## Коротко: на чём остановились

На момент остановки работы:

- live-стенд `st112` работает на backend-suite версии `1.1.0`;
- подтверждённая рабочая связка: `backend st112 1.1.0 + node-red-contrib-golc-alice 2.2.7`;
- discovery восстановлен;
- `Node-RED -> Yandex` снова работает быстро;
- локально начата реализация checkpoint-подтверждения для action-нод `Alice -> Node-RED -> устройство`;
- документация по этой точке уже записана;
- но важно: **live-фиксы были сделаны на сервере, а локальный код ещё не полностью синхронизирован с live**.

### Update 2026-04-04 night — live confirmation path добит

- live hotfix на `st113` подтвердил, что `pending-actions poll` должен работать быстрее базовых `1500ms`;
- на live был подтверждён рабочий интервал `500ms` для `device-profile-golc`;
- `DEVICE_UNREACHABLE` сохранялся не из-за backend auth и не из-за `alwaysSuccess`, а из-за логики flow-level confirmation;
- временный `function`-loopback из flow опирался на `msg.source === "backend"`, но реальные backend-originated сообщения приходили с transport source `poll`;
- после переключения loopback-логики на `msg.golcCheckpoint.awaitingConfirmation` action на live стал возвращать `DONE`.

### Update 2026-04-05 early — loopback заменён на честный test harness

- пакет `node-red-contrib-golc-alice@1.1.19` установлен на `st113`;
- подтверждено, что один только пакетный фикс не заменяет сам feedback path: без обратной ветки `action` снова давал `DEVICE_UNREACHABLE`, хотя `query after` уже показывал новое состояние;
- после этого тестовый flow `комната_ноде_тест` был переделан:
  - удалён `golc-confirm-loopback`;
  - добавлен отдельный `function`-узел `golc-virtual-switch-actuator`;
  - `on-off-golc` теперь отправляет backend-команду в виртуальный исполнитель;
  - виртуальный исполнитель отдельным сообщением возвращает device-feedback назад в `on-off-golc`;
- live retest снова дал честный результат:
  - `query before` → `on=false`
  - `action` → `DONE`
  - `query after` → `on=true`
- этот flow теперь нужно считать рекомендуемым test harness для checkpoint-режима, а не старый прямой loopback.

### Update 2026-04-05 day — закрыт reportable callback root cause на `st112`

  - на `st112` live-диагностикой подтверждено, что backend доходил до `callback/state` быстро, но Яндекс отвечал `HTTP 400` не из-за latency, а из-за `user_id`;
  - прямой live repro показал:
    - `user_id=test-user` → `HTTP 400` + `UNKNOWN_USER`;
    - `user_id=431023216` → `HTTP 202` + `status: ok`;
  - в локальном [`services/deviceService.js`](../../services/deviceService.js) уже зафиксирован правильный приоритет:
    - сначала `device.ownerId` / `device.user_id`;
    - `YANDEX_REPORTABLE_USER_ID` оставлен только как fallback;
  - hotfix на `st112` накатили и подтвердили live trace-логом:
    - `Yandex callback/state delivered ... statusCode: 202`;
    - `callbackElapsedMs` / `totalLatencyMs` остались в районе `~300-350ms`;
  - дополнительно на `st112` очищен stale PM2 env:
    - legacy `YANDEX_REPORTABLE_USER_ID=test-user` убран из `/root/.pm2/dump.pm2`;
    - в live process env он приведён к пустому значению, чтобы callback гарантированно шёл по реальному `ownerId`.

---

## Что уже сделано

### 1. Восстановлен discovery

Симптом до исправления:

- `GET /v1.0/user/devices` падал с `TIMEOUT` / `502`.

Что было найдено:

- `golc-oauth` ходил в `SMART_HOME_URL=http://127.0.0.1:3000`;
- `yandex-home` проксировал `/v1.0/user/*` обратно в `golc-oauth`;
- возникала рекурсия `3001 -> 3000 -> 3001 -> ...`.

Результат после live-исправления:

- `GET /v1.0/user/devices` снова отвечает `200`;
- устройства появляются в Яндексе.

### 2. Восстановлен быстрый `Node-RED -> Yandex`

Симптом до исправления:

- `Yandex -> Node-RED` работал;
- `Node-RED -> Yandex` обновлялся медленно;
- в логах было `Yandex callback/state rejected: HTTP 400`.

Корень проблемы:

- в `notifyYandexStateChange(...)` использовался неправильный приоритет `user_id`;
- раньше первым брался `YANDEX_REPORTABLE_USER_ID`;
- после owner-aware discovery это стало ломать `callback/state`.

Результат после live-исправления:

- backend принимает state update от `Node-RED`;
- `callback/state` уходит в Яндекс с `statusCode: 202`;
- состояние обновляется быстро;
- на `st112` отдельно подтверждено, что root cause был именно в legacy `YANDEX_REPORTABLE_USER_ID=test-user`, а не в медленном backend path.

### 3. Поднята backend-версия

Зафиксировано:

- `yandex-home` → `1.1.0`
- `golc-oauth` → `1.1.0`
- `golc-nodered-api` → `1.1.0`

### 4. Обновлена документация

Уже записаны базовые документы и release/baseline notes.

### 5. Начата реализация checkpoint-подтверждения в Node-RED нодах

Что нужно было реализовать:

- когда Алиса отправляет команду, нода должна выдать управляющее значение наружу;
- затем нода должна дождаться подтверждения от реального устройства на входе;
- только совпавшее подтверждение считается успешным завершением команды;
- auto-`OK` через 2 секунды не должен маскировать отсутствие реального подтверждения, если `alwaysSuccess` выключен.

Что уже сделано локально:

- добавлен общий helper `nodered/node-red-contrib-golc-alice/nodes/lib/checkpoint.js`;
- checkpoint-логика уже встроена в ноды:
  - `on-off-golc`
  - `toggle-golc`
  - `range-golc`
  - `mode-golc`
  - `event-golc`
  - `color-golc`
- если `alwaysSuccess=false`, команда от Алисы теперь:
  - armed expected state;
  - отправляется в flow;
  - ждёт совпадающее входное подтверждение;
  - при несовпадении даёт ошибку `ожидание подтверждения`.

Что пока не завершено в этой части:

- backend ещё не ждёт реального подтверждения перед ответом `DONE` в action-response;
- значит сейчас новый checkpoint уже работает на стороне Node-RED нод, но не закрывает полностью backend HTTP semantics для Яндекса.

---

## Что сейчас считается подтверждённо рабочим

### Live baseline

- backend: `st112 1.1.0`
- services:
  - `yandex-home` → `1.1.0`
  - `golc-oauth` → `1.1.0`
  - `golc-nodered-api` → `1.1.0`
- nodes:
  - `node-red-contrib-golc-alice 2.2.7`

### Подтверждённые live-факты

- `GET /v1.0/user/devices` работает;
- устройства появляются в Яндексе;
- `Yandex -> Node-RED` работает;
- `Node-RED -> Yandex` работает быстро через `callback/state`;
- в логах есть `Yandex callback/state delivered ... statusCode: 202`.

---

## Текущее архитектурное состояние

Текущее состояние **не надо** называть финальным `multi-user hosted`.

Правильное обозначение на сегодня:

**`owner-aware hosted transitional mode`**

То есть:

- это уже не старый single-user сценарий;
- owner/user context уже реально участвует в live-path;
- но это ещё не финальная, полностью вычищенная multi-user hosted архитектура.

---

## Очень важный нюанс: live и локальный код сейчас не полностью совпадают

### Live-фиксы были сделаны на сервере

Критичные live-правки были внесены на сервере в файлы:

- `/opt/GOLC-HOME-lab-alise/app.js`
- `/opt/GOLC-HOME-lab-alise/services/deviceService.js`

### Локально нужно перепроверить и синхронизировать

Локальные файлы для сравнения:

- [`app.js`](../../app.js)
- [`services/deviceService.js`](../../services/deviceService.js)

Что уже видно локально:

- в локальном [`services/deviceService.js`](../../services/deviceService.js) приоритет уже исправлен:
  - сначала `device.ownerId`
  - потом `configuredReportableUserId` как fallback;
- локальный [`app.js`](../../app.js) не отражает тот же live proxy-bypass, который применялся на сервере при разборе discovery loop.

### Вывод

**Следующую сессию нельзя начинать как будто всё уже полностью перенесено в git.**

По backend callback-path критичный фикс уже перенесён в git, но live/runtime нюансы по `app.js` и окружению всё ещё нужно держать под контролем.

---

## С чего начинать, когда вернёмся

### Шаг 1. Не трогать всё подряд — сначала сверка live vs local

Первое действие:

- сравнить live-версии файлов с локальными:
  - `/opt/GOLC-HOME-lab-alise/app.js`
  - `/opt/GOLC-HOME-lab-alise/services/deviceService.js`
  - локальные [`app.js`](../../app.js)
  - локальный [`services/deviceService.js`](../../services/deviceService.js)

### Шаг 2. Перенести live-фиксы в локальный репозиторий

Нужно добиться, чтобы локальный код явно содержал:

- обход proxy-loop для внутреннего service-token discovery path;
- правильный приоритет `device.ownerId` перед `YANDEX_REPORTABLE_USER_ID` в `notifyYandexStateChange(...)`.

Статус на сейчас:

- пункт с `notifyYandexStateChange(...)` уже закрыт локально и подтверждён live на `st112`;
- по `app.js` live/local сверка всё ещё остаётся актуальной.

### Шаг 3. Проверить после переноса

После синхронизации кода проверить:

- syntax check для backend-файлов;
- что не сломаны discovery и callback paths;
- что документация всё ещё соответствует реальному коду.

### Шаг 4. Только после этого двигаться дальше

Следующий настоящий технический этап после синхронизации:

- проверить и при необходимости довести backend action-path до short-wait подтверждения, а не мгновенного `DONE`;
- cleanup старых fallback-веток;
- нормализация owner/account mapping;
- полноценная проверка сценария с несколькими пользователями;
- переход от transitional mode к настоящему `multi-user hosted`.

---

## Самая ближайшая практическая цель на следующую сессию

Если открываем проект заново, то **первая цель не новая фича**, а вот эта:

**синхронизировать live hotfixes обратно в локальный репозиторий и только потом продолжать universalization**

Уточнение после live cleanup 2026-04-05:

- для reportable callback-path критичный sync уже сделан;
- stale `YANDEX_REPORTABLE_USER_ID=test-user` убран из live PM2 state на `st112`;
- отдельным опорным документом по этой точке теперь является [`docs/reports/2026-04-05-st112-reportable-userid-cleanup.md`](./2026-04-05-st112-reportable-userid-cleanup.md).

Дополнение после live retest 2026-04-04:

- локально нужно сохранить два вывода как продуктовые правила:
  - transport source (`poll` / `push`) не должен использоваться как business-признак backend-команды;
  - checkpoint/confirmation flow должен ориентироваться на `msg.golcCheckpoint.awaitingConfirmation` и нормализованный `msg.source === "backend"`.

Дополнение после live retest 2026-04-05:

- даже при корректной пакетной логике checkpoint-режим не может вернуть `DONE`, если в flow вообще отсутствует реальный feedback path;
- для тестового стенда нужен не прямой loopback того же сообщения, а отдельная ветка `virtual actuator -> feedback -> action node`.

Это важнее всего, потому что сейчас:

- live уже работает;
- docs уже написаны;
- локальные Node-RED action-ноды уже начали уходить в более правильную confirmation-модель;
- `services/deviceService.js` уже синхронизирован по reportable callback-path;
- но часть live-логики и runtime/env деталей всё ещё может отставать от фактического работающего состояния.

---

## Какие файлы уже важны как опорные точки

### Базовые version / release / baseline файлы

- [`package.json`](../../package.json)
- [`backend/oauth/package.json`](../../backend/oauth/package.json)
- [`backend/nodered-api/package.json`](../../backend/nodered-api/package.json)
- [`CHANGELOG_v0.1.31.md`](../../CHANGELOG_v0.1.31.md)
- [`README.md`](../../README.md)
- [`DEPLOYMENT_GUIDE.md`](../../DEPLOYMENT_GUIDE.md)

### Основные заметки по этой точке

- [`docs/reports/2026-04-03-st112-backend-1.1.0-baseline.md`](./2026-04-03-st112-backend-1.1.0-baseline.md)
- [`docs/reports/2026-04-03-nodered-yandex-state-callback-solution.md`](./2026-04-03-nodered-yandex-state-callback-solution.md)
- [`docs/reports/2026-04-05-st112-reportable-userid-cleanup.md`](./2026-04-05-st112-reportable-userid-cleanup.md)
- [`reliiz/1.1.17.md`](../../../reliiz/1.1.17.md)

### Кодовые файлы, вокруг которых был основной разбор

- [`app.js`](../../app.js)
- [`backend/oauth/server.js`](../../backend/oauth/server.js)
- [`services/deviceService.js`](../../services/deviceService.js)
- [`nodered/node-red-contrib-golc-alice/nodes/lib/checkpoint.js`](../../nodered/node-red-contrib-golc-alice/nodes/lib/checkpoint.js)
- [`nodered/node-red-contrib-golc-alice/nodes/on-off-golc.js`](../../nodered/node-red-contrib-golc-alice/nodes/on-off-golc.js)
- [`nodered/node-red-contrib-golc-alice/nodes/toggle-golc.js`](../../nodered/node-red-contrib-golc-alice/nodes/toggle-golc.js)
- [`nodered/node-red-contrib-golc-alice/nodes/range-golc.js`](../../nodered/node-red-contrib-golc-alice/nodes/range-golc.js)
- [`nodered/node-red-contrib-golc-alice/nodes/mode-golc.js`](../../nodered/node-red-contrib-golc-alice/nodes/mode-golc.js)
- [`nodered/node-red-contrib-golc-alice/nodes/event-golc.js`](../../nodered/node-red-contrib-golc-alice/nodes/event-golc.js)
- [`nodered/node-red-contrib-golc-alice/nodes/color-golc.js`](../../nodered/node-red-contrib-golc-alice/nodes/color-golc.js)
- [`config/universalConfig.js`](../../config/universalConfig.js)
- [`controllers/devicesController.js`](../../controllers/devicesController.js)

---

## Что помнить про live-окружение

### Хост и процессы

- live-хост: `st112`
- PM2 processes:
  - `yandex-home`
  - `golc-oauth`
  - `golc-nodered-api`

### Подтверждённые runtime-факты

- discovery loop был связан с runtime env, а не только с кодом;
- `config/universalConfig.js` читает `process.env`;
- для точного диагноза уже использовалась проверка runtime env через `/proc/<pid>/environ`;
- часть истины была именно в live process env, а не в `.env` файлах.

### Рабочее правило для следующей сессии

Если снова будет непонятно, почему live ведёт себя не как локальный код:

- сначала смотреть фактический env процесса;
- потом только делать выводы по `.env` и локальным файлам.

---

## Что НЕ считать завершённым

Пока ещё **не завершены**:

- полноценный `full multi-user hosted`;
- чистая account model без старых fallback-огрызков;
- окончательная universalization всего hosted-path;
- полная синхронизация live hotfixes обратно в локальный git-код;
- backend-side ожидание реального device confirmation перед action `DONE`;
- отдельная двухпользовательская / много-пользовательская валидация.

---

## Рабочий стиль, который уже хорошо сработал

Для этого проекта уже показал себя правильным такой режим:

- идти по одному шагу;
- давать одну команду за раз для live-сервера;
- не гадать, а сначала доказывать логами и env;
- сначала root-cause, потом patch;
- отдельно фиксировать baseline и release note после каждого важного live-исправления.

---

## Очень короткая памятка в 5 строк

Если потом нужно будет вспомнить совсем быстро:

1. `st112` сейчас рабочий на `backend 1.1.0 + nodes 2.2.7`.
2. Discovery уже починен, `Node-RED -> Yandex` тоже снова быстрый.
3. Локально уже начата confirmation-модель в action-нодах через checkpoint.
4. Текущий статус — `owner-aware hosted transitional mode`.
5. По `deviceService.js` sync уже сделан; самое важное незавершённое место — `app.js` / runtime-env sync и затем backend-side confirmation.
