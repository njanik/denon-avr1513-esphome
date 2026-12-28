// Denon RC-1170 remote control for Home Assistant, drawn from photos of the real one.
// Every key calls the ESPHome action `press_key` of the amplifier controller with a KASEIKYO command.
// Key numbers are the RCKSK0410nnn entries of Denon's "AVR-1513 Remote Code List".

const REPEAT_MS = 250; // slower than 200 ms: the amplifier then takes one step per frame, without its fast ramp
const REPEAT_DELAY_MS = 450;
const REPEAT_LIMIT_MS = 15000;

const reverse = (value, bits) => {
  let out = 0;
  for (let i = 0; i < bits; i++) out |= ((value >> i) & 1) << (bits - 1 - i);
  return out;
};

// Bytes 3 to 6 of the 48-bit frame: genre 1, genre 2 + low data bits, high data bits + remote ID 1, parity.
const command = (key) => {
  const low = 0x80 | reverse(key & 15, 4);
  const high = reverse(key >> 4, 6) << 2;
  return (0x02 << 24) | (low << 16) | (high << 8) | (0x02 ^ low ^ high);
};

const LIGHT = "light", DARK = "dark", RED = "red";
const circle = (key, name, x, y, r, tone, text = "", extra = {}) => ({ key, name, x, y, r, tone, text, ...extra });
const rect = (key, name, x, y, w, h, tone, text = "", extra = {}) => ({ key, name, x, y, w, h, tone, text, ...extra });
const C = [63, 153, 242, 330];

const KEYS = [
  rect("power", "Power", 332, 106, 64, 36, RED, "⏻"),
  rect(292, "Quick select 1", 62, 185, 64, 34, LIGHT, "1"),
  rect(293, "Quick select 2", 152, 185, 64, 34, LIGHT, "2"),
  rect(294, "Quick select 3", 242, 185, 64, 34, LIGHT, "3"),
  rect(295, "Quick select 4", 332, 185, 64, 34, LIGHT, "4"),
  circle(723, "CBL/SAT", C[0], 280, 27, LIGHT),
  circle(720, "DVD", C[1], 280, 27, LIGHT),
  circle(160, "Memory", C[2], 280, 27, DARK),
  circle(152, "Band", C[3], 280, 22, DARK),
  circle(721, "Blu-ray", C[0], 371, 27, LIGHT),
  circle(725, "Game", C[1], 371, 27, LIGHT),
  circle(148, "Shift", C[2], 371, 27, DARK),
  circle(156, "Mode", C[3], 371, 22, DARK),
  circle(729, "AUX", C[0], 462, 27, LIGHT),
  circle(null, "No function on the AVR-1513", C[1], 462, 27, LIGHT),
  circle(146, "Channel +", C[2], 462, 27, DARK, "+"),
  circle(144, "Tune +", C[3], 462, 22, DARK, "+", { repeat: true }),
  circle(722, "TV audio", C[0], 550, 27, LIGHT),
  circle(705, "Tuner", C[1], 550, 27, LIGHT),
  circle(147, "Channel −", C[2], 550, 27, DARK, "−"),
  circle(145, "Tune −", C[3], 550, 22, DARK, "−", { repeat: true }),
  rect(378, "Channel level", 66, 675, 60, 26, DARK),
  rect(836, "Sleep", 156, 675, 60, 26, DARK),
  rect(656, "Dimmer", 244, 675, 60, 26, DARK),
  rect(null, "Search: no function on the AVR-1513", 332, 675, 60, 26, DARK),
  circle(624, "Info", 58, 785, 20, LIGHT),
  circle(448, "Audio", 257, 785, 20, LIGHT),
  circle(34, "Back", 58, 982, 20, LIGHT),
  circle(35, "Setup", 257, 982, 20, LIGHT),
  { key: 27, name: "Up", arc: 0, tone: LIGHT, repeat: true },
  { key: 30, name: "Right", arc: 90, tone: LIGHT, repeat: true },
  { key: 28, name: "Down", arc: 180, tone: LIGHT, repeat: true },
  { key: 29, name: "Left", arc: 270, tone: LIGHT, repeat: true },
  circle(31, "Enter", 157, 883, 33, LIGHT, "ENTER", { size: 16 }),
  rect(368, "Volume +", 338, 815, 50, 106, LIGHT, "▲", { repeat: true }),
  rect(369, "Volume −", 338, 944, 50, 108, LIGHT, "▼", { repeat: true }),
  rect(546, "Night", 74, 1087, 58, 50, DARK),
  rect(548, "Restorer", 160, 1087, 58, 50, DARK),
  rect(406, "Tone", 247, 1087, 58, 50, DARK),
  rect(370, "Mute", 332, 1087, 60, 50, LIGHT, "", { mute: true }),
  rect(332, "Surround ◄", 81, 1182, 66, 44, DARK, "◄"),
  rect(336, "Surround ►", 151, 1182, 66, 44, DARK, "►"),
  rect(622, "Audio delay −", 252, 1182, 66, 44, DARK, "−", { repeat: true }),
  rect(621, "Audio delay +", 322, 1182, 66, 44, DARK, "+", { repeat: true }),
];

const LABELS = [
  ["POWER", 332, 79], ["QUICK SELECT", 197, 155],
  ["CBL/SAT", C[0], 243], ["DVD", C[1], 243], ["MEMORY", C[2], 243], ["BAND", C[3], 243],
  ["Blu-ray", C[0], 335], ["GAME", C[1], 335], ["SHIFT", C[2], 335], ["MODE", C[3], 335],
  ["AUX", C[0], 426], ["TV AUDIO", C[0], 514], ["TUNER", C[1], 514], ["CHANNEL", C[2], 514], ["TUNE", C[3], 514],
  ["CH LEVEL", 66, 650], ["SLEEP", 156, 650], ["DIMMER", 244, 650], ["SEARCH", 332, 650],
  ["INFO", 58, 753], ["AUDIO", 257, 753], ["BACK", 62, 1027], ["SETUP", 259, 1027], ["VOLUME", 338, 886],
  ["NIGHT", 74, 1132], ["RESTORER", 160, 1132], ["TONE", 247, 1132], ["MUTE", 332, 1132],
  ["SURROUND", 116, 1222], ["AUDIO DELAY", 287, 1222],
];

const STYLE = `
  ha-card { padding: 16px 8px; }
  svg { display: block; width: 100%; max-width: var(--remote-width, 240px); margin: 0 auto; user-select: none; -webkit-user-select: none;
        font-family: "Roboto Condensed", "Arial Narrow", Arial, sans-serif; }
  text { pointer-events: none; }
  .label { fill: #dcdcd8; font-size: 17px; font-weight: 600; text-anchor: middle; }
  .key { cursor: pointer; touch-action: none; outline: none; }
  .key .face { stroke: #0b0b0c; stroke-width: 2; }
  .light .face { fill: #dfe5ea; } .light text { fill: #2b2d30; }
  .dark .face { fill: #37393d; } .dark text { fill: #f0f0ee; }
  .red .face { fill: #e03020; } .red text { fill: #4d0c06; }
  .key text { font-size: 21px; font-weight: 600; text-anchor: middle; dominant-baseline: central; }
  .key:hover .face { filter: brightness(1.12); }
  .key:focus-visible .face { stroke: #6cb8ff; stroke-width: 4; }
  .key.down .face { filter: brightness(0.7); stroke: #6cb8ff; stroke-width: 4; }
  .key.inert { cursor: default; opacity: 0.45; }
  .offline .key { opacity: 0.4; pointer-events: none; }
  .screen { position: sticky; top: calc(var(--header-height, 56px) + 6px); z-index: 2; margin: 0 auto 12px; max-width: 300px; box-sizing: border-box;
            padding: 7px 10px; border-radius: 8px; background: #04090b; color: #9ff3ff; text-align: center; white-space: pre;
            font: 600 17px/1.2 "Roboto Mono", "DejaVu Sans Mono", monospace; text-shadow: 0 0 6px rgba(110, 235, 255, 0.7);
            box-shadow: 0 2px 8px rgba(0, 0, 0, 0.45); min-height: 20px; }
  .screen.off { color: #4a6166; text-shadow: none; }
  .note { text-align: center; font-size: 14px; color: var(--secondary-text-color); padding-bottom: 12px; }
  .note:empty { display: none; }
`;

const ARC = "M97 807 A97 97 0 0 1 217 807 L187 845 A48 48 0 0 0 127 845 Z";

const shape = (k) => {
  if (k.arc !== undefined) {
    const [tx, ty] = { 0: [157, 811], 90: [229, 883], 180: [157, 955], 270: [85, 883] }[k.arc];
    return `<path class="face" d="${ARC}" transform="rotate(${k.arc} 157 883)"/><text x="${tx}" y="${ty}">${{ 0: "▲", 90: "►", 180: "▼", 270: "◄" }[k.arc]}</text>`;
  }
  const face = k.r
    ? `<circle class="face" cx="${k.x}" cy="${k.y}" r="${k.r}"/>`
    : `<rect class="face" x="${k.x - k.w / 2}" y="${k.y - k.h / 2}" width="${k.w}" height="${k.h}" rx="${k.h > 90 ? 14 : 7}"/>`;
  const icon = k.mute
    ? `<path d="M${k.x - 20} ${k.y - 6}h8l9 -8v28l-9 -8h-8z M${k.x + 5} ${k.y - 8}l15 16 M${k.x + 20} ${k.y - 8}l-15 16" fill="none" stroke="#2b2d30" stroke-width="2.5" pointer-events="none"/>`
    : "";
  const text = k.text ? `<text x="${k.x}" y="${k.y}"${k.size ? ` style="font-size:${k.size}px"` : ""}>${k.text}</text>` : "";
  return face + icon + text;
};

class DenonRemoteCard extends HTMLElement {
  setConfig(config) {
    if (!config.action || !config.power) throw new Error("denon-remote-card: \"action\" (esphome.…_press_key) and \"power\" (switch) are required.");
    this._config = config;
    this._status = undefined;
  }

  set hass(hass) {
    this._hass = hass;
    if (!this.shadowRoot) this._render();
    this._update();
  }

  getCardSize() { return 14; }

  getGridOptions() { return { columns: 12, rows: "auto" }; }

  disconnectedCallback() { this._release(); }

  _problem() {
    const power = this._hass.states[this._config.power];
    if (!power || power.state === "unavailable") return "Amplifier controller offline";
    const [domain, service] = this._config.action.split(".");
    if (!this._hass.services[domain]?.[service]) return "Controller firmware needs an update";
    return "";
  }

  _update() {
    this._updateScreen();
    const problem = this._problem();
    if (problem === this._status) return;
    this._status = problem;
    this.shadowRoot.querySelector("svg").classList.toggle("offline", problem !== "");
    this.shadowRoot.querySelector(".note").textContent = problem;
    if (problem) this._release();
  }

  // Text of the amplifier's display and its volume, kept in view while the keys scroll.
  _updateScreen() {
    const screen = this.shadowRoot.querySelector(".screen");
    const entity = this._config.display && this._hass.states[this._config.display];
    screen.hidden = !entity;
    if (!entity) return;
    const on = this._hass.states[this._config.power]?.state === "on";
    const volume = this._config.volume && this._hass.states[this._config.volume]?.state;
    const text = on ? `${entity.state || " "}${volume && !isNaN(volume) ? `   ${volume}` : ""}` : "standby";
    if (text === this._screen) return;
    this._screen = text;
    screen.textContent = text;
    screen.classList.toggle("off", !on);
  }

  _render() {
    this.attachShadow({ mode: "open" });
    const labels = LABELS.map(([t, x, y]) => `<text class="label" x="${x}" y="${y}">${t}</text>`).join("");
    const keys = KEYS.map((k, i) => `<g class="key ${k.tone}${k.key === null ? " inert" : ""}" data-i="${i}" role="button" tabindex="${k.key === null ? -1 : 0}" aria-label="${k.name}"><title>${k.name}</title>${shape(k)}</g>`).join("");
    this.shadowRoot.innerHTML = `<style>${STYLE}</style><ha-card><div class="note"></div><div class="screen" hidden></div><svg viewBox="0 0 400 1440">
      <defs><linearGradient id="body" x1="0" x2="1"><stop offset="0" stop-color="#101113"/><stop offset=".08" stop-color="#232427"/><stop offset=".92" stop-color="#1d1e21"/><stop offset="1" stop-color="#0c0d0e"/></linearGradient></defs>
      <rect x="2" y="2" width="396" height="1436" rx="22" fill="url(#body)" stroke="#000" stroke-width="2"/>
      <rect x="27" y="92" width="272" height="28" rx="3" fill="#0a0a0b"/>
      <path d="M130 150H22V190M264 150H372V190" fill="none" stroke="#c9c9c4" stroke-width="2"/>
      <circle cx="157" cy="883" r="140" fill="none" stroke="#6b6358" stroke-width="2"/>
      <path d="M4 1246H396" stroke="#000" stroke-width="3"/>
      ${labels}${keys}
      <text x="200" y="1345" text-anchor="middle" fill="#dcdcd8" font-size="42" letter-spacing="2" font-family="Futura, 'Century Gothic', Arial, sans-serif">DENON</text>
      <text class="label" x="200" y="1395">RC-1170</text>
    </svg></ha-card>`;
    const svg = this.shadowRoot.querySelector("svg");
    if (this._config.width) svg.style.setProperty("--remote-width", `${Number(this._config.width)}px`);
    svg.addEventListener("pointerdown", (event) => {
      const el = event.target.closest(".key");
      if (!el || event.button !== 0) return;
      event.preventDefault();
      el.setPointerCapture(event.pointerId);
      this._press(el);
    });
    for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) svg.addEventListener(type, () => this._release());
    svg.addEventListener("contextmenu", (event) => event.preventDefault());
    svg.addEventListener("keydown", (event) => {
      if ((event.key !== "Enter" && event.key !== " ") || event.repeat) return;
      event.preventDefault();
      this._press(event.target.closest(".key"));
      setTimeout(() => this._release(), 150);
    });
  }

  _press(el) {
    const k = KEYS[el.dataset.i];
    this._release();
    if (k.key === null) return;
    el.classList.add("down");
    this._down = el;
    this.dispatchEvent(new CustomEvent("haptic", { bubbles: true, composed: true, detail: "light" }));
    this._send(k);
    if (!k.repeat) return;
    const start = Date.now();
    this._timer = setTimeout(() => {
      this._timer = setInterval(() => (Date.now() - start > REPEAT_LIMIT_MS ? this._release() : this._send(k)), REPEAT_MS);
    }, REPEAT_DELAY_MS);
  }

  _release() {
    clearTimeout(this._timer);
    clearInterval(this._timer);
    this._down?.classList.remove("down");
    this._down = undefined;
  }

  _send(k) {
    if (k.key === "power") return this._hass.callService("switch", "toggle", { entity_id: this._config.power });
    const [domain, service] = this._config.action.split(".");
    return this._hass.callService(domain, service, { command: command(k.key) });
  }
}

customElements.define("denon-remote-card", DenonRemoteCard);
window.customCards = window.customCards || [];
window.customCards.push({ type: "denon-remote-card", name: "Denon RC-1170 remote", description: "Remote control of the Denon AVR-1513" });
