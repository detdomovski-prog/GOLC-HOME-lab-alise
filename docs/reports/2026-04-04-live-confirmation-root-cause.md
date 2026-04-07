# 2026-04-04 — live root cause: `DEVICE_UNREACHABLE` в confirmation path

## Контекст

Проверялся live-сценарий для устройства `комната_ноде_тест`:

- backend: `st112`
- Node-RED: `st113`
- режим ноды: `alwaysSuccess=false`
- целевой сценарий: `query -> action -> query`

Симптом был стабильный:

- `query before` → `on=false`
- `action` → `ERROR / DEVICE_UNREACHABLE`
- `query after` → `on=true`

То есть команда доходила и состояние менялось, но backend не успевал получить подтверждение в action-response.

## Что оказалось не причиной

- не `auth` / не owner scope;
- не чекбокс `Авто-ответ Алисе`;
- не отсутствие устройства в registry;
- не слишком длинный backend wait как финальное решение;
- не только poll interval сам по себе.

## Фактический live root cause

Корневая проблема оказалась в смешении двух разных понятий источника:

1. **business source** — команда пришла от backend / Яндекса;
2. **transport source** — как именно она дошла до Node-RED (`poll` или `push`).

Во временном live-flow был добавлен loopback для checkpoint-подтверждения.
Он ошибочно фильтровал сообщения так:

- `msg.source === "backend"`

Но реальные backend-originated сообщения от `device-profile-golc` приходили с:

- `msg.source === "poll"`

В результате loopback не срабатывал, подтверждение не возвращалось в `on-off-golc`,
и backend завершал action с `DEVICE_UNREACHABLE`.

## Что подтвердило диагноз

После двух live-правок сценарий начал работать:

1. в `device-profile-golc` poll fallback был ускорен до `500ms`;
2. flow confirmation был переключён с `msg.source` на `msg.golcCheckpoint.awaitingConfirmation`.

После этого live-retest дал:

- `query before` → `on=false`
- `action` → `DONE`
- `query after` → `on=true`

Позже live-схема была доведена ещё на один шаг:

- временный `golc-confirm-loopback` был заменён на отдельный test harness с виртуальным исполнительным узлом;
- после замены `action` по-прежнему возвращал `DONE`, но уже не через прямой возврат того же backend-сообщения, а через отдельную feedback-ветку.

## Продуктовый вывод

Для capability/action-нод нужно считать backend-команду отдельным логическим источником,
не зависящим от transport-канала доставки.

Правильная модель такая:

- `msg.source = "backend"` — нормализованный бизнес-источник;
- `msg.transportSource = "poll" | "push" | ...` — диагностическое поле транспорта;
- checkpoint-flow должен ориентироваться на:
  - `msg.golcCheckpoint.awaitingConfirmation`
  - `msg.source === "backend"`

## Что перенесено локально

В локальный пакет нужно перенести два изменения:

1. нормализацию backend-originated `source` в action-нодах;
2. документацию, что flow confirmation нельзя строить на сырых transport source значениях.

Это заменяет временную live-логику с ad-hoc `function`-loopback как единственное место,
где было зашито знание про `poll`.

См. также:

- [`2026-04-05-checkpoint-test-harness.md`](./2026-04-05-checkpoint-test-harness.md)