#include "decoder.h"

#include <cstring>

#include "esphome/core/defines.h"

namespace esphome::denon_vfd {

static constexpr uint8_t COMMAND_TEXT = 0x20;
static constexpr uint8_t COMMAND_GLYPHS = 0x40;
static constexpr uint8_t COMMAND_ANODES = 0x60;

// Character ROM codes the menus put around a value that can be changed.
static constexpr uint8_t CODE_ARROW_LEFT = 0x0A;
static constexpr uint8_t CODE_ARROW_RIGHT = 0x0B;

static constexpr uint16_t SHORT_FRAME_BITS = 8 * (1 + GRID_COUNT);
static constexpr uint16_t LONG_FRAME_BITS = 8 * (1 + GLYPH_COUNT * GLYPH_BYTES);
static constexpr size_t LONG_FRAME_BYTES = LONG_FRAME_BITS / 8;

// The original ESP32 SPI slave never counts the last clocked bit and returns garbage in a final partial byte.
// Later chips (seen on the ESP32-C3) count every bit.
#ifdef USE_ESP32_VARIANT_ESP32
static constexpr int UNCOUNTED_BITS = 1;
#else
static constexpr int UNCOUNTED_BITS = 0;
#endif
// When a frame follows the previous one closely it also misses the first bits (seen: 1 to 3) or,
// rarely, counts one extra bit first; only then is the capture made of whole bytes.
static constexpr int MAX_LOST_LEADING_BITS = 3;
static constexpr int EXTRA_LEADING_BIT = -1;

struct Realigned {
  uint8_t frame[LONG_FRAME_BYTES];
  uint8_t command_mask;    // command bits really received
  size_t payload_bytes;    // leading payload bytes that are fully received
};

static bool realign(uint16_t bits, const uint8_t *data, uint16_t nominal_bits, Realigned *out) {
  int lost = static_cast<int>(nominal_bits) - UNCOUNTED_BITS - static_cast<int>(bits);
  if (lost < EXTRA_LEADING_BIT || lost > MAX_LOST_LEADING_BITS)
    return false;
  int whole_bits = bits & ~7;
  memset(out->frame, 0, nominal_bits / 8);
  for (int in = lost < 0 ? -lost : 0; in < whole_bits; in++) {
    int at = in + lost;
    if ((data[in >> 3] >> (in & 7)) & 1)
      out->frame[at >> 3] |= 1 << (at & 7);
  }
  out->command_mask = lost > 0 ? static_cast<uint8_t>(0xFF << lost) : 0xFF;
  // With the extra leading bit only the very last bit is missing: callers mask it.
  out->payload_bytes = lost == EXTRA_LEADING_BIT ? nominal_bits / 8 - 1 : (whole_bits + lost) / 8 - 1;
  return true;
}

// Sanity check for captures that can lose bits (original ESP32): a shifted frame shows up as codes outside the usual ones.
// Exact captures skip it, because the menus use other codes of the display's ROM (arrows, cursor) and must not be dropped.
static bool is_character_code(uint8_t code) {
  return UNCOUNTED_BITS == 0 || code < GLYPH_COUNT || (code >= 0x20 && code < 0x7F);
}

/// Returns true when `value` repeats `pending` and differs from `current` (which is then updated).
static bool confirm(const uint8_t *value, size_t size, uint8_t *pending, uint8_t *current) {
  if (memcmp(value, pending, size) != 0) {
    memcpy(pending, value, size);
    return false;
  }
  if (memcmp(value, current, size) == 0)
    return false;
  memcpy(current, value, size);
  return true;
}

/// Confirm the always-received head of a payload, and its last byte when this capture holds it.
static bool confirm_payload(uint8_t *payload, size_t size, size_t received, uint8_t *pending, uint8_t *current) {
  size_t head = size - 1;
  if (received < head)
    return false;
  bool changed = confirm(payload, head, pending, current);
  if (received == size) {
    payload[head] &= 0x7F;
    changed |= confirm(payload + head, 1, pending + head, current + head);
  }
  return changed;
}

bool Decoder::feed(uint16_t bits, const uint8_t *data) {
  Realigned r;
  uint8_t *payload = r.frame + 1;
  bool changed = false;

  if (realign(bits, data, LONG_FRAME_BITS, &r)) {
    if ((r.frame[0] & r.command_mask) != (COMMAND_GLYPHS & r.command_mask))
      return false;
    changed = confirm_payload(payload, sizeof(this->glyphs_), r.payload_bytes, this->pending_glyphs_, this->glyphs_);
  } else if (realign(bits, data, SHORT_FRAME_BITS, &r)) {
    if ((r.frame[0] & r.command_mask) == (COMMAND_TEXT & r.command_mask)) {
      for (size_t i = 0; i < r.payload_bytes && i < GRID_COUNT; i++) {
        if (!is_character_code(payload[i] & (i == GRID_COUNT - 1 ? 0x7F : 0xFF)))
          return false;
      }
      changed = confirm_payload(payload, GRID_COUNT, r.payload_bytes, this->pending_codes_, this->codes_);
    } else if ((r.frame[0] & r.command_mask) == (COMMAND_ANODES & r.command_mask)) {
      changed = confirm_payload(payload, GRID_COUNT, r.payload_bytes, this->pending_anodes_, this->anodes_);
    }
  }

  if (changed)
    this->rebuild_state_();
  return changed;
}

void Decoder::reset() { *this = Decoder(); }

void Decoder::raw(uint8_t *out) const {
  memcpy(out, this->codes_, GRID_COUNT);
  memcpy(out + GRID_COUNT, this->glyphs_, sizeof(this->glyphs_));
  memcpy(out + GRID_COUNT + sizeof(this->glyphs_), this->anodes_ + TEXT_LENGTH, 2);
}

static uint64_t glyph_anodes(const uint8_t *glyph) {
  uint64_t anodes = 0;
  for (size_t k = 0; k < GLYPH_BYTES; k++) {
    for (size_t j = 0; j < 7; j++) {
      if ((glyph[k] >> j) & 1)
        anodes |= 1ULL << (5 * j + k);
    }
  }
  return anodes;
}

void Decoder::rebuild_state_() {
  for (size_t i = 0; i < TEXT_LENGTH; i++)
    this->state_.text[i] = this->codes_[i] >= 0x20 && this->codes_[i] < 0x7F ? static_cast<char>(this->codes_[i]) : ' ';
  this->state_.text[TEXT_LENGTH] = '\0';
  uint8_t code17 = this->codes_[TEXT_LENGTH];
  uint8_t code18 = this->codes_[TEXT_LENGTH + 1];
  this->state_.grid17 = code17 < GLYPH_COUNT ? glyph_anodes(this->glyphs_ + code17 * GLYPH_BYTES) : 0;
  this->state_.grid18 = code18 < GLYPH_COUNT ? glyph_anodes(this->glyphs_ + code18 * GLYPH_BYTES) : 0;
  this->state_.anodes17 = this->anodes_[TEXT_LENGTH];
  this->update_volume_();
}

// Anodes of segments a-g for the tens, units and tenths digits of grid 17G.
static constexpr uint8_t TENS[7] = {13, 11, 5, 1, 3, 9, 7};
static constexpr uint8_t UNITS[7] = {14, 12, 6, 2, 4, 10, 8};
static constexpr uint8_t TENTHS[7] = {23, 22, 19, 17, 18, 21, 20};
static constexpr int BLANK = -1;
static constexpr int NOT_A_DIGIT = -2;

static int seven_segment_digit(uint64_t anodes, const uint8_t *segments) {
  uint8_t pattern = 0;
  for (size_t i = 0; i < 7; i++) {
    if ((anodes >> segments[i]) & 1)
      pattern |= 1 << i;
  }
  switch (pattern) {
    case 0x00:
      return BLANK;
    case 0x3F:
      return 0;
    case 0x06:
      return 1;
    case 0x5B:
      return 2;
    case 0x4F:
      return 3;
    case 0x66:
      return 4;
    case 0x6D:
      return 5;
    case 0x7D:
    case 0x7C:
      return 6;
    case 0x07:
    case 0x27:
      return 7;
    case 0x7F:
      return 8;
    case 0x6F:
    case 0x67:
      return 9;
    default:
      return NOT_A_DIGIT;
  }
}

static bool parse_volume_text(const char *text, float *value) {
  static constexpr char PREFIX[] = "M.VOL.";
  if (strncmp(text, PREFIX, sizeof(PREFIX) - 1) != 0)
    return false;
  const char *p = text + sizeof(PREFIX) - 1;
  while (*p == ' ')
    p++;
  bool negative = *p == '-';
  if (negative) {
    p++;
    while (*p == ' ')
      p++;
  }
  if (*p < '0' || *p > '9')
    return false;
  float number = 0;
  for (; *p >= '0' && *p <= '9'; p++)
    number = number * 10 + (*p - '0');
  if (*p == '.' && p[1] >= '0' && p[1] <= '9')
    number += (p[1] - '0') / 10.0f;
  *value = negative ? -number : number;
  return true;
}

void Decoder::update_volume_() {
  float number;
  if (parse_volume_text(this->state_.text, &number)) {
    this->volume_ = number;
    this->has_volume_ = true;
    return;
  }

  int tens = seven_segment_digit(this->state_.grid17, TENS);
  int units = seven_segment_digit(this->state_.grid17, UNITS);
  int tenths = seven_segment_digit(this->state_.grid17, TENTHS);
  if (tens == NOT_A_DIGIT || units == NOT_A_DIGIT || tenths == NOT_A_DIGIT || (tens == BLANK && units == BLANK))
    return;  // blank, or a letter: the audio menus are numbered A1, A2...

  // The volume moves in steps of 0.5 and always shows its last digit. In a menu that digit is blank or counts the items,
  // so only item 5 looks like a volume: the arrows around its value or the page already shown give it away.
  int page = units == BLANK ? 0 : (tens == BLANK ? 0 : tens) * 10 + units;
  bool menu = units == BLANK || (tenths != 0 && tenths != 5) || (tenths == 5 && page != 0 && page == this->menu_page_);
  for (size_t i = 0; i < TEXT_LENGTH; i++)
    menu |= this->codes_[i] == CODE_ARROW_LEFT || this->codes_[i] == CODE_ARROW_RIGHT;
  this->menu_page_ = menu ? page : 0;
  if (menu)
    return;

  number = page + tenths / 10.0f;
  this->volume_ = this->state_.lit17(grid17::MINUS) ? -number : number;
  this->has_volume_ = true;
}

bool Decoder::volume(float *value) const {
  if (this->has_volume_)
    *value = this->volume_;
  return this->has_volume_;
}

}  // namespace esphome::denon_vfd
