$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
$env:PYTHONUTF8 = '1'
$env:PYTHONNOUSERSITE = '1'
Remove-Item Env:PYTHONHOME, Env:PYTHONPATH, Env:CODE_LAB_TOOL_BIN -ErrorAction SilentlyContinue
$script:LabRoot = $PSScriptRoot
$script:LabCheckOnly = $args -contains '--check'
$script:LabInstallApproved = $args -contains '--install'
try {
    if ($script:LabCheckOnly -and $script:LabInstallApproved) { throw '--check 只检查环境，不能与 --install 同时使用。' }
    . (Join-Path $PSScriptRoot 'scripts/setup-env.ps1')
    $labArguments = @($args | Where-Object { $_ -ne '--install' })
    if ($args -contains '--stop' -or $args -contains '--help' -or $args -contains '-h') {
        $labPython = $null
        foreach ($labCandidate in @('runtime/python/python.exe', '.venv/Scripts/python.exe')) {
            $labPath = Join-Path $PSScriptRoot $labCandidate
            if (Test-LabPython $labPath) { $labPython = $labPath; break }
        }
        if (-not $labPython) { $labPython = Find-LabPython }
        if (-not $labPython) { throw '未找到可用 Python；停止入口不会下载安装环境。' }
    } else {
        $labPython = Initialize-LabEnvironment
    }
    & $labPython (Join-Path $PSScriptRoot 'launch.py') @labArguments
    exit $LASTEXITCODE
} catch {
    Write-Host "环境准备失败：$($_.Exception.Message)" -ForegroundColor Red
    exit 1
}