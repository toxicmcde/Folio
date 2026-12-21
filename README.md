# Folio · privater Chat mit Codex

## Debian-Server (amd64, Debian 12/13 mit glibc, Bash und CA-Zertifikaten)

Das fertige Archiv enthält Node 24, npm, die lokale Codex CLI, alle Projektabhängigkeiten und die gebaute Oberfläche. Als eigener normaler Benutzer in einem privaten, beschreibbaren Ordner auf einem Dateisystem mit Ausführungsrechten arbeiten. Rund 1,5 GB freien Platz plus Uploads einplanen. Nur das Archiv und die Prüfsumme kopieren, niemals den gesamten Entwicklungsordner mit Anmeldedaten.

```bash
sha256sum -c folio-debian-amd64.tar.gz.sha256
tar xzf folio-debian-amd64.tar.gz
cd folio
./login.sh
./start.sh
curl -fsS http://127.0.0.1:3847/api/status
```

Der Server braucht für Codex Internetzugang. Beim Login die angezeigte OpenAI-Adresse auf einem vertrauenswürdigen Gerät öffnen und den Gerätecode bestätigen. Gegebenenfalls Gerätecode-Anmeldung in den Sicherheitseinstellungen des ChatGPT-Kontos aktivieren. Alternativ auf dem eigenen PC mit SSH-Portweiterleitung `ssh -L 1455:localhost:1455 user@server` verbinden, auf dem Server `./login.sh browser` ausführen und die angezeigte URL im lokalen Browser öffnen. Status mit `./login.sh status` prüfen, bei Bedarf erneut anmelden. `./login.sh logout` meldet die lokale CLI ab. Das Plus-Kontingent wird mit anderen Codex-Sitzungen geteilt. Die App verwendet keinen API-Schlüssel.

- `./start.sh` startet im Hintergrund. Log unter `.runtime/server.log`. Alternativer Port z. B. `PORT=4200 ./start.sh`. `./stop.sh` beendet den Hintergrundprozess.
- `./start.sh --foreground` für einen vorhandenen Prozessmanager. Kein systemweiter Dienst und kein automatischer Start nach Neustart. Falls der Server Prozesse beim SSH-Logout beendet, Prozessmanager verwenden.
- NetBird auf demselben Server als HTTPS-Reverse-Proxy auf `http://127.0.0.1:3847` konfigurieren, Root-Pfad, Host-Header und X-Forwarded-Proto https erhalten, WebSocket-Upgrades für /api/events zulassen. Keine direkte Portfreigabe. **Vor Veröffentlichung Passwort/PIN in NetBird aktivieren und im privaten Fenster prüfen, auch für /api/chats.** Folio selbst hat keine Anmeldung. Wer den Dienst erreicht, auch ein anderer lokaler Servernutzer, kann sämtliche Chats lesen, löschen und dein Kontingent nutzen. Nur als persönliche Einzelbenutzer-App einsetzen.
- Kein ChatGPT-Login im Schulbrowser. Nach Nutzung die NetBird-Sitzung beenden und den Browser schließen. Browserverlauf, Downloads und Gerätemonitoring bleiben möglich.

## Zugriff über LAN und NetBird-Peer

Ohne network.json bindet Folio nur an localhost. Für NetBird-Peer-Ziele wie http://100.x.y.z:3847 die Datei network.example.json als network.json kopieren und die Beispielwerte ersetzen. Danach ./stop.sh und ./start.sh ausführen. Die Datei enthält folgende Einstellungen.

- clients enthält die exakten IPv4-Adressen deiner zugelassenen Endgeräte als Liste. Diese Geräte können direkt ohne Passcode zugreifen. DHCP-Zuordnung beachten und LAN-Adressen fest zuordnen.
- hosts enthält die zusätzlich akzeptierten DNS-Namen des Servers, z. B. folio.example.
- proxies enthält ausschließlich die internen Quell-IPv4-Adressen deiner vertrauenswürdigen Reverse-Proxys, nicht die Zieladresse. Bei einem abgelehnten Aufruf von / erscheint die Quelladresse in .runtime/server.log.
- publicOrigin ist optional und enthält die externe HTTPS-Adresse ohne abschließenden Schrägstrich, z. B. https://folio.example.org.

Mit clients oder proxies lauscht Folio auf allen IPv4-Schnittstellen und prüft die tatsächliche Quelladresse. Port 3847 nicht ins öffentliche Netz weiterleiten. network.json wird nicht mit exportiert.

## ARM64 oder Neuinstallation aus Quellen

`folio-source.tar.gz` in einen eigenen Ordner entpacken, `cd folio && ./install.sh`. Dafür sind Internet, curl, Bash, tar, gzip und GNU coreutils erforderlich. Der Installer verifiziert die Downloads von Node und npm, verwendet das Lockfile und baut lokal. Danach wie oben anmelden und starten. Getestete Architektur x86_64, ARM64 ist ein ungetesteter Installationsweg. Kein sudo erforderlich. Unterordner einschließlich versteckter Dateien beibehalten.

## Bedienung

- Modell und Denkstufe oben wählen. Vor dem Login kann nur ein lokaler Modellkatalog sichtbar sein. Konto und Kontingent bestimmen die Verfügbarkeit. Die Balken unten in der Seitenleiste zeigen das verbleibende Kontingent, wenn Codex es meldet. Ein Klick auf die Balken oder den Verbindungsstatus öffnet die Details mit Rücksetzzeiten und Tokenzahlen der letzten gemeldeten Antwort. Bei fehlender Anmeldung öffnet sich die Anmeldehilfe.
- Über +, Drag-and-drop oder Einfügen anhängen. Mit dem Pfeil senden. Ohne Begleittext gilt die Upload-Anweisung. Für sofortige Verarbeitung unter Einstellungen → Uploads den automatischen Versand aktivieren und speichern. Die Vorlagen auf der Startseite füllen den Eingabetext. Enter sendet am Desktop, Umschalt+Enter fügt einen Absatz ein. Strg+K öffnet die Suche.
- Im Chat wächst das einzeilige Eingabefeld beim Schreiben mit. Über das Stiftsymbol unter einer eigenen Nachricht den Text bearbeiten und mit „Speichern“ oder Strg+Enter (Mac ⌘+Enter) bestätigen. Bisherige Antworten bleiben erhalten. Bei Bedarf die letzte Antwort über „Neu generieren“ an die geänderte Frage anpassen.
- Über den Papierkorb unter einer Frage oder Antwort die einzelne Nachricht nach Bestätigung endgültig löschen. Folio entfernt dabei auch Anhänge, die nur zu dieser Nachricht gehören. Andere Nachrichten einschließlich darin enthaltener Zitate bleiben im Verlauf. Bearbeiten und Löschen sind erst möglich, wenn die laufende Antwort beendet oder gestoppt wurde.
- Alle bereits gesendeten Dateien eines Chats werden für Folgefragen erneut als Daten übermittelt. Bis zu 8 neue Dateien pro Upload, 12 MiB je Datei, 16 je Chat, davon maximal 4 Bilder. Bilder werden normalisiert, Text bis 240.000 Zeichen pro Datei, gesamter Prompt rund 325.000 Zeichen, zusätzlich Modellgrenzen. Ältere Nachrichten können für die Anfrage entfallen. HTML wird als Quelltext behandelt, große Base64-Medien ggf. ausgelassen. PDF nur Textebene, DOCX Haupttext, ZIP unterstützte Textdateien bis 8 MiB entpackt. Externe Inhalte werden nicht nachgeladen. Originale im Dateimanager abrufbar.
- Über … verwalten, exportieren oder löschen. Wiederholen ersetzt die letzte Antwort. Temporär-Timer startet beim Anlegen oder Ändern und löscht den Chat samt lokalen Dateien, auch während laufender Antworten, bei ausgeschalteter App beim nächsten Start. Archivieren bewahrt Daten auf. Dateilöschung entfernt keine früheren Zitate aus Antworten.
- Der lokale Codex App Server läuft pro Anfrage ohne verfügbare Werkzeuge, ohne Shellzugriff für das Modell und mit separater Anmeldung. Antworten laufen für maximal 15 Minuten, bis zu drei parallele Chats. Inhalte gehen an OpenAI. Nur freigegebene Materialien ohne Zugangsdaten versenden. Bei fremden HTML-Dateien auf eingebettete Sitzungsdaten achten.

## Wartung

Daten liegen unverschlüsselt in `data/`, Codex-Zugangsdaten und Laufzeitdaten in `.runtime/`. Beide privat halten und nicht veröffentlichen. Zur Sicherung Folio stoppen, data/ geschützt sichern. Für Updates in ein neues Verzeichnis entpacken, data/ aus der gestoppten Installation übernehmen und erneut anmelden. Systemdienste und Systemprotokolle des Servers liegen außerhalb des Projekts.

`./npmw test` startet lokale Tests ohne Plus-Anfragen. `./npmw run build` prüft TypeScript und baut das Frontend. `./package.sh` baut und testet beide Archive unter release/ für die gerade installierte Architektur. Paket enthält keine Chatdaten, Anmeldung oder persönlichen Einstellungen.
