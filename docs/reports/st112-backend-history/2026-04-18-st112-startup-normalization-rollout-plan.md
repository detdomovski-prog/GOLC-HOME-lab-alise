# 2026-04-18 — rollout-plan для canonical startup artifacts на `st112`

## Цель

Этот rollout-plan нужен, чтобы перевести `st112` от server-only startup-схемы к repo-managed canonical startup artifacts без потери текущей рабочей доступности.

## Что уже подготовлено в repo

Canonical startup artifacts теперь добавлены в репозиторий:

- `bootstrap-yandex-home.js`
- `backend/oauth/bootstrap-oauth.js`
- `backend/nodered-api/bootstrap-nodered-api.js`
- `infra/systemd/pm2-root.service.d/override.conf`
- `infra/pm2/ecosystem.st112.config.cjs`

Их назначение:

- bootstrap-файлы фиксируют repo-managed схему runtime-инициализации;
- systemd override фиксирует canonical-версию параметров `pm2-root.service`;
- PM2 ecosystem даёт понятный способ пересобрать `pm2` state без ручной магии вокруг live-only запуска.

## Что этот rollout НЕ делает

- не меняет product-логику backend;
- не меняет runtime-секреты;
- не предполагает ручное редактирование `dump.pm2`;
- не удаляет live startup artifacts до подтверждения работоспособности repo-managed версии.

## Шаг 1. Pre-check на `st112`

Перед rollout сохранить текущее состояние:

```bash
systemctl is-active pm2-root
systemctl is-enabled pm2-root
pm2 ls
pm2 jlist | grep -o '"name":"[^"]*"'
ls -l /root/.pm2/dump.pm2
curl -sS -i http://127.0.0.1:3000/ping
curl -sS -i -X POST http://127.0.0.1:3001/oauth/token
curl -sS -i -H 'x-token: invalid' http://127.0.0.1:1881/api/devices
curl -sS -i https://alice.golchomelab.kz/ping
```

## Шаг 2. Backup server-side startup artifacts

До замены файлов сохранить точку возврата:

```bash
mkdir -p /opt/GOLC-HOME-lab-alise/.backup-startup-normalization-$(date -u +%Y%m%d-%H%M%S)
```

Скопировать туда:

```bash
cp /opt/GOLC-HOME-lab-alise/bootstrap-yandex-home.js <backup-dir>/
cp /opt/GOLC-HOME-lab-alise/backend/oauth/bootstrap-oauth.js <backup-dir>/
cp /opt/GOLC-HOME-lab-alise/backend/nodered-api/bootstrap-nodered-api.js <backup-dir>/
cp /etc/systemd/system/pm2-root.service.d/override.conf <backup-dir>/
cp /root/.pm2/dump.pm2 <backup-dir>/
```

## Шаг 3. Copy canonical files from repo to `st112`

Нужно перенести на сервер именно repo-managed canonical-файлы:

- `bootstrap-yandex-home.js` -> `/opt/GOLC-HOME-lab-alise/bootstrap-yandex-home.js`
- `backend/oauth/bootstrap-oauth.js` -> `/opt/GOLC-HOME-lab-alise/backend/oauth/bootstrap-oauth.js`
- `backend/nodered-api/bootstrap-nodered-api.js` -> `/opt/GOLC-HOME-lab-alise/backend/nodered-api/bootstrap-nodered-api.js`
- `infra/systemd/pm2-root.service.d/override.conf` -> `/etc/systemd/system/pm2-root.service.d/override.conf`
- `infra/pm2/ecosystem.st112.config.cjs` -> `/opt/GOLC-HOME-lab-alise/infra/pm2/ecosystem.st112.config.cjs`

После копирования на сервере проверить синтаксис:

```bash
node --check /opt/GOLC-HOME-lab-alise/bootstrap-yandex-home.js
node --check /opt/GOLC-HOME-lab-alise/backend/oauth/bootstrap-oauth.js
node --check /opt/GOLC-HOME-lab-alise/backend/nodered-api/bootstrap-nodered-api.js
node --check /opt/GOLC-HOME-lab-alise/infra/pm2/ecosystem.st112.config.cjs
```

## Шаг 4. Controlled PM2 normalization

После копирования canonical файлов не редактировать `dump.pm2` вручную.

Вместо этого:

```bash
systemctl stop pm2-root
pm2 kill
pm2 start /opt/GOLC-HOME-lab-alise/infra/pm2/ecosystem.st112.config.cjs
pm2 save
systemctl daemon-reload
systemctl start pm2-root
```

Смысл этого шага:

- пересобрать live PM2 state из repo-managed ecosystem;
- затем сохранить новый `dump.pm2` уже из canonical startup definition.

## Шаг 5. Post-change health-check

Сразу после normalization проверить:

```bash
systemctl status pm2-root --no-pager
pm2 ls
curl -sS -i http://127.0.0.1:3000/ping
curl -sS -i -X POST http://127.0.0.1:3001/oauth/token
curl -sS -i -H 'x-token: invalid' http://127.0.0.1:1881/api/devices
curl -sS -i https://alice.golchomelab.kz/ping
```

## Шаг 6. Reboot verification

После успешного post-change health-check отдельно подтвердить reboot path:

```bash
systemctl reboot
```

После возврата контейнера проверить:

```bash
uptime -s
systemctl is-active pm2-root
pm2 ls
curl -sS -i http://127.0.0.1:3000/ping
curl -sS -i https://alice.golchomelab.kz/ping
```

## Критерии успеха

Rollout можно считать успешным, если одновременно выполнено всё ниже:

- canonical bootstrap-файлы и override реально заменены на server-side версии;
- `pm2` пересобран из `infra/pm2/ecosystem.st112.config.cjs`;
- `pm2 save` сохранил новый рабочий `dump.pm2`;
- backend и внешний `ping` остаются рабочими;
- reboot проходит без ручного recovery;
- startup knowledge после этого уже восстанавливается из repo-managed artifacts, а не только из старого live-state.

## Rollback

Если normalization даёт регрессию:

1. остановить `pm2-root`;
2. вернуть bootstrap-файлы, override и `dump.pm2` из backup-dir;
3. выполнить `systemctl daemon-reload`;
4. запустить `pm2-root` снова;
5. повторно проверить локальные и внешний health-check.

## Следующий шаг после rollout

После успешного rollout `OPEN-003` можно будет перевести из стадии «audit / normalization pending» в стадию «repo-managed startup normalization confirmed».