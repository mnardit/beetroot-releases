<p align="center">
  <img src="docs/screenshots/hero-dark.png" alt="Beetroot — Zwischenablage-Manager für Windows" width="700" />
</p>

<h1 align="center">Beetroot</h1>

<p align="center">
  <a href="https://github.com/mnardit/beetroot-releases">Quellcode</a> · <a href="CONTRIBUTING.md">Mitwirken</a> · <a href="https://max.nardit.com">Max Nardit</a>
</p>

<p align="center">
  <a href="https://github.com/mnardit/beetroot-releases/releases/latest"><img src="https://img.shields.io/github/v/release/mnardit/beetroot-releases?label=version" alt="Version"></a>
  <a href="https://github.com/mnardit/beetroot-releases/releases"><img src="https://img.shields.io/github/downloads/mnardit/beetroot-releases/total" alt="Downloads"></a>
  <img src="https://img.shields.io/badge/platform-Windows%2010%2F11-0078D4" alt="Windows 10/11">
  <img src="https://img.shields.io/badge/price-free-brightgreen" alt="Kostenlos">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-Apache%202.0-blue" alt="Apache 2.0"></a>
</p>

<p align="center">
  <a href="https://github.com/mnardit/beetroot-releases/releases/latest"><strong>Beetroot herunterladen (kostenlos)</strong></a> · <a href="https://apps.microsoft.com/detail/9ng50mkds58x">Microsoft Store</a> · <a href="https://max.nardit.com/beetroot">Website</a> · <a href="https://github.com/mnardit/beetroot-releases/releases">Changelog</a>
</p>

<p align="center">
  <a href="README.md">English</a> · <b>Deutsch</b> · <a href="README.es.md">Español</a> · <a href="README.ru.md">Русский</a> · <a href="README.zh.md">中文</a> · <a href="README.ja.md">日本語</a>
</p>

Ich bin [Max Nardit](https://max.nardit.com). Ich habe Beetroot entwickelt, einen kostenlosen Open-Source-Manager für die Windows-Zwischenablage. Es gibt keine Werbung, Testphasen oder kostenpflichtigen Pakete.

Für die letzten paar Einträge reicht oft `Win+V`. Den Befehl vom letzten Dienstag findest du mit Beetroot wieder. Tipp ein, woran du dich erinnerst, filtere die Textclips nach der App, aus der du kopiert hast, und drücke zum Einfügen `Eingabe`. Der Verlauf bleibt auch nach einem Neustart erhalten.

## Neu in 1.6.8

**Tags.** Mit `Alt+G` gibst du einem Clip einen Tag. Mit `Strg+G` filterst du danach. Du kannst auch `#work` ins Suchfeld tippen. Falls du noch keine Tags hast, legt Beetroot zum Einstieg vier Beispiele an (`work`, `personal`, `code` und `ideas`). Du kannst sie umbenennen oder löschen. Beim automatischen Aufräumen bleiben Clips mit Stern oder Tag erhalten.

**Tippen in deiner Sprache.** Du kannst gleich nach dem Öffnen auf Chinesisch, Japanisch oder Koreanisch lostippen. Auch bei Akzenten, Tottasten und AltGr auf deutschen, französischen, spanischen und polnischen Tastaturen habe ich einiges korrigiert. Danke für die Fehlermeldungen.

**Mehr Übersicht.** Ich habe die Clipliste, die Einstellungen und die Einführung überarbeitet. Jetzt sind die Tastenkürzel leichter zu finden.

## Screenshots

<p align="center">
  <img src="docs/screenshots/tags.png" alt="Clips nach Tag filtern" width="46%">
  <img src="docs/screenshots/preview-image.png" alt="Ein Bild in der Vorschau vergrößern" width="46%">
</p>

<details>
<summary>Weitere Screenshots</summary>

|                                                                                                         |                                                                                                     |
| ------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| <img src="docs/screenshots/hero-light.png" alt="Helles Design" width="400">                             | <img src="docs/screenshots/search.png" alt="Hervorgehobene Suchtreffer" width="400">                |
| <img src="docs/screenshots/masked.png" alt="Verdecktes Passwort mit der Option „Anzeigen“" width="400"> | <img src="docs/screenshots/exclude-app.png" alt="Clips aus einer App ausschließen" width="400">     |
| <img src="docs/screenshots/ai-menu.png" alt="KI-Transformationen" width="400">                          | <img src="docs/screenshots/settings-appearance.png" alt="Designs in den Einstellungen" width="400"> |

</details>

## Installation

Für Windows 10 und 11 gibt es das [Installationsprogramm für x64 (.exe oder .msi)](https://github.com/mnardit/beetroot-releases/releases/latest) und die Version im [Microsoft Store](https://apps.microsoft.com/detail/9ng50mkds58x). Du kannst Beetroot auch mit einem Paketmanager installieren.

```powershell
# WinGet
winget install MNardit.Beetroot

# Scoop
scoop bucket add beetroot https://github.com/mnardit/scoop-bucket
scoop install beetroot

# Chocolatey
choco install beetroot
```

Du kannst zwischen 26 Sprachen für die Oberfläche und 9 Designs wählen.

## Clips finden und einfügen

Drücke `Strg` und die Taste links neben der `1` (auf deutschen Tastaturen `^`) und tipp los. Die Suche verzeiht Tippfehler und durchsucht auch Notizen und Fenstertitel. Klicke für reguläre Ausdrücke auf `.*`. Mit `#work invoice` findest du „invoice“ in Clips mit dem Tag `work`.

Mit `Strg+Klick` wählst du mehrere Textclips aus, um sie zusammen einzufügen. Die `Leertaste` öffnet die Vorschau. Dort kannst du Code lesen, eine Notiz ergänzen oder ein Bild vergrößern und verschieben. Für Text aus einem Screenshot klicke mit der rechten Maustaste darauf und wähle **Text extrahieren (OCR)**. Das erledigt Windows auf deinem PC.

Mit `Alt+T` öffnest du das Menü **Transformieren**. Zeilen kannst du auch offline sortieren und Duplikate entfernen.

Für Übersetzungen, Zusammenfassungen oder eigene Prompts richtest du unter **Einstellungen > AI** ein Modell ein. Nutze deinen eigenen API-Schlüssel für OpenAI, Gemini, Anthropic oder DeepSeek oder starte ein lokales Modell mit Ollama oder LM Studio. Ein Beetroot-Abo brauchst du dafür nicht. Modelle mit Bildunterstützung können in der Cloud und lokal Text aus Screenshots lesen oder Bilder beschreiben. [KI einrichten](docs/public/AI_SETUP.md) · [Handbuch](docs/public/USER_GUIDE.md)

## Tastenkürzel

Das erste Kürzel funktioniert überall, die übrigen in der geöffneten Clipliste.

| Tasten                   | Aktion                                                                 |
| ------------------------ | ---------------------------------------------------------------------- |
| `Strg+^`                 | Beetroot ein- oder ausblenden                                          |
| `↑` / `↓`                | Clip auswählen                                                         |
| `←` / `→`                | Bei leerem Suchfeld den Tab wechseln                                   |
| `Eingabe` / `Strg+C`     | Einfügen / kopieren                                                    |
| `Strg+1` bis `Strg+9`    | Einen der ersten neun Clips der aktuellen Liste einfügen oder kopieren |
| `Leertaste`              | Vorschau öffnen oder schließen                                         |
| `Alt+S`                  | Stern setzen oder entfernen                                            |
| `Alt+G` / `Strg+G`       | Tags bearbeiten / nach Tag filtern                                     |
| `Alt+T` / `Umschalt+F10` | Transformieren / Kontextmenü öffnen                                    |
| `Alt+P` / `Alt+F`        | Fenster anheften / am Mauszeiger öffnen                                |
| `Alt+Entf` / `Strg+Z`    | Löschen / Löschung rückgängig machen                                   |
| `Esc`                    | Menü schließen, Suche leeren oder Beetroot ausblenden                  |

Unter **Einstellungen > Tastenkürzel** kannst du das globale Kürzel ändern und Tasten für unformatiertes Einfügen, Anheften und Öffnen am Mauszeiger festlegen. [Alle Tastenkürzel](docs/public/KEYBOARD_SHORTCUTS.md)

## Häufige Fragen

**Was bleibt auf meinem PC?** Ich sammle keine Nutzungsstatistiken oder Absturzberichte. Beetroot speichert Verlauf und Tags in einer lokalen, unverschlüsselten Datenbank und Bilder als PNG-Dateien. Bei einer KI-Anfrage in der Cloud erhält der gewählte Anbieter den vollständigen Text oder das Bild des ausgewählten Clips und deinen Prompt. Notizen, Tags und andere Clips werden nicht mitgeschickt. [Datenschutz](PRIVACY.md)

**Was passiert mit Passwörtern?** Beetroot überspringt Inhalte, die eine App als vertraulich oder vom Windows-Zwischenablageverlauf ausgeschlossen markiert. Vermutete Passwörter und Schlüssel werden in Liste und Vorschau verdeckt. Mit **Anzeigen** siehst du das gespeicherte Original. Um künftig eine App auszunehmen, klicke mit der rechten Maustaste auf einen ihrer Clips und wähle **Nichts aus … speichern**. Du kannst die Überwachung auch vor dem Kopieren anhalten. Nach einem Neustart von Beetroot läuft die Überwachung wieder.

**Wo liegt mein API-Schlüssel?** In der Windows-Anmeldeinformationsverwaltung, getrennt von deinen Einstellungen. Klicke unter **Einstellungen > AI** auf **Schlüssel jetzt speichern**. Beetroot verwendet ihn für Cloud-Anfragen und beim **Testen**. Der Test sendet keinen Clip.

**Geht das auch offline?** Ja, Verlauf und Suche funktionieren offline. Das gilt auch für die Windows-Texterkennung, sobald eine unterstützte OCR-Sprache installiert ist. Die Installation kann eine Internetverbindung erfordern. Ein heruntergeladenes Modell kann ebenfalls offline laufen. Prüfe, was dein lokaler Server protokolliert und weiterleitet.

**Wo liegen meine Daten?** Standardmäßig unter `%APPDATA%\com.beetroot.desktop\`. Den aktuellen Ordner siehst du unter **Einstellungen > Daten**. Beende Beetroot über das Symbol im Infobereich, bevor du [den ganzen Ordner sicherst](PRIVACY.md#exporting-clipboard-history). Einstellungen und Schlüssel liegen separat. Lege den Ordner weder auf einem Netzlaufwerk noch in OneDrive, Dropbox oder Google Drive ab. Die automatischen Datenbanksicherungen enthalten keine Bilder oder Einstellungen.

**Wie viele Clips bleiben im Verlauf?** Standardmäßig sind es 500 plus Clips mit Stern oder Tag. Der höchste Zahlenwert in den Einstellungen ist 1.000. Beetroot kann gespeicherte Werte bis 10.000 lesen. Die Bereinigung läuft in regelmäßigen Abständen. Um Clips sofort zu entfernen, lösche sie oder leere den Verlauf.

**Wie bekomme ich Updates?** Wenn du Beetroot nicht aus dem Microsoft Store installiert hast, sucht es nach dem Start auf GitHub nach Updates. Du entscheidest, wann du sie installierst. Unter **Einstellungen > Allgemein** kannst du die automatische Suche abschalten, unter **Einstellungen > Über** manuell suchen. Die Store-Version aktualisiert der Microsoft Store.

## Wenn etwas nicht klappt

**Das Kürzel reagiert nicht.** Schau im Infobereich nach dem Beetroot-Symbol. Probiere in den Einstellungen ein anderes Kürzel aus. Vielleicht verwendet eine andere App diese Kombination.

**Der Clip wurde nur kopiert.** Das passiert, wenn du das Fenster angeheftet oder **Nur kopieren** gewählt hast oder wenn das ursprüngliche Eingabefeld nicht mehr aktiv ist. Klicke ins Zielfeld und drücke `Strg+V`. Windows kann automatisches Einfügen in Apps mit Administratorrechten blockieren.

**Die Texterkennung findet nichts.** Prüfe in Windows unter **Einstellungen > Zeit und Sprache > Sprache und Region** (unter Windows 10 **Sprache**), ob die Texterkennung für deine Sprache installiert ist. Versuche es mit einem schärferen Screenshot.

**Das Update schlägt fehl.** Bis einschließlich Version 1.0.5 musst du [das aktuelle Installationsprogramm herunterladen](https://github.com/mnardit/beetroot-releases/releases/latest) und Beetroot manuell aktualisieren.

**Windows SmartScreen zeigt eine Warnung.** Das kann passieren, wenn Windows den Herausgeber nicht kennt. Beetroot prüft die Tauri-Signatur des Updates. Die Windows-Signatur des Herausgebers ist davon unabhängig. Lade Beetroot von [GitHub Releases](https://github.com/mnardit/beetroot-releases/releases) oder aus dem [Microsoft Store](https://apps.microsoft.com/detail/9ng50mkds58x) herunter. [Weitere Antworten](docs/public/FAQ.md)

## Rückmeldungen

[Melde einen Fehler oder schlage eine Funktion vor](https://github.com/mnardit/beetroot-releases/issues). Schreib mir bitte die Beetroot-Version (**Einstellungen > Über**), die Windows-Version (`winver`) und die Schritte, mit denen ich den Fehler nachstellen kann. Entferne private Clips und Schlüssel aus Screenshots und schwärze App-Namen und Dateipfade in Diagnoseausgaben, bevor du sie teilst. Sicherheitsprobleme bitte [vertraulich melden](SECURITY.md).

## Mitmachen

Über Übersetzungen und kleine Korrekturen freue ich mich. Sprich größere Änderungen bitte vorher mit mir ab. Für die native Entwicklung brauchst du Windows. Die Frontend-Prüfungen laufen auch unter Linux und macOS. Du brauchst keine Signaturschlüssel.

[Quellcode](https://github.com/mnardit/beetroot-releases) · [Mitmachen](CONTRIBUTING.md) · [Architektur](docs/architecture.md) · [Dokumentation](docs/public/index.md) · [Änderungsprotokoll](CHANGELOG.md)

## Lizenz und Danksagungen

Beetroot steht unter der [Apache License 2.0](LICENSE). Du kannst es privat und beruflich nutzen, ändern und weitergeben. Die Einzelheiten stehen in der Lizenz. Urheber: [NOTICE](NOTICE) · [Drittlizenzen](THIRD_PARTY_NOTICES.md) · [Nutzungsbedingungen](TERMS.md)

[Tauri 2](https://tauri.app/) · React 19 · TypeScript · Rust · SQLite

[Schriften und SIL Open Font License](src/fonts/OFL.txt) · [Inter](https://github.com/rsms/inter) · [Open Sans](https://github.com/googlefonts/opensans) · [Montserrat](https://github.com/JulietaUla/montserrat) · [Noto Sans](https://github.com/notofonts/latin-greek-cyrillic) · [JetBrains Mono](https://github.com/JetBrains/JetBrainsMono)
