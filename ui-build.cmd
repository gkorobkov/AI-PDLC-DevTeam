@echo off
setlocal EnableExtensions

set "QUIET=0"
set "NO_INCREMENT=0"
set "SHOW_HELP=0"
set "CLEAN_INSTALL=0"

:parse_args
if "%~1"=="" goto parse_done
if /i "%~1"=="--clean" (set "CLEAN_INSTALL=1" & shift & goto parse_args)
if /i "%~1"=="--quiet" (set "QUIET=1" & shift & goto parse_args)
if /i "%~1"=="-q"      (set "QUIET=1" & shift & goto parse_args)
if /i "%~1"=="--no-increment" (set "NO_INCREMENT=1" & shift & goto parse_args)
if /i "%~1"=="--skip-version" (set "NO_INCREMENT=1" & shift & goto parse_args)
if /i "%~1"=="--no-version-bump" (set "NO_INCREMENT=1" & shift & goto parse_args)
if /i "%~1"=="/no-increment" (set "NO_INCREMENT=1" & shift & goto parse_args)
if /i "%~1"=="/skip-version" (set "NO_INCREMENT=1" & shift & goto parse_args)
if /i "%~1"=="--help" (set "SHOW_HELP=1" & shift & goto parse_args)
if /i "%~1"=="-h"     (set "SHOW_HELP=1" & shift & goto parse_args)
if /i "%~1"=="/?"     (set "SHOW_HELP=1" & shift & goto parse_args)
echo ERROR: Unknown option: %~1
call :print_help
exit /b 1

:parse_done
if "%SHOW_HELP%"=="1" (
    call :print_help
    exit /b 0
)

rem ROOT is the absolute directory containing this script, including its trailing backslash.
set ROOT=%~dp0
rem BUILD_DIR is the Vite output directory: .build\ui under ROOT.
set BUILD_DIR=%ROOT%.build\ui
rem UI_DIR is the React/Vite project directory under ROOT.
set UI_DIR=%ROOT%ui
rem UI_VERSION_SRC is the source file containing the APP_VERSION constant to increment.
set UI_VERSION_SRC=%UI_DIR%\src\App.jsx

if "%QUIET%"=="0" echo Build root: %ROOT%

if not exist "%UI_DIR%\package.json" (
    echo ERROR: UI package.json not found: %UI_DIR%\package.json
    exit /b 1
)

if not exist "%UI_VERSION_SRC%" (
    echo ERROR: UI version source not found: %UI_VERSION_SRC%
    exit /b 1
)

node -e "const fs=require('fs');try{const file=process.env.UI_VERSION_SRC;const original=fs.readFileSync(file,'utf8');const pattern=/(APP_VERSION = \x27)((?:\d+\.){0,3}\d+)(\x27)/;const match=original.match(pattern);if(!match)throw new Error('APP_VERSION must be 1 to 4 dot-separated numeric parts');let version=match[2];if(process.env.NO_INCREMENT!=='1'){const parts=version.split('.');parts[parts.length-1]=String(BigInt(parts[parts.length-1])+1n);version=parts.join('.');}let updated=original.replace(pattern,(_,prefix,old,suffix)=>prefix+version+suffix);if(updated!==original)fs.writeFileSync(file,updated,'utf8');if(process.env.QUIET!=='1'){if(process.env.NO_INCREMENT==='1')console.log('[SKIP] Version increment disabled');console.log('[OK] Version: v'+version);}}catch(error){console.error('ERROR: '+error.message);process.exitCode=1;}"
if errorlevel 1 (
    echo ERROR: Failed to prepare UI version.
    exit /b 1
)


pushd "%UI_DIR%"

if "%CLEAN_INSTALL%"=="1" if exist package-lock.json (
    if "%QUIET%"=="0" echo Installing UI dependencies with npm ci...
    call npm ci
    if errorlevel 1 (
        popd
        echo ERROR: Failed to install UI dependencies
        exit /b 1
    )
    goto dependencies_ready
)

if not exist node_modules (
    if "%QUIET%"=="0" echo Installing UI dependencies with npm install...
    call npm install
    if errorlevel 1 (
        popd
        echo ERROR: Failed to install UI dependencies
        exit /b 1
    )
) else (
    if "%QUIET%"=="0" echo [OK] UI dependencies already installed
)

:dependencies_ready

if "%QUIET%"=="0" echo Building UI into %BUILD_DIR%...
call npm run build
if errorlevel 1 (
    popd
    echo ERROR: Failed to build UI
    exit /b 1
)

popd

if "%QUIET%"=="0" echo [OK] UI build output: .\.build\ui\

exit /b 0

:print_help
    echo Usage: ui-build.cmd [options]
    echo.
    echo Options:
    echo   --quiet, -q                 Suppress informational script output.
    echo   --no-increment              Build without updating APP_VERSION.
    echo   --skip-version              Alias for --no-increment.
    echo   --no-version-bump           Alias for --no-increment.
    echo   --help, -h, /?              Show this help text.
    echo.
    echo   --clean                    Force npm ci when a lockfile exists.
    echo Requires Node.js and npm. Output: .build\ui
    echo.
    echo Version rule:
    echo   APP_VERSION accepts 1 to 4 dot-separated numeric parts.
    echo   Examples: 1, 1.2, 1.2.3, 1.2.3.4
    echo   On increment, only the final segment is increased.
    echo   Vite uses content hashes for built asset cache invalidation.

    echo.
    echo Examples:
    echo   ui-build.cmd
    echo   ui-build.cmd --quiet
    echo   ui-build.cmd --no-increment
    echo   ui-build.cmd --skip-version --quiet
    echo   ui-build.cmd --help
    exit /b 0
