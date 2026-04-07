param(
  [Parameter(Mandatory = $true)]
  [string]$BaseUrl,

  [Parameter(Mandatory = $false)]
  [string]$AuthToken,

  [Parameter(Mandatory = $false)]
  [string]$InternalToken,

  [Parameter(Mandatory = $false)]
  [string]$DeviceId,

  [switch]$SkipAction,
  [switch]$DryRun
)

$ErrorActionPreference = 'Stop'

$knownPlaceholderValues = @(
  'alice-oauth-token-valid',
  'test-token',
  'local-internal-token',
  'https://alice.golchomelab.kz',
  'your-client-id-from-yandex',
  'your-client-secret-from-yandex'
)

$results = New-Object System.Collections.Generic.List[object]

function Add-Result {
  param(
    [string]$Name,
    [string]$Status,
    [string]$Message,
    [int]$HttpStatus = 0,
    [object]$Body = $null
  )

  $results.Add([pscustomobject]@{
    Name = $Name
    Status = $Status
    HttpStatus = $HttpStatus
    Message = $Message
    Body = $Body
  }) | Out-Null
}

function Normalize-BaseUrl {
  param([string]$Value)
  return $Value.Trim().TrimEnd('/')
}

function Parse-JsonSafe {
  param([string]$Content)
  if ([string]::IsNullOrWhiteSpace($Content)) {
    return $null
  }

  try {
    return $Content | ConvertFrom-Json -Depth 20
  } catch {
    return $Content
  }
}

function Invoke-ApiCheck {
  param(
    [Parameter(Mandatory = $true)]
    [string]$Name,

    [Parameter(Mandatory = $true)]
    [string]$Method,

    [Parameter(Mandatory = $true)]
    [string]$Url,

    [hashtable]$Headers,

    [object]$Body
  )

  if ($DryRun) {
    Add-Result -Name $Name -Status 'INFO' -Message "Dry-run: $Method $Url"
    return $null
  }

  $params = @{
    Method = $Method
    Uri = $Url
  }

  if ($Headers) {
    $params['Headers'] = $Headers
  }

  if ($null -ne $Body) {
    $params['ContentType'] = 'application/json'
    $params['Body'] = ($Body | ConvertTo-Json -Depth 20)
  }

  try {
    $response = Invoke-WebRequest @params
    return [pscustomobject]@{
      StatusCode = [int]$response.StatusCode
      Body = Parse-JsonSafe -Content $response.Content
      Raw = $response.Content
    }
  } catch {
    $webResponse = $_.Exception.Response
    if ($null -eq $webResponse) {
      throw
    }

    $statusCode = [int]$webResponse.StatusCode
    $reader = New-Object System.IO.StreamReader($webResponse.GetResponseStream())
    $content = $reader.ReadToEnd()
    $reader.Close()

    return [pscustomobject]@{
      StatusCode = $statusCode
      Body = Parse-JsonSafe -Content $content
      Raw = $content
    }
  }
}

function Test-Status {
  param(
    [string]$Name,
    [object]$Response,
    [int[]]$AllowedStatusCodes,
    [string]$SuccessMessage,
    [string]$FailureMessage
  )

  if ($null -eq $Response) {
    return
  }

  if ($AllowedStatusCodes -contains [int]$Response.StatusCode) {
    Add-Result -Name $Name -Status 'PASS' -HttpStatus $Response.StatusCode -Message $SuccessMessage -Body $Response.Body
  } else {
    Add-Result -Name $Name -Status 'FAIL' -HttpStatus $Response.StatusCode -Message $FailureMessage -Body $Response.Body
  }
}

function Test-TokenBody {
  param([object]$Response)

  if ($null -eq $Response) {
    return
  }

  $accessToken = ''
  if ($Response.Body -and $Response.Body.PSObject.Properties['access_token']) {
    $accessToken = [string]$Response.Body.access_token
  }

  if ([string]::IsNullOrWhiteSpace($accessToken)) {
    Add-Result -Name 'OAuth Token Value' -Status 'WARN' -HttpStatus $Response.StatusCode -Message 'No access_token in /oauth/token response.' -Body $Response.Body
    return
  }

  if ($knownPlaceholderValues -contains $accessToken) {
    Add-Result -Name 'OAuth Token Value' -Status 'FAIL' -HttpStatus $Response.StatusCode -Message "Backend still issues placeholder token '$accessToken'. This is not universal 2.2.0-ready." -Body $Response.Body
    return
  }

  Add-Result -Name 'OAuth Token Value' -Status 'PASS' -HttpStatus $Response.StatusCode -Message 'Backend returns a non-placeholder access token.' -Body $Response.Body
}

function Get-Headers {
  param(
    [string]$BearerToken,
    [string]$InternalHeaderToken
  )

  $headers = @{
    'X-Request-Id' = [guid]::NewGuid().ToString()
  }

  if ($BearerToken) {
    $headers['Authorization'] = "Bearer $BearerToken"
  }

  if ($InternalHeaderToken) {
    $headers['X-Internal-Token'] = $InternalHeaderToken
  }

  return $headers
}

$normalizedBaseUrl = Normalize-BaseUrl -Value $BaseUrl
if ([string]::IsNullOrWhiteSpace($normalizedBaseUrl)) {
  throw 'BaseUrl is empty.'
}

$publicHeaders = Get-Headers
$authHeaders = Get-Headers -BearerToken $AuthToken
$internalHeaders = Get-Headers -InternalHeaderToken $InternalToken

$ping = Invoke-ApiCheck -Name 'Ping' -Method 'GET' -Url "$normalizedBaseUrl/ping" -Headers $publicHeaders
Test-Status -Name 'Ping' -Response $ping -AllowedStatusCodes @(200) -SuccessMessage 'Backend responds to /ping.' -FailureMessage 'Backend did not respond correctly to /ping.'

$apiRoot = Invoke-ApiCheck -Name 'API Root' -Method 'GET' -Url "$normalizedBaseUrl/v1.0" -Headers $publicHeaders
Test-Status -Name 'API Root' -Response $apiRoot -AllowedStatusCodes @(200) -SuccessMessage 'Backend responds to /v1.0.' -FailureMessage 'Backend did not return 200 for /v1.0.'

$oauthToken = Invoke-ApiCheck -Name 'OAuth Token' -Method 'POST' -Url "$normalizedBaseUrl/oauth/token" -Headers $publicHeaders -Body @{}
if ($null -ne $oauthToken) {
  if ($oauthToken.StatusCode -eq 503) {
    Add-Result -Name 'OAuth Token' -Status 'PASS' -HttpStatus 503 -Message '503 on /oauth/token means AUTH_TOKEN is not configured yet; this matches strict 2.2.0 behavior.' -Body $oauthToken.Body
  } elseif ($oauthToken.StatusCode -eq 200) {
    Add-Result -Name 'OAuth Token' -Status 'PASS' -HttpStatus 200 -Message 'Backend returns /oauth/token successfully.' -Body $oauthToken.Body
    Test-TokenBody -Response $oauthToken
  } else {
    Add-Result -Name 'OAuth Token' -Status 'FAIL' -HttpStatus $oauthToken.StatusCode -Message 'Unexpected /oauth/token response.' -Body $oauthToken.Body
  }
}

$unauthorizedDevices = Invoke-ApiCheck -Name 'Devices Without Auth' -Method 'GET' -Url "$normalizedBaseUrl/v1.0/user/devices" -Headers $publicHeaders
if ($null -ne $unauthorizedDevices) {
  if ($unauthorizedDevices.StatusCode -in @(401, 503)) {
    Add-Result -Name 'Devices Without Auth' -Status 'PASS' -HttpStatus $unauthorizedDevices.StatusCode -Message 'Protected devices endpoint is not open anonymously.' -Body $unauthorizedDevices.Body
  } else {
    Add-Result -Name 'Devices Without Auth' -Status 'FAIL' -HttpStatus $unauthorizedDevices.StatusCode -Message 'Protected devices endpoint should not be open without Authorization.' -Body $unauthorizedDevices.Body
  }
}

if ($AuthToken) {
  $devicesWithAuth = Invoke-ApiCheck -Name 'Devices With Auth' -Method 'GET' -Url "$normalizedBaseUrl/v1.0/user/devices" -Headers $authHeaders
  Test-Status -Name 'Devices With Auth' -Response $devicesWithAuth -AllowedStatusCodes @(200) -SuccessMessage 'Authorized access to /v1.0/user/devices works.' -FailureMessage 'Authorized access to /v1.0/user/devices failed.'
} else {
  Add-Result -Name 'Devices With Auth' -Status 'INFO' -Message 'Skipped because AuthToken was not provided.'
}

$internalRegistryNoToken = Invoke-ApiCheck -Name 'Internal Registry Without Token' -Method 'GET' -Url "$normalizedBaseUrl/internal/registry/devices" -Headers $publicHeaders
if ($null -ne $internalRegistryNoToken) {
  if ($internalRegistryNoToken.StatusCode -in @(401, 503)) {
    Add-Result -Name 'Internal Registry Without Token' -Status 'PASS' -HttpStatus $internalRegistryNoToken.StatusCode -Message 'Internal registry endpoint is protected.' -Body $internalRegistryNoToken.Body
  } else {
    Add-Result -Name 'Internal Registry Without Token' -Status 'FAIL' -HttpStatus $internalRegistryNoToken.StatusCode -Message 'Internal registry endpoint should not be open without internal token.' -Body $internalRegistryNoToken.Body
  }
}

if ($InternalToken) {
  $internalRegistry = Invoke-ApiCheck -Name 'Internal Registry With Token' -Method 'GET' -Url "$normalizedBaseUrl/internal/registry/devices" -Headers $internalHeaders
  Test-Status -Name 'Internal Registry With Token' -Response $internalRegistry -AllowedStatusCodes @(200) -SuccessMessage 'Internal registry works with internal token.' -FailureMessage 'Internal registry failed even with internal token.'
} else {
  Add-Result -Name 'Internal Registry With Token' -Status 'INFO' -Message 'Skipped because InternalToken was not provided.'
}

if ($DeviceId -and $AuthToken) {
  $queryBody = @{ devices = @(@{ id = $DeviceId }) }
  $deviceQuery = Invoke-ApiCheck -Name 'Device Query' -Method 'POST' -Url "$normalizedBaseUrl/v1.0/user/devices/query" -Headers $authHeaders -Body $queryBody
  Test-Status -Name 'Device Query' -Response $deviceQuery -AllowedStatusCodes @(200) -SuccessMessage 'Device query works with auth token.' -FailureMessage 'Device query failed.'

  if (-not $SkipAction) {
    $actionBody = @{
      payload = @{
        devices = @(
          @{
            id = $DeviceId
            capabilities = @(
              @{
                type = 'devices.capabilities.on_off'
                state = @{
                  instance = 'on'
                  value = $true
                }
              }
            )
          }
        )
      }
    }

    $deviceAction = Invoke-ApiCheck -Name 'Device Action' -Method 'POST' -Url "$normalizedBaseUrl/v1.0/user/devices/action" -Headers $authHeaders -Body $actionBody
    Test-Status -Name 'Device Action' -Response $deviceAction -AllowedStatusCodes @(200) -SuccessMessage 'Device action reached backend successfully.' -FailureMessage 'Device action failed.'
  } else {
    Add-Result -Name 'Device Action' -Status 'INFO' -Message 'Skipped because -SkipAction was specified.'
  }
} else {
  Add-Result -Name 'Device Query' -Status 'INFO' -Message 'Skipped because DeviceId or AuthToken was not provided.'
  Add-Result -Name 'Device Action' -Status 'INFO' -Message 'Skipped because DeviceId or AuthToken was not provided.'
}

if ($DeviceId -and $InternalToken) {
  $pendingActions = Invoke-ApiCheck -Name 'Pending Actions' -Method 'GET' -Url "$normalizedBaseUrl/internal/devices/$([uri]::EscapeDataString($DeviceId))/pending-actions" -Headers $internalHeaders
  Test-Status -Name 'Pending Actions' -Response $pendingActions -AllowedStatusCodes @(200) -SuccessMessage 'Pending actions endpoint works with internal token.' -FailureMessage 'Pending actions endpoint failed.'
} else {
  Add-Result -Name 'Pending Actions' -Status 'INFO' -Message 'Skipped because DeviceId or InternalToken was not provided.'
}

Write-Host "`n=== ST112 backend 2.2.0 verification summary ===" -ForegroundColor Cyan
foreach ($result in $results) {
  $color = switch ($result.Status) {
    'PASS' { 'Green' }
    'FAIL' { 'Red' }
    'WARN' { 'Yellow' }
    default { 'DarkGray' }
  }

  $statusSuffix = if ($result.HttpStatus -gt 0) { " [HTTP $($result.HttpStatus)]" } else { '' }
  Write-Host ("[{0}] {1}{2} - {3}" -f $result.Status, $result.Name, $statusSuffix, $result.Message) -ForegroundColor $color
}

$failCount = ($results | Where-Object { $_.Status -eq 'FAIL' }).Count
$warnCount = ($results | Where-Object { $_.Status -eq 'WARN' }).Count

if ($failCount -gt 0) {
  Write-Host "`nResult: st112 is NOT fully aligned with 2.2.0. Review FAIL entries to see what still needs changing." -ForegroundColor Red
  exit 2
}

if ($warnCount -gt 0) {
  Write-Host "`nResult: st112 is partially aligned with 2.2.0. Review WARN entries before release." -ForegroundColor Yellow
  exit 1
}

Write-Host "`nResult: st112 checks passed for the tested 2.2.0 backend expectations." -ForegroundColor Green