# 2026-04-18 — verification после увеличения RAM/swap на `CT112`

## Зачем выполнялась проверка

После изменения ресурсов `CT112` нужно было подтвердить не только новые значения `free`/`swapon`, но и то, что:

- backend-suite на `st112` остаётся рабочим;
- новые лимиты переживают reboot контейнера;
- practical mitigation по `OPEN-002` реально снижает memory/swap pressure.

## Что было до reboot verification

Перед дополнительной проверкой через reboot было зафиксировано:

- `uptime -s`: `2026-04-18 10:07:13 UTC`;
- `free -m`: `512MiB total`, `132MiB used`, `238MiB free`, `379MiB available`;
- `swapon --show --bytes`: `1024MiB total`, `~51MiB used`;
- `pm2-root.service`: `active`, `enabled`;
- локальные health-check и внешний `https://alice.golchomelab.kz/ping` отвечали успешно.

Из-за того, что `uptime` не менялся после изменения ресурсов, оставалось operational-сомнение: лимиты уже применились, но ещё не были отдельно подтверждены через новый boot.

## Что сделали

- выполнили controlled reboot `st112`;
- дождались возврата SSH;
- повторно сняли memory/swap и health-check уже после нового boot.

## Что подтверждено после reboot

По post-reboot проверке:

- новый `uptime -s`: `2026-04-18 10:30:18 UTC`;
- `free -m`: `512MiB total`, `116MiB used`, `208MiB free`, `395MiB available`;
- `swapon --show --bytes`: `1024MiB total`, `0 used`;
- `pm2-root.service`: `active`, `enabled`;
- `pm2 ls`: `yandex-home`, `golc-oauth`, `golc-nodered-api`, `pm2-logrotate` = `online`;
- `http://127.0.0.1:3000/ping` -> `ok`;
- `POST http://127.0.0.1:3001/oauth/token` без данных -> `401 {"error":"invalid_client"}`;
- `http://127.0.0.1:1881/api/devices` с неправильным `x-token` -> `401 {"error":"unauthorized"}`;
- внешний `https://alice.golchomelab.kz/ping` -> `ok`.

## Сравнение с baseline до изменения ресурсов

Baseline из memory-audit до mitigation:

- `256MiB RAM`, `256MiB swap`;
- `~38MiB free RAM`;
- `~147MiB available RAM`;
- `~56MiB swap used` в steady state.

После изменения и reboot verification:

- `512MiB RAM`, `1024MiB swap`;
- `~208MiB free RAM`;
- `~395MiB available RAM`;
- `0 swap used` сразу после reboot и автоподъёма backend.

## Вывод

- увеличение ресурсов подтверждено фактически;
- новые лимиты пережили reboot;
- backend после reboot поднялся автоматически и остался рабочим;
- `OPEN-002` получил practical mitigation, подтверждённый прямой проверкой;
- риск можно считать **частично снятым**, но не полностью закрытым до дополнительного наблюдения в более длинном steady state.

## Артефакты

- `reliiz/st112-open-002-postchange-pre-reboot-output.txt`
- `reliiz/st112-open-002-postchange-pre-reboot-external-output.txt`
- `reliiz/st112-open-002-postchange-reboot-sequence-output.txt`
- `reliiz/st112-open-002-postreboot-check-now-output.txt`
- `reliiz/st112-open-002-postreboot-external-output.txt`