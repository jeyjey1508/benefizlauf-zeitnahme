# Benefizlauf Zeitnahme

Zeitnahme-App für den Schul-Benefizlauf (Massenstart, Bruttozeiten). Läuft komplett im Browser, auch ohne Internet,
und lässt sich auf Android und iPhone wie eine normale App installieren. Kein Server, kein Login: Alle Daten bleiben auf
dem jeweiligen Gerät.

## Ablauf am Lauftag

1. **Teilnehmer** → CSV importieren (Spalten: `startnummer;vorname;nachname;strecke;disziplin;team`,
   Strecke `3.0`/`5.7`, Disziplin `Lauf`/`Walk`). Eine Beispiel-CSV gibt es in der App.
2. **Teilnehmer → QR-Codes drucken** → Startnummern-Karten (A4, 10 pro Seite).
3. **Einstellungen → Startzeit = jetzt** beim Startschuss drücken.
   Weitere Scanner-Geräte: „An anderes Gerät“ → QR-Code am anderen Gerät im Ziel-Scanner scannen.
4. **Ziel** → Kamera-Scan starten oder Nummer eintippen + Enter.
5. **Ergebnisse** → CSV exportieren / drucken.

### Mehrere Scanner-Geräte

Jedes Gerät speichert seine Zielzeiten selbst. Am Ende auf jedem Gerät **Einstellungen → Backup speichern**, die Dateien
auf ein Hauptgerät bringen und dort **Backup einlesen → Zusammenführen**. Bei doppelt erfassten Nummern zählt die
früheste Zeit.

### Wichtig

- Die installierte App (Home-Bildschirm) hat einen **eigenen Speicher**, getrennt vom Browser. Daten also direkt in der
  installierten App importieren.
- Vor dem Lauf und nach dem Lauf ein **JSON-Backup** speichern.
- Die Kamera funktioniert nur über `https://` (oder `localhost`).

## Server-Anbindung (REST-API des Veranstalters)

**Einstellungen → Server (REST-API)**: Server-Adresse eintragen, mit E-Mail und Passwort anmelden, Veranstaltung und
Lauf/Läufe wählen (oder die IDs von Hand eintragen).

- **Startzeit**: „Startzeit = jetzt“ bzw. „Uhrzeit übernehmen“ sendet die Startzeit automatisch an alle gewählten Läufe
  (`PUT /rest/run/{id}/start-time`). Ohne Netz bleibt sie vorgemerkt und wird nachgesendet. Andere Geräte können sie
  mit „Vom Server übernehmen“ holen.
- **Zielzeiten**: Jeder Scan bekommt eine feste laufende Nummer und wird als Zeit-Eintrag (`finish-times`) **und**
  Scan-Eintrag (`finish-scans`) mit derselben Nummer hochgeladen – ein Gerät erledigt beide Streams, die Reihenfolge
  passt dadurch immer. „Hochladen“ sendet neue und geänderte Einträge, „Alle erneut senden“ alles noch einmal.
- Zurückgenommene Scans werden auf dem Server mit `disabled: true` deaktiviert. Lokales Löschen löscht dort nichts.
- Übertragen werden nur Scans dieses Geräts. Korrekturen von Hand und per Backup zusammengeführte Zeiten anderer Geräte
  bleiben lokal und werden in der Web-App des Veranstalters korrigiert.
- Das Passwort wird nicht gespeichert, nur das Session-Token (eigener Speicher, nicht im JSON-Backup).
- Der Server muss Anfragen von der Adresse der App erlauben (CORS inkl. `Authorization`-Header).

### Zwei-Handy-Betrieb

**Einstellungen → Dieses Gerät → Aufgabe im Ziel**:

- **Ein Gerät** (Standard): Scannen = Zielzeit, wie bisher.
- **Zeitnahme**: großer „Ziel“-Button – für jeden Läufer beim Überqueren der Ziellinie einmal tippen (auch Leertaste/Enter
  bzw. Bluetooth-Auslöser). Lädt nur `finish-times` hoch.
- **QR-Scan**: Karten danach **genau in der Reihenfolge des Zieleinlaufs** scannen. Startzeit und Teilnehmerliste sind
  nicht nötig; unbekannte Nummern werden trotzdem gespeichert, doppelte nicht. Lädt nur `finish-scans` hoch.

Der Server legt Zeiten und Scans über die Reihenfolge zusammen und berechnet die Ergebnisse. Beide Handys zeigen einen
Zähler („Im Ziel“ / „Gescannt“) – die Zahlen müssen übereinstimmen. Fehltipps sofort zurücknehmen.

## Entwicklung

```bash
npm install
npm run dev        # Entwicklungsserver (im WLAN erreichbar, Kamera dort aber nur über https)
npm run build      # Produktions-Build nach dist/
npm run preview    # Build lokal testen (inkl. Offline-Modus)
```

## Veröffentlichen (GitHub Pages)

1. Repository auf GitHub anlegen und den Code nach `main` pushen.
2. Im Repository: **Settings → Pages → Source: GitHub Actions**.
3. Der Workflow `.github/workflows/deploy.yml` baut und veröffentlicht die App automatisch.
   Adresse: `https://<benutzername>.github.io/<repository>/`
