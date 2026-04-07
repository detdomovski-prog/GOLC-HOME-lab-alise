# Старт работ: universal auth URL fix

Дата: 2026-03-27
Причина: в Node-RED внутри Home Assistant кнопка `Yandex Authentication` отдаёт `404 Not Found`, хотя пакет `node-red-contrib-golc-alice@1.1.10` установлен и ноды загружены.

## Что начинаю менять

План правок:
- обновить построение admin URL в `nodered/node-red-contrib-golc-alice/nodes/user-profile-golc.html`;
- обновить построение admin URL в `nodered/node-red-contrib-golc-alice/nodes/golc-auth-easy.html`;
- обновить построение admin URL в `nodered/node-red-contrib-golc-alice/nodes/golc-auth.html`.

## Причина изменений простыми словами

Сейчас UI строит URL от корня сайта (`/`), и это работает на обычном Node-RED URL.
Но в Home Assistant через ingress редактор часто открыт не из корня, а через вложенный путь. Из-за этого root-relative запрос уходит мимо Node-RED admin route и даёт `404`.

## Точка отката

Точка отката зафиксирована перед правками:
- версия пакета до правок: `1.1.10`
- рабочая база до ingress-fix: текущее состояние файлов `user-profile-golc.html`, `golc-auth-easy.html`, `golc-auth.html`
- резервные копии для быстрого отката созданы в `docs/rollback/2026-03-27-homeassistant-ingress-auth-fix/`
- безопасный откат: вернуть резервные копии либо откатить только эти три файла

## Примечание к решению

Исправление должно быть универсальным:
- продолжать работать через обычный URL Node-RED;
- начать корректно работать через Home Assistant ingress;
- не ломать текущий сценарий вне Home Assistant.

## Что поменял

- Обновил функцию `adminUrl(...)` в `nodered/node-red-contrib-golc-alice/nodes/user-profile-golc.html`.
- Обновил функцию `adminUrl(...)` в `nodered/node-red-contrib-golc-alice/nodes/golc-auth-easy.html`.
- Обновил функцию `adminUrl(...)` в `nodered/node-red-contrib-golc-alice/nodes/golc-auth.html`.
- Новая логика строит URL относительно текущего `window.location.href` редактора и сохраняет ingress-префикс Home Assistant.
- Для обычного Node-RED URL поведение сохранено: запросы продолжают идти в тот же admin endpoint, но без жёсткой привязки к корню сайта.
- Для безопасного развёртывания hotfix версия пакета поднята до `1.1.11`.
