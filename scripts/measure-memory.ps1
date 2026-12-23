<#
.SYNOPSIS
Measures total memory (Private Working Set / Working Set) and CPU usage of
zlocalhost on Windows, including the desktop app, its WebView2 child processes,
and the shared background daemon (`--daemon` / `zlocalhost`).

.DESCRIPTION
Compares measured totals against zlocalhost targets:
  - Window open (normal use): <= 250 MB
  - Window closed (tray only): <= 100 MB
  - Idle CPU: <= 1%
#>
param(
    [int]$SampleSeconds = 3
)

$ErrorActionPreference = 'Stop'

function Get-ZlocalhostProcesses {
    $all = Get-CimInstance Win32_Process | Where-Object {
        $_.Name -match '^(zlocalhost-app|zlocalhost|msedgewebview2)\.exe$'
    }
    $appIds = @($all | Where-Object { $_.Name -match '^(zlocalhost-app|zlocalhost)\.exe$' } | Select-Object -ExpandProperty ProcessId)
    if ($appIds.Count -eq 0) {
        return @()
    }
    # Walk descendants so we only count WebView2 processes owned by zlocalhost.
    $included = New-Object 'System.Collections.Generic.HashSet[int]'
    foreach ($id in $appIds) { [void]$included.Add([int]$id) }
    $changed = $true
    while ($changed) {
        $changed = $false
        foreach ($p in $all) {
            if ($included.Contains([int]$p.ParentProcessId) -and -not $included.Contains([int]$p.ProcessId)) {
                [void]$included.Add([int]$p.ProcessId)
                $changed = $true
            }
        }
    }
    return @($all | Where-Object { $included.Contains([int]$_.ProcessId) })
}

$procs = Get-ZlocalhostProcesses
if ($procs.Count -eq 0) {
    Write-Host "No running zlocalhost processes found. Start zlocalhost first (e.g. pnpm tauri dev or installed zlocalhost-app.exe)." -ForegroundColor Yellow
    exit 1
}

$ids = @($procs | Select-Object -ExpandProperty ProcessId)
$before = @{}
foreach ($id in $ids) {
    $gp = Get-Process -Id $id -ErrorAction SilentlyContinue
    if ($gp) { $before[$id] = $gp.CPU }
}

Start-Sleep -Seconds $SampleSeconds

$totalPrivateMB = 0.0
$totalWorkingMB = 0.0
$totalCpuPct = 0.0
$logicalCores = [Environment]::ProcessorCount

Write-Host ""
Write-Host ("{0,-24} {1,7} {2,12} {3,12} {4,8}" -f "Process", "PID", "Private MB", "Working MB", "CPU %")
Write-Host ("-" * 68)

foreach ($p in (Get-ZlocalhostProcesses)) {
    $gp = Get-Process -Id $p.ProcessId -ErrorAction SilentlyContinue
    if (-not $gp) { continue }
    $privMB = [math]::Round($gp.PrivateMemorySize64 / 1MB, 1)
    $wsMB = [math]::Round($gp.WorkingSet64 / 1MB, 1)
    $cpuDelta = 0.0
    if ($before.ContainsKey($p.ProcessId) -and $null -ne $gp.CPU -and $null -ne $before[$p.ProcessId]) {
        $cpuDelta = [math]::Max(0.0, ($gp.CPU - $before[$p.ProcessId]))
    }
    $cpuPct = [math]::Round(($cpuDelta / ($SampleSeconds * $logicalCores)) * 100.0, 2)
    $totalPrivateMB += $privMB
    $totalWorkingMB += $wsMB
    $totalCpuPct += $cpuPct
    Write-Host ("{0,-24} {1,7} {2,12:N1} {3,12:N1} {4,8:N2}" -f $p.Name, $p.ProcessId, $privMB, $wsMB, $cpuPct)
}

Write-Host ("-" * 68)
Write-Host ("{0,-24} {1,7} {2,12:N1} {3,12:N1} {4,8:N2}" -f "TOTAL", "", $totalPrivateMB, $totalWorkingMB, $totalCpuPct)
Write-Host ""
Write-Host "Targets: window open <= 250 MB | tray only <= 100 MB | idle CPU <= 1%"
