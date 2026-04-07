# Старт работ: universal runtime routing fix

Дата: 2026-03-27
Причина: при наличии двух Node-RED инсталляций backend корректно показывает устройства из обеих систем, но action-команды от Яндекса отправляются обратно только в один Node-RED, заданный глобально через `NODERED_URL`.

## Что именно нужно изменить

План правок:
- обновить `nodered/node-red-contrib-golc-alice/nodes/device-profile-golc.js`, чтобы при регистрации устройства в backend передавалась информация о runtime endpoint именно этого Node-RED;
- обновить `services/deviceService.js`, чтобы action отправлялся в runtime endpoint конкретного устройства, а не только в один глобальный `NODERED_URL`;
- сохранить обратную совместимость со старой схемой через fallback на глобальный `NODERED_URL`.

## Причина простыми словами

Сейчас backend умеет принимать устройства из разных Node-RED, но команды назад отправляет только по одному общему адресу. Поэтому discovery работает, а action обратно — только в тот Node-RED, который прописан в `NODERED_URL`.

## Точка возврата

Точка возврата фиксируется до начала правок:
- текущая версия пакета до правок: `1.1.11`
- рабочая база до universal runtime routing fix: текущее состояние `services/deviceService.js`, `nodered/node-red-contrib-golc-alice/nodes/device-profile-golc.js` и `nodered/node-red-contrib-golc-alice/nodes/device-profile-golc.html`
- резервные копии заведены в `docs/rollback/2026-03-27-universal-runtime-routing-fix/`
- безопасный откат: вернуть эти файлы к состоянию до hotfix либо откатить только изменённые файлы

## Что поменял

- В `services/deviceService.js` добавлен выбор runtime endpoint из данных конкретного устройства.
- В `services/deviceService.js` сохранён fallback на глобальный `NODERED_URL`, чтобы старые установки не сломались.
- В `device-profile-golc.js` устройство теперь может регистрировать `runtime.url` и `runtime.token` вместе с остальными метаданными.
- В `device-profile-golc.html` добавлены опциональные поля `Runtime URL Node-RED` и `Runtime token`.
- Версия пакета поднята до `1.1.12` для отдельного hotfix-релиза.
