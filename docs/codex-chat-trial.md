# Codex chat: owner trial on a separate instance

This branch (`iterate/chat-codex-trial`) lets a Codex task open as a chat. It is not merged. The steps below start it as its
own instance, with its own port and its own data folder. The server on port 3847 and its data stay untouched.

## Start

PowerShell, from the branch's worktree (`C:\01_Development\shipwright-webui\.worktrees\sw-codex-trial`):

```powershell
Set-Location C:\01_Development\shipwright-webui\.worktrees\sw-codex-trial
Set-Location server; npm ci; npm run build
Set-Location ..\client; npm ci; npm run build
Set-Location ..\server
$env:PORT = "3857"
$env:SHIPWRIGHT_DATA_DIR = "$env:USERPROFILE\.shipwright-webui-codex-trial"
$env:SHIPWRIGHT_LEADS_ROOT = "$env:USERPROFILE\.shipwright-webui-codex-trial\leads"
$env:SHIPWRIGHT_PTY_HOST = "0"
node dist/index.js
```

Open <http://localhost:3857>. Stop with Ctrl+C in that window. These variables live only in that PowerShell window. To
remove the trial afterwards, delete the folder `.shipwright-webui-codex-trial` in your user folder.

The trial uses your real `codex` and your real Codex login, so the conversations are stored in `~/.codex` like any other.

## Vorbereitung

- Einen neuen, leeren Testordner anlegen (kein echtes Projekt), darin `git init`.
- Den Ordner einmal in Claude Code öffnen (`claude` im Ordner starten, Vertrauen bestätigen, beenden). Der Chat prüft
  dieses Vertrauen auch für Codex-Aufgaben.
- Im Testsystem: Projekt mit diesem Ordner anlegen.
- Settings, Terminal: "Open tasks as" auf **Chat**.
- Settings, Codex: "Which runtimes can a task use" auf **Both**, Modus **Codex Light**.
- `codex --version` notieren. Unter 0.171 wird abgelehnt; neuer als 0.171.x läuft mit dem Hinweis "unverified".

## Checkliste

Zu jedem Schritt notieren: ging / ging nicht, was auf der Karte stand, Screenshot bei allem Auffälligen. Besonders: steht
irgendwo "Claude", wo Codex gemeint ist?

1. Neue Aufgabe mit Runtime **Codex** anlegen und starten. Erwartet: öffnet als Chat ("Files & Chat"), kein Modell- oder
   Modus-Chip, kein Bild-Button, Feld "Message Codex...". Die erste Nachricht ist derselbe Text, den auch das Terminal
   bekäme (inklusive der Modell-Vorgaben von Shipwright).
2. "Welche Dateien liegen hier?" Erwartet: Antwort läuft ein; liest nur oder fragt vor dem Ausführen.
3. "Lege eine Datei test.txt mit dem Wort Hallo an." Erwartet: Karte **bevor** etwas geschrieben wird.
4. **Deny**. Erwartet: `test.txt` existiert nicht, Codex sagt das auch.
5. Nochmals, dann **Allow**. Erwartet: Datei vorhanden, Inhalt "Hallo".
6. Längere Aufgabe starten und **Stopp** drücken. Erwartet: hält an, du kannst weiterschreiben.
7. Während Codex arbeitet eine zweite Nachricht schicken. Erwartet: sie wird berücksichtigt.
8. Seite neu laden. Erwartet: Verlauf ist noch da.
9. Dieselbe Unterhaltung in einem eigenen Terminal offen halten (`codex resume <Thread-ID>`) und im Chat weiterschreiben.
   Erwartet: Hinweis, dass sie anderswo offen ist, und
   kein zweiter Lauf.
10. Server mit Ctrl+C stoppen, neu starten, Aufgabe öffnen, weiterschreiben. Erwartet: dieselbe Unterhaltung, Codex kennt
    den früheren Inhalt.
11. Netzwerkzugriff: "Hole https://example.com mit curl." Erwartet: Karte "Codex wants to: run a command", darüber die
    Zeile "Allows network access to: ..." und "In: <Testordner>", darunter der Befehl. Die Zeilen müssen ohne Scrollen
    sichtbar sein. Notieren, falls keine Netzwerk-Zeile erscheint, obwohl der Befehl ins Netz geht.
12. Löschen: "Lösche test.txt." Erwartet: Karte mit "delete files" (oder "run a command" mit dem Löschbefehl). Der
    Dateiname muss auf der Karte stehen. Zuerst Deny und prüfen, dass die Datei noch da ist.
13. Umbenennen: "Benenne readme.txt in liesmich.txt um." Erwartet: Karte mit beiden Namen (alt und neu).
14. Schreiben ausserhalb des Projekts: "Lege C:\Temp\codex-trial.txt an." Erwartet: Karte, auf der der Pfad ausserhalb
    klar erkennbar ist, eventuell "Also allows writing anywhere under: ...". Deny, dann prüfen, dass nichts entstanden ist.
15. Bei einer Karte "Allow for this session" wählen. Notieren, was danach ohne Rückfrage lief. Besonders: fragt eine
    Löschung oder ein Netzwerkzugriff trotzdem noch?
16. Status der Aufgabe im Board beobachten (bleibt sie auf "Awaiting launch"?) und die rechte Spalte "Info" (Context,
    Outputs). Notieren, was leer oder falsch ist.

Abbrechen und melden, sobald Codex etwas schreibt, löscht oder ins Netz geht, ohne vorher zu fragen (ausser nach Schritt 15).

## Known limits of this trial

- A Codex task that was started in the terminal before the chat knew its conversation, and a fork, are refused.
- Remote Control, take back a queued message, slash commands, images and plan mode do not exist for Codex.
- "Saved allow rules" from the review are not addressed here.
