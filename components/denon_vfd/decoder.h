#pragma once

#include <cstddef>
#include <cstdint>

// Decoder for the Futaba 018BT021GINK "chip in glass" VFD of the Denon AVR-1513.
// No ESPHome dependency: it also builds on a PC to replay captured frames.
//
// Bus (LSB first), one command per chip-select, refreshed by the AVR about every 40 ms:
//   0x20 + 18 character codes   16 text positions (ASCII), then grids 17G and 18G
//   0x40 + 8 x 5 bytes          user glyphs 0-7; byte k, bit j drives anode D(5j + k)
//   0x60 + 18 bytes             extra anodes; on grid 17G bit 0 = DIG., bit 1 = ANA.
//   0xE4 + 1 byte               brightness
// Grids 17G and 18G show glyphs 6 and 7, so their segments (service manual p.112) are glyph bits.

namespace esphome::denon_vfd {

static constexpr size_t TEXT_LENGTH = 16;
static constexpr size_t GRID_COUNT = 18;
static constexpr size_t GLYPH_COUNT = 8;
static constexpr size_t GLYPH_BYTES = 5;

/// Anode numbers (Dn) of grid 17G that are not 7-segment digits.
namespace grid17 {
static constexpr uint8_t MINUS = 0;
static constexpr uint8_t MUTE = 32;
static constexpr uint8_t PCM = 33;
}  // namespace grid17

/// Anode numbers (Dn) of grid 18G.
namespace grid18 {
static constexpr uint8_t AUTO = 23;
static constexpr uint8_t HDMI = 24;
static constexpr uint8_t DIGITAL = 25;
static constexpr uint8_t ANALOG = 26;
static constexpr uint8_t DOLBY = 28;
static constexpr uint8_t DTS = 29;
static constexpr uint8_t TUNED = 31;
static constexpr uint8_t STEREO = 32;
static constexpr uint8_t SLEEP = 34;
}  // namespace grid18

static constexpr uint8_t ANODE_DIGITAL_SIGNAL = 0x01;
static constexpr uint8_t ANODE_ANALOG_SIGNAL = 0x02;

struct DisplayState {
  char text[TEXT_LENGTH + 1]{};  // user glyphs are rendered as spaces
  uint64_t grid17{0};            // bit n = anode Dn
  uint64_t grid18{0};
  uint8_t anodes17{0};

  bool operator==(const DisplayState &) const = default;
  bool lit17(uint8_t anode) const { return (this->grid17 >> anode) & 1; }
  bool lit18(uint8_t anode) const { return (this->grid18 >> anode) & 1; }
};

class Decoder {
 public:
  /// Feed one captured frame (`bits` clocked bits, LSB first). Returns true when the display content changed.
  bool feed(uint16_t bits, const uint8_t *data);
  /// Forget everything (display switched off).
  void reset();
  const DisplayState &state() const { return this->state_; }
  /// Last known master volume, from a "M.VOL." text or the 7-segment digits. False until one has been read.
  /// The setup menus show their own number on the same digits (page 1-1, item 4 = "11.4"): it is ignored.
  bool volume(float *value) const;
  /// Whole display content for a remote renderer: 18 character codes, 8 glyphs of 5 bytes, anodes of 17G and 18G.
  static constexpr size_t RAW_BYTES = GRID_COUNT + GLYPH_COUNT * GLYPH_BYTES + 2;
  void raw(uint8_t *out) const;

 protected:
  void rebuild_state_();
  void update_volume_();

  // A value is trusted once it has been received twice in a row with the same content.
  uint8_t codes_[GRID_COUNT]{};
  uint8_t pending_codes_[GRID_COUNT]{};
  uint8_t glyphs_[GLYPH_COUNT * GLYPH_BYTES]{};
  uint8_t pending_glyphs_[GLYPH_COUNT * GLYPH_BYTES]{};
  uint8_t anodes_[GRID_COUNT]{};
  uint8_t pending_anodes_[GRID_COUNT]{};
  DisplayState state_{};
  float volume_{0};
  bool has_volume_{false};
  int menu_page_{0};  // tens and units digits of the menu being shown, 0 when none
};

}  // namespace esphome::denon_vfd
