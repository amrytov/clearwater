#Requires -Version 5.1
<#
    Clearwater live wallpaper — установщик.
    Кладёт обои в библиотеку Lively Wallpaper, при необходимости сначала ставит сам Lively.
    Ничего не требует от пользователя, кроме согласия на UAC при установке Lively.
#>
[CmdletBinding()]
param(
    [ValidateSet('cyprus', 'classic')]
    [string]$Scene = 'cyprus',
    [switch]$NoElevate,
    # внутренний флаг: так себя запускает копия с правами администратора —
    # она только ставит Lively и сразу выходит
    [switch]$InstallOnly
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$root = Split-Path -Parent $here
$log = Join-Path $env:TEMP 'clearwater-install.log'

function Say($m) { Write-Host $m; Add-Content -Path $log -Value ("[{0:HH:mm:ss}] {1}" -f (Get-Date), $m) -Encoding UTF8 }
function Die($m) { Say "ОШИБКА: $m"; exit 1 }

function Test-Admin {
    ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole(
        [Security.Principal.WindowsBuiltInRole]::Administrator)
}

# ждёт именно этот процесс: Start-Process -Wait в PowerShell 5.1 ждёт ещё и всех
# потомков, а Lively — треевое приложение и не закрывается никогда
function Wait-Exited($proc, [int]$timeoutSec, [string]$what) {
    if (-not $proc) { return $false }
    $deadline = (Get-Date).AddSeconds($timeoutSec)
    while (-not $proc.HasExited -and (Get-Date) -lt $deadline) { Start-Sleep -Milliseconds 400; $proc.Refresh() }
    if (-not $proc.HasExited) { Say "$what не завершился за $timeoutSec с."; return $false }
    return $true
}

# --- Lively ---------------------------------------------------------------
$livelyExe = Join-Path $env:LOCALAPPDATA 'Programs\Lively Wallpaper\Lively.exe'
if (-not (Test-Path $livelyExe)) { $livelyExe = Join-Path $env:ProgramFiles 'Lively Wallpaper\Lively.exe' }

function Get-LivelySetupUrl {
    try {
        $r = Invoke-RestMethod -Uri 'https://api.github.com/repos/lively-community/lively/releases/latest' `
            -Headers @{ 'User-Agent' = 'clearwater-installer' } -TimeoutSec 40
        $asset = $r.assets | Where-Object { $_.name -like 'lively_setup_*_full_*.exe' } | Select-Object -First 1
        if ($asset) { return $asset.browser_download_url }
    } catch {
        Say "Не удалось спросить GitHub API, беру закреплённую версию."
    }
    return 'https://github.com/lively-community/lively/releases/download/v2.2.1.0/lively_setup_x86_full_v2210.exe'
}

function Install-LivelySetup($setup, $setupArgs) {
    # без -Wait: ждём только setup.exe, иначе Lively, запущенный Inno Setup в конце
    # установки, держит установщик (и нас) вечно
    $p = Start-Process -FilePath $setup -ArgumentList $setupArgs -PassThru
    if (-not (Wait-Exited $p 1200 'Установщик Lively')) { try { $p.Kill() } catch {}; return $false }
    return ($p.ExitCode -eq 0)
}

function Install-Lively {
    if (Test-Path $livelyExe) { Say "Lively уже установлен: $livelyExe"; return }

    Say 'Lively Wallpaper не найден — скачиваю установщик (~210 МБ, один раз).'
    $url = Get-LivelySetupUrl
    $setup = Join-Path $env:TEMP 'lively_setup.exe'
    Invoke-WebRequest -Uri $url -OutFile $setup -UseBasicParsing -TimeoutSec 1800
    Say "Скачано: $([math]::Round((Get-Item $setup).Length/1MB)) МБ"

    $setupArgs = '/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', "/LOG=$env:TEMP\lively-setup.log"
    Say 'Устанавливаю Lively (может понадобиться подтверждение UAC)…'
    if (-not (Install-LivelySetup $setup $setupArgs)) {
        Say 'Тихая установка не удалась, пробую с правами администратора.'
        $p = Start-Process -FilePath $setup -ArgumentList $setupArgs -Verb RunAs -PassThru
        $null = Wait-Exited $p 1200 'Установщик Lively'
    }
    Remove-Item $setup -Force -ErrorAction SilentlyContinue

    for ($i = 0; $i -lt 40 -and -not (Test-Path $livelyExe); $i++) { Start-Sleep -Milliseconds 500 }
    if (-not (Test-Path $livelyExe)) { Die 'Lively не установился — поставьте вручную с https://livelywallpaper.app/ и запустите установщик снова.' }
    Say "Lively установлен: $livelyExe"
}

function Start-Lively {
    if (Get-Process -Name 'Lively' -ErrorAction SilentlyContinue) { return }
    Say 'Запускаю Lively…'
    Start-Process -FilePath $livelyExe -ArgumentList 'app', '--showApp', 'false'
    Start-Sleep -Seconds 12
}

function Restart-Lively {
    $procs = Get-Process -Name 'Lively*' -ErrorAction SilentlyContinue
    if ($procs) {
        Say 'Перезапускаю Lively, чтобы библиотека подхватила новые файлы…'
        $procs | Stop-Process -Force -ErrorAction SilentlyContinue
        Start-Sleep -Seconds 2
    }
    Start-Lively
}

# установщик Lively в конце сам запускает Lively — из-под администратора он
# наследует права, после чего обычный процесс уже не может им управлять
function Stop-StrayLively {
    $procs = Get-Process -Name 'Lively*' -ErrorAction SilentlyContinue
    if (-not $procs) { return }
    Say 'Гашу Lively, который установщик запустил с правами администратора.'
    $procs | Stop-Process -Force -ErrorAction SilentlyContinue
    Start-Sleep -Seconds 2
}

# --- обои ----------------------------------------------------------------
$srcDirs = @((Join-Path $here 'wallpapers'), (Join-Path $root 'wallpaper'))
$imgDirs = @((Join-Path $here 'wallpapers'), (Join-Path $root 'docs'))

function Find-File($dirs, $names) {
    foreach ($d in $dirs) {
        foreach ($n in $names) {
            $p = Join-Path $d $n
            if (Test-Path $p) { return $p }
        }
    }
    return $null
}

function Install-Scene {
    param([hashtable]$sc)

    $html = Find-File $srcDirs @($sc.html, $sc.alt)
    if (-not $html) { Die "в установщике нет файла сцены $($sc.html) — распакуйте архив целиком." }

    $library = Join-Path $env:LOCALAPPDATA 'Lively Wallpaper\Library\wallpapers'
    $dir = Join-Path $library $sc.id
    New-Item -ItemType Directory -Force -Path $dir | Out-Null

    Copy-Item $html (Join-Path $dir 'index.html') -Force

    $thumb = Find-File $imgDirs @($sc.thumb, $sc.thumbAlt)
    if ($thumb) { Copy-Item $thumb (Join-Path $dir 'thumbnail.jpg') -Force }

    # панель настроек в Lively: правый клик по обоям → Customise
    $props = Find-File @($here) @($sc.props)
    if ($props) { Copy-Item $props (Join-Path $dir 'LivelyProperties.json') -Force }

    $info = [ordered]@{
        AppVersion = '1.0.0.0'
        Title      = $sc.title
        Thumbnail  = 'thumbnail.jpg'
        Preview    = $null
        Desc       = $sc.desc
        Author     = 'Aurelien Gimazane (Lumaris); wallpaper build'
        License    = 'MIT'
        Contact    = 'https://github.com/Aureliengmz/clearwater'
        Type       = 1
        FileName   = 'index.html'
    }
    $json = $info | ConvertTo-Json
    [IO.File]::WriteAllText((Join-Path $dir 'LivelyInfo.json'), $json, (New-Object Text.UTF8Encoding($false)))
    return $dir
}

function Test-WallpaperApplied($dir) {
    $layout = Join-Path $env:LOCALAPPDATA 'Lively Wallpaper\WallpaperLayout.json'
    if (Test-Path $layout) {
        $raw = Get-Content $layout -Raw -ErrorAction SilentlyContinue
        if ($raw -and ($raw -match [regex]::Escape($dir))) { return $true }
    }
    # WallpaperLayout.json Lively пишет с задержкой (иногда при выходе), а в лог
    # строку "Setting wallpaper" добавляет сразу — по ней и проверяем
    $logDir = Join-Path $env:LOCALAPPDATA 'Lively Wallpaper\logs'
    if (Test-Path $logDir) {
        $latest = Get-ChildItem $logDir -Filter '*.txt' | Sort-Object LastWriteTime -Descending | Select-Object -First 1
        if ($latest) {
            foreach ($line in (Get-Content $latest.FullName -Tail 400 -ErrorAction SilentlyContinue)) {
                if ($line -like '*Setting wallpaper:*' -and $line -match [regex]::Escape($dir)) { return $true }
            }
        }
    }
    return $false
}

function Set-LivelyWallpaper($dir) {
    for ($attempt = 1; $attempt -le 2; $attempt++) {
        # у CLI тоже бывает затык, если Lively занят: не висим дольше 20 с
        $p = Start-Process -FilePath $livelyExe -ArgumentList "setwp --file `"$dir`" --monitor 1" -PassThru -WindowStyle Hidden
        if (-not (Wait-Exited $p 20 'setwp')) { try { $p.Kill() } catch {} }
        for ($i = 0; $i -lt 24; $i++) {
            if (Test-WallpaperApplied $dir) { return $true }
            Start-Sleep -Milliseconds 500
        }
        Say "Lively пока не применил обои (попытка $attempt из 2) — повторяю."
    }
    return $false
}

function Show-ElevatedLivelyHint {
    $p = Get-Process -Name 'Lively' -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($p -and [string]::IsNullOrEmpty($p.Path)) {
        Say 'Lively сейчас запущен с правами администратора: в таком режиме он игнорирует команды обычного процесса.'
        Say 'Закройте Lively (иконка в трее → Exit) или перезагрузите компьютер и запустите install.cmd снова.'
    }
}

Say '=========================================='
Say '  Clearwater — живые обои для Windows'
Say '=========================================='

# права администратора нужны только для установки самого Lively,
# поэтому при уже установленном Lively скрипт работает как обычный пользователь
if ($InstallOnly) {
    Install-Lively
    Stop-StrayLively
    exit 0
}

if (-not (Test-Path $livelyExe) -and -not (Test-Admin) -and -not $NoElevate) {
    Say 'Lively не установлен — перезапускаю установку с правами администратора.'
    $relaunch = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "`"$PSCommandPath`"", '-Scene', $Scene, '-InstallOnly')
    try {
        $elev = Start-Process powershell -Verb RunAs -ArgumentList $relaunch -PassThru
    } catch {
        Die "не удалось получить права администратора: $($_.Exception.Message)"
    }
    $null = Wait-Exited $elev 2400 'Установка Lively'
    if (-not $elev.HasExited) { Die 'Установка Lively не завершилась за 40 минут.' }
    if ($elev.ExitCode -ne 0) { Die 'Установка Lively не удалась — смотрите лог выше.' }
    if (-not (Test-Path $livelyExe)) { Die 'Lively не установился — поставьте вручную с https://livelywallpaper.app/ и запустите установщик снова.' }
    Say 'Lively установлен, продолжаю как обычный пользователь.'
}

Install-Lively
Restart-Lively

$scenes = @(
    @{ id = 'clearwater.cw1'; title = 'Clearwater'; html = 'Clearwater.html'; alt = 'clearwater.html'
       thumb = 'Clearwater.jpg'; thumbAlt = 'classic.jpg'; props = 'LivelyProperties-classic.json'
       desc = 'Real-time photoreal shallow water: FFT ocean, caustics, lens glare. Deep view.' }
    @{ id = 'cyprus.cw2'; title = 'Clearwater - Cyprus'; html = 'Clearwater-Cyprus.html'; alt = 'cyprus.html'
       thumb = 'Clearwater-Cyprus.jpg'; thumbAlt = 'cyprus.jpg'; props = 'LivelyProperties.json'
       desc = 'Quiet afternoon on a pebble shore: low sun, clear shallows, weak surf.' }
)

$dirs = @{}
foreach ($sc in $scenes) { $dirs[$sc.id] = Install-Scene $sc }
Say 'Оба варианта добавлены в библиотеку Lively.'

$target = if ($Scene -eq 'classic') { $dirs['clearwater.cw1'] } else { $dirs['cyprus.cw2'] }

$ok = Set-LivelyWallpaper $target
if (-not $ok) {
    # файлы на месте, но Lively их почему-то не принял: перезапускаем его и пробуем ещё раз
    Restart-Lively
    $ok = Set-LivelyWallpaper $target
}
if ($ok) {
    Say "Обои применены: $(Split-Path -Leaf $target)"
} else {
    Show-ElevatedLivelyHint
    Die "Lively не применил обои из $target. Обои лежат в библиотеке — выберите их вручную в Lively."
}

# автозапуск с Windows (настройка Lively, не реестр)
$settingsPath = Join-Path $env:LOCALAPPDATA 'Lively Wallpaper\Settings.json'
if (Test-Path $settingsPath) {
    try {
        $s = Get-Content $settingsPath -Raw | ConvertFrom-Json
        if (-not $s.Startup) {
            $s.Startup = $true
            [IO.File]::WriteAllText($settingsPath, ($s | ConvertTo-Json -Depth 10), (New-Object Text.UTF8Encoding($false)))
            Say 'Включён автозапуск Lively.'
        }
    } catch { Say "Автозапуск не настроен: $($_.Exception.Message)" }
}

Say ''
Say 'Готово. Иконка Lively в трее → там же переключение между «Clearwater» и «Clearwater - Cyprus».'
Say 'Настройки сцены: правый клик по обоям в Lively → Customise (солнце, облака, дымка, волны, качество, панорамирование).'
Say 'Заметки по производительности и настройкам: README.txt рядом с установщиком.'
exit 0
