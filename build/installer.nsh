; Eigen stappen in de installer. Teksten staan hier met taalnummers, want dit bestand wordt gelezen voor de talen geladen zijn.

; Alleen voor deze gebruiker: geen beheerdersrechten nodig.
!macro customInstallMode
  StrCpy $isForceCurrentInstall "1"
!macroend

; Bij echt verwijderen (niet bij bijwerken) wordt qBittorrent weer een gewoon programma, en vraagt hij of je gegevens ook weg mogen.
!macro customUnInstall
  ${ifNot} ${isUpdated}
    DetailPrint "qBittorrent"
    ExecWait '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" --release'
    StrCpy $0 "Delete your Stroom library and settings too? Your films stay where they are."
    ${if} $LANGUAGE == 1043
      StrCpy $0 "Ook je kast en instellingen van Stroom verwijderen? Je films blijven staan."
    ${elseIf} $LANGUAGE == 1031
      StrCpy $0 "Auch deine Stroom-Sammlung und Einstellungen löschen? Deine Filme bleiben erhalten."
    ${elseIf} $LANGUAGE == 1036
      StrCpy $0 "Supprimer aussi votre bibliothèque et vos réglages Stroom ? Vos films restent en place."
    ${elseIf} $LANGUAGE == 3082
      StrCpy $0 "¿Eliminar también tu biblioteca y tus ajustes de Stroom? Tus películas no se tocan."
    ${endIf}
    MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2 "$0" /SD IDNO IDNO stroomKeep
      RMDir /r "$APPDATA\Stroom Desktop"
      RMDir /r "$LOCALAPPDATA\Stroom Desktop"
    stroomKeep:
  ${endIf}
!macroend
