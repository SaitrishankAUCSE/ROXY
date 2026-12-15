$ErrorActionPreference = "Stop"

$projectDir = Split-Path -Parent $PSScriptRoot
$envFile = Join-Path $env:LOCALAPPDATA "ROXY\roxy.env"
$backupRoot = Join-Path $env:LOCALAPPDATA "ROXY\backups"
$stamp = Get-Date -Format "yyyyMMdd_HHmmss"
$backupDir = Join-Path $backupRoot $stamp
New-Item -ItemType Directory -Path $backupDir -Force | Out-Null

# Read credentials silently without printing any secret
$envMap = @{}
foreach ($line in Get-Content $envFile) {
    if ($line -match '^\s*([^#=]+?)\s*=\s*(.*)\s*$') {
        $envMap[$matches[1].Trim()] = $matches[2].Trim()
    }
}

$dbHost = if ($envMap["ROXY_DB_HOST"]) { $envMap["ROXY_DB_HOST"] } else { "127.0.0.1" }
$dbPort = if ($envMap["ROXY_DB_PORT"]) { $envMap["ROXY_DB_PORT"] } else { "3306" }
$dbName = if ($envMap["ROXY_DB_NAME"]) { $envMap["ROXY_DB_NAME"] } else { "roxy_db" }
$dbUser = if ($envMap["ROXY_DB_USER"]) { $envMap["ROXY_DB_USER"] } else { "roxy_user" }
$dbPass = $envMap["ROXY_DB_PASSWORD"]

$mysqldump = "C:\Program Files\MySQL\MySQL Server 8.0\bin\mysqldump.exe"
$sqlOut = Join-Path $backupDir "roxy_db.sql"
$env:MYSQL_PWD = $dbPass
& $mysqldump --host=$dbHost --port=$dbPort --user=$dbUser --no-tablespaces --single-transaction --routines --triggers $dbName | Out-File -FilePath $sqlOut -Encoding utf8
$env:MYSQL_PWD = $null

$zipOut = Join-Path $backupDir "roxy_project.zip"
Compress-Archive -Path (Join-Path $projectDir "*") -DestinationPath $zipOut -Force

Write-Output "Backup created at: $backupDir"
