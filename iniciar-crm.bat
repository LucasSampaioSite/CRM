@echo off
REM Inicia o CRM de Leads COM janela de comando (util para ver erros).
REM No dia a dia use o atalho "CRM de Leads" (iniciar-crm.vbs), que roda sem janela.
chcp 65001 >nul
title CRM de Leads
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js nao encontrado. Instale em https://nodejs.org e tente novamente.
  pause
  exit /b 1
)

if not exist "node_modules\" (
  echo Instalando dependencias pela primeira vez...
  call npm install
  if errorlevel 1 (
    echo Falha ao instalar dependencias.
    pause
    exit /b 1
  )
)

echo Iniciando o CRM... Feche esta janela para encerrar.
echo O servidor reinicia sozinho quando o codigo do CRM for atualizado.
node server\launch.js
if errorlevel 1 pause
