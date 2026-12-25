# Rondo

Round tiles for Home Assistant. One tile per room or device, set up by tapping and dragging. *[Deutsch](README.de.md)*

> **Test version.** The options can still change before 1.0.

![Tiles](docs/tiles.png)

## What it does

- **Room tile:** choose a room and Rondo finds its lights, covers, thermostat and sensors. Rooms may be equipped differently. What a room does not have simply does not appear.
- **Device tiles:** light with white tone and color, switch, fan, shutter, blind with slat angle, thermostat, lock, garage door, sensor.
- **Swipe** across the tile to dim, move or set. The value is sent when you let go.
- **Tap and hold** are set once for all tiles and can differ on a single tile.
- **Room window:** scenes, light, shading, climate, motion, media, devices and power in one place, sorted automatically and freely rearrangeable. Devices without a room can be assigned in the editor.
- **Climate** with mode, fan, swing, eco and display. If the [Home Connect Card](https://github.com/IngoPodolak/home-connect-card) is installed, its view opens for climate and appliances.
- **Badges** on the icon show open windows and motion, only where there is a sensor.
- **Locks, garage doors and gates always ask first.** Swiping never moves them.
- **Looks:** standard, OLED and frosted glass, each for dark and light themes.
- German and English.

## Editor

Tap a part of the tile and only its settings appear. Drag buttons and controls to sort them, move them between the tile and the expanded area, or drop them on the bin. Everything also works with the keyboard: Alt + arrow keys sort, Delete removes.

![Editor](docs/editor.png)

## Installation

Needs Home Assistant 2026.11 or newer.

1. Open the Marketplace (HACS), then the menu at the top right, then **Custom repositories**.
2. Enter `https://github.com/IngoPodolak/rondo-card`, type **Dashboard**.
3. Install **Rondo** and reload the browser.
4. Edit a dashboard, add a card and choose **Rondo**.

## YAML

You never need YAML. If you like it, it stays short because defaults are left out:

```yaml
type: custom:rondo-card
area: kitchen
```

```yaml
type: custom:rondo-card
area: living_room
buttons:
  - temperature
  - cover
  - light
  - entity: switch.coffee_machine
    confirm: true
footer:
  - brightness
  - white
  - lamps
```

A part that is missing is filled automatically. An empty list (`buttons: []`) means none.

`custom:rondo-settings-card` opens the settings that apply to all tiles.

## License

MIT, see [LICENSE](LICENSE) and [NOTICE](NOTICE). The look is inspired by [Bubble Card](https://github.com/Clooos/Bubble-Card).
