# Sniffing a VFD bus to give a 2012 Denon receiver a real API

A few weeks ago I read about someone who controls his Denon amp by plugging a small board into the "remote" jack on the back. It reminded me of a project I had given up on years ago: doing the same with mine.

There was one problem: mine has no such jack. In fact, the AVR-1513, a 5.1 receiver from 2012, has almost nothing to connect to:

- no "remote in" or "remote out" jack
- no RS-232 port
- no Ethernet, Wi-Fi or Bluetooth, so no app either
- no USB port
- no 12 V trigger output

There is a serial connector inside, but it is only documented for firmware updates.

That leaves the infrared remote. It needs a line of sight, and my amp is not even in the same room as the TV. Worse, infrared never answers. You send "volume up" and hope.

Mine now runs from Home Assistant with full feedback: power, input, volume, mute, and a dot-accurate copy of the front panel display. It took six wires to unpopulated pads, one 2N2222, a handful of resistors and an ESP32-C3. The amp's own firmware is untouched.

The trick is that one internal ribbon cable carries both signals I needed: the demodulated output of the IR receiver, and the serial bus of the vacuum fluorescent display. Drive the first, listen to the second, and you have a closed loop.

![The AVR-1513 with its new controller sitting on top](images/receiver.jpg)

## Previous attempts

More than ten years ago I built an Arduino IR repeater, with a wire running across the room. It worked, but it was open loop and slow. I also put a logic analyzer inside the amp and gave up, because I couldn't make sense of what I saw.

When I reopened the case, I found old solder marks next to the volume encoder and front button lines. The display bus pads were untouched. I can't prove it after all this time, but I was probably probing the wrong signals.

What changed this time is that I had the service manual, an ESP32, and Claude, Anthropic's AI model, to work through 130 pages of schematics with me. More on that below.

I later found out that I was not the only one. [Steve Cosman and Claude](https://scosman.net/blog/claude_and_i_rewired_a_20_year_old_amp) unlocked the serial port of a 2007 Denon AVR-888 by bridging one resistor. I found no such port in the AVR-1513 service manual, so I had to go through the display.

## Finding the tap point

Denon's higher-end AVR-3803 has a remote input jack and a serial port, so I first checked whether the 1513 had the same circuitry with the connectors left off. It doesn't. Its STM32F101ZE has a single remote line, `REMOTE_IN` on PD7, and it comes from the IR receiver on the front board.

That line reaches the main board through CN97, a 23-pin flat cable connector. The interesting part of its pinout:

| CN97 pin | Signal | Pad | Notes |
|---|---|---|---|
| 14 | `REMOTE_IN` | BD88 | IR receiver output through 1k, demodulated, active low, idles at 3.3 V |
| 15 | `VFD_RST` | BD95 | display reset |
| 16 | `VFD_CE` | BD94 | chip select, active low |
| 17 | `VFD_CLK` | BD93 | clock |
| 18 | `VFD_DATA` | BD92 | data, one way, from the STM32 to the display |
| 22, 23 | `MCUGND` | BD85, BD84 | ground |

The BD pads are a gift. They are unpopulated footprints for EMI parts, on a 1.25 mm pitch, right behind the connector. On the board, the two pads of each footprint are joined by a thin copper bridge, so you can solder to either one. No trace cutting, no part removal, no need to pull the board out.

![The harness soldered behind CN97](images/soldered-wires.jpg)

If you do this, unplug the amp and measure the main supply capacitors first. There are two 6,800 µF, 63 V parts, and the schematic marks their bleeder resistors as not fitted.

## The circuit

![Schematic](images/schematic.png)

Everything on the bus is 3.3 V, so there is no level shifting. The 4.7k series resistors limit the current if either side is powered without the other.

The transmitter is an open collector in parallel with the IR receiver's output. `REMOTE_IN` is already demodulated, so there is no 38 kHz carrier to generate: the transistor just pulls the line low for each mark. The real remote keeps working, and since the ESP32 also listens to the line through 10k, it can log every button.

The 100k pull-down on GPIO7 keeps the transistor off while the ESP32 boots. Mine is actually 82k, which changes nothing.

![ESP32-C3 on perfboard, plugged into the harness from the amp](images/final-board.jpg)

## The display protocol

The display is a Futaba 018BT021GINK, a "chip in glass" VFD: the controller sits inside the glass, so there is no driver IC to look up. The closest references I found were an [EEVblog thread](https://www.eevblog.com/forum/beginners/how-to-drive-futaba-18-bt-02gink-vfd) about a similar display, an open source driver for a smaller Futaba module, and an application note for a sibling part.

The bus is write-only SPI: mode 3, least significant bit first, one command per chip select. While the amp is on, it rewrites the entire display every 40 ms, whether or not anything changed. In standby the bus goes silent, which makes a free power sensor.

| Command | Payload | Meaning |
|---|---|---|
| `0x20` | 18 bytes | character codes: 16 text positions, then two icon grids |
| `0x40` | 8 × 5 bytes | eight user-defined glyphs, column by column |
| `0x60` | 18 bytes | extra anodes, one byte per grid |
| `0xE4` | 1 byte | brightness |

The text is ASCII, which I did not expect to be that easy. It wasn't quite.

### Off by one bit

My first firmware used the original ESP32's SPI slave peripheral and logged raw frames over Wi-Fi. This is a real one, captured as the amp powered up:

```
150 bits:
10 10 90 20 2B 90 A9 2A 29 A9 A7 2A 27 22 10 10 10 83 83
```

A text command should be 19 bytes, or 152 bits. This has 150, and there is no text in sight. But put back one missing bit at the start, and everything slides into place:

```
20 | 20 20 41 56 20 53 55 52 52 4F 55 4E 44 20 20 20 | 06 ..
cmd        A  V     S  U  R  R  O  U  N  D             icons
```

Of the 615 text frames I could decode in that first capture, 554 had lost exactly one leading bit. A few had lost two or more, and 15 had gained one. On top of that, the peripheral never counted the last bit of a frame, and its final partial byte was garbage.

The leading bits go missing when a frame closely follows the previous one. I have no oscilloscope, so I never found the electrical or driver-level cause. Instead, the decoder works out the shift from the frame length:

```cpp
int lost = nominal_bits - UNCOUNTED_BITS - bits;
if (lost < EXTRA_LEADING_BIT || lost > MAX_LOST_LEADING_BITS)
  return false;
for (int in = lost < 0 ? -lost : 0; in < whole_bits; in++) {
  int at = in + lost;
  if ((data[in >> 3] >> (in & 7)) & 1)
    out->frame[at >> 3] |= 1 << (at & 7);
}
```

Each value must then arrive twice in a row before it is trusted. At 25 refreshes per second, that costs nothing you would notice.

When I moved to an ESP32-C3, the text vanished. The C3's peripheral counts every bit: its frames are exactly 152 and 328 bits long. My correction was now breaking good data, so `UNCOUNTED_BITS` is 1 on the original ESP32 and 0 everywhere else.

### Volume digits are glyphs

The volume readout and the icons (HDMI, Dolby, MUTE and so on) are not text. They live on two extra grids, 17G and 18G. The amp drives them with a neat trick: it redefines user glyphs 6 and 7, then "prints" characters `06` and `07` on those grids.

So each segment is one bit of a 5×7 glyph. Byte *k*, bit *j* of the glyph drives anode D(5*j* + *k*), and the service manual lists what each anode lights up. The tens digit of the volume, for example, uses these anodes:

```cpp
//                                 a   b   c  d  e  f  g
static constexpr uint8_t TENS[7] = {13, 11, 5, 1, 3, 9, 7};
```

Read three digits that way and you have the volume in 0.5 steps. The scale runs from 0 to 98.

### In ESPHome

All of this is an ESPHome external component, about 640 lines including headers. The SPI slave runs without DMA, because frames are at most 41 bytes and the driver then reports exact bit counts. Sixteen transactions stay queued, a pinned FreeRTOS task collects them, and the main loop decodes. Home Assistant only hears about changes.

The decoder itself is plain C++ with a single ESPHome header, so it also builds on a PC. It was tested by replaying the captured log before it ever ran on the ESP32.

One entity exposes the whole display as 120 hex characters: codes, glyphs and anodes. A custom Lovelace card redraws it dot by dot, user glyphs included.

![The display, redrawn in Home Assistant from the captured bus data](images/display-card.png)

## Talking back

The RC-1170 remote sends Kaseikyo, a 48-bit format: a 16-bit manufacturer code, `0x2A4C` for Denon, then 32 bits of genre, data and parity. ESPHome speaks it under the name `panasonic`. The last byte is the XOR of the three before it, which is a handy check:

```
Volume up    02 80 E8 6A     02 ^ 80 ^ E8 = 6A
Volume down  02 88 E8 62     02 ^ 88 ^ E8 = 62
```

I had actually logged "volume down" in a 2019 Arduino sketch, and that one line identified the protocol. Denon publishes the full code list, so most other commands were computed rather than captured. That includes separate codes for power on and power off, which the remote does not have as separate buttons, and which are far better than a toggle for automation.

Sending them needs no carrier:

```yaml
remote_transmitter:
  pin: GPIO7
  carrier_duty_percent: 100%

switch:
  - platform: template
    name: Power
    restore_mode: DISABLED
    lambda: return id(amp_on).state;   # true while the VFD bus is active
    turn_on_action:
      - remote_transmitter.transmit_panasonic: { address: 0x2A4C, command: 0x02840086 }
    turn_off_action:
      - remote_transmitter.transmit_panasonic: { address: 0x2A4C, command: 0x028C008E }
```

`restore_mode: DISABLED` matters. By default, ESPHome restores the switch to "off" at boot, so every firmware update put the amp in standby.

## Closing the loop on volume

I wanted a slider: ask for 35, get 35. The amp offers nothing like that, only up and down, so I characterized how it responds to timing:

- Frames 200 ms apart or more: one 0.5 step each, every time.
- Frames 190 ms apart or less: the amp sees a held button.
- Held at one frame per 100 ms: 0.5 on the first frame, nothing until the sixth, then one jump per frame from the seventh.
- Each jump is 4 units below 42, and 2 units from 42 up, after rounding to a whole number.

This is repeatable enough to plan open loop. The ESP32 simulates the ramp, picks the number of frames that lands closest to the target, sends them, waits 250 ms for the last jump to appear, and then finishes with single steps while reading the display. In 19 test moves out of 19 it reached the exact value, in 0.9 to 3.5 seconds.

If a new target arrives halfway through, it first pauses for 350 ms so the amp registers a released key. Without that, the ramp keeps going and overshoots.

The slider sits next to a second card, a working copy of the RC-1170 remote. My dashboard is in French, and the amp was in standby ("veille") when I took this:

![The on-screen remote, volume slider and shortcuts in Home Assistant](images/home-assistant-remote.png)

The same loop works for menus. When I added a subwoofer, a short script walked through the amp's setup menu, changed the speaker sizes, distances and crossovers, and read each value back from the display.

This is part of that session, replayed from the raw display data that Home Assistant recorded. Only the waiting time is shortened. In the menus, the digits on the right show the menu number instead of the volume:

![The script walking through the setup menu, turning the subwoofer on, then setting a distance and a crossover](images/setup-menu.gif)

## Volume keys on the TV remote

The amp sits in a different room from the TV, so the TV's own remote is the one I actually have in hand. Its volume keys only controlled the TV's volume, which goes nowhere in this setup.

I watch most things in [Moonfin](https://github.com/Moonfin-Client/Smart-TV), an open source Jellyfin client that runs on Samsung's Tizen. We built a modified version of it for this TV, installed next to the original. It changes three things:

- **It takes over the volume keys.** Tizen lets an app claim them, so Volume +, Volume − and Mute go to the app and the TV leaves its own volume alone.
- **It forwards each press to Home Assistant** through a local webhook, at most one every 250 ms.
- **It shows the amp's volume on screen**, in a bar that fades out after two seconds.

What this brings is simple: one remote for the movie and the sound, and the amp's real volume on the TV while the amp itself is out of sight. The full path of a key press looks like this:

```
Samsung remote -> Moonfin -> Home Assistant webhook -> ESP32-C3 -> REMOTE_IN
TV screen <- Moonfin <- Jellyfin message <- Home Assistant <- ESP32-C3 <- VFD bus
```

The return path is the fun part. Jellyfin already has a "send a message to this client" feature. Home Assistant uses it to send the amp's real volume with a special header, and the modified app draws the volume bar instead of the usual notification. The bar shows what the amp's display says, whoever changed the volume.

There are two limits. It only works while Moonfin is open, since other apps still get the TV's normal volume keys. Holding a key is also slow, about 1.5 units per second, because the app sends single presses to stay clear of the amp's fast ramp. The next version will scroll a target on screen and send it to the volume slider when the key is released.

Home Assistant also turns the amp on with the TV, selects the right input, and puts it in standby 30 seconds after the TV goes off.

## The box

I chose to keep the ESP32 outside the amp so its Wi-Fi would work well, away from the metal case. It has its own USB power, so the amp's standby supply has nothing extra to feed.

The harness leaves through a printed grommet in the ventilation grille and ends in a 6-pin plug. The board sits in a 3D-printed box with openings for that plug and for the USB cable, so both can be disconnected with the lid closed. Claude modelled the box in parametric CAD from my caliper readings and photos.

![The board in its printed box](images/box-open.jpg)

![The closed box, with the opening for the 6-pin plug](images/box-plug.jpg)

![The box in place, on top of the running receiver](images/box-on-receiver.jpg)

## Things that went wrong

**Deaf access point.** The first ESP32 heard the access point at -52 dBm, but the access point heard it at -95 dBm, with 94% of its transmissions failing. I never found out why. My first plan was to hide the ESP32 inside the amp and power it from there. After that, I chose to leave it outside, because I wanted solid Wi-Fi and a metal case would only make things worse. The ESP32-C3 that replaced the first board is received at -54 dBm in its final spot, but it only associates with `output_power` lowered to 8.5 dB.

**The wire that did nothing.** I also tapped `PWR_RLY` to detect standby. It sat at about 3.2 V whether the amp was on or off. The silent display bus does the job better, so I cut it. That is why there were seven wires, and now six.

**Frozen menus.** The display copy got stuck inside setup menus. My sanity check rejected any non-ASCII code as a corrupted frame, but the menus draw arrows around values with character codes `0x0A` and `0x0B`. The check now applies only to the original ESP32, whose captures actually lose bits.

**The phantom volume.** In the setup menus, the amp shows the menu number on the volume digits, so page 1-1, item 4 was read as a volume of 11.4. The slider jumped around on its own, and a closed loop should never start from a wrong value. Luckily the amp ignores its volume keys while a menu is open, so nothing ever got loud. The volume always ends in 0 or 5, which rules out most menu numbers. Item 5 of a page still looks valid, so the decoder also checks for the menu arrows and remembers which page it was on. I found this one while making the screenshots for this article.

## What the AI did, and didn't

I'm not going to pretend I did this alone. Several Claude models worked on it, in a terminal, with access to the service manual, my photos and the ESP32.

- **Sonnet** compared the two service manuals and found that both signals ran through CN97.
- **Opus** wrote the sniffer, worked out the bit shift and the glyph trick from the captures, and wrote the first version of the ESPHome component. It later built the on-screen remote and patched Moonfin.
- **Fable** computed the power codes, characterized the volume ramp, and ported everything to the ESP32-C3.

It also got things wrong. It told me the BD pads held 0 Ω resistors, until my photos showed they were empty. It blamed Wi-Fi power saving for the lag, announced a fix, and had to retract it when the lag came back.

I did the soldering, the measurements and the photos, and decided what to build. What helped most was having hardware that could settle an argument: every claim could be checked against the display.

## Build it yourself

You need an AVR-1513, an ESP32-C3 SuperMini, a 2N2222, four 4.7k resistors, two 10k, one 100k, and a steady hand for a 1.25 mm pitch. The [repository](https://github.com/njanik/denon-avr1513-esphome) contains the ESPHome component, a complete configuration and both Home Assistant cards.

Other Denon receivers of the same era may use a similar display, but I have only tested this one. If you want to try, get the service manual, look for the display connector, and log the bus before connecting anything that can drive a line.

![The harness leaving the main board](images/wires-inside.jpg)
