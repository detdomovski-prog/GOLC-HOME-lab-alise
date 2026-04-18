# Индекс журнала стабильности `st112`

Этот индекс — главная точка входа для работы именно с backend контейнера `CT112` / `st112`.

## Структура папки

- `README.md` — краткое назначение папки и правила работы с ней;
- `00_INDEX.md` — навигация по разделам журнала;
- `01_CURRENT_STATUS.md` — текущее подтверждённое состояние backend;
- `02_RISK_REGISTER.md` — список замечаний и рисков, требующих внимания;
- `open-issues/` — отдельные открытые замечания, которые ещё не исправлены;
- `resolved/` — закрытые инциденты и завершённые исправления;
- `2026-04-18-st112-outage-recovery.md` — подробный первичный отчёт по крупному инциденту 2026-04-18.

## Порядок работы дальше

1. Новое замечание по `st112` оформляется отдельным файлом в `open-issues/`.
2. В `02_RISK_REGISTER.md` добавляется короткая строка со статусом и ссылкой.
3. После фактического исправления создаётся или обновляется документ в `resolved/`.
4. В `01_CURRENT_STATUS.md` обновляется только подтверждённое текущее состояние.

## Текущие разделы

- `01_CURRENT_STATUS.md`
- `02_RISK_REGISTER.md`
- `resolved/RESOLVED-2026-04-18-outage-recovery.md`
- `resolved/RESOLVED-2026-04-18-02-reboot-validation.md`
- `resolved/RESOLVED-2026-04-18-03-startup-normalization.md`
- `resolved/RESOLVED-2026-04-18-04-memory-pressure-mitigated.md`
- `2026-04-18-st112-startup-normalization-rollout-plan.md`
- `2026-04-18-st112-startup-normalization-verification.md`
- `2026-04-18-st112-memory-followup-steady-state-audit.md`
