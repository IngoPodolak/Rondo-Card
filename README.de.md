# Rondo

Runde Kacheln für Home Assistant. Eine Kachel je Raum oder Gerät, eingerichtet durch Antippen und Ziehen. *[English](README.md)*

> **Testversion.** Bis Version 1.0 können sich Optionen noch ändern.

![Kacheln](docs/tiles.png)

## Was Rondo kann

- **Raumkachel:** Raum auswählen, Rondo findet Lampen, Rollläden, Thermostat und Sensoren. Räume dürfen unterschiedlich ausgestattet sein. Was ein Raum nicht hat, erscheint nicht.
- **Gerätekacheln:** Licht mit Weißton und Farbe, Schalter, Ventilator, Rollladen, Jalousie mit Winkel, Thermostat, Schloss, Garagentor, Sensor.
- **Wischen** dimmt, fährt oder stellt ein. Gesendet wird beim Loslassen.
- **Kurz und lang drücken** stellst du einmal für alle Kacheln ein. Einzelne Kacheln können abweichen.
- **Raumfenster:** Szenen, Licht, Beschattung, Klima, Bewegung, Medien, Geräte und Strom an einem Ort, automatisch sortiert und frei umstellbar. Geräte ohne Raum lassen sich im Editor zuordnen.
- **Klima** mit Betriebsart, Lüfter, Lamellen, Eco und Display. Ist die [Home Connect Card](https://github.com/IngoPodolak/home-connect-card) installiert, öffnet sich ihre Ansicht für Klima und Hausgeräte.
- **Badges** am Symbol zeigen offene Fenster und Bewegung, nur wo es einen Melder gibt.
- **Schlösser, Garagentore und Tore fragen immer nach.** Wischen bewegt sie nie.
- **Stile:** Standard, OLED und Milchglas, jeweils für dunkles und helles Design.
- Deutsch und Englisch.

## Editor

Tippe auf ein Teil der Kachel, dann erscheinen nur dessen Einstellungen. Knöpfe und Regler lassen sich durch Ziehen sortieren, zwischen Kachel und ausgeklapptem Bereich verschieben oder in den Papierkorb legen. Mit der Tastatur geht es auch: Alt + Pfeiltasten sortiert, Entf entfernt.

![Editor](docs/editor.png)

## Installation

Benötigt Home Assistant 2026.11 oder neuer.

1. Marketplace (HACS) öffnen, oben rechts das Menü, dann **Benutzerdefinierte Repositories**.
2. `https://github.com/IngoPodolak/rondo-card` eintragen, Typ **Dashboard**.
3. **Rondo** installieren und den Browser neu laden.
4. Dashboard bearbeiten, Karte hinzufügen, **Rondo** wählen.

## YAML

YAML ist nie nötig. Wer es mag, bekommt kurze Dateien, denn Standardwerte stehen nicht darin:

```yaml
type: custom:rondo-card
area: kitchen
```

Fehlt ein Teil, füllt Rondo ihn selbst. Eine leere Liste (`buttons: []`) heißt: keine.

`custom:rondo-settings-card` öffnet die Einstellungen, die für alle Kacheln gelten.

## Lizenz

MIT, siehe [LICENSE](LICENSE) und [NOTICE](NOTICE). Das Aussehen ist von [Bubble Card](https://github.com/Clooos/Bubble-Card) inspiriert.
