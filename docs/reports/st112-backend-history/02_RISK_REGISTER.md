# Реестр замечаний и рисков backend `st112`

## Открытые замечания

| ID | Статус | Риск | Кратко | Файл |
| --- | --- | --- | --- | --- |
| OPEN-002 | open | высокий | Аудит подтвердил узкий memory headroom и steady-state swap usage около `56MiB`; нужна mitigation-мера по ресурсам | `open-issues/OPEN-002-memory-pressure.md` |
| OPEN-003 | open | средний | Критическая схема старта зависит от server-side bootstrap-файлов и актуального PM2 dump | `open-issues/OPEN-003-runtime-drift-on-server.md` |

## Следующая задача в работе очереди

- `OPEN-002` — приоритетная operational-задача для следующей сессии исправлений/проверок.

### Подготовленный следующий шаг

- для `OPEN-002` уже оформлен runbook: `2026-04-18-ct112-ram-swap-change-runbook.md`.

## Закрытые замечания

| ID | Статус | Что было | Файл |
| --- | --- | --- | --- |
| RESOLVED-2026-04-18-01 | resolved | Outage после reboot, цикл `pm2 resurrect`, переполнение логов, восстановление backend и автозапуска | `resolved/RESOLVED-2026-04-18-outage-recovery.md` |
| RESOLVED-2026-04-18-02 | resolved | Подтверждён отдельный cold reboot validation: backend поднялся сам, без ручного recovery | `resolved/RESOLVED-2026-04-18-02-reboot-validation.md` |

## Правило обновления

- пока проблема не исправлена — она остаётся в `open-issues/` и в таблице выше;
- после исправления запись переносится в раздел закрытых замечаний;
- если исправление частичное, статус остаётся `open`, а в карточке проблемы обновляется секция прогресса.
