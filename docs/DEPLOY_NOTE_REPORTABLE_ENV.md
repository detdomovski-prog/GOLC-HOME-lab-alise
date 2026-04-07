# Deploy note: reportable env for `yandex-home`

> Внимание: этот файл содержит живой OAuth token. Не публиковать наружу и не коммитить в публичные репозитории без редактирования.

## Для чего это нужно

Эти переменные нужны, чтобы у `yandex-home` работали:

- мгновенные обновления состояния в Яндексе через `callback/state`
- push команд из backend в `Node-RED`

## Рабочие значения

```bash
export NODERED_URL=http://192.168.0.59:1880
export YANDEX_REPORTABLE_SKILL_ID=ec6a442d-12e1-48fa-8496-6fc38888a5b1
export YANDEX_REPORTABLE_USER_ID=test-user
export YANDEX_REPORTABLE_TOKEN=y0__xDwyMPNARij9xMg9oal7xaZM6MdGAs2yl3zC1JEfh5ud20nZw
```

## Применить в `pm2`

```bash
pm2 restart 0 --update-env
pm2 env 0 | grep -E "YANDEX_REPORTABLE_SKILL_ID|YANDEX_REPORTABLE_USER_ID|YANDEX_REPORTABLE_TOKEN|NODERED_URL"
```

Ожидаемый результат:

```bash
NODERED_URL: http://192.168.0.59:1880
YANDEX_REPORTABLE_USER_ID: test-user
YANDEX_REPORTABLE_SKILL_ID: ec6a442d-12e1-48fa-8496-6fc38888a5b1
YANDEX_REPORTABLE_TOKEN: y0__xDwyMPNARij9xMg9oal7xaZM6MdGAs2yl3zC1JEfh5ud20nZw
```

## Чтобы не слетало после reboot

```bash
pm2 save
pm2 startup systemd -u root --hp /root
systemctl enable pm2-root
systemctl status pm2-root --no-pager
```

## Если потом меняются env

После любых изменений `NODERED_URL` или `YANDEX_REPORTABLE_*` всегда выполнять:

```bash
pm2 restart 0 --update-env
pm2 save
```

## Быстрая проверка после перезагрузки сервера

```bash
pm2 env 0 | grep -E "YANDEX_REPORTABLE_SKILL_ID|YANDEX_REPORTABLE_USER_ID|YANDEX_REPORTABLE_TOKEN|NODERED_URL"
pm2 status
pm2 logs 0 --lines 20
```
