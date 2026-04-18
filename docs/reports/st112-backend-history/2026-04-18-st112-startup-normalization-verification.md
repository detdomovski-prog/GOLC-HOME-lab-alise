# 2026-04-18 — подтверждение startup normalization на `st112`

## Что было выполнено

На `st112` был выполнен controlled rollout repo-managed startup artifacts:

- `bootstrap-yandex-home.js`
- `backend/oauth/bootstrap-oauth.js`
- `backend/nodered-api/bootstrap-nodered-api.js`
- `infra/pm2/ecosystem.st112.config.cjs`
- `infra/systemd/pm2-root.service.d/override.conf`

После этого `pm2` был пересобран из canonical ecosystem, сохранён через `pm2 save`, а затем отдельно подтверждён reboot path.

## Что подтверждено после rollout

- `pm2-root.service` остался `active`;
- `pm2-logrotate`, `yandex-home`, `golc-oauth`, `golc-nodered-api` присутствуют в `pm2 jlist`;
- `dump.pm2` теперь указывает на canonical startup paths:
  - `yandex-home` -> `/opt/GOLC-HOME-lab-alise/bootstrap-yandex-home.js`
  - `golc-oauth` -> `/opt/GOLC-HOME-lab-alise/backend/oauth/bootstrap-oauth.js`
  - `golc-nodered-api` -> `/opt/GOLC-HOME-lab-alise/backend/nodered-api/bootstrap-nodered-api.js`
- локальный `http://127.0.0.1:3000/ping` отвечает `ok`;
- `POST http://127.0.0.1:3001/oauth/token` без данных отвечает `{"error":"invalid_client"}`;
- `http://127.0.0.1:1881/api/devices` с неверным `x-token` отвечает `{"error":"unauthorized"}`;
- внешний `https://alice.golchomelab.kz/ping` отвечает `ok`.

## Что подтверждено после reboot

- reboot был инициирован после post-rollout precheck;
- новый `uptime -s`: `2026-04-18 10:54:38`;
- после reboot `pm2-root.service` снова `active`;
- postreboot-check повторно подтвердил локальные и внешний health-check;
- canonical exec paths в `dump.pm2` сохранились и после reboot.

## Вывод

`OPEN-003` можно считать закрытым:

- startup normalization теперь закреплён в repo-managed artifacts;
- live `st112` уже переведён на эту схему;
- reboot path подтверждён на новой startup-конфигурации.

## Артефакты

- `reliiz/st112-open-003-rollout-output.txt`
- `reliiz/st112-open-003-postrollout-check-output.txt`
- `reliiz/st112-open-003-reboot-sequence-output.txt`
- `reliiz/st112-open-003-postreboot-check.shcmd`
- `reliiz/st112-open-003-uptime-only.shcmd`
