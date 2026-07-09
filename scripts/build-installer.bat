@echo off
rem Build Windows installer for the LMStudio Chatbot using electron-builder

rem Ensure you're in the project root
cd /d "%~dp0..\.."

rem Install dependencies (if not already installed)
npm install

rem Build the Vite assets
npm run build

rem Package the app for Windows (creates an .exe installer in the dist folder)
npm run electron:build

echo Build complete. Check the "dist" folder for the installer.
pause
