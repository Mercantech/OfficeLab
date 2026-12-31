#requires -Version 5.1
# Dot-source once per agent process. Native counters avoid localised performance counter names.
if (-not ('OfficeLab.WindowsCounters' -as [type])) {
    Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.ComponentModel;

namespace OfficeLab {
    public static class WindowsCounters {
        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool GetSystemTimes(out long idle, out long kernel, out long user);

        [StructLayout(LayoutKind.Sequential)]
        public struct MemoryStatus {
            public uint Length, Load;
            public ulong TotalPhysical, AvailablePhysical, TotalPageFile, AvailablePageFile;
            public ulong TotalVirtual, AvailableVirtual, AvailableExtendedVirtual;
        }

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool GlobalMemoryStatusEx(ref MemoryStatus status);

        [DllImport("kernel32.dll")]
        public static extern ulong GetTickCount64();

        public static MemoryStatus ReadMemory() {
            MemoryStatus status = new MemoryStatus();
            status.Length = (uint)Marshal.SizeOf(typeof(MemoryStatus));
            if (!GlobalMemoryStatusEx(ref status)) throw new Win32Exception();
            return status;
        }

        public static long[] ReadCpu() {
            long idle, kernel, user;
            if (!GetSystemTimes(out idle, out kernel, out user)) throw new Win32Exception();
            // Windows counts idle time as part of kernel time.
            return new long[] { idle, kernel + user };
        }
    }
}
'@
}

$script:OfficePreviousCpu = $null
$script:OfficeHardware = $null

function Get-OfficeHardware {
    $os = Get-CimInstance Win32_OperatingSystem -Property Caption, BuildNumber -ErrorAction Stop
    $processors = @(Get-CimInstance Win32_Processor -Property Name, NumberOfCores, NumberOfLogicalProcessors -ErrorAction Stop)
    $adapters = @(Get-CimInstance -Namespace root/StandardCimv2 -ClassName MSFT_NetAdapter -Filter 'HardwareInterface = TRUE' -Property InterfaceGuid -ErrorAction SilentlyContinue)
    $gpuNames = @(Get-CimInstance Win32_VideoController -Property Name, PNPDeviceID -ErrorAction SilentlyContinue |
        Where-Object { $_.PNPDeviceID -like 'PCI\*' -and $_.Name -and $_.Name -notlike 'Microsoft Basic*' } |
        ForEach-Object { $_.Name.Trim() })

    return @{
        refresh_at = [DateTime]::UtcNow.AddMinutes(10)
        os_name = ($os.Caption.Trim() -replace '^Microsoft\s+', '') + ' (build ' + $os.BuildNumber + ')'
        cpu_model = $processors[0].Name.Trim()
        cpu_cores_physical = ($processors | Measure-Object -Property NumberOfCores -Sum).Sum
        cpu_cores_logical = ($processors | Measure-Object -Property NumberOfLogicalProcessors -Sum).Sum
        adapter_ids = @($adapters | ForEach-Object { $_.InterfaceGuid })
        gpu_names = $gpuNames
    }
}

function Get-OfficeCpuPercent {
    if ($null -eq $script:OfficePreviousCpu) {
        $script:OfficePreviousCpu = [OfficeLab.WindowsCounters]::ReadCpu()
        Start-Sleep -Milliseconds 300
    }
    $current = [OfficeLab.WindowsCounters]::ReadCpu()
    $idle = $current[0] - $script:OfficePreviousCpu[0]
    $total = $current[1] - $script:OfficePreviousCpu[1]
    $script:OfficePreviousCpu = $current
    if ($total -le 0 -or $idle -lt 0) { throw 'No CPU interval available.' }
    return [Math]::Round([Math]::Max(0.0, 100.0 * ($total - $idle) / $total), 2)
}

function Get-OfficeDisks {
    foreach ($drive in [System.IO.DriveInfo]::GetDrives()) {
        if ($drive.DriveType -ne 'Fixed' -or -not $drive.IsReady) { continue }
        try {
            $letter = $drive.Name.TrimEnd('\')
            $total = $drive.TotalSize
            $free = $drive.TotalFreeSpace
            @{
                mount = if ($letter -eq $env:SystemDrive) { '/' } else { $letter }
                label = $letter
                used_bytes = $total - $free
                total_bytes = $total
                available_bytes = $drive.AvailableFreeSpace
            }
        } catch [System.IO.IOException] {
            # A removable SSD can disconnect between enumeration and measurement.
            continue
        }
    }
}

function Get-OfficeMetrics {
    param(
        [Parameter(Mandatory)][string]$ServerId,
        [Parameter(Mandatory)][string]$DisplayName
    )

    if ($null -eq $script:OfficeHardware -or $script:OfficeHardware.refresh_at -le [DateTime]::UtcNow) {
        $script:OfficeHardware = Get-OfficeHardware
    }
    $hardware = $script:OfficeHardware
    $cpu = Get-OfficeCpuPercent
    $memory = [OfficeLab.WindowsCounters]::ReadMemory()
    $disks = @(Get-OfficeDisks)
    $systemDisk = $disks | Where-Object { $_.mount -eq '/' }
    if ($null -eq $systemDisk) { throw 'System drive unavailable.' }

    [long]$rx = 0
    [long]$tx = 0
    $interfaces = @(foreach ($adapter in [Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces()) {
        if ($adapter.Id -notin $hardware.adapter_ids -or $adapter.OperationalStatus -ne 'Up') { continue }
        try {
            $stats = $adapter.GetIPStatistics()
            $rx += $stats.BytesReceived
            $tx += $stats.BytesSent
            @{ name = $adapter.Name; rx_bytes = $stats.BytesReceived; tx_bytes = $stats.BytesSent }
        } catch [Net.NetworkInformation.NetworkInformationException] {
            # A network adapter may disappear during a Wi-Fi or docking transition.
            continue
        }
    })

    # Windows has no equivalent of Linux load averages. Do not generate synthetic values.
    return @{
        server_id = $ServerId
        display_name = $DisplayName
        hostname = [Environment]::MachineName
        os_name = $hardware.os_name
        cpu_model = $hardware.cpu_model
        cpu_cores_physical = $hardware.cpu_cores_physical
        cpu_cores_logical = $hardware.cpu_cores_logical
        cpu_percent = $cpu
        uptime_seconds = [long][Math]::Floor([OfficeLab.WindowsCounters]::GetTickCount64() / 1000)
        ram_total_bytes = [long]$memory.TotalPhysical
        ram_used_bytes = [long]($memory.TotalPhysical - $memory.AvailablePhysical)
        disk_total_bytes = $systemDisk.total_bytes
        disk_used_bytes = $systemDisk.used_bytes
        disks = $disks
        net_interfaces = $interfaces
        net_rx_bytes = $rx
        net_tx_bytes = $tx
        gpus = @($hardware.gpu_names | ForEach-Object { @{ name = $_ } })
        containers = @()
    }
}
