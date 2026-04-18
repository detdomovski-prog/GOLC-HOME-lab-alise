# RESOLVED-2026-04-18-04 — Memory/swap pressure на `st112` снят после mitigation и follow-up audit

## Статус

- status: `resolved`
- дата закрытия: `2026-04-18`
- контейнер: `CT112` / `st112`
- источник: `OPEN-002`

## Что было проблемой

До mitigation контейнер работал на `256MiB RAM / 256MiB swap` и уже в steady state показывал:

- низкий запас свободной памяти;
- `~56MiB` swap usage;
- высокий инфраструктурный риск при повторном росте нагрузки или логов.

## Что исправили

- увеличили ресурсы до `512MiB RAM / 1024MiB swap`;
- подтвердили новые лимиты через reboot verification;
- дополнительно выполнили follow-up steady-state audit спустя более длинный uptime.

## Что подтверждено

- `pm2-root.service` и весь backend-stack продолжают работать штатно;
- `swap used = 0` не только сразу после reboot, но и на follow-up steady state;
- `MemAvailable` остаётся около `351MiB` спустя примерно `90` минут работы;
- локальные и внешний health-check остаются успешными;
- явных OOM-сообщений в текущем boot не найдено.

## Вывод

- practical mitigation по памяти подтверждён полностью;
- риск memory/swap pressure считается закрытым;
- дальнейшее наблюдение полезно как обычная operational-практика, но отдельное открытое замечание по `OPEN-002` больше не требуется.

## Артефакты

- `../2026-04-18-st112-memory-swap-audit.md`
- `../2026-04-18-st112-memory-change-verification.md`
- `../2026-04-18-st112-memory-followup-steady-state-audit.md`
