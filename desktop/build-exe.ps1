$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $PSScriptRoot
$csc = (Get-ChildItem "C:\Windows\Microsoft.NET\Framework64\v4.*\csc.exe" | Select-Object -First 1).FullName
if (-not $csc) {
  throw "Không tìm thấy trình biên dịch C# (.NET Framework csc.exe)."
}

$outExe = Join-Path $root 'KayaGo.exe'
$srcFile = Join-Path $PSScriptRoot 'KayaGoApp.cs'
$iconFile = Join-Path $root 'favicon.ico'

$resources = @(
  "/resource:$root\index.html,/index.html",
  "/resource:$root\favicon.ico,/favicon.ico",
  "/resource:$root\css\style.css,/css/style.css",
  "/resource:$root\js\engine.js,/js/engine.js",
  "/resource:$root\js\sound.js,/js/sound.js",
  "/resource:$root\js\ai.js,/js/ai.js",
  "/resource:$root\js\tutorial.js,/js/tutorial.js",
  "/resource:$root\js\renderer.js,/js/renderer.js",
  "/resource:$root\js\app.js,/js/app.js"
)

$argsList = @(
  '/nologo',
  '/optimize+',
  '/target:winexe',
  "/out:$outExe",
  "/win32icon:$iconFile",
  '/r:System.Windows.Forms.dll',
  '/r:System.Drawing.dll'
) + $resources + @($srcFile)

Write-Host "Đang biên dịch KayaGo.exe..."
& $csc @argsList
if ($LASTEXITCODE -ne 0) {
  throw "Biên dịch thất bại (exit code $LASTEXITCODE)."
}

$sizeKb = [Math]::Round((Get-Item $outExe).Length / 1KB, 1)
Write-Host "Hoàn tất! Đã tạo app Windows độc lập: $outExe ($sizeKb KB)"
