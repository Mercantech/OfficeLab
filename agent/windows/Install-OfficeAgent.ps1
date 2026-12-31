#requires -Version 5.1
[CmdletBinding()]
param(
    [Parameter(Mandatory)][ValidatePattern('^[a-z0-9][a-z0-9-]{0,62}$')][string]$ServerId,
    [Parameter(Mandatory)][ValidateLength(1,64)][string]$DisplayName,
    [Security.SecureString]$AgentKey
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Security
$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
$isAdministrator = ([Security.Principal.WindowsPrincipal]$identity).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
$taskName = "OfficeLab - $ServerId"
$root = if ($isAdministrator) { $env:ProgramFiles } else { $env:LOCALAPPDATA }
$directory = Join-Path $root "OfficeLab Agent - $ServerId"
$binary = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
$runner = Join-Path $directory 'Start-OfficeAgent.ps1'
$configFile = Join-Path $directory 'agent.json'
$existing = Get-ScheduledTask -TaskName $taskName -TaskPath '\' -ErrorAction SilentlyContinue
if ($existing -and ($existing.Actions[0].Execute -ne $binary -or -not $existing.Actions[0].Arguments.Contains($runner))) {
    throw 'Task name already in use by another application.'
}
if ((Test-Path -LiteralPath $directory) -and -not $existing) {
    throw 'An existing folder must be reviewed before installation.'
}
if (-not $AgentKey) {
    Write-Host "OfficeLab - $DisplayName ($env:COMPUTERNAME)"
    Write-Host 'Indsaet OfficeLab-agentens noegle med Ctrl+V eller et hoejreklik og tryk Enter.'
    $AgentKey = Read-Host -Prompt 'Agentnoegle' -AsSecureString
}
if ($AgentKey.Length -lt 32) { throw 'Invalid agent key.' }
if ($isAdministrator) {
    $scope = [Security.Cryptography.DataProtectionScope]::LocalMachine
    $serviceSid = [Security.Principal.SecurityIdentifier]'S-1-5-19'
    $account = $serviceSid.Translate([Security.Principal.NTAccount]).Value
    $principal = New-ScheduledTaskPrincipal -UserId $account -LogonType ServiceAccount -RunLevel Limited
    $trigger = New-ScheduledTaskTrigger -AtStartup
} else {
    $scope = [Security.Cryptography.DataProtectionScope]::CurrentUser
    $principal = New-ScheduledTaskPrincipal -UserId $identity.Name -LogonType Interactive -RunLevel Limited
    $trigger = New-ScheduledTaskTrigger -AtLogOn -User $identity.Name
}

# Verify the key and an actual measurement before changing the local installation.
& (Join-Path $PSScriptRoot 'Start-OfficeAgent.ps1') -Once -ServerId $ServerId -DisplayName $DisplayName -AgentKey $AgentKey

# DPAPI and an explicit ACL keep the ingest key out of command lines and readable files.
$address = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($AgentKey)
try {
    $raw = [Text.Encoding]::UTF8.GetBytes([Runtime.InteropServices.Marshal]::PtrToStringBSTR($address))
    $protected = [Security.Cryptography.ProtectedData]::Protect($raw, $null, $scope)
} finally {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($address)
    if (Get-Variable -Name raw -ErrorAction SilentlyContinue) { [Array]::Clear($raw, 0, $raw.Length) }
}
$acl = [Security.AccessControl.DirectorySecurity]::new()
$acl.SetAccessRuleProtection($true, $false)
$full = @('S-1-5-18','S-1-5-32-544')
if (-not $isAdministrator) { $full += $identity.User.Value }
foreach ($sid in $full) {
    $acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new(
        [Security.Principal.SecurityIdentifier]$sid, 'FullControl', 'ContainerInherit, ObjectInherit', 'None', 'Allow'))
}
if ($isAdministrator) {
    $acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new(
        $serviceSid, 'ReadAndExecute', 'ContainerInherit, ObjectInherit', 'None', 'Allow'))
}
if (-not (Test-Path -LiteralPath $directory)) {
    $null = [IO.Directory]::CreateDirectory($directory, $acl)
} else {
    if ((Get-Item -LiteralPath $directory).Attributes -band [IO.FileAttributes]::ReparsePoint) {
        throw 'Unexpected installation directory.'
    }
    Set-Acl -LiteralPath $directory -AclObject $acl
}
foreach ($file in 'Collect-OfficeMetrics.ps1','Start-OfficeAgent.ps1') {
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot $file) -Destination (Join-Path $directory $file) -Force
}
@{
    serverId = $ServerId; displayName = $DisplayName
    scope = $scope.ToString(); protectedKey = [Convert]::ToBase64String($protected)
} | ConvertTo-Json | Set-Content -LiteralPath $configFile -Encoding UTF8

$action = New-ScheduledTaskAction -Execute $binary -Argument ('-NoProfile -NonInteractive -ExecutionPolicy RemoteSigned -File "' + $runner + '"') -WorkingDirectory $directory
$settings = New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -MultipleInstances IgnoreNew -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
$null = Register-ScheduledTask -TaskPath '\' -TaskName $taskName -Action $action -Settings $settings -Trigger $trigger -Principal $principal -Description 'Reports system health to office.mercantec.tech every 15 seconds.' -Force
if ($existing -and $existing.State -eq 'Running') {
    Stop-ScheduledTask -TaskName $taskName -TaskPath '\'
    Start-Sleep -Seconds 1
}
Start-ScheduledTask -TaskName $taskName -TaskPath '\'
Start-Sleep -Seconds 5
$state = (Get-ScheduledTask -TaskName $taskName -TaskPath '\').State
Write-Output ("OfficeLab {0} - {1} - {2} - {3}" -f $ServerId, $env:COMPUTERNAME, $trigger.CimClass.CimClassName, $state)
if ($state -ne 'Running') {
    $info = Get-ScheduledTaskInfo -TaskName $taskName -TaskPath '\'
    Write-Output ("Task result: {0}" -f $info.LastTaskResult)
    throw 'The agent task is registered but not running yet.'
}
