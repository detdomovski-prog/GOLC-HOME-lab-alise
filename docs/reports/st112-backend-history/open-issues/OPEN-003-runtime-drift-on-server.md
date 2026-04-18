# OPEN-003 — Server-side drift в схеме запуска backend

## Статус

- status: `open`
- приоритет: `medium`
- контейнер: `CT112` / `st112`
- тип: `подтверждённый operational drift`

## Суть замечания

Текущая рабочая схема старта backend завязана не только на код репозитория, но и на server-side файлы и состояние контейнера:

- bootstrap-файлы на самом сервере;
- актуальный `/root/.pm2/dump.pm2`;
- systemd override для `pm2-root.service`.

## Что подтвердил аудит `2026-04-18`

Подробный отчёт: `../2026-04-18-st112-runtime-drift-audit.md`.

Аудит подтвердил следующее:

- в репозитории отсутствуют `bootstrap-*.js`, которые реально используются на `st112`;
- в репозитории отсутствует текущий `pm2-root.service` override;
- `pm2 describe` и `dump.pm2` показывают, что все три backend-процесса стартуют именно через server-side bootstrap-файлы;
- `bootstrap-oauth.js` содержит дополнительную runtime-инициализацию env/fallback-переменных, то есть drift затрагивает не только путь запуска, но и поведение старта;
- `/root/.pm2/dump.pm2` остаётся критической server-side точкой зависимости.

## Что уже подготовлено для normalization

В репозитории уже добавлены canonical startup artifacts:

- `bootstrap-yandex-home.js`
- `backend/oauth/bootstrap-oauth.js`
- `backend/nodered-api/bootstrap-nodered-api.js`
- `infra/systemd/pm2-root.service.d/override.conf`
- `infra/pm2/ecosystem.st112.config.cjs`

Также подготовлен отдельный rollout-plan:

- `../2026-04-18-st112-startup-normalization-rollout-plan.md`

## Почему это важно

Если серверная конфигурация начнёт расходиться с ожидаемой схемой проекта, то:

- backend можно будет случайно сломать при следующих изменениях;
- часть знаний останется только в live-состоянии контейнера;
- новый инцидент будет сложнее воспроизвести и чинить.

## Что уже подтверждено

- текущая server-side схема сейчас работает;
- backend поднимается и отвечает;
- история инцидента зафиксирована документально;
- startup-артефакты и их хэши сняты отдельным drift-аудитом.

## Что остаётся риском

- будущие правки могут затронуть репозиторий, но не затронуть нужные server-side файлы;
- после следующего ручного вмешательства состояние сервера может стать менее предсказуемым.

## Практический вывод

Это уже не просто “возможный риск”, а подтверждённый technical debt в схеме запуска:

- текущая схема рабочая;
- но она не полностью восстанавливается из одного только репозитория;
- без normalization в repo это знание останется привязанным к live-state `st112`.

## Предлагаемый план снижения риска

1. Сверить canonical startup artifacts из repo с текущими server-side файлами.
2. Выполнить controlled rollout по `../2026-04-18-st112-startup-normalization-rollout-plan.md`.
3. Пересобрать `pm2` state из `infra/pm2/ecosystem.st112.config.cjs` и пересохранить `dump.pm2`.
4. Подтвердить reboot без drift между repo и startup-схемой на сервере.

## На чём остановились

Canonical startup artifacts и rollout-plan уже подготовлены в repo; следующий практический шаг — controlled rollout этой схемы на `st112`.
