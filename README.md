# Pottle Labs Cards

Custom Lovelace cards for Home Assistant, installed through HACS (Custom repositories, type **Dashboard**).
Everything ships in one file, `ha-cards.js`, built from `src/` by `tools/build.py`. Entity IDs live in your dashboard YAML, never here.

## pottle-home-card

A phone-first home dashboard in one card, made for a **panel** view:

- **Home:** a greeting with the time, weather and who's home. When something needs you, the headline turns into "2 things need you" and the alerts are listed with *Got it* and an optional fix button (for example *Close* for a garage door). Below that: a "Right now" row, the rooms that have something on, the thermostat and a camera snapshot.
- **Away:** when your phone isn't on a home Wi‑Fi network, Home shows people first and a "Checked for you" list. The camera stays a snapshot until you tap *Watch live*.
- **House mode** badge at the top right opens a picker that describes what each mode does. Nothing runs until you tap *Switch to …*.
- **Rooms:** light and fan buttons per room. Tap a room for brightness, fan speeds and *Turn off everything*.
- **Camera:** your own camera card (for example Advanced Camera Card), with an optional second card for the full-quality stream. On tablet and desktop the camera sits in a left column sized to fit the screen, with the stream switch, porch light and `camera_side` rows on the right.
- **Climate:** setpoint, heat/cool/off, the next schedule change and room temperatures.
- **Doorbell:** takes over the screen while a trigger (ring, person on the porch) is on. Includes porch light and *Dismiss*.
- **Background:** red rock cliffs behind a house. The picture follows the weather entity (7 kinds) and the device's light or dark mode. It's one wide panorama, so phones show the middle and tablets show the whole cliff line.
- After `idle_seconds` without a tap, the card returns to Home. Panels are a bottom sheet on phones and a side panel at 700 px and wider.

### Config

```yaml
type: custom:pottle-home-card
weather: weather.home              # picks the background and the weather words
house_mode: input_select.house_mode
people: [person.a, person.b]
idle_seconds: 120                  # 0 = never go back to Home
background: true                   # false = no picture
theme: auto                        # auto | light | dark (auto follows Home Assistant / the device)
background_images:                 # optional: your own pictures per weather kind
  clear: {dark: /local/night.jpg, light: /local/day.jpg}
network:                           # optional: decides the "away" layout per signed-in user
  home_ssids: [MyWifi]
  devices:
    - {user: <HA user id>, ssid: sensor.phone_ssid, person: person.a}   # person = fallback when ssid is unknown
modes:
  - {name: Home, icon: mdi:home, script: script.home_mode, description: What it does, warning: Optional caution}
alerts:                            # red first, then amber
  - entity: binary_sensor.sink_leak
    state: "on"
    level: red                     # red | amber
    title: Water at the sink       # {state} {state:lower} {raw} {name} {attr:x} work in title/detail
    detail: Leak detector is wet
    icon: mdi:water-alert
    action: {label: Close, service: cover.close_cover}   # optional; data defaults to the alert's entity
now:                               # "Right now" chips: shown while their rule matches
  - {entity: sensor.washer_state, not_state: [standby], name: Washer, icon: mdi:washing-machine}
checks:                            # while away: only abnormal ones get a row, normal ones fold into "All clear · N things checked"
  - {entity: cover.garage, ok: {state: closed}, ok_text: Garage closed, bad_text: Garage is {state}}
camera: camera.front               # snapshot on Home
camera_name: Front door
camera_card: {type: custom:advanced-camera-card, ...}        # live view on the Camera tab
camera_card_full: {type: custom:advanced-camera-card, ...}   # optional second stream
camera_side:                       # optional rows beside the camera on tablet/desktop (below it on phones)
  - {entity: binary_sensor.ring, name: Doorbell button, icon: mdi:doorbell, text: Last pressed}
doorbell: {triggers: [binary_sensor.ring], light: light.porch, title: Someone is at the door}
rooms:
  - {name: Kitchen, icon: mdi:countertop, light: light.kitchen, fan: fan.kitchen, entities: [light.island], hide_from_home: false}
climate:
  entity: climate.thermostat
  next_change: sensor.schedule_next_change   # optional, a timestamp
  schedule_path: /lovelace/climate           # optional link
  scale_min: 65
  scale_max: 75
  rooms: [{name: Bedroom, entity: sensor.bedroom_temperature}]
```

**Rules** (alerts, `now`, `checks.ok`):
- `state` / `not_state` take one value or a list.
- `above` / `below` compare numbers.
- `attribute` compares an attribute instead of the state.
- `for` is minutes since the last change.
- `when` is `dark`, `day`, `away` (nobody home) or `home`. On a check, `when` decides whether the check applies at all.
- A rule with no state test matches while the entity is "on" (not off, closed, idle, standby, unavailable).

Anything that is currently an alert is left out of the `now` chips and the checks, so it shows once. Checks for entities that don't exist are skipped.

*Got it* hides an alert until its entity changes again. It's remembered per device.

## Building

```
tools/build.py v0.1.0      # writes ha-cards.js
```
