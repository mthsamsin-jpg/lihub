@echo off
rem Chrome do robo local (LicitaHub): perfil proprio, controle so nesta maquina (127.0.0.1:9333).
rem Entre no gov.br / Compras.gov.br nesta janela e deixe aberta durante a disputa.
start "" "C:\Program Files\Google\Chrome\Application\chrome.exe" --remote-debugging-port=9333 --user-data-dir="%LOCALAPPDATA%\LicitaHub\chrome-robo" https://www.comprasnet.gov.br/seguro/loginPortalUASG.asp
