# RESOLVED-2026-04-18-02 — Подтверждён cold reboot autostart backend `st112`

## Статус

- status: `resolved`
- дата закрытия: `2026-04-18`
- контейнер: `CT112` / `st112`
- источник: `OPEN-001`

## Что проверяли

- отдельный реальный reboot контейнера `CT112` после финальной стабилизации;
- автоподъём `pm2-root.service` и PM2-процессов без ручного recovery;
- локальную доступность портов `3000`, `3001`, `1881`;
- внешний `https://alice.golchomelab.kz/ping` после нового boot.

## Что подтверждено

- pre-check до reboot был снят в `2026-04-18T10:06:22Z`;
- до reboot boot time был `2026-04-18 05:58:33 UTC`;
- после reboot новый boot time стал `2026-04-18 10:07:13 UTC`;
- `pm2-root.service` после старта остался `active`, `enabled`;
- `pm2 ls` показал `yandex-home`, `golc-oauth`, `golc-nodered-api`, `pm2-logrotate` в `online`;
- `journalctl -u pm2-root -b` подтвердил запуск PM2 daemon, старт `pm2-logrotate` и restore bootstrap-процессов;
- порты `3000`, `3001`, `1881` слушались сразу после post-check;
- локальный `http://127.0.0.1:3000/ping` ответил `ok`;
- внешний `https://alice.golchomelab.kz/ping` ответил `ok` в `2026-04-18 10:07:47 GMT`.

## Вывод

- результат: `autostart confirmed`;
- ручной recovery после reboot не потребовался;
- риск отсутствия подтверждённого cold reboot-теста считается закрытым.

## Артефакты

- `reliiz/st112-open-001-precheck-output.txt`
- `reliiz/st112-open-001-external-precheck-output.txt`
- `reliiz/st112-open-001-postcheck-output.txt`
- `reliiz/st112-open-001-external-postcheck-output.txt`
- `reliiz/st112-open-001-reboot-sequence-output.txt`

## Связанные документы

- `../open-issues/OPEN-001-reboot-validation.md`
- `../01_CURRENT_STATUS.md`
- `../02_RISK_REGISTER.md`