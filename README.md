# Denon AVR-1513 to Home Assistant, with an ESP32-C3

Control a 2012 Denon AVR-1513 receiver, which has no network or serial port, and read its real state back. An ESP32-C3 listens to the serial bus of the front display and drives the internal remote control line.

![Final board](images/final-board.jpg)

The full story, with the protocol and the pinout: [Sniffing a VFD bus to give a 2012 Denon receiver a real API](https://lab.nweb.dev/posts/denon-avr1513-vfd/). The same text is in [article.md](article.md).

## What you get

- Power, volume, mute, input and display text as Home Assistant entities
- A volume slider that reaches the exact value
- Separate power on and power off commands
- A dot-accurate copy of the front display, and an on-screen RC-1170 remote

## Contents

| Path | What it is |
|---|---|
| `components/denon_vfd/` | ESPHome external component that decodes the Futaba 018BT021GINK display bus |
| `denon-avr1513.yaml` | complete ESPHome configuration for an ESP32-C3 SuperMini |
| `home-assistant/` | two Lovelace cards: display and remote |
| `images/schematic.svg` | wiring |
| `tools/make_figures.py` | draws the protocol figures of the article |

## Install

1. Wire the board as shown in the [schematic](images/schematic.png). Unplug the receiver and check that its supply capacitors are discharged first.
2. Create a `secrets.yaml` with `wifi_ssid` and `wifi_password`, then run `esphome run denon-avr1513.yaml`.
3. Copy the two `.js` files to Home Assistant's `www` folder and add them as dashboard resources (JavaScript modules).
4. Add the cards. Adjust the entity names to match yours:

```yaml
- type: custom:denon-display-card
  entity: sensor.denon_avr_1513_display_raw
- type: custom:denon-remote-card
  action: esphome.denon_avr1513_press_key
  power: switch.denon_avr_1513_power
  display: sensor.denon_avr_1513_display
  volume: sensor.denon_avr_1513_volume
```

The configuration sets no API encryption key or OTA password. Add your own.

Power the ESP32 before the receiver. With the ESP32 off and still connected, the original remote may stop working.

## Status

Tested on one AVR-1513, with an ESP32-C3 SuperMini. An earlier version ran on an original ESP32, whose SPI slave loses bits; the decoder corrects for that. Opening the receiver is at your own risk.

Much of the reverse engineering and most of the code were done with Claude, Anthropic's AI model. The article says who did what.

## License

MIT. The 5x7 font in the display card comes from the Adafruit GFX library, see [THIRD-PARTY.md](THIRD-PARTY.md). Denon and the product names belong to their owners. This project is not affiliated with Denon.
