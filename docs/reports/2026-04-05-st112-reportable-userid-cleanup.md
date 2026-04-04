# 2026-04-05 — st112 reportable user cleanup

## Контекст

На `st112` backend `yandex-home` продолжал держать legacy-настройку `YANDEX_REPORTABLE_USER_ID=test-user`.
После перехода live-стенда на реальный owner scope `431023216` это ломало reportable callback path:

- backend быстро доходил до `callback/state`;
- Яндекс отвечал `HTTP 400`;
- прямой ручной repro показал `error_code: UNKNOWN_USER` для `user_id=test-user`.

Из-за этого обновление состояния выглядело как «медленный push», хотя реальная проблема была не в latency backend, а в reject со стороны Яндекса.

## Что было подтверждено live

### 1. Актуальный env на `st112`

Через `pm2 env 0` и `/proc/<pid>/environ` было подтверждено:

- `YANDEX_REPORTABLE_SKILL_ID=ec6a442d-12e1-48fa-8496-6fc38888a5b1`
- `YANDEX_REPORTABLE_TOKEN=y0__xDwyMPNARij9xMg9oal7xaZM6MdGAs2yl3zC1JEfh5ud20nZw`
- `YANDEX_REPORTABLE_USER_ID=test-user`
- `NODERED_URL=http://192.168.0.59:1880`

Дополнительно было подтверждено, что stale value хранится в `/root/.pm2/dump.pm2`.

### 2. Прямой repro к Yandex callback/state

С `st112` были выполнены два одинаковых POST-запроса в:

`https://dialogs.yandex.net/api/v1/skills/<skillId>/callback/state`

Результат:

- c `user_id=test-user` → `HTTP 400` + `error_code: UNKNOWN_USER`
- c `user_id=431023216` → `HTTP 202` + `status: ok`

Это подтвердило, что root cause — именно устаревший `YANDEX_REPORTABLE_USER_ID`, а не задержка сети или runtime.

## Кодовый фикс

В `services/deviceService.js` в `notifyYandexStateChange(...)` изменён приоритет выбора пользователя для reportable callback:

- раньше: сначала `YANDEX_REPORTABLE_USER_ID`, потом `device.ownerId`;
- теперь: сначала `device.ownerId`, а `YANDEX_REPORTABLE_USER_ID` только fallback.

Это устраняет зависимость live callback path от устаревшего глобального single-user значения.

## Cleanup на `st112`

После code-fix был дополнительно очищен сам стенд:

- в live PM2 state и `dump.pm2` убрано значение `test-user`;
- из-за sticky PM2 env переменная была приведена к пустому значению `YANDEX_REPORTABLE_USER_ID=`;
- выполнен `pm2 restart yandex-home --update-env`;
- выполнен `pm2 save --force`.

Итоговое состояние:

- `YANDEX_REPORTABLE_USER_ID=`
- `test-user` больше не присутствует в `/root/.pm2/dump.pm2`
- runtime callback продолжает использовать реальный `ownerId` устройства

## Финальная live-проверка после cleanup

После повторной регистрации `комната_ноде_тест` и runtime state update было получено:

- `traceId`: `cb-mnkpxhi2-6let59`
- `Runtime state update accepted`: `2026-04-04T19:21:20.090Z`
- `Yandex callback/state delivered`: `statusCode: 202`
- `callbackElapsedMs`: `351`
- `totalLatencyMs`: `352`
- ошибок в `yandex-home-error.log` для этого прогона не было

## Вывод

На `st112` проблема была не в «долгом push», а в legacy-конфигурации `YANDEX_REPORTABLE_USER_ID=test-user`.

После:

1. смены приоритета на `device.ownerId` в коде;
2. cleanup stale PM2 env;
3. сохранения нового PM2 state;

reportable path снова подтверждён live:

`Node-RED / runtime -> backend -> Yandex callback/state` работает корректно и быстро, без `UNKNOWN_USER`.
