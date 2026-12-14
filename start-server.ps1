$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$venvPath = Join-Path $projectRoot 'server\.venv'
$pythonPath = Join-Path $venvPath 'Scripts\python.exe'

if (-not (Test-Path -LiteralPath $pythonPath)) {
  py -3 -m venv $venvPath
  if ($LASTEXITCODE -ne 0) { throw 'Python虚拟环境创建失败' }
  & $pythonPath -m pip install --upgrade pip
  if ($LASTEXITCODE -ne 0) { throw 'pip更新失败' }
}

$requirementsPath = Join-Path $projectRoot 'server\requirements.txt'
$requirementsMarker = Join-Path $venvPath '.requirements.sha256'
$requirementsHash = (Get-FileHash -LiteralPath $requirementsPath -Algorithm SHA256).Hash
$installedRequirementsHash = if (Test-Path -LiteralPath $requirementsMarker) { (Get-Content -LiteralPath $requirementsMarker -Raw).Trim() } else { '' }
if ($requirementsHash -ne $installedRequirementsHash) {
  & $pythonPath -m pip install -r $requirementsPath
  if ($LASTEXITCODE -ne 0) { throw '后端依赖安装失败，请检查网络后重试' }
  Set-Content -LiteralPath $requirementsMarker -Value $requirementsHash -Encoding ascii
}

& $pythonPath (Join-Path $projectRoot 'server\prepare_image_models.py')
if ($LASTEXITCODE -ne 0) { throw '图片模型准备失败，请检查网络或模型路径' }

& $pythonPath (Join-Path $projectRoot 'server\app.py')
