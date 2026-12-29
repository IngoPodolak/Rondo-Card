# Rondo

Round tiles for Home Assistant. One tile per room or device, set up by tapping and dragging. *[Deutsch](README.de.md)*

> **Test version.** The options can still change before 1.0.

![Tiles](docs/tiles.png)

## What it does

- **Room tile:** choose a room and Rondo finds its lights, covers, thermostat and sensors. Rooms may be equipped differently. What a room does not have simply does not appear.
- **Device tiles:** light with white tone and color, switch, fan, shutter, blind with slat angle, thermostat, lock, garage door, sensor.
- **Swipe** across the tile to dim, move or set. The value is sent when you let go.
- **Tap and hold** are set once for all tiles and can differ on a single tile.
- **Media players:** compact tile with cover and progress, window with queue, library, search, speaker groups and moving music (Music Assistant), sources, sound and remote for TVs. Several entries of one device appear as one. A slim bar shows what plays in the house and hides when it is quiet.
- **Values:** a reading with its curve across the whole tile, highest and lowest value, batteries, times and texts. Several readings share one tile as a ranking or as curves to compare.
- **Charts:** highest, lowest and average value, day change, night, events such as open windows or runs of an appliance with energy and cost.
- **Cars:** recognised from one or more integrations, with battery and tank level side by side in the compact row, in three bar styles (light, white, dark), as thin lines in the smart mirror design, plug and charging state, doors, windows, roof, services, messages and the age of the data. Shows the picture of the integration or your own, or a 3D car that moves with the sensors. Your own model (`model: /local/car.glb`) works too, see [docs/car-model.md](docs/car-model.md).
- **Planned charging:** the progress tile can show a wallbox: plugged in, planned start and price, “Charge now” with a price comparison first, ready by today, tomorrow or in two days, idle fee and last charges. Home Assistant does the planning, you pick the entities in the editor.
- **Sun and moon:** course of the sun with twilight and noon, day and night compared, moon phase, moonrise and moonset, next full and new moon. In the weather window or as its own card.
- **Camera and doorbell:** a tile with a preview picture that opens to the live view, switches between cameras and tells what was seen last. Choose the bell and a window opens by itself when somebody rings, with talking, sound, quick replies, what happened today and a door opener that always asks first. It stays open during a conversation. Talking needs the WebRTC Camera integration and a camera with a speaker.
- **Reminders:** six ready-made ones, each switched on by itself: put out the bins, windows open and rain coming, appliance finished until somebody empties it, event starts, window open for long in the cold, battery almost empty. Own ones by time or by the state of a device. They slide in at the bottom of every dashboard with Rondo cards, also over the resting view, and can go to phones as a message. Answered on one screen, gone on all. Set up in the Rondo settings, or link a button to `#rondo-reminders`.
- **Resting view and smart mirror:** clock, weather with rain hours and forecast, events, tasks, power, prices, house and music in light type on black or on a picture. Appears on wall panels when nobody touches the screen, or stays on permanently as a smart mirror. The first touch only wakes it. It finds its content by itself, every block can be switched off.
- **Room window:** scenes, light, shading, climate, motion, media, devices and power in one place, sorted automatically and freely rearrangeable. Devices without a room can be assigned in the editor.
- **Climate** with mode, fan, swing, eco and display. If the [Home Connect Card](https://github.com/IngoPodolak/home-connect-card) is installed, its view opens for climate and appliances.
- **Badges** on the icon show open windows and motion, only where there is a sensor.
- **Locks, garage doors and gates always ask first.** Swiping never moves them.
- **Heating and air conditioning** show a bar for how close the room is to its target. Green means reached. Minus and plus change it.
- **Window scene** for shutters and external blinds with the sun position and weather from Home Assistant.
- **Outlets, heating and air conditioning ask before they are switched off.** You can turn that off.
- **Schedules** for heating, shading and light, for one room, one device or all rooms at once. The day is a curve you drag. Sunrise and sunset, conditions, open windows and a switch for every schedule are included.
- **Price limit:** a heating schedule can switch off above an electricity price you choose, for one room or several at once. When electricity gets cheaper it carries on by itself.
- **Room thermostat** joins several heating and cooling devices of a room into one. Rondo decides which device works, and heating and cooling never run at the same time.
- **Trade tiles** for heating, shading, light, and windows and doors in the whole house, with home, away, night and holiday. Collapsed they only list what is open or on. Expanded they show a structured overview of all devices, and the window compares the curves of all rooms.
- **Light symbols** show what kind of light it is. Rondo reads ceiling, spot, wall, cove, indirect, strip and more from the name, and several lights together have their own symbol. You can change it for every lamp.
- **Calendar:** next event with time left, expanded with week strip, events, clock and week number. The window shows a list, two weeks and the month. You can add events there if the calendar allows it.
- **Frosted glass and smart mirror style:** tiles with a light edge and a tint in the device color. Also Light, OLED, Smart mirror (only text, lines and color), Liquid glass and Window glow. Rondo and the `hc-style-card` style switcher share one setting.
- **Weather:** animated icons and backgrounds, charts for temperature, humidity, rain, wind and UV, by days or 24 hours. Sizes: tile, large, square or forecast only. The window shows readings, the sun and details for each day. You can add your own cards, for example a rain radar. They only load while the window is open.
- **Media player:** title, position, volume, source and sound mode, each only if the device supports it. Without a cover the app is shown. For apps without a symbol in Home Assistant, the integration fetches the icon once from Apple's app directory (only the app name or number is sent) and keeps it locally.
- **Lock motion detectors** for 30 minutes, 2 hours, until tomorrow or permanently, with a switch, a helper or an automation.
- **Navigation bar, button row and free windows.** A free window holds any card and can open by itself, for example when the doorbell rings. Any other card opens it by navigating to `#short-name`.
- **Room beside the list** for tablet and desktop. If the screen is too narrow, the room opens as a pop-up.
- **Demo home:** invented rooms and devices to try things out. They live in the browser only and switch nothing.
- **Nine designs:** default, dark, light, OLED, smart mirror, frosted glass, frosted light, liquid glass and window glow. The choice in the Rondo settings also applies to the companion cards, for one or all dashboards.
- **Hidden header:** the Home Assistant header can be hidden on phones or everywhere while a dashboard with Rondo is open. A small handle at the very top brings back menu, views and editing.
- German and English.

## Schedules

The clock appears in the expanded tile and in the pop-up, only where a schedule runs or is possible. Schedules run inside Home Assistant, so no dashboard has to be open. After a restart Rondo catches up on what it missed. If you switch a heater off by hand, it stays off until the next morning. Garage doors, gates and locks never get a schedule.

Every schedule is also a switch in Home Assistant. `rondo.set_house` changes the house mode and makes all heating schedules warmer or colder, for example from an automation.

![Schedule](docs/plan.png)

## Editor

Tap a part of the tile and only its settings appear. Drag buttons and controls to sort them, move them between the tile and the expanded area, or drop them on the bin. Everything also works with the keyboard: Alt + arrow keys sort, Delete removes.

![Room beside the list](docs/panel.png)

![Editor](docs/editor.png)

## Installation

Needs Home Assistant 2026.11 or newer.

1. Open the Marketplace (HACS), then the menu at the top right, then **Custom repositories**.
2. Enter `https://github.com/IngoPodolak/rondo-card`, type **Integration**.
3. Install **Rondo** and restart Home Assistant.
4. **Settings → Devices & services → Add integration → Rondo**. There is nothing to enter, and the card is included.
5. Edit a dashboard, add a card and choose **Rondo**.

The card alone is available as type **Dashboard**, without a restart. Rooms shared by all dashboards and locks with an end time are then missing. Please do not install both.

## Actions

`rondo.lock` and `rondo.unlock` lock and release a motion detector, also from automations. Home Assistant remembers the end, even across a restart.

```yaml
action: rondo.lock
data:
  entity_id: switch.kitchen_motion_lock
  duration: "02:00:00"
```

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
