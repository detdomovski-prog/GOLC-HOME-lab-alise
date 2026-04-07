# 2026-03-27 — runtime routing regression fix

## Причина

После включения backend fallback через `pending-actions` проявились два побочных эффекта:

- на HA Node-RED action доходит, но с задержкой около 2-3 секунд;
- на `st113` action от Яндекса перестал доходить совсем.

## Зафиксированное текущее состояние

- HA Node-RED пакет: `1.1.14`
- `st113` Node-RED пакет: `1.1.12`
- backend на `st112` уже содержит серверный hotfix `pending-actions`

## Гипотеза

- HA ждёт завершения прямого `push` timeout, и только потом backend кладёт action в fallback-очередь;
- `st113` может использовать отдельный runtime URL/маршрут, который сейчас не обрабатывается оптимально после добавления fallback.

## Точка возврата

Перед новыми правками фиксируется текущее рабочее состояние репозитория и серверная точка возврата на `st112`:
- `/opt/GOLC-HOME-lab-alise/.backup-2026-03-27-pending-actions/`
- локальная папка отката: `docs/rollback/2026-03-27-runtime-routing-regression-fix/`

## План

- проверить текущую логику runtime routing и fallback;
- устранить задержку HA;
- вернуть прямую доставку action для `st113`;
- зафиксировать результат и обновить инструкции.

## Что изменено

- В `services/deviceService.js` backend начал отслеживать устройства, которые активно polling `pending-actions`.
- Для таких устройств backend теперь сразу кладёт action в fallback-очередь, не ожидая 3-секундный timeout direct push.
- В `device-profile-golc.js` добавлен periodic registration keepalive, чтобы после рестарта backend устройство автоматически пере-регистрировалось без ручного `Deploy`.
- Версия Node-RED пакета поднята до `1.1.16` как стабилизирующий hotfix.
