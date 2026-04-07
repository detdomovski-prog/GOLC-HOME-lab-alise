# Checkpoint — 2026-03-25

## Где остановились

Остановились после полного end-to-end завершения `mode-golc`.

## Что уже работает

- `device-profile-golc` переведён на runtime lifecycle.
- `on-off-golc` работает end-to-end.
- `sensor-golc` работает end-to-end.
- `range-golc` работает end-to-end.
- `mode-golc` работает end-to-end.

## Что подтверждено проверками

### Внутренний реестр

Для устройства `тест_тест_лампа_профиль` в `/internal/registry/devices` есть:
- `devices.capabilities.on_off`
- `devices.capabilities.range`
- `devices.capabilities.mode`
- `devices.properties.float`

### Публичный query

Через `golc-oauth` запрос на `POST /v1.0/user/devices/query` возвращает:
- `on_off`
- `range`
- `mode`
- `properties.float`

Подтверждённое состояние:
- `on = false`
- `brightness = 0`
- `thermostat = auto`
- `temperature = 0`

### Публичный action

Через `golc-oauth` запрос на `POST /v1.0/user/devices/action` для
`devices.capabilities.mode` с `instance=thermostat` и `value=heat`
вернул `action_result.status = DONE`.

## Важные изменения, которые были сделаны

### Node-RED

- `nodered/node-red-contrib-golc-alice/nodes/device-profile-golc.js`
- `nodered/node-red-contrib-golc-alice/nodes/on-off-golc.js`
- `nodered/node-red-contrib-golc-alice/nodes/sensor-golc.js`
- `nodered/node-red-contrib-golc-alice/nodes/range-golc.js`
- `nodered/node-red-contrib-golc-alice/nodes/mode-golc.js`

### Backend `yandex-home`

- `services/deviceService.js`
  - registry-first discovery
  - dynamic state keys
  - support for `range` in query/action
  - support for `mode` in query/action

### OAuth layer

- `backend/oauth/server.js`
  - больше не берёт list/query/action из старого мока `golc-nodered-api`
  - теперь проксирует `devices`, `query`, `action` в живой backend `yandex-home` на `127.0.0.1:3000`

## Важные runtime-заметки

- Для `device-profile-golc` должен быть заполнен:
  - `backendUrl = http://192.168.0.109:3000`
  - `internalToken = local-internal-token`
- `https://alice.golchomelab.kz` не был причиной проблемы с `mode`.
- После restart backend реестр устройств в памяти очищается.
- После restart `yandex-home` нужно заново поднимать регистрацию из Node-RED.
- У `golc-oauth` должен быть правильный запуск через PM2 с env:
  - `PORT=3001`
  - `NODERED_URL=http://127.0.0.1:1881`
  - `NODERED_TOKEN=47de9251c491e3afdef66d3369d077fc805c4e8564877356e2eff1cf9bf264f2`
- Старый хвост в `golc-oauth-error.log` можно игнорировать, если текущие запросы `query/action` успешны.

## Позднее уточнение по test flow

После live-диагностики 2026-04-04 / 2026-04-05 выяснилось:

- для checkpoint-режима нельзя считать корректным test harness, который просто возвращает то же backend-сообщение сразу назад в action-ноду;
- корректный минимальный тестовый стенд должен содержать отдельный исполнительный узел и отдельную feedback-ветку;
- рекомендуемая схема описана в [`2026-04-05-checkpoint-test-harness.md`](./2026-04-05-checkpoint-test-harness.md).

## На чём продолжать потом

Следующий логичный шаг после пользовательского тестирования — миграция следующей capability-ноды:
- либо `toggle-golc`
- либо `color-golc`

Если продолжать строго по текущей линии — начинать с `toggle-golc`.

## Важный вывод для релиза

На текущем этапе проект подтверждён как рабочий в сценарии:

- один владелец
- один дом
- один skill в Яндекс Диалогах
- один набор env-переменных в `pm2`

Это означает, что текущая реализация ещё не является полностью универсальной для произвольной новой установки у другого пользователя.

Перед релизом нужно обязательно довести до универсального состояния:

- убрать зависимость мгновенных reportable-обновлений от одного фиксированного `YANDEX_REPORTABLE_USER_ID`
- убрать зависимость от одного фиксированного `YANDEX_REPORTABLE_SKILL_ID`
- убрать зависимость от одного фиксированного `YANDEX_REPORTABLE_TOKEN`
- подтвердить сценарий установки у другого владельца/в другом доме
- подтвердить multi-user поведение, а не только single-owner сценарий

Итоговый критерий готовности перед релизом:

> другой пользователь должен суметь развернуть проект у себя, подставить свои настройки/аккаунт Яндекса и получить корректные discovery, action, query и мгновенные обновления датчиков без ручной привязки к текущему дому.
