# Текущее состояние backend `st112`

Статус ниже отражает только то, что уже было подтверждено прямой проверкой.

## Подтверждено рабочим

- `pm2-root.service` = `enabled`, `active`;
- процессы `yandex-home`, `golc-oauth`, `golc-nodered-api`, `pm2-logrotate` находятся в `online`;
- порты `3000`, `3001`, `1881` слушаются;
- `http://127.0.0.1:3000/ping` отвечает `ok`;
- `POST http://127.0.0.1:3001/oauth/token` без данных отвечает `{"error":"invalid_client"}`;
- `http://127.0.0.1:1881/api/devices` с неправильным `x-token` отвечает `{"error":"unauthorized"}`;
- `https://alice.golchomelab.kz/ping` отвечает `ok`.

## Последняя прямая проверка

- дата: `2026-04-18`
- host: `yandex-backend`
- boot time: `2026-04-18 10:54:38 UTC`
- тип проверки: `успешный reboot verification после startup normalization`

## Текущие ограничения

- исходный риск тесной памяти был зафиксирован на старом лимите `256MiB RAM / 256MiB swap`, но после mitigation лимиты подтверждены как `512MiB RAM / 1024MiB swap`;
- по baseline-аудиту до mitigation steady-state usage был около `108MiB RAM used`, `38MiB RAM free`, `147MiB available`, `56MiB swap used`;
- после verification-reboot подтверждено улучшение до `~208MiB free`, `~395MiB available`, `0 swap used` сразу после старта;
- риск startup drift закрыт: схема автозапуска теперь закреплена canonical startup artifacts в repo и подтверждена reboot-проверкой на live `st112`.

## Последний runtime-drift audit

- дата: `2026-04-18T10:35:17Z`;
- подтверждено, что `yandex-home`, `golc-oauth`, `golc-nodered-api` стартуют через server-side `bootstrap-*.js`;
- подтверждено, что `pm2-root.service` использует server-side `override.conf`;
- подтверждено, что рабочая схема восстановления зависит от `/root/.pm2/dump.pm2`;
- этот drift устранён rollout-ом и verification-report `2026-04-18-st112-startup-normalization-verification.md`.

## Startup normalization status

- canonical startup artifacts уже добавлены в repo;
- canonical `pm2-root` override уже добавлен в repo;
- canonical PM2 ecosystem для `st112` уже добавлен в repo;
- rollout на live `st112` выполнен;
- reboot verification на новой startup-схеме выполнен успешно.

## Последний memory/swap audit

- дата: `2026-04-18T10:13:04Z`;
- `pm2-root.service` занимал около `124.9M` памяти;
- крупнейшие RSS-процессы: `yandex-home` (`~46MiB`), `golc-oauth` (`~46MiB`), `PM2 daemon` (`~28MiB`), `pm2-logrotate` (`~25MiB`), `golc-nodered-api` (`~19MiB`);
- локальные и внешний health-check во время аудита оставались успешными.

## Последняя verification-проверка после увеличения ресурсов

- дата: `2026-04-18`;
- verification reboot дал новый `boot time`: `2026-04-18 10:30:18 UTC`;
- лимиты подтверждены как `512MiB RAM` и `1024MiB swap`;
- сразу после reboot: `~208MiB free`, `~395MiB available`, `0 swap used`;
- `pm2-root.service` и весь backend-stack поднялись автоматически;
- локальные и внешний health-check остались успешными.

## Следующая подтверждаемая задача

- ближайшая operational-задача остаётся `OPEN-002` — выполнить ещё один steady-state замер после периода наблюдения и решить, можно ли закрывать риск;
- структурный риск `OPEN-003` закрыт; следующей подтверждаемой задачей остаётся только наблюдение по `OPEN-002`.
