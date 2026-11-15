# Windows PowerShell 5.1；由 launch.ps1 载入。
function Confirm-LabInstall([string]$Description) {
    Write-Host "需要准备：$Description"
    if ($script:LabCheckOnly) { throw '环境不完整。请运行 start.bat --install，或双击 start.bat 按提示准备。' }
    if (-not $script:LabInstallApproved) {
        Write-Host '将创建项目 .venv。缺失的 Python/MSYS2 通过 winget 下载，Python 包通过 pip 安装。'
        Write-Host '安装 GCC/GDB 会先完整更新所选 MSYS2，请先关闭该环境中的程序。可能需要系统安装授权。'
        $answer = Read-Host '是否继续安装并接受相应软件和下载源协议？[y/N]'
        if ($answer -notmatch '^(y|yes)$') { throw '已取消环境准备，未启动服务。' }
        $script:LabInstallApproved = $true
    }
}

function Install-LabPackage([string]$Id) {
    $winget = Get-Command winget.exe -ErrorAction SilentlyContinue
    if (-not $winget) { throw '缺少 winget，请安装 https://aka.ms/getwinget ，或从 https://www.python.org/downloads/windows/ 和 https://www.msys2.org/ 安装环境后重试。' }
    & $winget.Source install --exact --id $Id --source winget --architecture x64 --accept-package-agreements --accept-source-agreements --disable-interactivity | Out-Host
    if ($LASTEXITCODE -ne 0) { throw "winget 安装 $Id 失败（$LASTEXITCODE），请检查网络和安装权限。" }
}

function Test-LabPython([string]$Path) {
    if (-not $Path -or -not (Test-Path -LiteralPath $Path) -or $Path -like '*WindowsApps*') { return $false }
    try {
        $result = & $Path -I -c 'import sys, struct, sysconfig; print(123456789 if sys.version_info >= (3,10) and struct.calcsize(''P'')==8 and sysconfig.get_path(''scripts'').lower().endswith(''scripts'') else 0)' 2>$null
        return ($LASTEXITCODE -eq 0 -and $result -contains '123456789')
    } catch { return $false }
}

function Find-LabPython {
    $candidates = @()
    $command = @(Get-Command python.exe -All -ErrorAction SilentlyContinue)
    foreach ($entry in $command) { $candidates += $entry.Source }
    $launcher = Get-Command py.exe -ErrorAction SilentlyContinue
    if ($launcher) {
        try {
        $candidates += @(& $launcher.Source -0p 2>$null | ForEach-Object {
            if ($_ -match '([A-Za-z]:\\.+python.exe)\s*$') { $matches[1] }
        })
        } catch { Write-Host 'Python Launcher 不可用，继续检测其它 Python。' }
    }
    foreach ($key in @('HKCU:\Software\Python\PythonCore', 'HKLM:\Software\Python\PythonCore')) {
        foreach ($version in @(Get-ChildItem $key -ErrorAction SilentlyContinue)) {
            $install = Get-ItemProperty ($version.PSPath + '\InstallPath') -ErrorAction SilentlyContinue
            if ($install.ExecutablePath) { $candidates += $install.ExecutablePath }
            elseif ($install.'(default)') { $candidates += Join-Path $install.'(default)' 'python.exe' }
        }
    }
    foreach ($candidate in $candidates | Select-Object -Unique) {
        if (Test-LabPython $candidate) { return $candidate }
    }
}

function Find-LabTools([string]$Python) {
    $candidates = @((Join-Path $script:LabRoot 'runtime/ucrt64/bin'), 'C:\msys64\ucrt64\bin')
    foreach ($msys in @(Find-LabMsys)) { if ($msys) { $candidates += Join-Path $msys 'ucrt64/bin' } }
    if ($env:CXX) { $candidates += Split-Path $env:CXX }
    $candidates += $env:PATH -split ';'
    foreach ($directory in $candidates | Select-Object -Unique) {
        if (-not $directory) { continue }
        $compiler = Join-Path $directory 'g++.exe'
        $gdb = Join-Path $directory 'gdb.exe'
        if ((Test-Path -LiteralPath $compiler) -and (Test-Path -LiteralPath $gdb)) {
            try {
                # 复用正式启动的中文路径 junction 和工具链环境，子进程退出时回收。
                & $Python -I -c 'import subprocess,sys,os,shutil; from pathlib import Path; sys.path.insert(0,str(Path(sys.argv[1])/''src'')); os.environ[''CODE_LAB_TOOL_BIN'']=sys.argv[2]; from code_lab.bootstrap import configure; configure(); a=subprocess.run([os.environ[''CXX''],''--version''],capture_output=True,timeout=15); g=Path(shutil.which(''gdb'')); b=subprocess.run([str(g),''--data-directory=''+str(g.parent.parent/''share/gdb''),''--nx'',''--batch'',''-ex'',''python import gdb; print(123456789)''],capture_output=True,timeout=15); sys.exit(0 if a.returncode==0 and b.returncode==0 and b''123456789'' in b.stdout else 1)' $script:LabRoot $directory 2>$null
            if ($LASTEXITCODE -eq 0) { return $directory }
            } catch { continue }
        }
    }
}

function Find-LabMsys {
    $candidates = @('C:\msys64')
    foreach ($entry in $env:PATH -split ';') {
        if ($entry -and (Test-Path -LiteralPath (Join-Path $entry 'g++.exe'))) { $candidates += Split-Path (Split-Path $entry) }
    }
    foreach ($key in @('HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*', 'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*')) {
        $candidates += @(Get-ItemProperty $key -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName -like '*MSYS2*' } | ForEach-Object { $_.InstallLocation })
    }
    foreach ($directory in $candidates | Select-Object -Unique) {
        if ($directory -and (Test-Path -LiteralPath (Join-Path $directory 'usr/bin/pacman.exe'))) { Write-Output $directory }
    }
}

function Initialize-LabEnvironment {
    $portable = Join-Path $script:LabRoot 'runtime/python/python.exe'
    $venv = Join-Path $script:LabRoot '.venv/Scripts/python.exe'
    $python = $null
    foreach ($candidate in @($portable, $venv)) {
        if (Test-LabPython $candidate) { $python = $candidate; break }
    }
    if (-not $python) {
        Confirm-LabInstall '项目 Python 环境（Python 3.10+ x64）'
        if (Test-Path -LiteralPath (Join-Path $script:LabRoot '.venv')) { throw '现有 .venv 无法运行；请先改名备份后重试，启动器不会覆盖。' }
        $basePython = Find-LabPython
        if (-not $basePython) {
            Install-LabPackage 'Python.Python.3.12'
            $basePython = Find-LabPython
        }
        if (-not $basePython) { throw '安装后仍未检测到 Python 3.10+ x64，请检查安装结果。' }
        Write-Host "复用本机 Python：$basePython"
        & $basePython -I -m venv (Join-Path $script:LabRoot '.venv') | Out-Host
        if ($LASTEXITCODE -ne 0) { throw '创建 .venv 失败，请检查目录权限。' }
        $python = $venv
    }
    Write-Host "使用 Python：$python"
    $requirements = Join-Path $script:LabRoot 'requirements.txt'
    # 缺少包属于正常检测结果，不通过 stderr 抛出 PowerShell 异常。
    $probe = 'from importlib import metadata; import sys; from pathlib import Path; r=[s.strip().split(''=='') for s in Path(sys.argv[1]).read_text(encoding=''utf-8'').splitlines() if s.strip() and not s.startswith(''#'')]; installed={d.metadata[''Name''].lower():d.version for d in metadata.distributions()}; sys.exit(0 if all(installed.get(n.lower())==v for n,v in r) else 1)'
    & $python -I -c $probe $requirements
    if ($LASTEXITCODE -ne 0) {
        Confirm-LabInstall 'requirements.txt 锁定的 Python 包'
        $wheelhouse = Join-Path $script:LabRoot 'wheelhouse'
        $offlineOk = $false
        if (Test-Path -LiteralPath $wheelhouse) {
            & $python -m pip install --disable-pip-version-check --no-index --find-links $wheelhouse -r $requirements | Out-Host
            $offlineOk = $LASTEXITCODE -eq 0
        }
        if (-not $offlineOk) {
            & $python -m pip install --disable-pip-version-check --retries 1 --timeout 20 -r $requirements | Out-Host
            if ($LASTEXITCODE -ne 0) { throw 'Python 依赖安装失败，请检查网络；也可将匹配的 wheel 放入 wheelhouse 后重试。' }
        }
    }
    $tools = Find-LabTools $python
    if (-not $tools) {
        Confirm-LabInstall 'GCC 和支持 Python 的 GDB（MSYS2 UCRT64）'
        $msys = @(Find-LabMsys) | Select-Object -First 1
        if (-not $msys) {
            Install-LabPackage 'MSYS2.MSYS2'
            $msys = @(Find-LabMsys) | Select-Object -First 1
        }
        if (-not $msys) { throw '未能定位 MSYS2；请安装到 C:\msys64，或将 UCRT64 bin 加入 PATH。' }
        Write-Host "更新并安装工具：$msys"
        $bash = Join-Path $msys 'usr/bin/bash.exe'
        $previousSystem = $env:MSYSTEM
        $env:MSYSTEM = 'UCRT64'
        try {
            & $bash -lc 'pacman --noconfirm -Syuu' | Out-Host
            if ($LASTEXITCODE -ne 0) { throw 'MSYS2 核心更新失败，请在 MSYS2 终端完成 pacman -Syu 后重试。' }
            & $bash -lc 'pacman --noconfirm -Suu' | Out-Host
            if ($LASTEXITCODE -ne 0) { throw 'MSYS2 更新失败，请检查网络后重试。' }
            & $bash -lc 'pacman --noconfirm -S --needed mingw-w64-ucrt-x86_64-gcc mingw-w64-ucrt-x86_64-gdb' | Out-Host
            if ($LASTEXITCODE -ne 0) { throw 'GCC/GDB 安装失败，请检查网络后重试。' }
        } finally { $env:MSYSTEM = $previousSystem }
        $env:PATH = (Join-Path $msys 'ucrt64/bin') + ';' + $env:PATH
        $tools = Find-LabTools $python
        if (-not $tools) { throw '安装后 GCC/GDB 检测仍未通过，请检查 MSYS2 安装结果。' }
    }
    Write-Host "使用 GCC/GDB：$tools"
    $env:CODE_LAB_TOOL_BIN = $tools
    return $python
}