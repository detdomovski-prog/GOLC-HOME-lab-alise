# 2026-04-04 — audit: авто-ответ Алисе в узлах Node-RED

## Что проверялось

Проверялась функция:

**если устройство не ответит за 2 секунды — Алисе отправляется авто-ответ `OK`**

Пакет узлов проверялся в директории:

- [`nodered/node-red-contrib-golc-alice`](../../nodered/node-red-contrib-golc-alice)

## Важный нюанс по версии

В документации и live baseline ранее зафиксирована рабочая линия `node-red-contrib-golc-alice 2.2.7`.

Но в текущем локальном файле:

- [`nodered/node-red-contrib-golc-alice/package.json`](../../nodered/node-red-contrib-golc-alice/package.json)

сейчас указана версия:

- `1.1.18`

Значит, при дальнейшем разборе нужно помнить:

- live / release baseline = `2.2.7`
- локальный `package.json` в этой копии = `1.1.18`

То есть кодовая логика уже есть, но локальная версия пакета в репозитории не совпадает с тем, что ранее было зафиксировано как working deployed line.

---

## Итог проверки

### Вывод коротко

Функция авто-ответа **реально реализована** в capability-узлах, которые отправляют action/state на backend.

Схема работы такая:

1. нода отправляет действие/состояние на backend;
2. backend ждётся с таймаутом `2000` мс;
3. если приходит `TIMEOUT` и включён флаг `alwaysSuccess`, нода формирует:
   - `msg.aliceResponse = { status: 'ok' }`
   - `msg.statusCode = 200`
   - иногда `msg.payload = { status: 'ok', source: 'auto-response' }`
4. сообщение уходит дальше как успешное подтверждение.

### Что изменено дополнительно в локальном коде после аудита

После этого аудита локальный код был доработан в двух направлениях:

1. **Checkpoint-подтверждение**
  - если `alwaysSuccess=false`, action-нода теперь не должна молча подтверждать успех;
  - команда от Яндекса выходит из ноды наружу;
  - затем ожидается совпадающее подтверждение на входе этой же ноды;
  - только после этого подтверждение считается корректным.

2. **Унифицированный формат выхода action-нод**
  - для локальных команд из `Inject` и для команд от Яндекса теперь выровнено выходное поведение;
  - в action-нодах добавлено единое поле:
    - `msg.commandValue` — собственно значение команды ноды;
  - `msg.payload` также оставлен значением команды;
  - `msg.backendResponse` вынесен отдельно, чтобы payload не смешивался с транспортным ответом backend.

Это касается локально изменённых узлов:

- `on-off-golc`
- `toggle-golc`
- `range-golc`
- `mode-golc`
- `event-golc`
- `color-golc`

### Но есть важная оговорка

Внутри самих [`nodes/alice.js`](../../nodered/node-red-contrib-golc-alice/nodes/alice.js) и [`nodes/alice-device.js`](../../nodered/node-red-contrib-golc-alice/nodes/alice-device.js) **не найдено централизованного обработчика** `msg.aliceResponse`.

Это значит:

- capability-ноды действительно умеют формировать авто-ответ;
- но итоговая доставка этого `OK` Алисе зависит от внешнего flow/bridge, который использует выходное сообщение ноды.

Иными словами:

**механизм авто-ответа в capability-узлах есть, но он не выглядит завершённым как полностью автономный центральный runtime внутри `alice-service` / `alice-device`.**

---

## Где функция подтверждена

### Узлы, в которых найден реальный авто-ответ за 2 секунды

#### [`on-off-golc`](../../nodered/node-red-contrib-golc-alice/nodes/on-off-golc.js)

Подтверждено:

- backend timeout = `2000` мс;
- при `TIMEOUT` и `alwaysSuccess`:
  - `msg.payload = { status: 'ok', source: 'auto-response' }`
  - `msg.aliceResponse = { status: 'ok' }`
  - `msg.statusCode = 200`

Связанные файлы:

- [`nodes/on-off-golc.js`](../../nodered/node-red-contrib-golc-alice/nodes/on-off-golc.js)
- [`nodes/on-off-golc.html`](../../nodered/node-red-contrib-golc-alice/nodes/on-off-golc.html)

#### [`range-golc`](../../nodered/node-red-contrib-golc-alice/nodes/range-golc.js)

Подтверждено:

- запрос в backend с таймаутом `2000` мс;
- при `TIMEOUT` и `alwaysSuccess`:
  - `msg.aliceResponse = { status: 'ok' }`
  - `msg.statusCode = 200`

Связанные файлы:

- [`nodes/range-golc.js`](../../nodered/node-red-contrib-golc-alice/nodes/range-golc.js)
- [`nodes/range-golc.html`](../../nodered/node-red-contrib-golc-alice/nodes/range-golc.html)

#### [`toggle-golc`](../../nodered/node-red-contrib-golc-alice/nodes/toggle-golc.js)

Подтверждено:

- запрос в backend с таймаутом `2000` мс;
- при `TIMEOUT` и `alwaysSuccess`:
  - `msg.aliceResponse = { status: 'ok' }`
  - `msg.statusCode = 200`

Связанные файлы:

- [`nodes/toggle-golc.js`](../../nodered/node-red-contrib-golc-alice/nodes/toggle-golc.js)
- [`nodes/toggle-golc.html`](../../nodered/node-red-contrib-golc-alice/nodes/toggle-golc.html)

#### [`mode-golc`](../../nodered/node-red-contrib-golc-alice/nodes/mode-golc.js)

Подтверждено:

- запрос в backend с таймаутом `2000` мс;
- при `TIMEOUT` и `alwaysSuccess`:
  - `msg.aliceResponse = { status: 'ok' }`
  - `msg.statusCode = 200`

Связанные файлы:

- [`nodes/mode-golc.js`](../../nodered/node-red-contrib-golc-alice/nodes/mode-golc.js)
- [`nodes/mode-golc.html`](../../nodered/node-red-contrib-golc-alice/nodes/mode-golc.html)

#### [`sensor-golc`](../../nodered/node-red-contrib-golc-alice/nodes/sensor-golc.js)

Подтверждено:

- запрос в backend с таймаутом `2000` мс;
- при `TIMEOUT` и `alwaysSuccess`:
  - `msg.aliceResponse = { status: 'ok' }`
  - `msg.statusCode = 200`

Связанные файлы:

- [`nodes/sensor-golc.js`](../../nodered/node-red-contrib-golc-alice/nodes/sensor-golc.js)
- [`nodes/sensor-golc.html`](../../nodered/node-red-contrib-golc-alice/nodes/sensor-golc.html)

#### [`event-golc`](../../nodered/node-red-contrib-golc-alice/nodes/event-golc.js)

Подтверждено:

- timeout path присутствует;
- при `TIMEOUT` и `alwaysSuccess`:
  - `msg.aliceResponse = { status: 'ok' }`
  - `msg.statusCode = 200`

Связанные файлы:

- [`nodes/event-golc.js`](../../nodered/node-red-contrib-golc-alice/nodes/event-golc.js)
- [`nodes/event-golc.html`](../../nodered/node-red-contrib-golc-alice/nodes/event-golc.html)

#### [`color-golc`](../../nodered/node-red-contrib-golc-alice/nodes/color-golc.js)

Подтверждено:

- запрос в backend с таймаутом `2000` мс;
- при `TIMEOUT` и `alwaysSuccess`:
  - каждому выходному сообщению ставится `aliceResponse = { status: 'ok' }`
  - `statusCode = 200`

Связанные файлы:

- [`nodes/color-golc.js`](../../nodered/node-red-contrib-golc-alice/nodes/color-golc.js)
- [`nodes/color-golc.html`](../../nodered/node-red-contrib-golc-alice/nodes/color-golc.html)

---

## Где функция НЕ подтверждена как этот же механизм

### [`alice-device`](../../nodered/node-red-contrib-golc-alice/nodes/alice-device.js)

Найден `setTimeout(..., 2000)`, но это **не авто-ответ Алисе**.

Это другой механизм:

- временное окно вокруг `needSendEvent`;
- связано с внутренней обработкой событий capability/state.

Вывод:

- `alice-device` **не является местом, где формируется `msg.aliceResponse = { status: 'ok' }`**.

### [`alice-service`](../../nodered/node-red-contrib-golc-alice/nodes/alice.js)

Проверено:

- централизованной логики авто-ответа за 2 секунды не найдено;
- обработки `msg.aliceResponse` внутри файла не найдено.

Вывод:

- `alice-service` сам по себе не реализует эту функцию напрямую.

### [`video-golc`](../../nodered/node-red-contrib-golc-alice/nodes/video-golc.js)

Есть запрос в backend с таймаутом `2000` мс, но поведение другое:

- при `TIMEOUT` нода только ставит статус `таймаут`;
- `msg.aliceResponse = { status: 'ok' }` не формируется.

Вывод:

- `video-golc` использует 2-секундный timeout,
- но **не реализует тот же auto-OK response механизм**.

### [`device-profile-golc`](../../nodered/node-red-contrib-golc-alice/nodes/device-profile-golc.js)

Проверены timeout'ы `5000/10000`, но механизм `alwaysSuccess` / `aliceResponse` не найден.

### [`user-profile-golc`](../../nodered/node-red-contrib-golc-alice/nodes/user-profile-golc.js)

Механизм авто-ответа не найден.

### [`golc-auth-simple`](../../nodered/node-red-contrib-golc-alice/nodes/golc-auth-simple.js)

Есть сетевые timeout'ы, но нет логики `aliceResponse` / auto-OK за 2 секунды.

### [`golc-auth-easy`](../../nodered/node-red-contrib-golc-alice/nodes/golc-auth-easy.js)

Есть timeout'ы и polling, но нет механизма авто-ответа Алисе.

### [`golchomelab-auth`](../../nodered/node-red-contrib-golc-alice/nodes/golc-auth.js)

Есть свой `alwaysSuccess`, но он относится к fallback-режиму авторизации:

- если нет токена, нода может вернуть `status: 'no_token'`;
- это **не тот же самый механизм** auto-OK для действия устройства.

### [`golchomelab-virtual-device`](../../nodered/node-red-contrib-golc-alice/nodes/golc-device.js)

Авто-ответ Алисе в проверяемом виде не найден.

### [`qr-golc`](../../nodered/node-red-contrib-golc-alice/nodes/qr-golc.js)

Есть авто-обновление страницы / таймеры, но нет функции auto-OK для Алисы.

---

## Практический вывод

### Что уже хорошо

Функция авто-ответа реально существует и уже встроена в action/capability-ноды:

- `on-off-golc`
- `range-golc`
- `toggle-golc`
- `mode-golc`
- `sensor-golc`
- `event-golc`
- `color-golc`

### Что вызывает вопрос

Сейчас механизм выглядит **распределённым по capability-нодам**, а не централизованным.

Поэтому следующий правильный вопрос для следующего этапа:

**кто именно в текущем flow/runtime гарантированно подхватывает `msg.aliceResponse` и превращает его в финальный HTTP-ответ Алисе?**

Это место в самом пакете узлов пока явно не найдено.

---

## Что делать дальше

Если продолжать аудит узлов, следующий шаг такой:

1. проследить полный action path от backend/action до Node-RED flow;
2. найти точку, где выход capability-ноды конвертируется в финальный ответ smart-home action;
3. проверить, действительно ли `msg.aliceResponse = { status: 'ok' }` всегда доходит до ответа Яндексу, а не остаётся просто полем в сообщении Node-RED.

---

## Быстрый вывод в 3 строки

1. Auto-OK за 2 секунды **есть** в action-нодах `on-off/range/toggle/mode/sensor/event/color`.
2. В `alice-service` и `alice-device` этот механизм **не найден как центральная функция**.
3. Следующий шаг — проверить **кто реально потребляет `msg.aliceResponse` в конечном action pipeline**.
