# Runbook — увеличение RAM/swap для `CT112` / `st112`

## Назначение

Этот runbook описывает точную operational-процедуру для следующего шага по `OPEN-002`:

- увеличить ресурсы LXC-контейнера `CT112` на Proxmox-стороне;
- не выполнять внутри контейнера непроверенные memory-тюнинги Node.js;
- после изменения ресурсов подтвердить, что backend `st112` по-прежнему поднимается автоматически и имеет больший запас по памяти.

## Когда применять

Применять этот runbook, если подтверждены оба факта:

- на `st112` steady-state swap usage уже есть даже без аварийной нагрузки;
- следующий выбранный mitigation-path — именно увеличение RAM/swap контейнера, а не переработка runtime-схемы.

## Где выполняется изменение

Ключевое правило:

- изменение RAM/swap делается **на Proxmox host**, где живёт LXC `CT112`;
- внутри самого `CT112` меняются только проверки, но не лимиты контейнера.

## Целевые значения

Минимально рекомендуемый вариант:

- RAM: `512MiB`
- swap: `512MiB`

Предпочтительный вариант при отсутствии ограничений стенда:

- RAM: `512MiB`
- swap: `1024MiB`

## Preconditions

Перед началом должно быть подтверждено:

- `st112` сейчас отвечает по SSH;
- `pm2-root.service` = `active`, `enabled`;
- `https://alice.golchomelab.kz/ping` = `ok`;
- текущий baseline уже сохранён в `2026-04-18-st112-memory-swap-audit.md`.

## Артефакты, которые нужно сохранить

До изменения:

- pre-check состояния backend;
- текущие лимиты контейнера на Proxmox (`pct config 112`);
- текущее состояние памяти в `CT112`.

После изменения:

- обновлённый `pct config 112`;
- post-boot health-check backend;
- повторный memory/swap audit;
- итоговый вывод: уменьшился ли steady-state swap usage.

## Шаг 1. Pre-check на `st112`

Снять и сохранить перед остановкой:

```bash
systemctl is-active pm2-root
systemctl is-enabled pm2-root
pm2 ls
free -m
swapon --show --bytes
curl -sS -i http://127.0.0.1:3000/ping
curl -sS -i -X POST http://127.0.0.1:3001/oauth/token
curl -sS -i -H 'x-token: invalid' http://127.0.0.1:1881/api/devices
```

Снаружи контейнера также сохранить:

```bash
curl -sS -i https://alice.golchomelab.kz/ping
```

## Шаг 2. Pre-check на Proxmox host

На Proxmox host перед изменением сохранить конфигурацию контейнера:

```bash
pct status 112
pct config 112
```

Отдельно зафиксировать текущие значения `memory` и `swap` в журнале изменения.

## Шаг 3. Контролируемая остановка `CT112`

Чтобы не полагаться на hot-change поведения LXC, использовать controlled restart path:

```bash
pct shutdown 112
```

Если контейнер не остановился штатно за разумное время — отдельно зафиксировать это как отклонение, но не прыгать сразу к дальнейшим правкам без записи результата.

Проверка после shutdown:

```bash
pct status 112
```

Ожидаемое состояние: `stopped`.

## Шаг 4. Изменение RAM/swap на Proxmox host

Для минимального рекомендуемого варианта:

```bash
pct set 112 -memory 512 -swap 512
```

Для варианта с более комфортным swap:

```bash
pct set 112 -memory 512 -swap 1024
```

Сразу после этого повторно сохранить конфиг:

```bash
pct config 112
```

## Шаг 5. Старт контейнера

Запустить контейнер снова:

```bash
pct start 112
pct status 112
```

После возврата `running` дождаться SSH и не делать ручной recovery до первой прямой проверки.

## Шаг 6. Post-boot проверка на `st112`

После старта контейнера проверить:

```bash
uptime -s
systemctl is-active pm2-root
systemctl is-enabled pm2-root
systemctl status pm2-root --no-pager
pm2 ls
free -m
swapon --show --bytes
curl -sS -i http://127.0.0.1:3000/ping
curl -sS -i -X POST http://127.0.0.1:3001/oauth/token
curl -sS -i -H 'x-token: invalid' http://127.0.0.1:1881/api/devices
```

И отдельной внешней проверкой:

```bash
curl -sS -i https://alice.golchomelab.kz/ping
```

## Шаг 7. Повторный memory/swap audit

После успешного post-boot health-check повторить короткий аудит:

```bash
free -m
swapon --show --bytes
vmstat 1 5
ps -eo pid,ppid,user,comm,rss,vsz,%mem,%cpu,args --sort=-rss | head -n 20
systemctl status pm2-root --no-pager
```

Смысл этого шага:

- подтвердить, что лимиты реально изменились;
- увидеть, уменьшился ли steady-state swap usage;
- зафиксировать новый baseline уже после mitigation.

## Критерии успеха

Процедура считается успешной, если одновременно выполнено всё ниже:

- `pct config 112` показывает новые значения `memory` и `swap`;
- `CT112` после restart возвращается в `running`;
- `pm2-root.service` в контейнере остаётся `active`;
- `yandex-home`, `golc-oauth`, `golc-nodered-api`, `pm2-logrotate` = `online`;
- локальный и внешний health-check проходят;
- по повторному memory-audit steady-state swap usage снижается заметно относительно baseline `~56MiB`.

## Что считается неуспехом

Неуспехом считать любой из сценариев:

- контейнер не стартует после `pct set`;
- backend не поднимается автоматически;
- внешний `ping` не возвращается в `ok`;
- RAM/swap изменены, но поведение backend ухудшилось;
- swap usage не меняется вовсе и появляются новые признаки деградации.

## Rollback

Если после изменения ресурсов возникает деградация, rollback делать также на Proxmox host:

Пример возврата к прежним значениям:

```bash
pct shutdown 112
pct set 112 -memory 256 -swap 256
pct start 112
```

После rollback выполнить тот же post-boot health-check и зафиксировать, что именно ухудшилось на увеличенных ресурсах.

## Важные запреты в рамках этого runbook

- не совмещать изменение LXC-ресурсов с деплоем backend-кода;
- не править одновременно `pm2`, systemd override и LXC limits в одной операции;
- не считать задачу закрытой без повторного memory-audit после изменения ресурсов.

## Связанные документы

- `open-issues/OPEN-002-memory-pressure.md`
- `2026-04-18-st112-memory-swap-audit.md`
- `01_CURRENT_STATUS.md`
- `02_RISK_REGISTER.md`