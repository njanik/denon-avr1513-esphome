# Sniffing a VFD bus to give a 2012 Denon receiver a real API

For more than ten years, my Denon AVR-1513 has sat in a different room from the TV. A homemade Arduino repeated the remote's infrared codes at the other end of a wire, and the amp's on-screen display on the TV showed me what each command had done.

A few months ago, old age caught up with the amp's HDMI output: it now drops the signal every 30 seconds. Rather than buy a new receiver, I moved the sound to the optical input. That works, but the on-screen display went away with the HDMI link. I was sending commands blind to an amp I could not see, and that gets old very fast.

So I looked at what other people had done with their Denon. Every project I found leans on something a better-equipped model has: [a "remote" jack on the back](https://kfigiela.github.io/2014/06/15/denon-remote-connector), [an RS-232 port](https://github.com/Ausmith27/denon-rs232-ir-esphome), or [a network port](https://www.home-assistant.io/integrations/denonavr). The most inventive one is [Steve Cosman's AVR-888](https://scosman.net/blog/claude_and_i_rewired_a_20_year_old_amp): he and Claude found that a single resistor was all that kept his amp from having the serial port of the more expensive model.

Mine has nothing of the kind to find. The AVR-1513, a 5.1 receiver from 2012, has almost nothing to connect to:

- no "remote in" or "remote out" jack
- no RS-232 port
- no Ethernet, Wi-Fi or Bluetooth, so no app either
- no USB port
- no 12 V trigger output

That leaves infrared, and infrared never answers. You send "volume up" and hope.

My amp now runs from Home Assistant with full feedback: power, input, volume, mute, and a dot-accurate copy of the front panel display on my phone. It turns on and off with the TV and picks its input by itself. That solves my problem, and then some. It took six wires to unpopulated pads, one 2N2222, seven resistors and an ESP32-C3. The amp's own firmware is untouched.

The trick is that one internal ribbon cable carries both signals I needed: the demodulated output of the IR receiver, and the serial bus of the vacuum fluorescent display. Drive the first, listen to the second, and you have a closed loop.

![The AVR-1513 with its new controller sitting on top](images/receiver.jpg)

## Previous attempts

The Arduino repeater was open loop and slow, but with the on-screen display that was good enough.

Back then I also tried to go further. I put a logic analyzer inside the amp and gave up, because I couldn't make sense of what I saw. When I reopened the case this time, I found my old solder marks next to the volume encoder and front button lines. The display bus pads were untouched. I can't prove it after all this time, but I was probably probing the wrong signals.

What changed this time is that I had the service manual, an ESP32, and Claude, Anthropic's AI model, to work through its 130 pages with me. More on that below.

## Finding the tap point

![The digital board of the AVR-1513, cover off](images/digital-board.jpg)

Denon's higher-end AVR-3803 has a remote input jack and a serial port, so I first checked whether the 1513 had the same circuitry with the connectors left off. It doesn't. Its STM32F101ZE has a single remote line, `REMOTE_IN` on PD7.

That line is as simple as it gets. The IR receiver on the front board demodulates the 37.9 kHz carrier itself, and its output goes through a 1 kΩ resistor straight to the STM32. The schematic shows a buffer transistor and a pull-up, both marked as not fitted. The receiver runs from the 3.3 V standby rail, so the line also works while the amp is in standby.

The board has three other connectors that look tempting:

| Connector | Label | Signals |
|---|---|---|
| CN91 | "FOR UPDATE" | USART1 TX and RX, `BOOT0`, `RESET`: Denon's firmware flashing jig |
| CN92 | HDMI debug | another UART |
| CN93 | | SWD |

I left them alone. Nothing in the manual says the firmware speaks a control protocol on those UARTs, and dumping the flash through SWD is a different project.

I also looked at where the on-screen display I had lost comes from. The HDMI chip, an ADV7623, draws it itself from a dedicated flash chip, in a proprietary format. There was nothing simple to tap, so that was a dead end.

The front panel connects to the main board through CN97, a 23-pin flat cable connector. This is its pinout, from the silkscreen and the schematic:

| Pin | Signal | Pad | |
|---|---|---|---|
| 1 | `+12V` | | |
| 2 | `-12V` | | |
| 3 | `MINI_L` | | |
| 4 | `AGND` | | |
| 5 | `MINI_R` | | |
| 6 | `HP_DET` | | |
| 7 | `VOL+` | BD80 | old solder marks from my first attempt |
| 8 | `VOL-` | BD99 | old solder marks |
| 9 | `KEY3` | BD98 | old solder marks |
| 10 | `KEY2` | | |
| 11 | `KEY1` | | |
| 12 | `STBY_LEDR` | | |
| 13 | `STBY_LEDG` | | |
| 14 | `REMOTE_IN` | BD88 | **tapped**: IR receiver output, active low, idles at 3.3 V |
| 15 | `VFD_RST` | BD95 | **tapped**: display reset |
| 16 | `VFD_CE` | BD94 | **tapped**: chip select, active low |
| 17 | `VFD_CLK` | BD93 | **tapped**: clock |
| 18 | `VFD_DATA` | BD92 | **tapped**: data, one way, from the STM32 to the display |
| 19 | `PWR_RLY` | BD87 | tapped, then abandoned |
| 20 | `MCU+5V` | BD86 | |
| 21 | `MCU+3V3` | BD91 | |
| 22 | `MCUGND` | BD85 | |
| 23 | `MCUGND` | BD84 | **tapped**: ground |

The BD pads are a gift. They are unpopulated footprints for EMI parts, on a 1.25 mm pitch, right behind the connector. On the board, the two pads of each footprint are joined by a thin copper bridge, so you can solder to either one. No trace cutting, no part removal, no need to pull the board out.

![The harness soldered behind CN97](images/soldered-wires.jpg)

If you do this, unplug the amp and measure the main supply capacitors first. There are two 6,800 µF, 63 V parts, and the schematic marks their bleeder resistors as not fitted.

## The circuit

![Schematic](images/schematic.png)

Everything on the bus is 3.3 V, so there is no level shifting. The 4.7 kΩ series resistors limit the current if either side is powered without the other. The ESP32's inputs are high impedance, so the display does not notice them.

The ESP32 only listens to the display. Its SPI output pin is not even assigned, so nothing can ever drive that bus by accident.

The transmitter is an open collector in parallel with the IR receiver's output. `REMOTE_IN` is already demodulated, so there is no carrier to generate: the transistor just pulls the line low for each mark. The real remote keeps working, and since the ESP32 also listens to the line through 10 kΩ, it can log every button.

The 100 kΩ pull-down on GPIO7 keeps the transistor off while the ESP32 boots. Mine is actually 82 kΩ, which changes nothing.

There is one weak point. If the ESP32 is connected but not powered, its input pin can drag `REMOTE_IN` down through the 10 kΩ resistor, and the real remote may stop working. I power the ESP32 first.

![ESP32-C3 on perfboard, plugged into the harness from the amp](images/final-board.jpg)

## The display protocol

The display is a Futaba 018BT021GINK, a "chip in glass" VFD: the controller sits inside the glass, so there is no driver IC to look up. The closest references I found were an [EEVblog thread](https://www.eevblog.com/forum/beginners/how-to-drive-futaba-18-bt-02gink-vfd) about a similar display, an open source driver for a smaller Futaba module, and an application note for a sibling part.

The glass has 18 grids. Grids 1 to 16 are 5×7 dot characters. Grid 17 holds the volume digits and a few labels, and grid 18 is the row of icons along the top. The service manual calls them 17G and 18G.

The bus is write-only SPI: mode 3, least significant bit first, one command per chip select. While the amp is on, it rewrites the entire display every 40 ms, whether or not anything changed. In standby the display's logic supply is switched off and the bus goes silent, which makes a free power sensor.

![Timing of one refresh: four commands in 3.6 ms, repeated every 40 ms](images/bus-refresh.png)

Each refresh is the same four commands:

| Command | Payload | Meaning |
|---|---|---|
| `0xE4` | 1 byte | brightness, always `FF` in my captures |
| `0x40` | 8 × 5 bytes | eight user-defined glyphs, one byte per column of dots |
| `0x20` | 18 bytes | character codes: 16 text positions, then grids 17 and 18 |
| `0x60` | 18 bytes | extra anodes, one byte per grid |

Here is one complete refresh, with the amp playing Dolby Digital from the `CBL/SAT` input at volume 47.5:

![The four commands of one refresh, byte by byte](images/frames.png)

The text is plain ASCII. The amp uses glyph 0, which it leaves blank, as a space in the middle of the line. Glyph 1 is a Roman "II" and glyphs 2 and 3 are the two halves of the Dolby double-D. I have not seen it print those yet.

Reading it reliably was another matter.

### Off by one bit

My first firmware used the original ESP32's SPI slave peripheral and logged raw frames over Wi-Fi. This is a real one, captured as the amp powered up:

```text title="Captured: 150 bits"
10 10 90 20 2B 90 A9 2A 29 A9 A7 2A 27 22 10 10 10 83 83
```

A text command should be 19 bytes, or 152 bits. This has 150, and there is no text in sight. But put back one missing bit at the start, and everything slides into place:

```text title="The same frame, one bit later"
20 | 20 20 41 56 20 53 55 52 52 4F 55 4E 44 20 20 20 | 06 ..
cmd        A  V     S  U  R  R  O  U  N  D             icons
```

Since the bus is LSB first, losing the first bit shifts every byte right by one, and the low bit of the next byte lands on top:

```c
captured[n] = (real[n] >> 1) | ((real[n + 1] & 1) << 7);
```

```text title="The start of that frame"
on the wire   20   20   20   41 "A"   56 "V"
captured      10   10   90   20       2B
```

So an "A" arrives as a space, and a space as `0x10` or `0x90`. That is why the dump looks like noise with a pattern.

Of the 615 text frames I could decode in that first capture, 554 had lost exactly one leading bit. A few had lost two or more, and 15 had gained one. On top of that, the peripheral never counted the last bit of a frame, and its final partial byte was garbage.

The leading bits go missing when a frame closely follows the previous one, and the gap between two commands here is well under a millisecond. I have no oscilloscope, so I never found the electrical or driver-level cause. Instead, the decoder works out the shift from the frame length:

```cpp
int lost = nominal_bits - UNCOUNTED_BITS - bits;
if (lost < EXTRA_LEADING_BIT ||
    lost > MAX_LOST_LEADING_BITS)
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

The volume readout and the icons are not text. The amp drives grids 17 and 18 with a neat trick: it redefines user glyphs 6 and 7 on every refresh, then "prints" characters `06` and `07` on those two grids.

So each segment is one bit of a 5×7 glyph, and the service manual lists what each of the 35 anodes lights up:

![Glyphs 6 and 7 as bit matrices, and what they light up on the glass](images/glyphs.png)

The glass is shared with bigger models. `S.BACK`, `AUDYSSEY`, `RDS`, `Z2` and the ring `S1` to `S8` are on it, but this amp never lights them.

Reading the volume means collecting the seven segments of each digit and matching the pattern:

```cpp
// Anodes of segments a to g, on grid 17.
const uint8_t TENS[7]   = {13, 11,  5,  1,  3,  9,  7};
const uint8_t UNITS[7]  = {14, 12,  6,  2,  4, 10,  8};
const uint8_t TENTHS[7] = {23, 22, 19, 17, 18, 21, 20};
```

The scale runs from 0 to 98 in steps of 0.5. While the volume is changing, the digits go dark and the text line shows `M.VOL.` and the value instead, so the decoder reads that too.

Two indicators hide in the last command. In the `0x60` payload, bit 0 of grid 17's byte is `DIG.` and bit 1 is `ANA.`.

### In ESPHome

All of this is an ESPHome external component, under 700 lines including headers. The SPI slave runs without DMA, because frames are at most 41 bytes and the driver then reports exact bit counts:

```cpp
spi_bus_config_t bus{};
bus.mosi_io_num = this->data_pin_;
// Receive only: nothing is ever driven on the bus.
bus.miso_io_num = -1;
bus.sclk_io_num = this->clk_pin_;
bus.max_transfer_sz = MAX_FRAME_BYTES;

spi_slave_interface_config_t slave{};
// Clock idles high, data sampled on the rising edge.
slave.mode = 3;
slave.spics_io_num = this->cs_pin_;
slave.queue_size = PENDING_TRANSACTIONS;
slave.flags = SPI_SLAVE_BIT_LSBFIRST;

spi_slave_initialize(SPI2_HOST, &bus, &slave,
    SPI_DMA_DISABLED);
```

Sixteen transactions stay queued, a FreeRTOS task collects them, and the main loop decodes. Home Assistant only hears about changes, not about 25 refreshes per second.

The decoder itself is plain C++ with a single ESPHome header, so it also builds on a PC. It was tested by replaying the captured log before it ever ran on the ESP32.

In the YAML, the component looks like any other:

```yaml
denon_vfd:
  data_pin: GPIO4
  clk_pin: GPIO0
  cs_pin: GPIO1
  active: { name: Power }      # true while the bus is alive
  display_text: { name: Display }
  display_raw: { name: Display raw }
  indicators: { name: Indicators }
  volume: { name: Volume }
  mute:
    name: Mute
    filters:
      - delayed_off: 2s        # the MUTE label blinks
```

`display_raw` exposes the whole display as 120 hex characters: the 18 codes, the 40 glyph bytes, then the anode bytes of grids 17 and 18. Split up for reading, the state from the figure above is:

```text title="sensor.denon_avr_1513_display_raw"
444f4c425920442020200043424c2020 0607          18 codes
0000000000 41ff41ff41 ffe3c1c1ff ffc1c1e3ff    glyphs 0 to 3
00081c0800 08040c0804 12160e100e 2000002000    glyphs 4 to 7
05 08                                          anodes
```

A custom Lovelace card redraws it dot by dot, user glyphs included.

![The display, redrawn in Home Assistant from the captured bus data](images/display-card.png)

## Talking back

The RC-1170 remote sends Kaseikyo, a 48-bit format. ESPHome speaks it under the name `panasonic`. This is "volume up":

![The 48 bits of a Kaseikyo frame and the start of its waveform on REMOTE_IN](images/kaseikyo.png)

I had actually logged "volume down" in a 2019 Arduino sketch, and that one line identified the protocol. Denon publishes a code list for this model, in which every key has a number. The frame carries that number, least significant bit first, and the last byte is the XOR of the three before it. So most commands were computed rather than captured:

```js
// Bytes 3 to 6 of the frame, from the key number.
// reverse(value, bits) flips the bit order.
const command = (key) => {
  // genre 2 "main zone", then the low 4 bits
  const low = 0x80 | reverse(key & 15, 4);
  // the high 6 bits, then remote ID 0
  const high = reverse(key >> 4, 6) << 2;
  const parity = 0x02 ^ low ^ high;
  return (0x02 << 24) | (low << 16) | (high << 8) | parity;
};
```

| Key | Number | Command | |
|---|---|---|---|
| Power on | 2 | `0x02840086` | computed |
| Power off | 3 | `0x028C008E` | computed |
| Setup | 35 | `0x028C40CE` | captured |
| Volume up | 368 | `0x0280E86A` | captured |
| Volume down | 369 | `0x0288E862` | captured |
| Mute | 370 | `0x0284E86E` | computed |
| Blu-ray | 721 | `0x0288B43E` | captured |
| CBL/SAT | 723 | `0x028CB43A` | captured |
| AUX | 729 | `0x0289B43F` | captured |

Every captured code matches the formula. The real remote has a single power button, but the list has separate codes for on and off, which are far better than a toggle for automation.

Sending them needs no carrier:

```yaml
remote_transmitter:
  pin: GPIO7
  carrier_duty_percent: 100%

switch:
  - platform: template
    name: Power
    restore_mode: DISABLED
    # The state is real: true while the VFD bus is active.
    lambda: return id(amp_on).state;
    turn_on_action:
      - remote_transmitter.transmit_panasonic:
          address: 0x2A4C
          command: 0x02840086
    turn_off_action:
      - remote_transmitter.transmit_panasonic:
          address: 0x2A4C
          command: 0x028C008E
```

`restore_mode: DISABLED` matters. By default, ESPHome restores the switch to "off" at boot, so every firmware update put the amp in standby.

ESPHome's timings are slightly off the Kaseikyo standard, with marks of 502 µs instead of 432 µs. The amp accepts them. The receiver on GPIO10 reads back each frame the ESP32 sends, since it is the same wire, which makes a free self-test.

## Closing the loop on volume

I wanted a slider: ask for 35, get 35. The amp offers nothing like that, only up and down, so I measured how it responds to timing. The real remote repeats a held key every 133 ms. My ESP32 can pick any spacing:

![Volume over time for two bursts of "volume up": 200 ms apart gives single steps, 110 ms apart triggers the fast ramp](images/volume-ramp.png)

Those two traces are from the test log, with timestamps as they arrived over Wi-Fi. The rules behind them:

- Frames 200 ms apart or more: one step of 0.5 each, every time.
- Frames 190 ms apart or less: the amp sees a held key.
- Held at one frame per 100 ms: 0.5 on the first frame, nothing until the sixth, then one jump per frame from the seventh.
- The first jump lands on a whole number. Each jump is 4 units below 42, and 2 units from 42 up.

This is repeatable enough to plan ahead. The ESP32 simulates the ramp and picks the number of frames that lands closest to the target:

```cpp
// What the first six frames do.
float volume = start + direction * 0.5f;
float best = 1000.0f;
for (int frames = 7; frames <= 60; frames++) {
  // The first jump lands on a whole number.
  if (volume != floorf(volume))
    volume += direction * 0.5f;
  volume += direction * (volume >= 42.0f ? 2.0f : 4.0f);
  float error = fabsf(target - volume);
  if (error >= best)
    break;
  best = error;
  id(hold_frames) = frames;
}
```

It sends that many frames, waits 250 ms for the last jump to show up on the display, and finishes with single steps 220 ms apart until the display reads the target. In 19 test moves out of 19 it reached the exact value, in 0.9 to 3.5 seconds. Going from 18 to 60 takes 2.7 seconds.

If a new target arrives halfway through, it first pauses for 350 ms so the amp registers a released key. Without that, the ramp keeps going and overshoots.

The slider sits next to a second card, a working copy of the RC-1170 remote. My dashboard is in French, and the amp was in standby ("veille") when I took this:

![The on-screen remote, volume slider and shortcuts in Home Assistant](images/home-assistant-remote.png)

The same loop works for menus. When I added a subwoofer, a short script walked through the amp's setup menu, changed the speaker sizes, distances and crossovers, and read each value back from the display before moving on.

This is part of that session, replayed from the raw display data that Home Assistant recorded. Only the waiting time is shortened. In the menus, the digits on the right show the menu number instead of the volume:

![The script walking through the setup menu, turning the subwoofer on, then setting a distance and a crossover](images/setup-menu.gif)

## Volume keys on the TV remote

With the amp in another room, the TV's own remote is the one I actually have in hand. Its volume keys only controlled the TV's volume, which goes nowhere in this setup.

I watch most things in [Moonfin](https://github.com/Moonfin-Client/Smart-TV), an open source Jellyfin client that runs on Samsung's Tizen. We built a modified version of it for this TV, installed next to the original. It changes three things:

- **It takes over the volume keys.** Tizen lets an app claim them with `tizen.tvinputdevice.registerKey`. Volume +, Volume − and Mute then arrive as ordinary key events, and the TV leaves its own volume alone.
- **It forwards each press to Home Assistant** through a local webhook, at most one every 250 ms.
- **It shows the amp's volume on screen, live**, in a bar that follows every step and fades out two seconds after the last one.

What this brings is one remote for the movie and the sound, and real-time feedback: the amp's actual volume on the TV, step by step, while the amp itself is out of sight. The full path of a key press looks like this:

```text
remote -> Moonfin -> HA webhook -> ESP32-C3 -> REMOTE_IN
screen <- Moonfin <- Jellyfin <- HA <- ESP32-C3 <- VFD bus
```

The return path is the fun part. Jellyfin already lets a server send a message to one client, through `POST /Sessions/{id}/Message`. Whenever the volume entity changes, Home Assistant sends the amp's real volume that way, with a special header. The modified app recognizes the header and draws the volume bar instead of the usual notification. The bar shows what the amp's display says, as it changes, whoever changed it: the TV remote, Home Assistant or the knob on the amp.

It only works while Moonfin is open, since other apps still get the TV's normal volume keys.

Home Assistant also turns the amp on with the TV, selects the right input, and puts it in standby 30 seconds after the TV goes off. The Arduino repeater and its wire are gone, and I no longer need the Denon remote at all.

## The box

I chose to keep the ESP32 outside the amp so its Wi-Fi would work well, away from the metal case. It has its own USB power, so the amp's standby supply has nothing extra to feed.

The harness leaves through a printed grommet in the ventilation grille and ends in a 6-pin plug. The board sits in a 3D-printed box with openings for that plug and for the USB cable, so both can be disconnected with the lid closed. Claude modelled the box in parametric CAD from my caliper readings and photos.

![The board in its printed box](images/box-open.jpg)

![The closed box, with the opening for the 6-pin plug](images/box-plug.jpg)

![The box in place, on top of the running receiver](images/box-on-receiver.jpg)

The ESP32-C3 runs warm in there. Its internal sensor reads a little over 60 °C.

## Things that went wrong

**Deaf access point.** The first ESP32 heard the access point at -52 dBm, but the access point heard it at -95 dBm, with 94% of its transmissions failing. I never found out why. My first plan was to hide the ESP32 inside the amp and power it from there. After that, I chose to leave it outside, because I wanted solid Wi-Fi and a metal case would only make things worse. The ESP32-C3 that replaced the first board is received at -54 dBm in its final spot, but it only associates with `output_power` lowered to 8.5 dB.

**The wire that did nothing.** I also tapped `PWR_RLY` to detect standby. It sat at about 3.2 V whether the amp was on or off. The silent display bus does the job better, so I cut it. That is why there were seven wires, and now six.

**Frozen menus.** The display copy got stuck inside setup menus. My sanity check rejected any non-ASCII code as a corrupted frame, but the menus draw arrows around values with character codes `0x0A` and `0x0B`. The check now applies only to the original ESP32, whose captures actually lose bits.

**The phantom volume.** In the setup menus, the amp shows the menu number on the volume digits, so page 1-1, item 4 was read as a volume of 11.4. The slider jumped around on its own, and a closed loop should never start from a wrong value. Luckily the amp ignores its volume keys while a menu is open, so nothing ever got loud. The volume always ends in 0 or 5, which rules out most menu numbers. Item 5 of a page still looks valid, so the decoder also checks for the menu arrows and remembers which page it was on. Replayed over five days of recorded display states, the old decoder reported 216 false volumes and the new one none. I found this bug while making the screenshots for this article.

## What the AI did, and didn't

I'm not going to pretend I did this alone. Several Claude models worked on it, in a terminal, with access to the service manual, my photos and the ESP32.

- **Sonnet** compared the two service manuals and found that both signals ran through CN97.
- **Opus** wrote the sniffer, worked out the bit shift and the glyph trick from the captures, and wrote the first version of the ESPHome component. It later built the on-screen remote and patched Moonfin.
- **Fable** computed the power codes, characterized the volume ramp, and ported everything to the ESP32-C3.

It also got things wrong. It told me the BD pads held 0 Ω resistors, until my photos showed they were empty. It blamed Wi-Fi power saving for the lag, announced a fix, and had to retract it when the lag came back.

I did the soldering, the measurements and the photos, and decided what to build. What helped most was having hardware that could settle an argument: every claim could be checked against the display.

## Build it yourself

You need:

- a Denon AVR-1513
- an ESP32-C3 SuperMini
- a 2N2222, or any small NPN transistor
- four 4.7 kΩ resistors, two 10 kΩ and one 100 kΩ
- thin wire, and a steady hand for a 1.25 mm pitch

The [repository](https://github.com/njanik/denon-avr1513-esphome) contains the ESPHome component, a complete configuration, both Home Assistant cards and the script that draws the figures of this article.

Other Denon receivers of the same era may use a similar display, but I have only tested this one. If you want to try, get the service manual, look for the display connector, and log the bus before connecting anything that can drive a line.

![The harness leaving the main board](images/wires-inside.jpg)
