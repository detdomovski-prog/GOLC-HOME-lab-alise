# Changelog

## 1.1.33 (2026-04-08)

### ⏱️ Alice auto-response timing + branch report

- в пакет включён фикс таймингов auto-response для Alice, собранный в версии `1.1.33`;
- для текущего состояния ветки добавлен полный отчёт `Commit/879bc04.md` с описанием всех изменений, причин и процесса работ;
- этот файл можно использовать как точку привязки для состояния ветки на коммите `879bc04`.

## 1.1.32 (2026-04-07)

### 🔁 Early room sync retry after reassignment

- `device-profile-golc` теперь делает ранние повторные definition sync после старта/деплоя, чтобы обновлённая `deviceRoom` быстрее дошла до backend registry и discovery;
- стабильный `deviceId`, добавленный в `1.1.31`, сохранён, а новый фикс нацелен именно на обновление комнаты существующего устройства в Яндексе;
- regression test `scripts/test-device-room-reassign.js` дополнен проверкой раннего sync retry расписания.
- полный журнал реализации и live-проверок зафиксирован в `docs/reports/2026-04-07-room-update-implementation-log.md`.

## 1.1.31 (2026-04-07)

### 🏠 Stable device ID on room reassignment

- `device-profile-golc` теперь сохраняет стабильный внутренний `deviceId`, который больше не зависит от текущей комнаты устройства;
- при смене `deviceRoom` устройство переиспользует тот же `id` в backend registry и в Яндексе должно обновляться как существующее устройство, а не импортироваться как новое;
- добавлен regression test `scripts/test-device-room-reassign.js`, который проверяет сценарий: одна нода, смена комнаты, тот же `deviceId`.

## 1.1.30 (2026-04-07)

### 👥 Multi-user hosted auth handshake restore

- `user-profile-golc` снова сохраняет `runtime_access_token` как основной токен после `Yandex Authentication`;
- `device-profile-golc` восстановлен в режим `user-runtime-proxy`, поэтому owner-scoped регистрация устройств может работать без ручного `internalToken`;
- one-click/multi-user сценарий снова соответствует проектной схеме: пользователь авторизуется через Яндекс, backend распознаёт или создаёт его и автоматически возвращает данные в Node-RED.

## 1.1.29 (2026-04-07)

### 🔐 One-click Yandex auth restored

- `user-profile-golc` снова подтягивает `accessToken` и `userId` автоматически после кнопки `Yandex Authentication` в hosted/backend-сценарии;
- `golc-auth-easy` приведён к тому же one-click UX: окно Яндекса открывается сразу, а данные подтягиваются автоматически без ручного ввода `code`;
- кнопка `Submit` и поле кода сохранены как fallback только для `device-code` сценария;
- добавлен regression test `scripts/test-auth-one-click.js`, чтобы этот сценарий снова не ломался.

## 1.1.24 (2026-04-05)

### 🌐 Public-backend support cleanup

- из `user-profile-golc` и `device-profile-golc` убраны устаревшие warning-сообщения про публичный `backendUrl`, потому что live-сценарий через `https://alice.golchomelab.kz` теперь штатно поддерживается через backend proxy-маршрут `/internal/*`;
- сохранены только полезные diagnostics по пустому или placeholder `internalToken`, чтобы редактор Node-RED продолжал подсвечивать действительно опасные credentials;
- добавлен локальный self-test `scripts/test-on-off-golc.js`, который подтверждает оба режима `on-off-golc`: checkpoint (`alwaysSuccess: false`) и auto-response (`alwaysSuccess: true`).

## 1.1.23 (2026-04-05)

### 🧹 Ghost device cleanup hardening

- `device-profile-golc` теперь делает принудительный `DELETE` при `close`, используя последний известный `ownerId` и backend config, чтобы удаление не ломалось на гонках во время deploy/remove.
- Во время `close` блокируется повторная регистрация capability/property, чтобы удаляемое устройство не успевало заново появиться в backend registry.
- backend `deleteVirtualDevice` теперь удаляет не только основной scoped-key, но и legacy/alias записи с тем же `device.id`, а также очищает pending-очереди; это закрывает кейс с «призраками» после удаления ноды.
- Это продолжает уже встречавшийся multi-Node-RED сценарий: раньше устройство не импортировалось из-за owner/backend credentials, а здесь уже удалённое устройство повторно возвращалось в discovery как ghost entry.

## 1.1.22 (2026-04-05)

### 🛡️ Backend credential diagnostics hardening

- `user-profile-golc` теперь заранее подсвечивает опасные backend-настройки: публичный `backendUrl`, пустой `internalToken` и placeholder-токены вроде `local-internal-token`.
- `device-profile-golc` теперь пишет более явные предупреждения и показывает статус `401 backend token`, если live-регистрация или state update отклоняются backend с `HTTP 401`.
- Это закрывает практический сценарий, когда пользователь уже успешно авторизован в Яндексе, но устройство всё равно не появляется в discovery из-за старых credentials внутри `Node-RED` runtime.

## 1.1.21 (2026-04-05)

### 👤 Owner-scoped discovery registration hardening

- `device-profile-golc` теперь добавляет `ownerId` не только в `X-Owner-Id`, но и прямо в payload регистрации устройства.
- Это закрывает сценарий, когда на другом Node-RED авторизация уже успешна, но новое устройство уходит в backend без owner scope и затем не попадает в owner-aware discovery Яндекса.
- При регистрации устройства без `ownerId` нода теперь явно показывает предупреждение `нет ownerId для discovery`, чтобы проблему было видно сразу в редакторе Node-RED.

## 1.1.20 (2026-04-05)

### 🔔 Auto-response fix for Yandex -> Node-RED path

- `on-off-golc` теперь умеет делать backend auto-confirm и для backend-originated команд, если включён `Авто-ответ Алисе` и реальный feedback не пришёл вовремя.
- Это закрывает практический баг, когда команда из Яндекса доходила до Node-RED, но при отключённой feedback-ветке в приложении Яндекса всё равно показывалось `Устройство не отвечает`.
- Задержка backend auto-confirm вынесена в `GOLC_BACKEND_AUTO_CONFIRM_MS` с безопасным дефолтом `1200ms`, чтобы уложиться в текущее backend wait window.

## 1.1.19 (2026-04-04)

### ✅ Live confirmation-path stabilization

- В `device-profile-golc` poll fallback вынесен в настраиваемый интервал `GOLC_PENDING_ACTION_POLL_MS` с безопасным дефолтом `500ms`, что укладывает live confirmation-path в практическое окно Яндекса.
- В checkpoint-логике action-нод backend-команды теперь нормализуются как `msg.source = "backend"`, а transport-канал (`poll` / `push`) сохраняется отдельно в `msg.transportSource` только для диагностики.
- Это убирает зависимость flow confirmation от транспортного способа доставки action и переносит live root cause fix из временного `loopback`-workaround в продуктовый код пакета.

## 1.1.18 (2026-03-28)

### 📦 Current project HA build

- Сборка `.tgz` подготовлена именно из текущего рабочего проекта, а не из отдельного release snapshot.
- Версия поднята для явного отделения этой HA Node-RED сборки от ранее опубликованных релизов.
- Пакет предназначен для следующего теста установки в Home Assistant Node-RED.

## 1.1.16 (2026-03-27)

### ⚡ Runtime routing stabilization

- Для Node-RED runtime, который уже активно polling `pending-actions`, backend теперь не ждёт direct `push timeout`, а сразу кладёт action в очередь fallback — это убирает задержку 2-3 секунды в HA.
- В `device-profile-golc` добавлен registration keepalive: устройство периодически пере-регистрируется в backend, чтобы после рестарта backend связка автоматически восстанавливалась и `st113` не терял action-routing.
- Прямой `push` для обычных runtime без polling сохранён, поэтому обычный Node-RED URL продолжает работать без HA fallback.

## 1.1.15 (2026-03-27)

### 🔎 HA diagnostics

- В `device-profile-golc` добавлены явные записи в addon log: активация polling fallback, получение action через `push`, получение action через `poll`.
- На самой config-node теперь выставляется status (`poll fallback active`, `action via push`, `action via poll`), чтобы было видно состояние прямо в редакторе Node-RED.
- Это диагностический hotfix, чтобы следующий тест в Home Assistant сразу показал, доходит ли action до runtime.

## 1.1.14 (2026-03-27)

### 🔁 HA runtime fallback

- Добавлен fallback через `pending actions` в backend: если backend не может `push`-нуть action прямо в runtime Node-RED, action сохраняется в очередь.
- `device-profile-golc` теперь сам опрашивает backend и забирает pending actions, поэтому сценарий работает даже когда Home Assistant addon недоступен для прямого входящего HTTP from backend.
- В список зарегистрированных устройств теперь попадает `runtime`, чтобы было проще диагностировать, какой адрес реально сохранён.

## 1.1.13 (2026-03-27)

### 🧩 Zero-config runtime detection

- Backend теперь автоматически определяет runtime Node-RED по запросу регистрации устройства, если пользователь не задал `Runtime URL Node-RED` вручную.
- Это позволяет обычному пользователю установить актуальный `.tgz`, нажать `Deploy` и получить рабочий action-routing без ручного редактирования `device-profile-golc`.
- Ручные поля runtime сохранены как advanced override для нестандартных сценариев.

## 1.1.12 (2026-03-27)

### 🔀 Universal runtime routing

- `device-profile-golc` теперь может регистрировать runtime endpoint конкретного Node-RED вместе с устройством.
- Backend отправляет action назад в runtime конкретного устройства, а не только в один глобальный `NODERED_URL`.
- Сохранён fallback на старую схему через глобальный `NODERED_URL`, если per-device runtime не передан.
- В `device-profile-golc` добавлены опциональные поля `Runtime URL Node-RED` и `Runtime token` для multi-Node-RED сценариев.

## 1.1.11 (2026-03-27)

### 🌐 Universal auth URL fix

- Исправлено построение admin URL в `user-profile-golc.html`, `golc-auth-easy.html` и `golc-auth.html`.
- Теперь auth-запросы строятся относительно текущего URL редактора Node-RED, а не жёстко от корня сайта.
- Это сохраняет совместимость с обычным Node-RED URL и убирает `404 Not Found` при работе через Home Assistant ingress.

## 1.1.10 (2026-03-27)

### 🔁 Причина возврата

- Возврат к legacy auth-нодам потребовался после удаления старых `golc-auth-simple` и `golc-auth-easy`, потому что существующие flow и привычный сценарий развёртывания перестали быть совместимыми.
- После возврата проявилась вторая проблема: новый `user-profile-golc` остался на embedded OAuth-сценарии, а восстановленный старый `golc-auth-easy.js` использовал устаревший device-flow и жёсткий `client_id`, из-за чего появлялась ошибка `invalid_client`.

### ✅ Что исправлено

- В `golc-auth-easy.js` возвращена поддержка backend-managed OAuth для нового `user-profile-golc`.
- Для `user-profile-golc` выставлены актуальные значения backend по умолчанию.
- Сохранена совместимость с legacy auth-нодами для старых flow.

## 0.1.36 (2026-03-23)

### 🔧 Fixes — golc-auth-simple

- **Убран `fetch()`** — заменён на встроенные `http`/`https` модули. Теперь нода работает на Node.js >= 14 (раньше крашилась на Node < 18)
- **Авто re-auth при истечении токена** — добавлена проверка времени жизни токена (23 часа). При истечении — автоматическая повторная авторизация
- **Добавлен `node.on('close')`** — корректный cleanup при редеплое/удалении ноды, предотвращает утечки и висящие запросы
- **Промежуточный статус** — синий индикатор «авторизация...» во время запроса
- **`req.destroy()` при таймауте** — корректно закрывает сокет, не оставляя висящих соединений
- **Сброс токена при ошибке** — невалидный токен очищается, следующий input вызовет re-auth

## 0.1.35 (2026-03-22)

- Добавлена нода `qr-golc` — генерация QR-кодов
- Нода `golc-auth-simple` — упрощённая авторизация по логину/паролю
- 16 нод в пакете

## 0.1.31

- Начальная бета-версия
- Ноды: alice, alice-device, golc-device, golc-auth, device-profile, on-off, range, toggle, mode, sensor, event, color, video
