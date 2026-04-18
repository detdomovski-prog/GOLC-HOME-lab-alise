# 2026-04-18 — follow-up steady-state audit памяти `st112`

## Зачем выполнялся этот замер

После увеличения ресурсов и последующей reboot-проверки по `OPEN-002` оставался последний открытый вопрос: держится ли улучшение не только сразу после boot, но и в более длинном steady state.

Для этого был снят отдельный follow-up audit после более длительного uptime на той же уже нормализованной startup-схеме `st112`.

## Когда снимался аудит

- время аудита: `2026-04-18T12:25:34Z`;
- `uptime -s`: `2026-04-18 10:54:38 UTC`;
- на момент замера backend работал примерно `90` минут после reboot verification startup normalization.

## Что подтверждено

### Память и swap

По `free -m`:

- RAM total: `512MiB`;
- RAM used: `160MiB`;
- RAM free: `45MiB`;
- RAM buff/cache: `306MiB`;
- RAM available: `351MiB`;
- swap total: `1024MiB`;
- swap used: `0MiB`.

По `/proc/meminfo`:

- `MemTotal`: `524288 kB`;
- `MemFree`: `47912 kB`;
- `MemAvailable`: `361337 kB`;
- `SwapTotal`: `1048576 kB`;
- `SwapFree`: `1048576 kB`.

По `swapon --show --bytes`:

- swap size: `1073741824` bytes;
- swap used: `0` bytes.

### PM2 и RSS-потребление

По `systemctl show pm2-root -p MemoryCurrent`:

- `pm2-root.service` занимал около `290631680` bytes (`~277MiB`) вместе со стеком PM2 и дочерними процессами.

Крупнейшие RSS-процессы на момент замера:

- `golc-oauth`: `72648 kB`;
- `yandex-home`: `72456 kB`;
- `pm2-logrotate`: `68084 kB`;
- `PM2 God Daemon`: `62136 kB`;
- `golc-nodered-api`: `57692 kB`.

### Признаки OOM и доступность

- в `journalctl -b` явных OOM-сообщений не найдено;
- `pm2-root.service` = `active`;
- `pm2 ls` показывает `yandex-home`, `golc-oauth`, `golc-nodered-api`, `pm2-logrotate` в `online`;
- `http://127.0.0.1:3000/ping` -> `ok`;
- `POST http://127.0.0.1:3001/oauth/token` без данных -> `{"error":"invalid_client"}`;
- `http://127.0.0.1:1881/api/devices` с неправильным `x-token` -> `{"error":"unauthorized"}`;
- `https://alice.golchomelab.kz/ping` -> `ok`.

## Сравнение с прошлыми замерами

### Baseline до mitigation

- `256MiB RAM`, `256MiB swap`;
- `~38MiB free RAM`;
- `~147MiB available RAM`;
- `~56MiB swap used` уже в steady state.

### Сразу после post-change reboot verification

- `512MiB RAM`, `1024MiB swap`;
- `~208MiB free RAM`;
- `~395MiB available RAM`;
- `0 swap used` сразу после reboot.

### Follow-up steady state

- `512MiB RAM`, `1024MiB swap`;
- `~45MiB free RAM`;
- `~351MiB available RAM`;
- `0 swap used` спустя примерно `90` минут steady state.

Ключевой вывод: free RAM без cache снова не выглядит большой, но это уже не сопровождается swap pressure, а `MemAvailable` остаётся существенно выше baseline.

## Вывод

Mitigation по `OPEN-002` можно считать подтверждённым и достаточным для закрытия риска:

- лимиты памяти и swap реально применены;
- улучшение пережило reboot;
- улучшение сохранилось и в follow-up steady state;
- swap pressure исчез не только сразу после boot, но и спустя более длинное рабочее окно;
- backend и внешняя доступность остаются нормальными.

## Артефакты

- `reliiz/st112-open-002-followup-audit-output.txt`
- `reliiz/st112-open-002-followup-audit.shcmd`
