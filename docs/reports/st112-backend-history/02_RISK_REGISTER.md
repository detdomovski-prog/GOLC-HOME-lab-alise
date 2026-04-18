# Реестр замечаний и рисков backend `st112`

## Открытые замечания

| ID | Статус | Риск | Кратко | Файл |
| --- | --- | --- | --- | --- |
| OPEN-002 | open | высокий | Mitigation по ресурсам уже применён и подтверждён reboot-проверкой, но карточка остаётся открытой до дополнительного steady-state наблюдения | `open-issues/OPEN-002-memory-pressure.md` |
| OPEN-003 | open | средний | Canonical startup artifacts уже добавлены в repo, но live `st112` ещё не переведён на repo-managed startup normalization | `open-issues/OPEN-003-runtime-drift-on-server.md` |

## Следующая задача в работе очереди

- `OPEN-002` — приоритетная operational-задача для следующей сессии исправлений/проверок.

### Подготовленный следующий шаг

- для `OPEN-002` runbook уже выполнен по сути; следующий шаг — повторный steady-state audit после периода наблюдения.

## Закрытые замечания

| ID | Статус | Что было | Файл |
| --- | --- | --- | --- |
| RESOLVED-2026-04-18-01 | resolved | Outage после reboot, цикл `pm2 resurrect`, переполнение логов, восстановление backend и автозапуска | `resolved/RESOLVED-2026-04-18-outage-recovery.md` |
| RESOLVED-2026-04-18-02 | resolved | Подтверждён отдельный cold reboot validation: backend поднялся сам, без ручного recovery | `resolved/RESOLVED-2026-04-18-02-reboot-validation.md` |

## Правило обновления

- пока проблема не исправлена — она остаётся в `open-issues/` и в таблице выше;
- после исправления запись переносится в раздел закрытых замечаний;
- если исправление частичное, статус остаётся `open`, а в карточке проблемы обновляется секция прогресса.
