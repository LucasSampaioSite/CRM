' Abre o CRM de Leads sem janela de comando e abre o navegador.
' O CRM continua rodando em segundo plano; para desligar, use
' Configuracoes > Desligar o CRM (ou o arquivo parar-crm.vbs).
Option Explicit
Dim sh, fso, dir
Set sh = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
dir = fso.GetParentFolderName(WScript.ScriptFullName)
sh.CurrentDirectory = dir

If sh.Run("cmd /c where node >nul 2>nul", 0, True) <> 0 Then
  MsgBox "Node.js nao encontrado. Instale em https://nodejs.org e tente novamente.", vbExclamation, "CRM de Leads"
  WScript.Quit 1
End If

If Not fso.FolderExists(dir & "\node_modules") Then
  MsgBox "Primeira execucao: as dependencias serao instaladas (pode levar um minuto).", vbInformation, "CRM de Leads"
  If sh.Run("cmd /c npm install", 1, True) <> 0 Then
    MsgBox "Falha ao instalar as dependencias.", vbCritical, "CRM de Leads"
    WScript.Quit 1
  End If
End If

sh.Run "node server\launch.js --background", 0, False
