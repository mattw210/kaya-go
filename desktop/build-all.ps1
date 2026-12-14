$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $PSScriptRoot

# 1. Sync web assets into ios/KayaGo/www/
Write-Host "1/3 Dong bo tai nguyen vao ios/KayaGo/www..."
$www = Join-Path $root 'ios\KayaGo\www'
New-Item -ItemType Directory -Force -Path "$www\css", "$www\js", "$www\icons" | Out-Null
Copy-Item "$root\index.html", "$root\favicon.ico", "$root\manifest.webmanifest" $www -Force
Copy-Item "$root\css\style.css" "$www\css\" -Force
Copy-Item "$root\js\*.js" "$www\js\" -Force
Copy-Item "$root\icons\*.png" "$www\icons\" -Force

# 2. Build single-file offline HTML bundle (KayaGo-iPhone-Offline.html)
Write-Host "2/3 Dong goi ban 1-file offline (KayaGo-iPhone-Offline.html)..."
$html = Get-Content -Raw -Encoding UTF8 "$root\index.html"
$css = Get-Content -Raw -Encoding UTF8 "$root\css\style.css"
$icon180B64 = [Convert]::ToBase64String([IO.File]::ReadAllBytes("$root\icons\icon-180.png"))

$scripts = @('engine.js', 'sound.js', 'ai.js', 'tutorial.js', 'renderer.js', 'app.js')
$mergedJs = ""
foreach ($s in $scripts) {
  $code = Get-Content -Raw -Encoding UTF8 "$root\js\$s"
  $mergedJs += "`n/* === $s === */`n$code`n"
}

# Inline CSS, icon, remove manifest/external script tags, inject merged JS
$single = $html
$single = $single -replace '<link rel="manifest" href="manifest.webmanifest" />\s*', ''
$single = $single -replace '<link rel="icon" type="image/x-icon" href="favicon.ico" />', "<link rel=`"icon`" type=`"image/png`" href=`"data:image/png;base64,$icon180B64`" />"
$single = $single -replace '<link rel="apple-touch-icon" sizes="180x180" href="icons/icon-180.png" />', "<link rel=`"apple-touch-icon`" sizes=`"180x180`" href=`"data:image/png;base64,$icon180B64`" />"
$single = $single -replace '<link rel="stylesheet" href="css/style.css" />', "<style>`n$css`n</style>"
$single = $single -replace '(?s)<script src="js/engine.js"></script>.*?<script src="js/app.js"></script>', "<script>`n$mergedJs`n</script>"

$singlePath = Join-Path $root 'KayaGo-iPhone-Offline.html'
[IO.File]::WriteAllText($singlePath, $single, (New-Object System.Text.UTF8Encoding($false)))
$singleKb = [Math]::Round((Get-Item $singlePath).Length / 1KB, 1)
Write-Host "Da tao: $singlePath ($singleKb KB)"

# 3. Rebuild standalone Windows KayaGo.exe
Write-Host "3/3 Bien dich lai KayaGo.exe cho Windows..."
& "$PSScriptRoot\build-exe.ps1"
