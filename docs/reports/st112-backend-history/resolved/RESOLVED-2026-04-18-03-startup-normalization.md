# RESOLVED-2026-04-18-03 — Startup normalization `st112` переведён на repo-managed artifacts

## Статус

- status: `resolved`
- дата закрытия: `2026-04-18`
- контейнер: `CT112` / `st112`
- источник: `OPEN-003`

## Что исправили

- добавили canonical startup artifacts в репозиторий;
- перенесли canonical startup files на live `st112`;
- пересобрали PM2 state из `infra/pm2/ecosystem.st112.config.cjs`;
- пересохранили `dump.pm2` уже на canonical startup paths;
- подтвердили reboot на новой схеме без ручного recovery.

## Что подтверждено

- `pm2-root.service` поднимается автоматически и остаётся `active`;
- `pm2-logrotate`, `yandex-home`, `golc-oauth`, `golc-nodered-api` присутствуют в PM2 после rollout и после reboot;
- `dump.pm2` хранит canonical exec paths для всех трёх backend-процессов;
- локальные проверки `3000`, `3001`, `1881` проходят успешно;
- внешний `https://alice.golchomelab.kz/ping` после reboot остаётся рабочим;
- новый `uptime -s` после verification-reboot: `2026-04-18 10:54:38`.

## Вывод

- результат: `repo-managed startup normalization confirmed`;
- server-side drift для схемы запуска backend считается закрытым;
- дальнейшие изменения startup-схемы теперь должны вестись через tracked artifacts в repo.

## Артефакты

- `../2026-04-18-st112-startup-normalization-rollout-plan.md`
- `../2026-04-18-st112-startup-normalization-verification.md`
- `../../../..\..\reliiz\st112-open-003-rollout-output.txt`
- `../../../..\..\reliiz\st112-open-003-postrollout-check-output.txt`
- `../../../..\..\reliiz\st112-open-003-reboot-sequence-output.txt`

## Связанные документы

- `../01_CURRENT_STATUS.md`
- `../02_RISK_REGISTER.md`
