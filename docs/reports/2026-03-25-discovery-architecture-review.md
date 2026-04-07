# Discovery review — 2026-03-25

## Что проверено

- Текущий discovery-путь проекта:
	- `GET /v1.0/user/devices` → `controllers/devicesController.js` → `services/deviceService.js`
	- runtime-устройства попадают в `virtualDevices` через `POST /internal/registry/devices`
	- регистрация идёт из `device-profile-golc` и агрегирует все capability/property одного устройства
- Официальные требования Яндекса:
	- устройство должно содержать минимум одну `capability` или `property`
	- payload discovery должен строго соответствовать схеме `id`, `name`, `type`, `status_info`, `capabilities/properties`, `device_info`
	- невалидный capability/property может привести к отклонению устройства целиком
- Паттерны Node-RED config nodes:
	- общая конфигурация должна жить в config nodes
	- capability-ноды должны ссылаться на config node устройства, а не дублировать настройки

## Вывод по текущей структуре нод

Текущая структура:

`user-profile-golc -> device-profile-golc -> capability/property nodes`

является правильной и соответствует паттерну Node-RED config nodes.

Это лучше, чем плоская схема, где capability-ноды самостоятельно хранят backend/user/device настройки.

## Вывод по модели устройства

Если к одному `device-profile-golc` добавлены:

- `on-off-golc`
- `range-golc`
- `mode-golc`
- `sensor-golc`
- другие capability/property-ноды

то discovery должен возвращать одно устройство со всеми этими возможностями.

Это допустимо и по документации Яндекса, и по модели `Node-RED`.

Иными словами, сочетание `device_type : capability/property` не обязано быть только «типовым», пока оно валидно по схеме Яндекса.

## Что было исправлено по discovery

### Backend

- `services/deviceService.js`
	- discovery больше не отдаёт пустые устройства без `capabilities` и `properties`
	- это безопасно, потому что реальные устройства с capability/property не затрагиваются

### Node-RED

- `range-golc.js`
	- из discovery убран невалидный для Яндекса `unit.number` в `devices.capabilities.range`
- `device-profile-golc.js`
	- усилена повторная регистрация устройства в backend registry
	- добавлено восстановление регистрации после потери in-memory registry

## Что было обнаружено по action

Старая архитектура `alice-device` имела сильную сторону: runtime-команды доходили до нод через собственный внутренний канал событий.

Новая архитектура `golc-*` изначально корректно решала:

- discovery
- query
- хранение структуры устройства
- editor UX

но не имела полноценного push-механизма `backend action -> Node-RED runtime`.

В результате команда из Яндекса сначала меняла только backend state.

Для восстановления наблюдаемого runtime-поведения был добавлен рабочий мост через:

- чтение внешнего state из backend в `device-profile-golc`
- уведомление capability-ноды `on-off-golc`

Это дало рабочий end-to-end результат:

`Yandex -> provider -> backend -> Node-RED debug/status`

## Архитектурная рекомендация

### Что оставляем

- текущую иерархию `user-profile -> device-profile -> capability/property`
- агрегирование нескольких capability/property в одно устройство
- backend registry как источник discovery

### Что НЕ нужно делать

- не нужно возвращаться к старой editor-структуре целиком
- не нужно дробить одно устройство на несколько только из-за разных capability/property

### Что стоит сделать следующим этапом

Заменить текущий polling-based runtime bridge на явный push bridge:

- backend action
	-> внутренний action bridge
	-> Node-RED runtime endpoint/event bus
	-> capability-node input/output

То есть сохранить новую editor/runtime-модель, но перенести из старой архитектуры только сильную часть: явную доставку команд в runtime.

## Обновление статуса: push bridge внедрён

На следующем этапе этот переход был реализован и проверен end-to-end.

### Что изменено в коде

#### Backend

- `services/deviceService.js`
	- добавлен `pushActionToNodeRed(...)`
	- `applyActions(...)` переведён в `async`
	- после успешного применения action backend отправляет `POST` в runtime endpoint `Node-RED`
- `controllers/devicesController.js`
	- `actionDevices` переведён в `async`
	- добавлен `await` для `deviceService.applyActions(body)`

#### Node-RED runtime

- `nodered/node-red-contrib-golc-alice/nodes/device-profile-golc.js`
	- добавлен runtime endpoint:
		- `POST /golchomelab/runtime/devices/:id/action`
	- добавлен runtime registry активных `device-profile-golc`
	- добавлен `handleExternalStateUpdate(...)` для проброса состояний в capability listeners
	- после подтверждения рабочего push-моста временный polling был удалён

### Зачем это делалось

Цель была убрать временный polling-механизм и оставить правильную архитектуру доставки команд:

`Yandex -> provider -> backend action -> Node-RED runtime endpoint -> device-profile-golc -> capability node`

Это делает доставку команд в runtime явной, быстрее диагностируется и лучше соответствует целевой архитектуре проекта.

### Какая проблема проявилась после удаления polling

После выключения polling команды из Яндекса перестали появляться в `Node-RED`, хотя:

- discovery работал
- action в логах Яндекса завершался со статусом `DONE`
- backend уже содержал код push bridge

Причина оказалась не в логике нод, а в окружении процесса backend.

### Корневая причина

У процесса `yandex-home` в `pm2` не была задана переменная окружения `NODERED_URL`.

Из-за этого `services/deviceService.js` использовал дефолт:

- `http://127.0.0.1:1880`

Но backend работал на `st112`, а `Node-RED` — на `st113`, поэтому push уходил не на удалённый runtime, а в локальный loopback backend-хоста.

### Как это было подтверждено

- `Node-RED` на `st113` был доступен по сети с `st112`
- runtime endpoint в `Node-RED` был загружен без ошибок
- `pm2 env 0 | grep NODERED_URL` для `yandex-home` показал пустой результат

После этого для процесса backend был установлен правильный адрес:

- `NODERED_URL=http://192.168.0.59:1880`

и выполнен restart процесса с `--update-env`.

### Обязательный deploy-note

Для схемы, где backend и `Node-RED` находятся на разных хостах, нужно обязательно задавать `NODERED_URL` в окружении процесса backend (`yandex-home`).

Минимально обязательное значение для текущей схемы:

- `NODERED_URL=http://192.168.0.59:1880`

Без этого push bridge может быть полностью исправен в коде, но runtime-события в `Node-RED` приходить не будут.

### Итог после фикса

После установки корректного `NODERED_URL` и повторной проверки:

- команды из Яндекса снова приходят в `Node-RED`
- `debug` получает `true/false`
- polling больше не нужен
- архитектура переведена на чистый push-мост

### Дополнительная проверка `range`

При первом тесте `range` в Яндексе capability уже появилась в UI, но action возвращал:

- `NOT_SUPPORTED_IN_CURRENT_MODE`

Проверка backend registry показала, что у устройства `тест_разетка112` в тот момент был зарегистрирован только `on_off`.

После ручного `Deploy` в `Node-RED` устройство было перерегистрировано, и в `/internal/registry/devices` появилась capability:

- `devices.capabilities.range`
  - `instance: temperature`

После этого управление температурой из Яндекса начало работать корректно.

### Аудит runtime push по основным `golc-*` нодам

После успешного теста был выполнен аудит основных lifecycle-нод новой архитектуры.

#### Уже корректно работало

- `on-off-golc.js`
	- capability регистрируется
	- внешний push попадает в flow через `registerStateListener`

#### Исправлено в ходе аудита

- `range-golc.js`
	- добавлен listener внешнего состояния и отправка значения в flow
- `mode-golc.js`
	- добавлен listener внешнего состояния и отправка режима в flow
- `sensor-golc.js`
	- добавлен listener внешнего состояния и отправка значения property в flow

#### Вывод аудита

Для основного набора нод новой lifecycle-модели:

- `on-off`
- `range`
- `mode`
- `sensor`

runtime push теперь унифицирован:

- регистрация через `device-profile-golc`
- доставка внешнего состояния через `registerStateListener`
- уведомление flow через `node.send(...)`

Это снижает риск повторения ситуации, когда capability видна в discovery, но команда из Яндекса не доходит до отладочного потока `Node-RED`.

#### Отдельный следующий этап

Ноды:

- `toggle-golc.js`
- `color-golc.js`
- `video-golc.js`
- `event-golc.js`

нужно разбирать отдельным этапом, потому что часть из них ещё не переведена полностью на ту же profile/runtime/backend модель, что `on-off/range/mode/sensor`.

## Дополнительный аудит по старой реализации

Была выполнена сверка текущих `golc-*` нод со старой реализацией из `node-red-contrib-alice-master`.

### Что взято из старой реализации как полезный ориентир

- защита от дублей capability/property на одном устройстве
- обязательная регистрация capability/property в общем device owner
- явная доставка внешних команд обратно в flow/runtime

## Operational note: reportable callback env для `yandex-home`

Ниже зафиксированы рабочие команды, которыми был восстановлен и проверен мгновенный `callback/state` для Яндекса.

> Внимание: ниже записан живой OAuth token. Этот файл нельзя публиковать во внешние репозитории или пересылать наружу без редактирования секции с токеном.

### Временное восстановление env в текущей shell-сессии

```bash
export NODERED_URL=http://192.168.0.59:1880
export YANDEX_REPORTABLE_SKILL_ID=ec6a442d-12e1-48fa-8496-6fc38888a5b1
export YANDEX_REPORTABLE_USER_ID=test-user
export YANDEX_REPORTABLE_TOKEN=y0__xDwyMPNARij9xMg9oal7xaZM6MdGAs2yl3zC1JEfh5ud20nZw
pm2 restart 0 --update-env
pm2 env 0 | grep -E "YANDEX_REPORTABLE_SKILL_ID|YANDEX_REPORTABLE_USER_ID|YANDEX_REPORTABLE_TOKEN|NODERED_URL"
```

Ожидаемый результат проверки:

- `NODERED_URL: http://192.168.0.59:1880`
- `YANDEX_REPORTABLE_USER_ID: test-user`
- `YANDEX_REPORTABLE_SKILL_ID: ec6a442d-12e1-48fa-8496-6fc38888a5b1`
- `YANDEX_REPORTABLE_TOKEN: y0__xDwyMPNARij9xMg9oal7xaZM6MdGAs2yl3zC1JEfh5ud20nZw`

### Чтобы не слетало после reboot

После установки env нужно обязательно выполнить:

```bash
pm2 save
pm2 startup systemd -u root --hp /root
systemctl enable pm2-root
systemctl status pm2-root --no-pager
```

Фактический статус, подтверждённый в работе:

- `pm2-root.service` находится в состоянии `enabled`
- `pm2-root.service` находится в состоянии `active (running)`
- dump процессов сохранён в `/root/.pm2/dump.pm2`

### Правило на будущее

Если меняются `NODERED_URL` или любые `YANDEX_REPORTABLE_*`, после этого всегда выполнять:

```bash
pm2 restart 0 --update-env
pm2 save
```

### Что не переносилось намеренно

- старая структура `alice-service -> alice-device -> alice-*`
- старая массивная state-модель с `capabilities[]/properties[]` внутри runtime
- откат текущей схемы `user-profile-golc -> device-profile-golc -> golc-*`

### Что дополнительно исправлено после аудита

#### Profile / registry

- `device-profile-golc.js`
	- добавлена защита от дублей capability/property по `type + instance`
	- это предотвращает скрытые конфликты при добавлении нескольких одинаковых нод на одно устройство

#### Backend

- `services/deviceService.js`
	- добавлена обработка `devices.capabilities.toggle` в `query` и `action`
	- добавлена обработка `devices.capabilities.color_setting` в `query` и `action`

#### Node-RED runtime

- `toggle-golc.js`
	- переведён на регистрацию capability через `device-profile-golc`
	- добавлен runtime listener внешнего состояния
	- добавлено корректное снятие регистрации при удалении
- `event-golc.js`
	- переведён на регистрацию property через `device-profile-golc`
	- добавлен runtime listener внешнего состояния
	- добавлено корректное снятие регистрации при удалении
- `color-golc.js`
	- добавлена регистрация capability `color_setting`
	- добавлен runtime listener внешнего состояния с пробросом в 3 выхода
	- отправка локального state переведена на `profile.updateState(...)`
- `video-golc.js`
	- добавлена регистрация capability `video_stream`
	- добавлена безопасная работа с `profile.on(...)`
	- отправка state переведена на `profile.updateState(...)`

### Почему эти правки считаются безопасными

- они не меняют публичные типы нод
- они не откатывают текущую архитектуру
- они выравнивают новые ноды под уже рабочий паттерн `on-off/range/mode/sensor`
- они добавляют отсутствующие ветки backend только для уже объявленных capability

### Что всё ещё лучше проверять отдельным этапом

- UI-поведение Яндекса для нестандартных сочетаний `deviceType + capability/property`
- end-to-end сценарии для `color_setting` и `video_stream`
- подбор совместимых `deviceType` для кухонных/климатических сценариев вместо тестов на `socket`

## Итог состояния на 2026-03-25

- discovery работает
- query работает
- action работает
- новые устройства появляются в Яндексе
- capability/property агрегируются в одно устройство корректно
- структура нод выбрана правильно и менять её обратно не требуется
- runtime-доставка команд работает через push bridge без polling
- для разнесённых хостов backend/Node-RED обязательно требуется корректный `NODERED_URL`
