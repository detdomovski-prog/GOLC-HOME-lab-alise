# Device Type → Capability Guide

## Главное правило

В `device-profile-golc` поле `Тип устройства` влияет на:

- иконку устройства в Яндексе;
- вид карточки устройства;
- ожидаемый UI в приложении Яндекса.

Но сам `Тип устройства` **не добавляет команды автоматически**.

Команды и функции появляются только от подключённых capability-нод:

- `on-off-golc`
- `range-golc`
- `mode-golc`
- `toggle-golc`
- `sensor-golc`
- `event-golc`
- `color-golc`
- `video-golc`

---

## Телевизор

Тип:

- `devices.types.media_device.tv`

Рекомендуемая схема:

- `on-off-golc`
- `range-golc` → `volume`
- `range-golc` → `channel`
- `mode-golc` → `input_source`
- `toggle-golc` → `mute`

Что уже покрыто текущим пакетом:

- питание;
- громкость;
- канал;
- источник сигнала;
- mute.

Что пока не реализовано отдельной capability-нодой:

- полноценные кнопки ТВ-пульта (`OK`, стрелки, `Home`, `Back` и т.д.).

---

## ТВ-приставка / AV-ресивер

### `devices.types.media_device.tv_box`

- `on-off-golc`
- `range-golc` → `volume`
- `mode-golc` → `input_source`
- `toggle-golc` → `mute`
- `toggle-golc` → `pause`

### `devices.types.media_device.receiver`

- `on-off-golc`
- `range-golc` → `volume`
- `mode-golc` → `input_source`
- `toggle-golc` → `mute`

---

## Свет

### `devices.types.light*`

- `on-off-golc`
- `range-golc` → `brightness`
- `color-golc`

---

## Кондиционер / климат

### `devices.types.thermostat.ac`

- `on-off-golc`
- `range-golc` → `temperature`
- `mode-golc` → `thermostat`
- `mode-golc` → `fan_speed`
- опционально: `toggle-golc` → `oscillation`, `mute`, `backlight`

### `devices.types.thermostat`

- `range-golc` → `temperature`
- `mode-golc` → `thermostat`
- опционально: `on-off-golc`

---

## Открываемые устройства

### `devices.types.openable*`

- `range-golc` → `open`

Для бинарных сценариев можно адаптировать логику на уровне flow.

---

## Вентиляция / очиститель / увлажнитель

### `devices.types.ventilation.fan`

- `on-off-golc`
- `mode-golc` → `fan_speed`
- `toggle-golc` → `oscillation`

### `devices.types.purifier`

- `on-off-golc`
- `mode-golc` → `fan_speed`
- `toggle-golc` → `ionization`

### `devices.types.humidifier`

- `on-off-golc`
- `range-golc` → `humidity`
- `mode-golc` → `fan_speed`

---

## Кухонная техника

### `devices.types.cooking.kettle`

- `on-off-golc`
- `range-golc` → `temperature`
- `mode-golc` → `tea_mode`
- `toggle-golc` → `keep_warm`

### `devices.types.cooking.coffee_maker`

- `on-off-golc`
- `mode-golc` → `coffee_mode`
- `toggle-golc` → `keep_warm`

### `devices.types.cooking.multicooker`

- `on-off-golc`
- `mode-golc` → `multicooker_mode`
- `range-golc` → `temperature`
- `toggle-golc` → `keep_warm`

---

## Датчики и счётчики

### `devices.types.sensor*`

Обычно используются:

- `sensor-golc`
- `event-golc`

### `devices.types.smart_meter*`

Обычно используется:

- `sensor-golc`

Для таких типов action-команды обычно не нужны.

---

## Практический вывод

Если в Яндексе устройство выглядит как телевизор, кондиционер или лампа, но реально работает только `вкл/выкл`, значит:

1. тип выбран правильно;
2. UI в Яндексе построился правильно;
3. но к устройству не добавлены остальные capability-ноды.

Сначала нужно выбрать правильный `deviceType`, потом собрать под него реальную схему из capability-нод.
