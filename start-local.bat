@echo off
setlocal
cd /d "%~dp0"
set "PROJECT_ROOT=%~dp0"
set "LOCAL_DB_START=0"

if not exist ".env" (
  echo Missing .env. Copy .env.example to .env and fill in the local settings first.
  pause
  exit /b 1
)
if not exist "frontend\.env.local" (
  echo Missing frontend\.env.local. Copy frontend\.env.example and fill in the Clerk key first.
  pause
  exit /b 1
)
if not exist "node_modules\" (
  echo Backend dependencies are missing. Run npm install in the project root first.
  pause
  exit /b 1
)
if not exist "frontend\node_modules\" (
  echo Frontend dependencies are missing. Run npm install inside frontend first.
  pause
  exit /b 1
)

echo Checking local PostgreSQL...
powershell -NoProfile -ExecutionPolicy Bypass -Command "$c = New-Object Net.Sockets.TcpClient; try { $t = $c.ConnectAsync('127.0.0.1', 5432); if ($t.Wait(700) -and $c.Connected) { exit 0 }; exit 1 } finally { $c.Dispose() }" >nul 2>&1
if errorlevel 1 (
  call :start_database
)
if "%LOCAL_DB_START%"=="1" call :wait_database

echo Running database migrations...
call npm.cmd run migrate
if errorlevel 1 (
  echo Migration failed. Check that PostgreSQL is running and DATABASE_URL in .env points to it.
  pause
  exit /b 1
)

echo Starting the API and frontend in separate windows...
start "Banking API" cmd /k "cd /d ""%PROJECT_ROOT%"" && npm.cmd run dev"
start "Banking Frontend" cmd /k "cd /d ""%PROJECT_ROOT%frontend"" && npm.cmd run dev"
echo API:      http://localhost:3000
echo Frontend: http://localhost:5173
echo Close the API and Frontend windows to stop them.
exit /b 0

:start_database
echo PostgreSQL is not listening on port 5432. Trying a local PostgreSQL service...
set "PG_SERVICE="
for /f "usebackq delims=" %%S in (`powershell -NoProfile -Command "Get-Service -Name 'postgresql*' -ErrorAction SilentlyContinue ^| Select-Object -First 1 -ExpandProperty Name"`) do set "PG_SERVICE=%%S"
if defined PG_SERVICE (
  powershell -NoProfile -ExecutionPolicy Bypass -Command "try { Start-Service -Name '%PG_SERVICE%' -ErrorAction Stop; exit 0 } catch { exit 1 }" >nul 2>&1
  if errorlevel 1 (
    echo Could not start the PostgreSQL service. If it is stopped, run this file as Administrator.
  ) else (
    set "LOCAL_DB_START=1"
    echo PostgreSQL service started.
  )
  exit /b 0
)

where docker.exe >nul 2>&1
if errorlevel 1 (
  echo No local PostgreSQL service or Docker command was found. Continuing with DATABASE_URL as configured.
  exit /b 0
)
docker.exe start banking-postgres >nul 2>&1
if errorlevel 1 (
  echo No local PostgreSQL service or existing banking-postgres Docker container was found.
  echo Continuing with DATABASE_URL as configured.
) else (
  set "LOCAL_DB_START=1"
  echo Started the existing banking-postgres Docker container.
)
exit /b 0

:wait_database
echo Waiting for PostgreSQL to accept connections...
for /L %%I in (1,1,30) do (
  call :check_database
  if not errorlevel 1 goto :database_ready
  timeout /t 1 /nobreak >nul
)
echo PostgreSQL did not become available on port 5432. Continuing to migrations.
exit /b 0

:database_ready
echo PostgreSQL is ready.
exit /b 0

:check_database
powershell -NoProfile -ExecutionPolicy Bypass -Command "$c = New-Object Net.Sockets.TcpClient; try { $t = $c.ConnectAsync('127.0.0.1', 5432); if ($t.Wait(700) -and $c.Connected) { exit 0 }; exit 1 } finally { $c.Dispose() }" >nul 2>&1
exit /b %errorlevel%
