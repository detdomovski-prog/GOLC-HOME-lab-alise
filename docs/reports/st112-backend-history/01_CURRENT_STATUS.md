# Текущее состояние backend `st112`

Статус ниже отражает только то, что уже было подтверждено прямой проверкой.

## Подтверждено рабочим

- `pm2-root.service` = `enabled`, `active`;
- процессы `yandex-home`, `golc-oauth`, `golc-nodered-api`, `pm2-logrotate` находятся в `online`;
- порты `3000`, `3001`, `1881` слушаются;
- `http://127.0.0.1:3000/ping` отвечает `ok`;
- `POST http://127.0.0.1:3001/oauth/token` без данных отвечает `{"error":"invalid_client"}`;
- `http://127.0.0.1:1881/api/devices` с неправильным `x-token` отвечает `{"error":"unauthorized"}`;
- `https://alice.golchomelab.kz/ping` отвечает `ok`.

## Последняя прямая проверка

- дата: `2026-04-18`
- host: `yandex-backend`
- uptime на момент post-check: около `20с`
- boot time: `2026-04-18 10:07:13 UTC`
- тип проверки: `успешный cold reboot validation`

## Текущие ограничения

- контейнер работает в очень тесной памяти (`256MiB RAM`, значимая загрузка swap);
- схема автозапуска зависит от server-side bootstrap-файлов и актуального `dump.pm2`.

## Следующая подтверждаемая задача

- следующей operational-задачей считается `OPEN-002` — анализ и снижение memory/swap pressure.
