// Denon AVR-1513 front display for Home Assistant.
// Redraws the vacuum fluorescent display from the raw content published by the ESPHome `denon_vfd`
// component (text sensor "Display raw"): 18 character codes, 8 user glyphs of 5 bytes, anodes of grids 17G/18G.
// Segment layout and numbering: Denon service manual p.111-112.
// Text font: "classic" 5x7 font of the Adafruit GFX library (BSD licence), not the exact Futaba ROM font.

const GRIDS = 18;
const TEXT_LENGTH = 16;
const GLYPHS = 8;
const GLYPH_BYTES = 5;
const ROWS = 7;
const RAW_BYTES = GRIDS + GLYPHS * GLYPH_BYTES + 2;

// ASCII 0x20-0x7E, 5 column bytes per character, bit 0 = top row.
const FONT_HEX = "000000000000005f00000007000700147f147f14242a7f2a12231308646236495620500008070300001c2241000041221c002a1c7f1c2a08083e080800807030000808080808000060600020100804023e5149453e00427f400072494949462141494d331814127f1027454545393c4a49493141211109073649494936464949291e0000140000004034000000081422411414141414004122140802015909063e415d594e7c1211127c7f494949363e414141227f4141413e7f494949417f090909013e414151737f0808087f00417f41002040413f017f081422417f404040407f021c027f7f0408107f3e4141413e7f090909063e4151215e7f09192946264949493203017f01033f4040403f1f2040201f3f4038403f631408146303047804036159494d43007f4141410204081020004141417f04020102044040404040000307080020545478407f284444383844444428384444287f385454541800087e090218a4a49c787f0804047800447d40002040403d007f1028440000417f40007c047804787c080404783844444438fc1824241818242418fc7c08040408485454542404043f44243c4040207c1c2040201c3c4030403c44281028444c9090907c4464544c440008364100000077000000413608000201020402";

const hexBytes = (hex) => Uint8Array.from(hex.match(/../g) ?? [], (byte) => parseInt(byte, 16));
const FONT = hexBytes(FONT_HEX);

const WIDTH = 1000;
const HEIGHT = 206;
const BACKGROUND = "#04090b";

// Text area: 16 characters of 5x7 dots.
const TEXT_X = 24;
const TEXT_Y = 92;
const CHAR_PITCH = 51;
const DOT_PITCH_X = 8;
const DOT_PITCH_Y = 13;
const DOT_WIDTH = 6.2;
const DOT_HEIGHT = 10.5;

// Grid 18G, top row. `anode` is the Dn number of the service manual.
const TOP_ICONS = [
  { anode: 23, label: "AUTO", boxed: true },
  { anode: 24, label: "HDMI", boxed: true },
  { anode: 25, label: "DIGITAL", boxed: true },
  { anode: 26, label: "ANALOG", boxed: true },
  { anode: 27, label: "S.BACK", boxed: true },
  { anode: 28, dolby: true },
  { anode: 29, label: "dts", italic: true },
  { anode: 30, label: "AUDYSSEY" },
  { anode: 31, label: "TUNED" },
  { anode: 32, label: "STEREO" },
  { anode: 33, label: "RDS" },
  { anode: 34, label: "SLEEP" },
];
const TOP_ICONS_X = 24;
const TOP_ICONS_Y = 26;
const TOP_ICONS_HEIGHT = 26;
const ICON_GAP = 9;
const CHAR_WIDTH = 10.4;

// Grid 17G, right block: anodes of segments a-g of each volume digit.
const DIGITS = [
  { x: 884, y: 22, width: 30, height: 64, anodes: [13, 11, 5, 1, 3, 9, 7] },
  { x: 924, y: 22, width: 30, height: 64, anodes: [14, 12, 6, 2, 4, 10, 8] },
  { x: 968, y: 22, width: 19, height: 40, anodes: [23, 22, 19, 17, 18, 21, 20] },
];
const ANODE_MINUS = 0;
const ANODE_POINT = 15;
const ANODE_DB = 16;
const ANODE_RING_FIRST = 24;
const ANODE_MUTE = 32;
const ANODE_PCM = 33;
const ANODE_ZONE2 = 34;
const EXTRA_DIGITAL_SIGNAL = 0x01;
const EXTRA_ANALOG_SIGNAL = 0x02;

const fixed = (value) => Number(value.toFixed(2));

function rectPath(x, y, width, height) {
  return `M${fixed(x)} ${fixed(y)}h${width}v${height}h${-width}z`;
}

/** Column bytes of one text position: user glyph, font character or blank. */
// Symbols of the display's ROM seen in the amplifier's menus, around a value that left/right changes.
const ROM_SYMBOLS = { 0x0a: Uint8Array.of(0x08, 0x1c, 0x3e, 0x7f, 0x00), 0x0b: Uint8Array.of(0x00, 0x7f, 0x3e, 0x1c, 0x08) };

function glyphColumns(code, glyphs) {
  if (code < GLYPHS) return glyphs.subarray(code * GLYPH_BYTES, (code + 1) * GLYPH_BYTES);
  if (code in ROM_SYMBOLS) return ROM_SYMBOLS[code];
  if (code < 0x20 || code > 0x7e) return new Uint8Array(GLYPH_BYTES);
  const columns = FONT.subarray((code - 0x20) * GLYPH_BYTES, (code - 0x1f) * GLYPH_BYTES);
  // The font draws descenders on an 8th row the display does not have: move those characters up.
  return columns.some((column) => column & 0x80) ? columns.map((column) => column >> 1) : columns;
}

function dotsPath(isLit) {
  let path = "";
  for (let position = 0; position < TEXT_LENGTH; position++) {
    for (let column = 0; column < GLYPH_BYTES; column++) {
      for (let row = 0; row < ROWS; row++) {
        if (!isLit(position, column, row)) continue;
        path += rectPath(
          TEXT_X + position * CHAR_PITCH + column * DOT_PITCH_X,
          TEXT_Y + row * DOT_PITCH_Y,
          DOT_WIDTH,
          DOT_HEIGHT,
        );
      }
    }
  }
  return path;
}

const ALL_DOTS_PATH = dotsPath(() => true);

/** Anodes D0-D34 lit on a grid that shows a user glyph: byte k, bit j drives D(5j + k). */
function gridAnodes(code, glyphs) {
  const lit = new Set();
  if (code >= GLYPHS) return lit;
  for (let k = 0; k < GLYPH_BYTES; k++) {
    for (let j = 0; j < ROWS; j++) {
      if ((glyphs[code * GLYPH_BYTES + k] >> j) & 1) lit.add(5 * j + k);
    }
  }
  return lit;
}

const state = (on) => (on ? "on" : "off");

function label(x, y, width, text, on, { size = 17, italic = false } = {}) {
  const style = italic ? ' font-style="italic"' : "";
  return `<text class="${state(on)}" x="${x}" y="${y}" font-size="${size}"${style} textLength="${width}" lengthAdjust="spacingAndGlyphs">${text}</text>`;
}

/** Inverse-video label: lit box, text in the background colour. */
function boxedLabel(x, y, width, height, text, on) {
  const padding = 5;
  return (
    `<g class="${state(on)}"><rect x="${x}" y="${y}" width="${width}" height="${height}" rx="3"/>` +
    `<text x="${x + padding}" y="${y + height - 6.5}" fill="${BACKGROUND}" font-size="${height - 8}" ` +
    `textLength="${width - 2 * padding}" lengthAdjust="spacingAndGlyphs">${text}</text></g>`
  );
}

function dolbyIcon(x, y, width, height, on) {
  const inset = 4;
  const top = y + inset;
  const bottom = y + height - inset;
  const radius = (bottom - top) / 2;
  const middle = x + width / 2;
  const left = `M${x + inset} ${top}H${middle - 2 - radius}a${radius} ${radius} 0 0 1 0 ${2 * radius}H${x + inset}z`;
  const right = `M${x + width - inset} ${top}H${middle + 2 + radius}a${radius} ${radius} 0 0 0 0 ${2 * radius}H${x + width - inset}z`;
  return (
    `<g class="${state(on)}"><rect x="${x}" y="${y}" width="${width}" height="${height}" rx="3" fill="none" stroke-width="2"/>` +
    `<path d="${left}${right}"/></g>`
  );
}

function topIcons(lit) {
  let x = TOP_ICONS_X;
  let svg = "";
  for (const icon of TOP_ICONS) {
    const on = lit.has(icon.anode);
    let width;
    if (icon.dolby) {
      width = 38;
      svg += dolbyIcon(x, TOP_ICONS_Y, width, TOP_ICONS_HEIGHT, on);
    } else if (icon.boxed) {
      width = icon.label.length * CHAR_WIDTH + 10;
      svg += boxedLabel(x, TOP_ICONS_Y, width, TOP_ICONS_HEIGHT, icon.label, on);
    } else {
      width = icon.label.length * CHAR_WIDTH;
      svg += label(x, TOP_ICONS_Y + TOP_ICONS_HEIGHT - 6, width, icon.label, on, { italic: icon.italic });
    }
    x += width + ICON_GAP;
  }
  return svg;
}

/** Seven-segment digit; segments in the order a, b, c, d, e, f, g. */
function digit({ x, y, width, height, anodes }, lit) {
  const t = Math.max(4, width * 0.17);
  const gap = 1.2;
  const middle = y + height / 2;
  const right = x + width;
  const bottom = y + height;
  const segments = [
    [[x + gap, y], [right - gap, y], [right - t - gap, y + t], [x + t + gap, y + t]],
    [[right, y + gap], [right, middle - gap], [right - t, middle - t / 2 - gap], [right - t, y + t + gap]],
    [[right, middle + gap], [right, bottom - gap], [right - t, bottom - t - gap], [right - t, middle + t / 2 + gap]],
    [[x + gap, bottom], [right - gap, bottom], [right - t - gap, bottom - t], [x + t + gap, bottom - t]],
    [[x, middle + gap], [x, bottom - gap], [x + t, bottom - t - gap], [x + t, middle + t / 2 + gap]],
    [[x, y + gap], [x, middle - gap], [x + t, middle - t / 2 - gap], [x + t, y + t + gap]],
    [
      [x + gap + 1, middle], [x + t + gap, middle - t / 2], [right - t - gap, middle - t / 2],
      [right - gap - 1, middle], [right - t - gap, middle + t / 2], [x + t + gap, middle + t / 2],
    ],
  ];
  return segments
    .map((points, index) => {
      const coordinates = points.map(([px, py]) => `${fixed(px)},${fixed(py)}`).join(" ");
      return `<polygon class="${state(lit.has(anodes[index]))}" points="${coordinates}"/>`;
    })
    .join("");
}

/** Oval ring of 8 segments left of the volume (S1-S8, anodes D24-D31), clockwise from the lower left. */
function ring(lit) {
  const cx = 838;
  const cy = 40;
  const rx = 17;
  const ry = 10;
  const sweep = 45;
  const gap = 9;
  // S1 lower left, S8 upper left, S7 and S6 on top, S5 upper right, S4 lower right, S3 and S2 at the bottom.
  const startAngles = [135, 90, 45, 0, 315, 270, 225, 180];
  const point = (degrees) => {
    const radians = (degrees * Math.PI) / 180;
    return `${fixed(cx + rx * Math.cos(radians))} ${fixed(cy + ry * Math.sin(radians))}`;
  };
  return startAngles
    .map((start, index) => {
      const on = lit.has(ANODE_RING_FIRST + index);
      return `<path class="${state(on)}" fill="none" stroke-width="4" d="M${point(start + gap / 2)}A${rx} ${ry} 0 0 1 ${point(start + sweep - gap / 2)}"/>`;
    })
    .join("");
}

function volumeBlock(lit, extraAnodes) {
  const digits = DIGITS.map((definition) => digit(definition, lit)).join("");
  return (
    ring(lit) +
    `<rect class="${state(lit.has(ANODE_MINUS))}" x="862" y="51" width="15" height="6"/>` +
    `<g transform="translate(7 0) skewX(-7)">${digits}</g>` +
    `<circle class="${state(lit.has(ANODE_POINT))}" cx="962" cy="84" r="3.2"/>` +
    label(968, 86, 22, "dB", lit.has(ANODE_DB), { size: 15 }) +
    label(862, 118, 56, "MUTE", lit.has(ANODE_MUTE), { size: 19 }) +
    boxedLabel(862, 128, 52, 25, "PCM", lit.has(ANODE_PCM)) +
    boxedLabel(922, 128, 40, 25, "Z2", lit.has(ANODE_ZONE2)) +
    boxedLabel(862, 159, 52, 25, "DIG.", Boolean(extraAnodes & EXTRA_DIGITAL_SIGNAL)) +
    boxedLabel(922, 159, 54, 25, "ANA.", Boolean(extraAnodes & EXTRA_ANALOG_SIGNAL))
  );
}

function displaySvg(raw) {
  const codes = raw.subarray(0, GRIDS);
  const glyphs = raw.subarray(GRIDS, GRIDS + GLYPHS * GLYPH_BYTES);
  const extraAnodes17 = raw[GRIDS + GLYPHS * GLYPH_BYTES];
  const columns = Array.from(codes.subarray(0, TEXT_LENGTH), (code) => glyphColumns(code, glyphs));
  const litDots = dotsPath((position, column, row) => (columns[position][column] >> row) & 1);
  return (
    `<svg viewBox="0 0 ${WIDTH} ${HEIGHT}" role="img" aria-label="Denon AVR-1513 display">` +
    `<rect width="${WIDTH}" height="${HEIGHT}" rx="10" fill="${BACKGROUND}"/>` +
    `<path class="off" d="${ALL_DOTS_PATH}"/><path class="on" d="${litDots}"/>` +
    topIcons(gridAnodes(codes[TEXT_LENGTH + 1], glyphs)) +
    volumeBlock(gridAnodes(codes[TEXT_LENGTH], glyphs), extraAnodes17) +
    "</svg>"
  );
}

const STYLE = `
  ha-card { display: block; overflow: hidden; background: ${BACKGROUND}; }
  svg { display: block; width: 100%; height: auto; fill: #c9fbff; stroke: #c9fbff; stroke-width: 0;
        font-family: "Helvetica Neue", Arial, sans-serif; font-weight: 700; }
  .on { filter: drop-shadow(0 0 2.5px rgba(110, 235, 255, 0.85)); }
  .off { opacity: 0.07; }
  .note { padding: 8px 16px; color: var(--secondary-text-color, #9aa); font-size: 14px; }
`;

class DenonDisplayCard extends HTMLElement {
  static getStubConfig() {
    return { entity: "sensor.denon_avr_1513_display_raw" };
  }

  setConfig(config) {
    if (!config.entity) throw new Error("denon-display-card: \"entity\" is required (the \"Display raw\" sensor).");
    this._config = config;
    this._shown = undefined;
  }

  set hass(hass) {
    const entity = hass.states[this._config.entity];
    const value = entity ? entity.state : null;
    if (value === this._shown) return;
    this._shown = value;
    this._render(value);
  }

  getCardSize() {
    return 2;
  }

  getGridOptions() {
    return { columns: "full", rows: "auto" };
  }

  _render(value) {
    if (!this.shadowRoot) this.attachShadow({ mode: "open" });
    // Anything that is not a full raw state (entity missing, unavailable, amplifier in standby) draws a dark display.
    const valid = typeof value === "string" && /^[0-9a-f]+$/i.test(value) && value.length === RAW_BYTES * 2;
    const raw = valid ? hexBytes(value) : new Uint8Array(RAW_BYTES);
    const note = value === null ? `<div class="note">Entity not found: ${this._config.entity}</div>` : "";
    this.shadowRoot.innerHTML = `<style>${STYLE}</style><ha-card>${displaySvg(raw)}${note}</ha-card>`;
  }
}

customElements.define("denon-display-card", DenonDisplayCard);
window.customCards = window.customCards || [];
window.customCards.push({
  type: "denon-display-card",
  name: "Denon AVR-1513 display",
  description: "Redraws the amplifier's front display from the \"Display raw\" sensor.",
});
