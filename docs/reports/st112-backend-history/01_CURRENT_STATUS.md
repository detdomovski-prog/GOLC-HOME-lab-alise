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
- тип проверки: `успешный follow-up steady-state memory audit после mitigation`

## Текущие ограничения

- исходный риск тесной памяти был зафиксирован на старом лимите `256MiB RAM / 256MiB swap`, но после mitigation и follow-up audit риск считается закрытым;
- лимиты подтверждены как `512MiB RAM / 1024MiB swap`;
- по baseline-аудиту до mitigation steady-state usage был около `108MiB RAM used`, `38MiB RAM free`, `147MiB available`, `56MiB swap used`;
- follow-up steady-state audit спустя около `90` минут работы показал `~160MiB used`, `~45MiB free`, `~351MiB available`, `0 swap used`;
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

- дата: `2026-04-18T12:25:34Z`;
- `uptime -s` на момент замера: `2026-04-18 10:54:38 UTC`;
- `free -m`: `512 total`, `160 used`, `45 free`, `351 available`;
- `swap used`: `0`;
- `pm2-root.service` (`MemoryCurrent`) занимал около `290631680` bytes;
- крупнейшие RSS-процессы: `golc-oauth` (`~71MiB`), `yandex-home` (`~71MiB`), `pm2-logrotate` (`~66MiB`), `PM2 daemon` (`~61MiB`), `golc-nodered-api` (`~56MiB`);
- локальные и внешний health-check во время follow-up audit оставались успешными.

## Последняя verification-проверка после увеличения ресурсов

- дата: `2026-04-18`;
- verification reboot дал новый `boot time`: `2026-04-18 10:30:18 UTC`;
- лимиты подтверждены как `512MiB RAM` и `1024MiB swap`;
- сразу после reboot: `~208MiB free`, `~395MiB available`, `0 swap used`;
- `pm2-root.service` и весь backend-stack поднялись автоматически;
- локальные и внешний health-check остались успешными.

## Следующая подтверждаемая задача

- на текущий момент отдельные открытые замечания по `st112` не подтверждены;
- дальнейшие проверки можно выполнять уже как обычное operational-наблюдение, а не как незакрытый risk item.
