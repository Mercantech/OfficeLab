#requires -Version 5.1
# Local smoke check. No hub, credentials, elevation, or test modules needed.
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot '..\windows\Collect-OfficeMetrics.ps1')

$sample = Get-OfficeMetrics -ServerId 'test-pc' -DisplayName 'Test PC'
if ($sample -isnot [hashtable]) { throw 'Expected exactly one metrics object.' }
Start-Sleep -Milliseconds 250
$next = Get-OfficeMetrics -ServerId 'test-pc' -DisplayName 'Test PC'
$data = $next | ConvertTo-Json -Depth 10 -Compress | ConvertFrom-Json

if ($data.cpu_percent -lt 0 -or $data.cpu_percent -gt 100 -or $data.cpu_cores_logical -lt 1) {
    throw 'Invalid CPU counters.'
}
if ($data.ram_used_bytes -le 0 -or $data.ram_used_bytes -gt $data.ram_total_bytes) {
    throw 'Invalid memory counters.'
}
if ($data.uptime_seconds -lt $sample.uptime_seconds -or $next.ContainsKey('load_1')) {
    throw 'Unexpected uptime or Linux load average.'
}
$root = @($data.disks | Where-Object { $_.mount -eq '/' })
if ($root.Count -ne 1 -or $root[0].label -ne $env:SystemDrive -or
    $data.disk_total_bytes -ne [System.IO.DriveInfo]::new($env:SystemDrive).TotalSize -or
    $data.disk_used_bytes -ne $root[0].used_bytes) {
    throw 'System drive does not match the primary disk metrics.'
}
[long]$rx = 0
[long]$tx = 0
foreach ($adapter in $data.net_interfaces) {
    $rx += $adapter.rx_bytes
    $tx += $adapter.tx_bytes
}
if ($rx -ne $data.net_rx_bytes -or $tx -ne $data.net_tx_bytes) { throw 'Network totals mismatch.' }
Write-Output 'Windows collector OK'
