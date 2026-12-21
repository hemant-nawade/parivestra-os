@echo off
cd /d "%~dp0"
REM Keeps the helper open; the website "Fetch now" button starts a fetch on this PC.
node helper.js listen
