#requires -Version 5.1
[CmdletBinding(DefaultParameterSetName='Install')]
param(
    [Parameter(Mandatory, ParameterSetName='Install')][string]$WindowsTarget,
    [Parameter(Mandatory, ParameterSetName='Uninstall')][switch]$Uninstall,
    [Parameter(Mandatory, ParameterSetName='Test')][switch]$Test
)

$ErrorActionPreference = 'Stop'
$directory = Join-Path $env:LOCALAPPDATA 'OfficeLab\SSH'
$executable = Join-Path $directory 'OfficeLabSsh.exe'
$protocol = 'HKCU:\Software\Classes\officelab-ssh'
$command = '"' + $executable + '" "%1"'

if (-not $Test) {
    $registered = Test-Path -LiteralPath $protocol
    if ($registered) {
        $existing = (Get-Item -LiteralPath "$protocol\shell\open\command").GetValue('')
        if ($existing -cne $command) { throw 'Another application owns officelab-ssh.' }
    } elseif (Test-Path -LiteralPath 'Registry::HKEY_CLASSES_ROOT\officelab-ssh') {
        throw 'A system handler already owns officelab-ssh.'
    } elseif (Test-Path -LiteralPath $executable) {
        throw 'Found an unregistered executable at the installation path.'
    }

    if ($Uninstall) {
        if ($registered) {
            Remove-Item -LiteralPath $protocol -Recurse
            Remove-Item -LiteralPath $executable -ErrorAction SilentlyContinue
        }
        return
    }
}

$framework = Join-Path $env:SystemRoot 'Microsoft.NET\Framework64\v4.0.30319'
$build = Join-Path ([IO.Path]::GetTempPath()) ("OfficeLabSsh-" + [guid]::NewGuid() + ".exe")
try {
    & "$framework\csc.exe" /nologo /noconfig /platform:x64 /target:winexe /codepage:65001 /optimize+ "/out:$build" "/r:$framework\System.dll" "/r:$framework\System.Windows.Forms.dll" "$PSScriptRoot\OfficeLabSsh.cs"
    if ($LASTEXITCODE -ne 0) { throw 'OfficeLab SSH build failed.' }
    $launcher = [Reflection.Assembly]::Load([IO.File]::ReadAllBytes($build)).GetType('OfficeLabSsh')
    if ($Test) {
        $fixture = 'user@192.0.2.1'
        $targets = @{mainhost='MainHost'; bigmachine='bigmachine'; 'mags-laptop'='OLC-Laptop'; 'mags-pc'=$fixture}
        foreach ($id in $targets.Keys) {
            $url = "officelab-ssh://connect/$id"
            if ($launcher::Resolve(@($url), $fixture) -cne $targets[$id]) { throw "Wrong target for $id" }
            if ($launcher::Resolve(@($url, 'extra'), $fixture)) { throw 'Accepted extra argument.' }
        }
        foreach ($url in 'ssh://connect/mainhost','officelab-ssh://other/mainhost','officelab-ssh://connect/bad',
            'officelab-ssh://connect/mainhost?x=1','officelab-ssh://connect/mainhost%20ls','officelab-ssh://connect/mainhost" --') {
            if ($launcher::Resolve(@($url), $fixture)) { throw 'Accepted invalid URI.' }
        }
        foreach ($invalid in '', '-option@192.0.2.1','user@192.0.2.1 cmd', 'user@999.2.3.4') {
            if ($launcher::Resolve(@('officelab-ssh://connect/mags-pc'), $invalid)) { throw 'Accepted invalid target.' }
        }
        Write-Output 'OfficeLab SSH protocol tests passed.'
        return
    }

    if (-not $launcher::Resolve(@('officelab-ssh://connect/mags-pc'), $WindowsTarget)) {
        throw 'WindowsTarget must be a username followed by @ and an IPv4 address.'
    }
    if (-not (Test-Path -LiteralPath "$env:SystemRoot\System32\OpenSSH\ssh.exe")) { throw 'Windows OpenSSH is missing.' }
    $null = [IO.Directory]::CreateDirectory($directory)
    Copy-Item -LiteralPath $build -Destination $executable -Force
    if (-not $registered) {
        $null = New-Item -Path "$protocol\shell\open\command" -Force
    }
    Set-Item -LiteralPath "$protocol\shell\open\command" -Value $command
    Set-Item -LiteralPath $protocol -Value 'URL:OfficeLab SSH'
    Set-ItemProperty -LiteralPath $protocol -Name WindowsTarget -Value $WindowsTarget
    Set-ItemProperty -LiteralPath $protocol -Name 'URL Protocol' -Value ''
} finally {
    if (Test-Path -LiteralPath $build) { Remove-Item -LiteralPath $build }
}
