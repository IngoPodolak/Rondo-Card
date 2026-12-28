# Rondo

Runde Kacheln für Home Assistant. Eine Kachel je Raum oder Gerät, eingerichtet durch Antippen und Ziehen. *[English](README.md)*

> **Testversion.** Bis Version 1.0 können sich Optionen noch ändern.

![Kacheln](docs/tiles.png)

## Was Rondo kann

- **Raumkachel:** Raum auswählen, Rondo findet Lampen, Rollläden, Thermostat und Sensoren. Räume dürfen unterschiedlich ausgestattet sein. Was ein Raum nicht hat, erscheint nicht.
- **Geplantes Laden:** Die Kachel für laufende Geräte zeigt auf Wunsch eine Wallbox: angesteckt, geplanter Start und Preis, „Jetzt laden“ mit Preisvergleich vorab, fertig bis heute, morgen oder übermorgen, Blockiergebühr und letzte Ladungen. Geplant wird in Home Assistant, die Entitäten wählst du im Editor.
- **Gerätekacheln:** Licht mit Weißton und Farbe, Schalter, Ventilator, Rollladen, Jalousie mit Winkel, Thermostat, Schloss, Garagentor, Sensor.
- **Wischen** dimmt, fährt oder stellt ein. Gesendet wird beim Loslassen.
- **Kurz und lang drücken** stellst du einmal für alle Kacheln ein. Einzelne Kacheln können abweichen.
- **Raumfenster:** Szenen, Licht, Beschattung, Klima, Bewegung, Medien, Geräte und Strom an einem Ort, automatisch sortiert und frei umstellbar. Geräte ohne Raum lassen sich im Editor zuordnen.
- **Klima** mit Betriebsart, Lüfter, Lamellen, Eco und Display. Ist die [Home Connect Card](https://github.com/IngoPodolak/home-connect-card) installiert, öffnet sich ihre Ansicht für Klima und Hausgeräte.
- **Badges** am Symbol zeigen offene Fenster und Bewegung, nur wo es einen Melder gibt.
- **Schlösser, Garagentore und Tore fragen immer nach.** Wischen bewegt sie nie.
- **Heizung und Klima** zeigen als Balken, wie nah der Raum an der Solltemperatur ist. Erreicht heißt grün. Gestellt wird mit Minus und Plus.
- **Fensterbild** bei Rollladen und Raffstore mit Sonnenstand und Wetter aus Home Assistant.
- **Vor dem Ausschalten von Steckdosen, Heizung und Klima** fragt Rondo ebenfalls. Das lässt sich abstellen.
- **Zeitpläne** für Heizung, Beschattung und Licht, für einen Raum, ein Gerät oder alle Räume auf einmal. Der Tag ist eine Kurve zum Ziehen. Auf- und Untergang, Bedingungen, offene Fenster und ein Schalter je Plan sind dabei.
- **Preisgrenze:** Ein Heizplan kann ab einem Strompreis ausschalten, den du festlegst, für einen Raum oder mehrere zugleich. Wird der Strom günstiger, läuft er von selbst weiter.
- **Raumthermostat** verbindet mehrere Heiz- und Kühlgeräte eines Raums zu einem. Rondo entscheidet, welches Gerät arbeitet, Heizen und Kühlen laufen nie gleichzeitig.
- **Kacheln je Gewerk** für Heizung, Beschattung, Licht sowie Fenster und Türen im ganzen Haus, mit Zuhause, Unterwegs, Nacht und Urlaub. Zugeklappt steht nur da, was offen oder an ist. Ausgeklappt gibt es eine geordnete Übersicht aller Geräte, im Fenster die Kurven aller Räume im Vergleich.
- **Lichtsymbole** zeigen die Art der Leuchte. Rondo erkennt Decke, Spot, Wand, Voute, Indirekt, LED-Band und mehr am Namen, mehrere Leuchten zusammen haben ein eigenes Symbol. Für jede Lampe umstellbar.
- **Kalender:** nächster Termin mit Restzeit, ausgeklappt mit Wochenstreifen, Terminen, Uhr und Kalenderwoche. Das Fenster zeigt Liste, zwei Wochen und Monat. Neue Termine trägst du dort ein, wenn der Kalender das erlaubt.
- **Milchglas und Smart-Mirror-Stil:** Kacheln mit Lichtkante und Farbschimmer. Dazu Hell, OLED, Smart Mirror (nur Schrift, Linien und Farbe), Liquid Glass und Window Glow. Rondo folgt dem Stil-Umschalter `hc-style-card` oder einer eigenen Wahl in den zentralen Einstellungen.
- **Wetter:** animierte Symbole und Hintergründe, Verlauf für Temperatur, Feuchte, Regen, Wind und UV, nach Tagen oder 24 Stunden. Größen: Kachel, groß, quadratisch oder nur Vorhersage. Das Fenster zeigt Messwerte, Sonnenstand und Einzelheiten zu jedem Tag. Eigene Karten, zum Beispiel ein Regenradar, lassen sich anhängen und laden nur bei offenem Fenster.
- **Mediaplayer:** Titel, Stelle, Lautstärke, Quelle und Klangmodus, jeweils nur, was das Gerät kann.
- **Bewegungsmelder sperren** für 30 Minuten, 2 Stunden, bis morgen oder dauerhaft, über einen Schalter, einen Helfer oder eine Automation.
- **Navigationsleiste, Knopfreihe und freie Fenster.** Ein freies Fenster nimmt jede Karte auf und öffnet sich auf Wunsch von selbst, etwa bei der Türklingel. Jede andere Karte öffnet es über die Navigation nach `#kurzname`.
- **Raum neben der Liste** für Tablet und Desktop. Ist der Bildschirm zu schmal, öffnet sich der Raum als Pop-up.
- **Demohaus:** erfundene Räume und Geräte zum Ausprobieren. Sie leben nur im Browser und schalten nichts.
- **Neun Designs:** Standard, Dunkel, Hell, OLED, Smart Mirror, Frosted Glass, Frosted Hell, Liquid Glass und Window Glow. Die Wahl in den Rondo-Einstellungen gilt auch für die passenden weiteren Karten, für ein oder für alle Dashboards.
- Deutsch und Englisch.

## Zeitpläne

Die Uhr steht in der ausgeklappten Kachel und im Pop-up, und nur dort, wo ein Plan läuft oder möglich ist. Die Pläne laufen in Home Assistant, es muss also kein Dashboard offen sein. Nach einem Neustart holt Rondo Verpasstes nach. Wer eine Heizung von Hand ausschaltet, hat sie bis zum nächsten Morgen aus. Garagentore, Tore und Schlösser bekommen nie einen Zeitplan.

Jeder Plan ist auch ein Schalter in Home Assistant. `rondo.set_house` ändert den Hausmodus und macht alle Heizpläne wärmer oder kälter, zum Beispiel aus einer Automation.

![Zeitplan](docs/plan.png)

## Editor

Tippe auf ein Teil der Kachel, dann erscheinen nur dessen Einstellungen. Knöpfe und Regler lassen sich durch Ziehen sortieren, zwischen Kachel und ausgeklapptem Bereich verschieben oder in den Papierkorb legen. Mit der Tastatur geht es auch: Alt + Pfeiltasten sortiert, Entf entfernt.

![Raum neben der Liste](docs/panel.png)

![Editor](docs/editor.png)

## Installation

Benötigt Home Assistant 2026.11 oder neuer.

1. Marketplace (HACS) öffnen, oben rechts das Menü, dann **Benutzerdefinierte Repositories**.
2. `https://github.com/IngoPodolak/rondo-card` eintragen, Typ **Integration**.
3. **Rondo** installieren und Home Assistant neu starten.
4. **Einstellungen → Geräte & Dienste → Integration hinzufügen → Rondo**. Du musst nichts eintragen, die Karte ist danach dabei.
5. Dashboard bearbeiten, Karte hinzufügen, **Rondo** wählen.

Nur die Karte gibt es mit dem Typ **Dashboard**, ohne Neustart. Dann fehlen Räume, die auf allen Dashboards gleich sind, und Sperren mit Ende. Bitte nicht beides zugleich installieren.

## Aktionen

`rondo.lock` und `rondo.unlock` sperren einen Bewegungsmelder und geben ihn frei, auch aus Automationen. Das Ende merkt sich Home Assistant, es übersteht einen Neustart.

```yaml
action: rondo.lock
data:
  entity_id: switch.kitchen_motion_lock
  duration: "02:00:00"
```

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
