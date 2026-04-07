# 2026-04-03 — решение: `Node-RED -> Yandex state callback`

## Что исправлялось

Нужно было восстановить быстрый и корректный путь обновления состояния из `Node-RED` в `Yandex Smart Home`.

Симптомы на live:

- устройства уже появлялись в Яндексе;
- команды `Yandex -> Node-RED` доходили нормально;
- изменения `Node-RED -> Yandex` приходили заметно медленно;
- в логах backend появлялось:
  - `Runtime state update accepted for комната_ноде_тест ...`
  - `Yandex callback state failed for комната_ноде_тест: Yandex callback/state rejected: HTTP 400`

## Дополнительный найденный связанный дефект

Во время восстановления discovery был найден отдельный live-дефект:

- `golc-oauth` вызывал `SMART_HOME_URL=http://127.0.0.1:3000`;
- `yandex-home` проксировал `/v1.0/user/*` обратно в `golc-oauth` на `3001`;
- из-за этого возникала петля `3001 -> 3000 -> 3001 -> ...`;
- внешне это проявлялось как `TIMEOUT` на `GET /v1.0/user/devices`.

Для этого был добавлен bypass в `app.js`: внутренний service-token `440807...` на `/v1.0/user/*` больше не уходит в oauth bridge, а обрабатывается локально через `devicesRouter`.

После этого discovery восстановился и `GET /v1.0/user/devices` стал отвечать `200`.

## Корневая причина проблемы `Node-RED -> Yandex`

Проблема оказалась не в polling и не в Node-RED runtime push.

Фактический путь был таким:

1. `Node-RED` отправлял изменение состояния в backend.
2. Backend принимал update:
   - `Runtime state update accepted ...`
3. Затем backend вызывал `notifyYandexStateChange(...)`.
4. В `callback/state` уходил неверный `user_id`.

На live в `services/deviceService.js` приоритет выбора `user_id` был таким:

```js
const userId = normalizeOwnerId(
  configuredReportableUserId
  || (device && (device.ownerId || device.user_id))
  || ''
);
```

То есть сначала использовался фиксированный `YANDEX_REPORTABLE_USER_ID=test-user`, а уже потом реальный `device.ownerId`.

Но после восстановления discovery и нормального user-context устройства уже жили в реальном контексте пользователя:

- `ownerId = 431023216`

Из-за этого `callback/state` с `user_id=test-user` начал отвергаться Яндексом с `HTTP 400`.

## Что изменено

### 1. Исправление discovery loop

Файл: `app.js`

В live `/v1.0/user` bridge добавлен bypass для внутреннего bearer token:

```js
app.use('/v1.0/user', async (req, res, next) => {
  const authHeader = String(req.headers.authorization || '').trim();
  const token = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';
  if (token === '440807266e27ad042a658d094db39caca409f5f717dbbdfc838559a6f06abc50') {
    return next();
  }

  try {
    ...
```

Смысл правки:

- внутренний backend token больше не попадает в proxy-петлю;
- `golc-oauth` может вызывать локальный `yandex-home /v1.0/user/devices` без повторного возврата в себя.

### 2. Исправление `Node-RED -> Yandex callback/state`

Файл: `services/deviceService.js`

Приоритет `user_id` в `notifyYandexStateChange(...)` изменён на правильный:

Было:

```js
const userId = normalizeOwnerId(
  configuredReportableUserId
  || (device && (device.ownerId || device.user_id))
  || ''
);
```

Стало:

```js
const userId = normalizeOwnerId(
  (device && (device.ownerId || device.user_id))
  || configuredReportableUserId
  || ''
);
```

Смысл правки:

- если устройство уже связано с реальным пользователем Яндекса, callback/state уходит именно в его контекст;
- `YANDEX_REPORTABLE_USER_ID` остаётся только как fallback для старого single-user сценария.

## Что было проверено

### Проверка discovery

После live-фикса по `app.js` в логах `yandex-home` подтверждено:

- внутренний `GET /v1.0/user/devices` с service-token отвечает `200`;
- внешний `GET /v1.0/user/devices` для Яндекса тоже отвечает `200`;
- в payload возвращаются устройства:
  - `зал_телевизор`
  - `комната_ноде_тест`

### Проверка `Node-RED -> Yandex`

После исправления `services/deviceService.js` и перезапуска `yandex-home` подтверждено по live-логам:

```text
Runtime state update accepted for комната_ноде_тест: {"ownerId":"431023216","state":{"on":true}}
Yandex callback/state delivered for комната_ноде_тест: {"ownerId":"431023216","changedKeys":["on"],"statusCode":202}
Runtime state update accepted for комната_ноде_тест: {"ownerId":"431023216","state":{"on":false}}
Yandex callback/state delivered for комната_ноде_тест: {"ownerId":"431023216","changedKeys":["on"],"statusCode":202}
```

Это подтверждает:

- backend принимает state update из `Node-RED`;
- callback/state уходит в Яндекс успешно;
- ошибка `HTTP 400` устранена;
- обновление состояния снова становится быстрым, без ожидания fallback-пула.

## Итоговое состояние

На live-стенде восстановлены оба критичных направления:

- `Yandex -> Node-RED` — работает;
- `Node-RED -> Yandex` — работает быстро через `callback/state`;
- discovery / refresh device list — работает;
- service-token loop на `/v1.0/user/*` устранён.

## Уникальное название решения

Решение можно ссылочно обозначать так:

**`Node-RED → Yandex State Callback Solution`**

или в короткой внутренней форме:

**`NR-YA state callback fix`**

## Задействованные файлы

- `app.js`
- `services/deviceService.js`

## Практический вывод

Если discovery уже переведён на реальный user-context, то фиксированный `YANDEX_REPORTABLE_USER_ID` не должен иметь приоритет над `device.ownerId` в `notifyYandexStateChange(...)`.

Иначе `Node-RED -> Yandex` будет снова ломаться на `HTTP 400`, даже если само устройство уже корректно найдено и управляется из Яндекса.