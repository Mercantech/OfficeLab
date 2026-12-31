#requires -Version 5.1
[CmdletBinding()]
param(
    [switch]$Once,
    [Security.SecureString]$AgentKey,
    [string]$ServerId,
    [string]$DisplayName
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Security
. (Join-Path $PSScriptRoot 'Collect-OfficeMetrics.ps1')

function Get-OfficeDockerInventory {
    # Query only a local Docker Desktop engine, never the operator's remote CLI context.
    $cli = Join-Path $env:ProgramFiles 'Docker\Docker\resources\bin\docker.exe'
    if (-not (Test-Path -LiteralPath $cli)) { return }
    $process = New-Object System.Diagnostics.Process
    $process.StartInfo.FileName = $cli
    $process.StartInfo.Arguments = '--host npipe:////./pipe/docker_engine ps -a --format "{{.ID}}|{{.Names}}|{{.Image}}|{{.State}}|{{.Status}}|{{.Ports}}"'
    $process.StartInfo.UseShellExecute = $false
    $process.StartInfo.RedirectStandardOutput = $true
    $process.StartInfo.RedirectStandardError = $true
    $process.StartInfo.CreateNoWindow = $true
    try {
        $null = $process.Start()
        $output = $process.StandardOutput.ReadToEndAsync()
        $errors = $process.StandardError.ReadToEndAsync()
        if (-not $process.WaitForExit(3500)) {
            $process.Kill()
            return
        }
        if ($process.ExitCode -ne 0) { return }
        $items = @(foreach ($line in $output.Result.Split([char]10)) {
            if (-not $line.Trim()) { continue }
            $fields = $line.TrimEnd([char]13) -split '\|', 6
            if ($fields.Count -ne 6) { continue }
            @{
                id = $fields[0]; name = $fields[1]; image = $fields[2]
                state = $fields[3]; status = $fields[4]
                ports = @($fields[5] -split ', ' | Where-Object { $_ })
            }
        })
        return @{ containers = $items }
    } catch { return }
    finally { $process.Dispose() }
}

function Send-OfficeMeasurement {
    $payload = Get-OfficeMetrics -ServerId $config.serverId -DisplayName $config.displayName
    $inventory = Get-OfficeDockerInventory
    $payload.docker_available = $null -ne $inventory
    if ($inventory) { $payload.containers = $inventory.containers }
    $body = [Text.Encoding]::UTF8.GetBytes(($payload | ConvertTo-Json -Compress -Depth 10))
    $result = Invoke-RestMethod -Uri 'https://office.mercantec.tech/api/ingest' -Method Post -Body $body -Headers $headers -ContentType 'application/json; charset=utf-8' -UserAgent 'OfficeLab/1.0 (Windows)' -MaximumRedirection 0 -TimeoutSec 10
    if (-not $result.ok -or $result.server_id -cne $config.serverId) { throw 'Measurement rejected.' }
}

if ($AgentKey -and $Once) {
    $config = @{serverId = $ServerId; displayName = $DisplayName}
    $headers = @{ 'X-API-Key' = [Net.NetworkCredential]::new('', $AgentKey).Password }
} else {
    $config = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'agent.json') -Raw -Encoding UTF8 | ConvertFrom-Json
    $scope = [Security.Cryptography.DataProtectionScope]$config.scope
    $secret = [Security.Cryptography.ProtectedData]::Unprotect([Convert]::FromBase64String($config.protectedKey), $null, $scope)
    $headers = @{ 'X-API-Key' = [Text.Encoding]::UTF8.GetString($secret) }
    [Array]::Clear($secret, 0, $secret.Length)
}
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$failures = 0
do {
    $timer = [Diagnostics.Stopwatch]::StartNew()
    try {
        Send-OfficeMeasurement
        $failures = 0
        if ($Once) { Write-Output 'OfficeLab accepted the measurement.' }
    } catch {
        if ($Once) {
            if ($_.Exception -is [Net.WebException] -and $_.Exception.Response -and
                [int]$_.Exception.Response.StatusCode -in 401,403) { throw 'OfficeLab rejected the agent key.' }
            throw ('OfficeLab upload failed: ' + $_.Exception.GetType().Name)
        }
        # The scheduled task restarts the process after a sustained failure.
        $failures++
        if ($failures -ge 20) { exit 1 }
    }
    if (-not $Once) { Start-Sleep -Milliseconds ([Math]::Max(1000, 15000 - [int]$timer.ElapsedMilliseconds)) }
} while (-not $Once)
