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
    [switch]$NoElevate
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$log = Join-Path $env:TEMP 'clearwater-install.log'

function Say($m) { Write-Host $m; Add-Content -Path $log -Value ("[{0:HH:mm:ss}] {1}" -f (Get-Date), $m) -Encoding UTF8 }
function Die($m) { Say "ОШИБКА: $m"; exit 1 }

function Test-Admin {
    ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole(
        [Security.Principal.WindowsBuiltInRole]::Administrator)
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

function Install-Lively {
    if (Test-Path $livelyExe) { Say "Lively уже установлен: $livelyExe"; return }

    Say 'Lively Wallpaper не найден — скачиваю установщик (~210 МБ, один раз).'
    $url = Get-LivelySetupUrl
    $setup = Join-Path $env:TEMP 'lively_setup.exe'
    Invoke-WebRequest -Uri $url -OutFile $setup -UseBasicParsing -TimeoutSec 1800
    Say "Скачано: $([math]::Round((Get-Item $setup).Length/1MB)) МБ"

    $setupArgs = '/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', "/LOG=$env:TEMP\lively-setup.log"
    Say 'Устанавливаю Lively (может понадобиться подтверждение UAC)…'
    $p = Start-Process -FilePath $setup -ArgumentList $setupArgs -Wait -PassThru
    if ($p.ExitCode -ne 0) {
        Say "Тихая установка не удалась (код $($p.ExitCode)), пробую с правами администратора."
        Start-Process -FilePath $setup -ArgumentList $setupArgs -Verb RunAs -Wait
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

# --- обои ----------------------------------------------------------------
function Install-Scene {
    param([string]$id, [string]$title, [string]$html, [string]$desc)

    $library = Join-Path $env:LOCALAPPDATA 'Lively Wallpaper\Library\wallpapers'
    $dir = Join-Path $library $id
    New-Item -ItemType Directory -Force -Path $dir | Out-Null

    Copy-Item (Join-Path $here "wallpapers\$html") (Join-Path $dir 'index.html') -Force

    $thumb = Join-Path $here "wallpapers\$([IO.Path]::GetFileNameWithoutExtension($html)).jpg"
    if (Test-Path $thumb) { Copy-Item $thumb (Join-Path $dir 'thumbnail.jpg') -Force }

    $info = [ordered]@{
        AppVersion = '1.0.0.0'
        Title      = $title
        Thumbnail  = 'thumbnail.jpg'
        Preview    = $null
        Desc       = $desc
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

Say '=========================================='
Say '  Clearwater — живые обои для Windows'
Say '=========================================='

# права администратора нужны только для установки самого Lively,
# поэтому при уже установленном Lively скрипт работает как обычный пользователь
if (-not (Test-Path $livelyExe) -and -not (Test-Admin) -and -not $NoElevate) {
    Say 'Lively не установлен — перезапускаю скрипт с правами администратора.'
    $relaunch = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "`"$PSCommandPath`"", '-Scene', $Scene)
    Start-Process powershell -Verb RunAs -ArgumentList $relaunch
    exit
}

Install-Lively
Start-Lively

$classic = Install-Scene -id 'clearwater.cw1' -title 'Clearwater' -html 'Clearwater.html' `
    -desc 'Real-time photoreal shallow water: FFT ocean, caustics, lens glare. Deep view.'
$cyprus = Install-Scene -id 'cyprus.cw2' -title 'Clearwater - Cyprus' -html 'Clearwater-Cyprus.html' `
    -desc 'Quiet afternoon on a pebble shore: low sun, clear shallows, weak surf.'
Say "Оба варианта добавлены в библиотеку Lively."

$target = if ($Scene -eq 'classic') { $classic } else { $cyprus }
& $livelyExe setwp --file "$target" --monitor 1 | Out-Null
Say "Обои применены: $(Split-Path -Leaf $target)"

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
Say 'Заметки по производительности и настройкам: README.txt рядом с установщиком.'
exit 0
