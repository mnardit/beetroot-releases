# Beetroot

[English](README.md) · [Deutsch](README.de.md) · [Español](README.es.md) · [Русский](README.ru.md) · [中文](README.zh.md) · [日本語](README.ja.md)

**[Beetroot 1.6.8](https://github.com/mnardit/beetroot-releases/releases/tag/v1.6.8)** · [Für Windows herunterladen](https://github.com/mnardit/beetroot-releases/releases/latest) · [Microsoft Store](https://apps.microsoft.com/detail/9ng50mkds58x) · [Website](https://max.nardit.com/beetroot)

Ich bin [Max Nardit](https://max.nardit.com). Ich habe Beetroot für Windows entwickelt. Damit kannst du den Verlauf deiner Zwischenablage durchsuchen. Beetroot ist kostenlos und der Quellcode ist offen.

Für die letzten paar Einträge reicht oft Win+V. Aber wie findest du den Befehl wieder, den du letzten Dienstag kopiert hast? Tipp ein, woran du dich noch erinnerst, wähle die App aus, aus der du kopiert hast, und drücke die Eingabetaste zum Einfügen. Der Verlauf bleibt auch nach einem Neustart erhalten.

## Neu in 1.6.8

**Tags.** Mit `Alt+G` gibst du einem Clip einen Tag. Mit `Ctrl+G` filterst du danach. Du kannst auch `#work` ins Suchfeld tippen. Falls du noch keine Tags hast, legt Beetroot einmalig vier Beispiele an (`work`, `personal`, `code` und `ideas`). Du kannst sie umbenennen oder löschen. Beim automatischen Aufräumen bleiben Clips mit Stern oder Tag erhalten.

**Tippen in deiner Sprache.** Du kannst gleich nach dem Öffnen auf Chinesisch, Japanisch oder Koreanisch lostippen. Auch bei Akzenten, Tottasten und AltGr auf deutschen, französischen, spanischen und polnischen Tastaturen habe ich einiges korrigiert. Danke für die Fehlermeldungen.

**Mehr Übersicht.** Ich habe die Clipliste, die Einstellungen und die Einführung überarbeitet. Jetzt sind die Tastenkürzel leichter zu finden.

## Screenshots

<p align="center">
  <img src="docs/screenshots/hero-dark.png" alt="Der Verlauf im dunklen Design von Beetroot" width="700">
</p>

<p align="center">
  <img src="docs/screenshots/tags.png" alt="Tags eines Clips bearbeiten" width="46%">
  <img src="docs/screenshots/preview-image.png" alt="Ein Bild in der Vorschau vergrößern" width="46%">
</p>

## Installation

Für Windows 10 und 11 gibt es das [Installationsprogramm für x64 (.exe oder .msi)](https://github.com/mnardit/beetroot-releases/releases/latest) und die Version im [Microsoft Store](https://apps.microsoft.com/detail/9ng50mkds58x). Wenn du einen Paketmanager verwendest, wähle den passenden Befehlsblock.

```powershell
# WinGet
winget install MNardit.Beetroot

# Scoop
scoop bucket add beetroot https://github.com/mnardit/scoop-bucket
scoop install beetroot

# Chocolatey
choco install beetroot
```

## Clips finden und einfügen

Drücke `` Ctrl+` `` (Strg und die Taste für den Gravis) und tipp los. Such nach einem Wort aus einer Notiz oder klicke für reguläre Ausdrücke auf `.*`. Mit `#work invoice` findest du „invoice“ in Clips mit dem Tag `work`.

Mit Strg+Klick wählst du mehrere Textclips aus, um sie zusammen einzufügen. Die Leertaste öffnet die Vorschau. Dort kannst du Code lesen, eine Notiz ergänzen oder ein Bild vergrößern und verschieben. Für Text aus einem Screenshot klicke mit der rechten Maustaste darauf und wähle **Text extrahieren (OCR)**. Das erledigt Windows auf deinem PC.

Mit `Alt+T` öffnest du das Menü **Transformieren**. Zeilen sortieren und Duplikate entfernen geht offline. Für Übersetzungen und Zusammenfassungen kannst du unter **Einstellungen > AI** OpenAI, Gemini, Anthropic, DeepSeek oder ein lokales Modell einrichten. [KI einrichten](docs/public/AI_SETUP.md) · [Handbuch](docs/public/USER_GUIDE.md)

## Tastenkürzel

Das erste Kürzel funktioniert überall, die übrigen in der geöffneten Clipliste. Auf deutschen Tastaturen steht Strg für Ctrl.

| Tasten                  | Aktion                                                |
| ----------------------- | ----------------------------------------------------- |
| `` Ctrl+` ``            | Beetroot ein- oder ausblenden                         |
| `↑` / `↓`               | Clip auswählen                                        |
| `←` / `→`               | Bei leerem Suchfeld den Tab wechseln                  |
| `Enter` / `Ctrl+C`      | Einfügen / kopieren                                   |
| `Ctrl+1` bis `Ctrl+9`   | Clip 1 bis 9 der aktuellen Liste verwenden            |
| `Space`                 | Vorschau öffnen oder schließen                        |
| `Alt+S`                 | Stern setzen oder entfernen                           |
| `Alt+G` / `Ctrl+G`      | Tags bearbeiten / nach Tag filtern                    |
| `Alt+T` / `Shift+F10`   | Transformieren / Kontextmenü öffnen                   |
| `Alt+P` / `Alt+F`       | Fenster anheften / am Mauszeiger öffnen               |
| `Alt+Delete` / `Ctrl+Z` | Löschen / Löschung rückgängig machen                  |
| `Esc`                   | Menü schließen, Suche leeren oder Beetroot ausblenden |

Unter **Einstellungen > Tastenkürzel** kannst du das globale Kürzel ändern und Tasten für unformatiertes Einfügen, Anheften und Öffnen am Mauszeiger festlegen. [Alle Tastenkürzel](docs/public/KEYBOARD_SHORTCUTS.md)

## Häufige Fragen

**Was bleibt auf meinem PC?** Beetroot hat keine Telemetrie. Verlauf und Tags liegen in einer lokalen, unverschlüsselten Datenbank, Bilder als PNG-Dateien. Bei einer KI-Anfrage in der Cloud erhält der gewählte Anbieter den vollständigen Text oder das Bild des Clips, deinen Prompt, eine eingebaute Anweisung und die Modelleinstellungen. Notizen, Tags und andere Clips werden nicht mitgeschickt. [Datenschutz](PRIVACY.md)

**Was passiert mit Passwörtern?** Beetroot überspringt Inhalte, die eine App von der Überwachung oder vom Windows-Zwischenablageverlauf ausschließt. Vermutete Passwörter und Schlüssel werden in Liste und Vorschau verdeckt. Mit **Anzeigen** siehst du das gespeicherte Original. Um künftig eine App auszunehmen, klicke mit der rechten Maustaste auf einen ihrer Clips und wähle **Nichts aus … speichern**. Du kannst die Überwachung auch vor dem Kopieren anhalten.

**Wo liegt mein API-Schlüssel?** Klicke unter **Einstellungen > AI** auf **Schlüssel jetzt speichern**. Der Schlüssel landet in der Windows-Anmeldeinformationsverwaltung. Beetroot verwendet ihn für Cloud-Anfragen und beim **Testen**. Der Test sendet keinen Clip.

**Geht das auch offline?** Ja, der Verlauf, die Suche und die Windows-Texterkennung funktionieren offline. Das geht auch mit einem heruntergeladenen Modell auf einem lokalen Server. Prüfe, was der Server protokolliert und weiterleitet.

**Wo liegen meine Daten?** Standardmäßig unter `%APPDATA%\com.beetroot.desktop\`. Den aktuellen Ordner siehst du unter **Einstellungen > Daten**. Beende Beetroot über das Symbol im Infobereich, bevor du [den ganzen Ordner sicherst](PRIVACY.md#exporting-clipboard-history). Einstellungen und Schlüssel liegen separat.

**Wie bekomme ich Updates?** Die direkt installierte Version sucht nach dem Start auf GitHub nach Updates. Du entscheidest, wann du sie installierst. Unter **Einstellungen > Allgemein** kannst du die automatische Suche abschalten, unter **Über** manuell suchen. Die Store-Version aktualisiert der Microsoft Store.

## Wenn etwas nicht klappt

**Das Kürzel reagiert nicht.** Schau im Infobereich nach dem Beetroot-Symbol. Probiere in den Einstellungen ein anderes Kürzel aus. Vielleicht verwendet eine andere App diese Kombination.

**Der Clip wurde nur kopiert.** Das passiert bei angeheftetem Fenster, im Modus „Nur kopieren“ oder wenn das ursprüngliche Eingabefeld weg ist. Klicke ins Zielfeld und drücke `Ctrl+V`. Windows kann automatisches Einfügen in Apps mit Administratorrechten blockieren.

**Die Texterkennung findet nichts.** Prüfe, ob das Sprachpaket in Windows installiert ist. Versuche es mit einem schärferen Screenshot.

**Das Update schlägt fehl oder SmartScreen meldet sich.** Bis einschließlich 1.0.5 aktualisierst du manuell. Lade das Installationsprogramm von [GitHub Releases](https://github.com/mnardit/beetroot-releases/releases) und prüfe vor dem Start die Herkunft. Die Tauri-Updatesignatur und die Windows-Herausgebersignatur sind voneinander unabhängig. [Weitere Antworten](docs/public/FAQ.md)

## Rückmeldungen

[Melde einen Fehler oder schlage eine Funktion vor](https://github.com/mnardit/beetroot-releases/issues). Schreib mir bitte die Beetroot-Version (**Einstellungen > Über**), die Windows-Version (`winver`) und die Schritte, mit denen ich den Fehler nachstellen kann. Entferne private Clips und Schlüssel aus Screenshots. Sicherheitsprobleme bitte [vertraulich melden](SECURITY.md).

## Mitmachen

Über Übersetzungen und kleine Korrekturen freue ich mich. Sprich größere Änderungen bitte vorher mit mir ab. Für die native Entwicklung brauchst du Windows. Die Frontend-Prüfungen laufen auch unter Linux und macOS. Du brauchst keine Signaturschlüssel.

[Quellcode](https://github.com/mnardit/beetroot-releases) · [Mitmachen](CONTRIBUTING.md) · [Architektur](docs/architecture.md) · [Dokumentation](docs/public/index.md) · [Änderungsprotokoll](CHANGELOG.md)

## Lizenz und Mitwirkende

Die [Apache-Lizenz 2.0](LICENSE) erlaubt unter ihren Bedingungen private und gewerbliche Nutzung, Änderungen und Weitergabe. [Urheber](NOTICE) · [Drittlizenzen](THIRD_PARTY_NOTICES.md) · [Nutzungsbedingungen](TERMS.md)

[Tauri 2](https://tauri.app/) · React 19 · TypeScript · Rust · SQLite

[Schriften und SIL Open Font License](src/fonts/OFL.txt) · [Inter](https://github.com/rsms/inter) · [Open Sans](https://github.com/googlefonts/opensans) · [Montserrat](https://github.com/JulietaUla/montserrat) · [Noto Sans](https://github.com/notofonts/latin-greek-cyrillic) · [JetBrains Mono](https://github.com/JetBrains/JetBrainsMono)
