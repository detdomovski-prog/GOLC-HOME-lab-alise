# 2026-04-18 — audit server-side runtime drift на `st112`

## Зачем выполнялся аудит

После стабилизации backend стало ясно, что текущая рабочая схема запуска зависит не только от файлов репозитория, но и от live-состояния контейнера `CT112`.

Цель аудита:

- точно перечислить, какие startup-артефакты существуют только на сервере;
- подтвердить, как именно `pm2-root` сейчас поднимает backend;
- определить, что нужно нормализовать, чтобы знание о рабочей схеме не оставалось только в live-state.

## Что подтвердилось фактически

### 1. Repo и live startup-схема сейчас не совпадают полностью

По поиску в workspace:

- файлов `bootstrap-*.js` в репозитории нет;
- `override.conf` для `pm2-root.service` в репозитории тоже нет.

При этом на сервере присутствуют и используются:

- `/opt/GOLC-HOME-lab-alise/bootstrap-yandex-home.js`
- `/opt/GOLC-HOME-lab-alise/backend/oauth/bootstrap-oauth.js`
- `/opt/GOLC-HOME-lab-alise/backend/nodered-api/bootstrap-nodered-api.js`
- `/etc/systemd/system/pm2-root.service.d/override.conf`
- `/root/.pm2/dump.pm2`

### 2. PM2 реально стартует процессы через bootstrap-файлы

`pm2 describe` и `dump.pm2` подтвердили следующие entrypoints:

- `yandex-home` -> `/opt/GOLC-HOME-lab-alise/bootstrap-yandex-home.js`
- `golc-oauth` -> `/opt/GOLC-HOME-lab-alise/backend/oauth/bootstrap-oauth.js`
- `golc-nodered-api` -> `/opt/GOLC-HOME-lab-alise/backend/nodered-api/bootstrap-nodered-api.js`

Это значит, что реальная схема старта уже не равна простой модели:

- `node app.js`
- `node backend/oauth/server.js`
- `node backend/nodered-api/server.js`

### 3. Bootstrap-файлы содержат runtime-логику, а не просто обёртку

Подтверждённое содержимое server-side bootstrap-слоя:

- `bootstrap-yandex-home.js` загружает root `.env`, затем `app.js`;
- `bootstrap-oauth.js` загружает root `.env` и `backend/oauth/.env`, а также выставляет fallback-переменные `SMART_HOME_URL`, `SMART_HOME_TOKEN`, `SMART_HOME_INTERNAL_TOKEN`;
- `bootstrap-nodered-api.js` загружает `backend/nodered-api/.env`, затем `server.js`.

То есть drift находится не только в “способе запуска”, но и в фактической runtime-инициализации окружения.

### 4. `dump.pm2` — это отдельная точка зависимости и накопления live-state

Подтверждено:

- `/root/.pm2/dump.pm2` существует и используется `pm2 resurrect`;
- файл был пересохранён в ходе outage recovery и остаётся частью текущей рабочей схемы;
- `dump.pm2` хранит не только пути к entrypoint, но и snapshot runtime-env PM2.

Это важно, потому что:

- любая ручная правка live PM2 state может закрепиться в `dump.pm2`;
- часть operational-знания остаётся в серверном snapshot, а не в repo-managed конфигурации.

### 5. `pm2-root.service` зависит от server-side override

На сервере подтверждён файл:

- `/etc/systemd/system/pm2-root.service.d/override.conf`

Текущее содержимое:

- `RemainAfterExit=yes`
- `TimeoutStartSec=180`
- `TimeoutStopSec=60`

Даже если override небольшой, это всё равно часть критической схемы восстановления после reboot, и сейчас она не отслеживается в репозитории.

## Почему это operational-риск

Текущая схема работает, но она слабо переносима:

- новый инженер не восстановит её только по репозиторию;
- часть старта backend зависит от файлов, которых в repo нет;
- `dump.pm2` может тихо консервировать live-настройки и переменные;
- любое частичное ручное вмешательство рискует снова разорвать связь между repo и runtime.

## Что уже хорошо

- текущий live-state рабочий и уже пережил reboot;
- `pm2-root` успешно восстанавливает backend;
- все server-side startup-артефакты теперь хотя бы перечислены и зафиксированы документально.

## Предлагаемый план снижения drift

### Этап 1 — canonical startup artifacts в repo

Следующим безопасным шагом стоит сделать repo-managed копии текущей схемы запуска:

- добавить canonical bootstrap-файлы в репозиторий;
- добавить текстовый canonical-вариант systemd override;
- документально связать эти файлы с `pm2-root` и `dump.pm2`.

### Этап 2 — repo-managed PM2 startup definition

После этого желательно уйти от “магического” server-only состояния к явной схеме:

- либо через `ecosystem.config.*`;
- либо через repo-managed start/restore script;
- либо через документированную команду пересборки PM2 state из repo-managed артефактов.

### Этап 3 — controlled normalization on server

Только после появления canonical-файлов в repo:

- сравнить server-side bootstrap-файлы с repo-версией;
- безопасно обновить их на `st112`;
- пересохранить `dump.pm2` уже из repo-managed схемы;
- подтвердить reboot без расхождения.

## Чего не стоит делать сразу

- не удалять текущие bootstrap-файлы до появления repo-managed замены;
- не редактировать `dump.pm2` вручную без отдельного rollback-path;
- не смешивать normalization startup-схемы с product-изменениями backend-кода.

## Вывод

`OPEN-003` подтверждён как реальный operational drift, а не теоретический риск.

Сейчас это не авария, а технический долг в startup-схеме:

- backend жив и восстановим;
- но способ восстановления зависит от server-side артефактов, не закреплённых в repo.

Следующий практический шаг: подготовить repo-managed canonical startup artifacts и отдельный runbook по их controlled rollout на `st112`.

## Артефакты

- `reliiz/st112-open-003-drift-audit-output.txt`