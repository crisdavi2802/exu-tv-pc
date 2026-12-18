# Copia el paquete EXU a la unidad E:\EXU (o a una ruta por parámetro).
# Uso desde PowerShell:
#   .\copiar-a-E.ps1
#   .\copiar-a-E.ps1 -Dest "D:\EXU"

param(
  [string]$Dest = "E:\EXU"
)

$ErrorActionPreference = "Stop"
$src = Split-Path -Parent $MyInvocation.MyCommand.Path

Write-Host "==> Copiando desde $src a $Dest"

if (-not (Test-Path $Dest)) {
  New-Item -ItemType Directory -Path $Dest -Force | Out-Null
}

Get-ChildItem -Path $src -Force | ForEach-Object {
  $name = $_.Name
  $to = Join-Path $Dest $name
  if ($_.PSIsContainer) {
    if (Test-Path $to) { Remove-Item -Recurse -Force $to } else { New-Item -ItemType Directory -Path $to -Force | Out-Null }
    Copy-Item -Path (Join-Path $_.FullName '*') -Destination $to -Recurse -Force
  } else {
    Copy-Item -Path $_.FullName -Destination $to -Force
  }
}

Write-Host "==> Listo."
