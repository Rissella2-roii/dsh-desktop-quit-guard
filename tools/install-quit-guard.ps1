param([switch]$Restore)
$ErrorActionPreference = 'Stop'

$Here = $PSScriptRoot
$Patcher = Join-Path $Here 'patch-desktop-quit-guard.py'

function Get-DshInstallLocation {
    $keys = @(
        'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*',
        'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*',
        'HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*'
    )
    foreach ($key in $keys) {
        $entry = Get-ItemProperty -Path $key -ErrorAction SilentlyContinue |
            Where-Object { $_.DisplayName -like 'DeepSeek Harness*' -and $_.InstallLocation } |
            Select-Object -First 1
        if ($null -ne $entry) { return $entry.InstallLocation }
    }
    return $null
}

function Resolve-Python {
    $candidates = @()
    if (-not [string]::IsNullOrWhiteSpace($env:DSH_PYTHON)) { $candidates += $env:DSH_PYTHON }
    $runtimes = Join-Path $env:USERPROFILE '.dsh\dsh-runtimes'
    if (Test-Path -LiteralPath $runtimes) {
        $candidates += Get-ChildItem -LiteralPath $runtimes -Directory -ErrorAction SilentlyContinue |
            ForEach-Object { Join-Path $_.FullName 'dependencies\python\python.exe' }
    }
    $install = Get-DshInstallLocation
    if ($null -ne $install) {
        $candidates += Join-Path $install 'resources\runtime\primary-runtime\dependencies\python\python.exe'
    }
    foreach ($candidate in $candidates) {
        if (Test-Path -LiteralPath $candidate) { return $candidate }
    }
    foreach ($name in @('python', 'py')) {
        $command = Get-Command $name -ErrorAction SilentlyContinue
        if ($null -eq $command) { continue }
        try {
            & $name --version *> $null
            if ($LASTEXITCODE -eq 0) { return $name }
        } catch { }
    }
    return $null
}

function Test-DshRunning {
    return @(Get-Process -Name 'DeepSeek Harness' -ErrorAction SilentlyContinue).Count -gt 0
}

function Wait-ForDshExit {
    if (-not (Test-DshRunning)) { return }
    Write-Host ''
    Write-Host 'DeepSeek Harness 正在运行。'
    Write-Host '请从系统托盘右键 → 退出（关闭窗口只是最小化，不算退出）。'
    Write-Host '这个窗口会自动等待，退出后继续；不想继续就直接关掉本窗口。'
    while (Test-DshRunning) { Start-Sleep -Seconds 2 }
    Write-Host '检测到 DeepSeek Harness 已退出，继续…'
}

function Get-ApplicationPath {
    $lines = & $Python $Patcher --where 2>$null
    if ($LASTEXITCODE -eq 0 -and $lines) {
        $asar = ([string]($lines | Select-Object -Last 1)).Trim()
        $exe = Join-Path (Split-Path -Parent (Split-Path -Parent $asar)) 'DeepSeek Harness.exe'
        if (Test-Path -LiteralPath $exe) { return $exe }
    }
    return $null
}

$Python = Resolve-Python
if ($null -eq $Python) {
    Write-Host '找不到 Python 3。请安装 Python 3，或设置 DSH_PYTHON 环境变量指向 python.exe。'
    Write-Host 'Not found: Python 3 (set DSH_PYTHON to python.exe).'
    Read-Host '按回车退出'
    exit 1
}

Write-Host ''
Write-Host 'DeepSeek Harness - 彻底关闭补丁 / quit guard patch'
Write-Host '------------------------------------------------'

$code = 0
if ($Restore) {
    Wait-ForDshExit
    & $Python $Patcher --restore
    $code = $LASTEXITCODE
    if ($code -eq 0) { Write-Host '已恢复原始 app.asar。重启 DeepSeek Harness 后关闭按钮恢复原来的行为。' }
} else {
    Wait-ForDshExit
    & $Python $Patcher --apply
    $code = $LASTEXITCODE
    if ($code -eq 0) {
        Write-Host ''
        Write-Host '补丁已生效。打开「设置 → 通用」，就能看到「彻底关闭 DeepSeek Harness」开关。'
        Write-Host '默认关闭：每次点关闭按钮都会询问「最小化到托盘」还是「完全关闭」。'
        Write-Host '打开开关：关闭时只确认「是否完全关闭」。'
        $application = Get-ApplicationPath
        if ($null -ne $application) {
            Write-Host ''
            $answer = Read-Host '现在重新启动 DeepSeek Harness？(Y/n)'
            if ($answer -notmatch '^[Nn]') {
                Start-Process -FilePath $application | Out-Null
                Write-Host '已启动 DeepSeek Harness。'
            }
        }
    }
}

Write-Host ''
Read-Host '按回车关闭此窗口'
exit $code
