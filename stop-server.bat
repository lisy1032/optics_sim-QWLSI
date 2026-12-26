@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"

where python >nul 2>nul
if %errorlevel%==0 (
    python "%~dp0stop-server.py" %*
    goto :done
)

where py >nul 2>nul
if %errorlevel%==0 (
    py -3 "%~dp0stop-server.py" %*
    goto :done
)

echo [错误] 未检测到 Python 3，请先安装 Python 3 并加入系统 PATH。
pause
exit /b 1

:done
if not %errorlevel%==0 (
    echo.
    echo 停止脚本执行失败，按任意键关闭窗口...
    pause >nul
)
endlocal
