# Deploy note: локальный HTTP-сервер для выкладки файлов на `st112` и `st113`

## Для чего это использовалось

Во время работы применялся временный локальный HTTP-сервер на машине разработки:

- хост: `192.168.0.32`
- порт: `8765`
- назначение: быстро раздавать отдельные файлы из workspace по HTTP и забирать их с `st112` / `st113` через `curl`

Это позволяло обновлять один файл без полного `git pull` или ручного копирования.

## Что важно понимать

Сервер раздавал корень папки:

- `F:\proekttt\skecch\GOLCHOMElab`

Поэтому URL к файлам строились с учётом папки репозитория:

- `http://192.168.0.32:8765/GOLC-HOME-lab-alise/...`

Именно поэтому, например, для `Node-RED`-ноды рабочий URL выглядел так:

- `http://192.168.0.32:8765/GOLC-HOME-lab-alise/nodered/node-red-contrib-golc-alice/nodes/device-profile-golc.js`

## Воспроизводимый способ поднять такой сервер на Windows

Открыть `PowerShell` и выполнить:

```powershell
Push-Location "F:\proekttt\skecch\GOLCHOMElab"
python -m http.server 8765 --bind 0.0.0.0
```

После этого файлы из корня `GOLCHOMElab` будут доступны по сети.

Если нужен быстрый визуальный тест на локальной машине:

```powershell
Start-Process "http://127.0.0.1:8765/"
```

## Проверка с удалённой машины

На `st112` или `st113` можно проверить доступность так:

```bash
curl -I http://192.168.0.32:8765/
curl -I http://192.168.0.32:8765/GOLC-HOME-lab-alise/README.md
```

## Типовые команды, которые использовались в работе

### Выкатить backend-файл на `st112`

```bash
cd /opt/GOLC-HOME-lab-alise
curl -fsSL http://192.168.0.32:8765/GOLC-HOME-lab-alise/services/deviceService.js -o services/deviceService.js
pm2 restart 0 --update-env
```

### Выкатить OAuth backend-файл на `st112`

```bash
cd /opt/GOLC-HOME-lab-alise
curl -fsSL http://192.168.0.32:8765/GOLC-HOME-lab-alise/backend/oauth/server.js -o backend/oauth/server.js
pm2 restart 2 --update-env
```

### Выкатить `Node-RED`-ноду на `st113`

```bash
cd /root/.node-red/node_modules/node-red-contrib-golc-alice/nodes
curl -fsSL http://192.168.0.32:8765/GOLC-HOME-lab-alise/nodered/node-red-contrib-golc-alice/nodes/mode-golc.html -o mode-golc.html
sudo systemctl restart nodered.service
```

## Почему раньше был `404`

Если использовать URL без папки репозитория:

- `http://192.168.0.32:8765/nodered/...`

то сервер возвращает `404`, потому что корень раздачи был не `GOLC-HOME-lab-alise`, а уровнем выше — `GOLCHOMElab`.

Правильный путь включает папку репозитория:

- `http://192.168.0.32:8765/GOLC-HOME-lab-alise/...`

## Рекомендации по безопасности

- использовать этот сервер только внутри локальной сети
- поднимать его только на время выкладки
- после завершения останавливать процесс
- не забывать, что через него могут быть доступны чувствительные файлы из workspace

## Как остановить сервер

В том же окне `PowerShell`, где запущен `python -m http.server`, нажать:

```text
Ctrl+C
```
