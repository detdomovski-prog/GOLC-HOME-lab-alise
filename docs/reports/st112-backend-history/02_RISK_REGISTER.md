# Реестр замечаний и рисков backend `st112`

## Открытые замечания

- на текущий момент отдельных открытых замечаний по backend `st112` не зафиксировано.

## Следующая задача в работе очереди

- новых открытых задач в очереди сейчас нет.

### Подготовленный следующий шаг

- следующая работа возможна уже как плановое наблюдение: периодический health-check, лог-контроль и повторные аудиты по необходимости.

## Закрытые замечания

| ID | Статус | Что было | Файл |
| --- | --- | --- | --- |
| RESOLVED-2026-04-18-01 | resolved | Outage после reboot, цикл `pm2 resurrect`, переполнение логов, восстановление backend и автозапуска | `resolved/RESOLVED-2026-04-18-outage-recovery.md` |
| RESOLVED-2026-04-18-02 | resolved | Подтверждён отдельный cold reboot validation: backend поднялся сам, без ручного recovery | `resolved/RESOLVED-2026-04-18-02-reboot-validation.md` |
| RESOLVED-2026-04-18-03 | resolved | Startup normalization выполнен, `dump.pm2` переведён на canonical startup paths, reboot на новой схеме подтверждён | `resolved/RESOLVED-2026-04-18-03-startup-normalization.md` |
| RESOLVED-2026-04-18-04 | resolved | Memory/swap pressure снят: mitigation подтверждён reboot-проверкой и follow-up steady-state audit без swap usage | `resolved/RESOLVED-2026-04-18-04-memory-pressure-mitigated.md` |

## Правило обновления

- пока проблема не исправлена — она остаётся в `open-issues/` и в таблице выше;
- после исправления запись переносится в раздел закрытых замечаний;
- если исправление частичное, статус остаётся `open`, а в карточке проблемы обновляется секция прогресса.
