# Idempotent logon startup for the Ollama tray app, which starts the local API.
$exe = Join-Path $env:LOCALAPPDATA "Programs\Ollama\ollama app.exe"
$startup = Join-Path $env:APPDATA "Microsoft\Windows\Start Menu\Programs\Startup\Ollama.lnk"
if (-not (Test-Path $exe)) {
  Write-Output "SKIP: Ollama is not installed at $exe"
  exit 0
}
$shell = New-Object -ComObject WScript.Shell
$shortcut = $shell.CreateShortcut($startup)
if ($shortcut.TargetPath -eq $exe) {
  Write-Output "OK: startup shortcut already points at Ollama"
  exit 0
}
$shortcut.TargetPath = $exe
$shortcut.WorkingDirectory = Split-Path $exe
$shortcut.WindowStyle = 7
$shortcut.Description = "Start Ollama with Windows so FieldBase can use the local model"
$shortcut.Save()
Write-Output "OK: startup shortcut written"
