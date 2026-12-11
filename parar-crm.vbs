' Desliga o CRM de Leads que esta rodando em segundo plano.
' (O mesmo que Configuracoes > Desligar o CRM.)
Option Explicit
Dim http
Set http = CreateObject("MSXML2.ServerXMLHTTP")
On Error Resume Next
http.Open "POST", "http://127.0.0.1:3210/api/meta/shutdown", False
http.setRequestHeader "X-CRM", "1"
http.Send
If Err.Number <> 0 Then
  MsgBox "O CRM nao esta aberto.", vbInformation, "CRM de Leads"
Else
  MsgBox "CRM desligado.", vbInformation, "CRM de Leads"
End If
