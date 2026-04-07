# ST112 Backend Check for 2.2.0

Use `scripts/test-st112-backend-2.2.0.ps1` to understand whether the backend on `st112` still needs code/config changes for the universal `2.2.0` line.

## What it checks

- `GET /ping`
- `GET /v1.0`
- `POST /oauth/token`
- protected access to `GET /v1.0/user/devices`
- protected access to `GET /internal/registry/devices`
- optional device flow:
  - `POST /v1.0/user/devices/query`
  - `POST /v1.0/user/devices/action`
  - `GET /internal/devices/:id/pending-actions`

## What counts as outdated for 2.2.0

- `/oauth/token` returns placeholder tokens like `alice-oauth-token-valid`, `test-token`, or `local-internal-token`
- protected endpoints are open without auth
- internal endpoints are open without internal token
- expected strict-config responses are missing

## Run from Windows PowerShell

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File ".\scripts\test-st112-backend-2.2.0.ps1" `
  -BaseUrl "https://your-st112-backend" `
  -AuthToken "REAL_AUTH_TOKEN" `
  -InternalToken "REAL_INTERNAL_TOKEN" `
  -DeviceId "your_test_device_id"
```

## Safe dry-run

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File ".\scripts\test-st112-backend-2.2.0.ps1" `
  -BaseUrl "https://your-st112-backend" `
  -DryRun
```

## Exit codes

- `0` → all tested checks passed
- `1` → warnings only
- `2` → at least one definite mismatch with `2.2.0`