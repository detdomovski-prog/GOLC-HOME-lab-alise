# 2026-03-27 — HA runtime pull fallback hotfix

## Причина

После релиза `1.1.13` стало видно, что в Home Assistant сценарии запросы `query` проходят, но `action` не доходит обратно в runtime Node-RED.

По симптомам:
- Яндекс получает `DONE` от провайдера;
- backend обновляет состояние устройства;
- но callback в `device-profile-golc` не приходит.

Корневая причина: push-модель требует, чтобы backend мог достучаться до runtime URL Node-RED извне. Для Home Assistant addon это часто недоступно из-за ingress, docker-сетей и внутренних адресов.

## Точка возврата

До начала правок сохранена логическая точка отката:
- пакет: `1.1.13`
- fallback ещё не реализован
- каталог отката: `docs/rollback/2026-03-27-ha-runtime-pull-fallback/`

## План hotfix

- добавить backend-очередь pending actions;
- при неудачном push складывать action в очередь;
- дать Node-RED возможность забирать pending actions через internal API;
- включить polling fallback в `device-profile-golc`;
- выпустить новый `.tgz`.

## Что изменено

- В `services/deviceService.js` добавлена очередь `pendingActions` и fallback-логика: при неудачном push action уходит в очередь.
- В `controllers/internalController.js` и `routes/internal.js` добавлен internal endpoint для выдачи pending actions по device id.
- В `device-profile-golc.js` включён polling backend на pending actions, чтобы Home Assistant Node-RED мог забрать action сам.
- Версия пакета поднята до `1.1.14`.

## Развертывание на `st112`

- На сервере `st112` обнаружено, что backend оставался на старом коде без `pending-actions`, хотя HA Node-RED уже был обновлён.
- Из-за этого HA Node-RED опрашивал `GET /internal/devices/:id/pending-actions`, но backend ещё не умел отдавать очередь действий.
- Для безопасного серверного hotfix создана удалённая точка возврата:
	- `/opt/GOLC-HOME-lab-alise/.backup-2026-03-27-pending-actions/`
- На `st112` через временный HTTP-сервер Windows были заменены файлы:
	- `services/deviceService.js`
	- `controllers/internalController.js`
	- `routes/internal.js`
- Затем выполнен `pm2 restart yandex-home`.

## Проверка после серверного hotfix

- Backend начал отвечать на `GET /internal/devices/лаба_пр/pending-actions` со `status=200` и JSON payload.
- Прямой push из backend в runtime по адресу `http://5.34.58.169:1880` завершился `TIMEOUT`.
- После этого backend положил action в очередь fallback.
- Следующий polling запрос от HA Node-RED получил `actions:[...]`, то есть fallback-механизм реально сработал на живом сервере.
