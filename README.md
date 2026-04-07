# GOLC HOME

Интеграция Яндекс Алисы, Smart Home backend и Node-RED нод для GOLC HOME.

## Статус

**Ведётся бета-тестирование.**

### Текущая live baseline

- backend `st112`: `1.1.0`
- backend services:
	- `yandex-home` → `1.1.0`
	- `golc-oauth` → `1.1.0`
	- `golc-nodered-api` → `1.1.0`
- Node-RED пакет: `node-red-contrib-golc-alice 2.2.7`
- подтверждённая рабочая связка: `backend st112 1.1.0 + nodes 2.2.7`

Проект находится в активной разработке.
Структура, API, поведение нод и состав пакетов могут меняться.

## Что входит в проект

- `backend/oauth` — OAuth и backend для интеграции с Яндексом
- `backend/nodered-api` — API для связи backend и Node-RED
- `nodered/node-red-contrib-golc-alice` — Node-RED пакет с нодами
- `routes`, `controllers`, `services` — основная серверная логика

## Для чего этот репозиторий

- тестирование архитектуры интеграции
- разработка и проверка Node-RED нод
- обкатка backend-логики для умного дома
- подготовка к стабильному релизу

## Важно

- текущие версии считаются тестовыми
- обратная совместимость между бета-версиями не гарантируется
- перед production-использованием требуется дополнительная проверка

## Public proxy для multi-Node-RED

- если `alice.golchomelab.kz` должен быть единой точкой входа и для публичного API, и для внутренних Node-RED registration/state запросов, можно включить app-level proxy для `/internal/*`;
- для этого на публичном backend нужно задать `INTERNAL_PROXY_TARGET_URL`, например `http://192.168.0.109:3000`;
- после этого запросы `POST /internal/registry/devices`, `DELETE /internal/registry/devices/:id`, `POST /internal/devices/:id/state` и `GET /internal/devices/:id/pending-actions` будут прозрачно проксироваться в основной backend `st112`;
- это позволяет оставлять в `Node-RED` единый `backendUrl = https://alice.golchomelab.kz` без внутренних IP в пользовательской конфигурации.

## Пакеты

- `node-red-contrib-golc-alice`
- `golc-home-alice-backend`

## Лицензия

MIT
