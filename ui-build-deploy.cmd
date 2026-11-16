@echo off
setlocal EnableExtensions
for %%A in (%*) do (
    if /i "%%~A"=="--help" goto help
    if /i "%%~A"=="-h" goto help
    if /i "%%~A"=="/?" goto help
)
call "%~dp0ui-build.cmd" %*
if errorlevel 1 exit /b 1
call "%~dp0ui-deploy.cmd"
exit /b %errorlevel%

:help
echo Usage: ui-build-deploy.cmd [build options]
echo Builds the React UI, then deploys .build\ui using .env settings.
call "%~dp0ui-build.cmd" --help
exit /b 0
