# 2026-03-31 — hosted runtime and callback final fix

## Цель

Довести до рабочего состояния полный цикл hosted-интеграции для Home Assistant Node-RED:

- one-click регистрация без ручного ввода backend полей;
- доставка команд `Yandex -> Node-RED` без длинного timeout;
- отправка локальных изменений `Node-RED -> Yandex` через `callback/state`.

## Исходные симптомы

- hosted регистрация устройства завершалась `401 Unauthorized`;
- `Node-RED -> Yandex` не отражалось мгновенно;
- `Yandex -> Node-RED` доходило с заметной задержкой;
- callback/state для hosted устройства мог возвращать `HTTP 400`.

## Найденные причины

### 1. Публичный runtime path шёл не в тот backend

Путь `/api/runtime/*` обрабатывался публичным `yandex-home`, а не `golc-oauth`, из-за чего bearer token валидировался неверно и hosted registration падала с `401`.

### 2. Hosted state update терял JSON body

В `backend/oauth/server.js` runtime proxy пересылал JSON body без гарантированного `Content-Type: application/json`, поэтому на backend state patch мог парситься как пустой объект.

### 3. Callback/state использовал несовместимый `user_id`

На сервере `st112` рабочая reportable-конфигурация была привязана к `YANDEX_REPORTABLE_USER_ID=test-user`.
После попытки переключения callback на `ownerId=431023216` Яндекс возвращал `HTTP 400`.

### 4. HA action latency упиралась в poll fallback

После перехода на `pending-actions` поведение стало зависеть от интервала polling в `device-profile-golc`.

## Что исправлено

### Сервер `yandex-home`

Файл: `app.js`

- добавлен runtime bridge `/api/runtime/* -> golc-oauth`;
- bridge проксирует `Authorization`, `X-Owner-Id`, `X-Runtime-Url`, `X-Runtime-Token`, `X-Request-Id`;
- JSON body передаётся с `Content-Type: application/json`.

### Сервер `golc-oauth`

Файл: `backend/oauth/server.js`

- исправлена proxy-передача state update в `/api/runtime/devices/:id/state`;
- JSON body теперь гарантированно пересылается как `application/json`;
- подтверждено прохождение hosted state patch до `yandex-home`.

### Backend device service

Файл: `services/deviceService.js`

- добавлено owner-aware логирование runtime state update;
- добавлено логирование времени callback/state delivery;
- callback/state снова использует `YANDEX_REPORTABLE_USER_ID` как основной `user_id`, а `ownerId` — только как fallback;
- сохранена корректная owner-aware обработка `pending-actions`.

### HA Node-RED package

Файл: `nodered/node-red-contrib-golc-alice/nodes/device-profile-golc.js`

- polling `pending-actions` снижен с `1500ms` до `500ms` по умолчанию;
- добавлена env-настройка poll interval;
- собран пакет `2.2.7`.

## Проверки и подтверждение

### Hosted registration

Подтверждено появление устройства в Яндексе после one-click auth и refresh device list.

### `Yandex -> Node-RED`

По логам `yandex-home` action больше не висит на длинном timeout path и попадает в `pending-actions-poll-active`.

### `Node-RED -> Yandex`

Подтверждены строки вида:

```text
Runtime state update accepted for комната_ыыыыыы: {"state":{"on":true}}
Yandex callback/state delivered for комната_ыыыыыы: {"ownerId":"test-user","changedKeys":["on"],"statusCode":202}
```

Это подтверждает:

- state patch от Node-RED дошёл до backend;
- callback/state ушёл в Яндекс успешно;
- `HTTP 400` устранён.

## Итоговое рабочее состояние

- one-click hosted registration работает;
- `Yandex -> Node-RED` работает стабильно;
- `Node-RED -> Yandex` работает мгновенно через callback/state;
- проблемные `401` и `HTTP 400` устранены;
- подготовлен ускоренный HA пакет `2.2.7`.

## Артефакты

- HA package: `reliiz/tgz/node-red-contrib-golc-alice-2.2.7.tgz`
- Основные рабочие файлы:
  - `app.js`
  - `backend/oauth/server.js`
  - `services/deviceService.js`
  - `nodered/node-red-contrib-golc-alice/nodes/device-profile-golc.js`

## Следующий этап

Следующая логичная задача — убрать зависимость от фиксированного `YANDEX_REPORTABLE_USER_ID=test-user` и реализовать полноценное per-user callback mapping для multi-user hosted режима.