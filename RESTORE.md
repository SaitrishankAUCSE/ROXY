# ROXY Backup & Restore Guide

## 1. Create a backup
Run:
```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\backup_roxy.ps1
```
This saves:
- `roxy_db.sql` (MySQL `roxy_db` dump)
- `roxy_project.zip` (ROXY source code)
into `%LOCALAPPDATA%\ROXY\backups\<timestamp>\`.

## 2. Restore the project files
Extract `roxy_project.zip` back into `C:\Users\saitr\OneDrive\Documents\roxy`.

## 3. Restore `roxy_db`
```powershell
& "C:\Program Files\MySQL\MySQL Server 8.0\bin\mysql.exe" -h 127.0.0.1 -P 3306 -u roxy_user -p roxy_db < "<backup_folder>\roxy_db.sql"
```
(Enter your `roxy_user` password when prompted.)

## 4. Optional: Open ROXY at Windows login
If you want ROXY (`https://roxy-b.vercel.app`) to open automatically when you sign in to Windows, run this once in an **Administrator** PowerShell:
```powershell
schtasks /Create /TN "ROXY_Assistant" /TR "cmd /c start https://roxy-b.vercel.app" /SC ONLOGON /F
```
