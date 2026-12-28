#include "denon_vfd.h"

#include <cstring>

#include <driver/gpio.h>

#include "esphome/core/hal.h"
#include "esphome/core/helpers.h"
#include "esphome/core/log.h"

namespace esphome::denon_vfd {

static const char *const TAG = "denon_vfd";

static constexpr spi_host_device_t HOST = SPI2_HOST;
static constexpr size_t PENDING_TRANSACTIONS = 16;
static constexpr size_t FRAME_QUEUE_LENGTH = 64;
static constexpr int MAX_FRAMES_PER_LOOP = 32;
// The AVR rewrites the whole display about every 40 ms while it is on, and stops in standby.
static constexpr uint32_t ACTIVE_TIMEOUT_MS = 1000;

void DenonVfd::setup() {
  this->frames_ = xQueueCreate(FRAME_QUEUE_LENGTH, sizeof(Frame));
  if (this->frames_ == nullptr) {
    this->mark_failed();
    return;
  }

  spi_bus_config_t bus{};
  bus.mosi_io_num = this->data_pin_;
  bus.miso_io_num = -1;  // receive only: nothing is ever driven on the bus
  bus.sclk_io_num = this->clk_pin_;
  bus.quadwp_io_num = -1;
  bus.quadhd_io_num = -1;
  bus.max_transfer_sz = MAX_FRAME_BYTES;

  spi_slave_interface_config_t slave{};
  slave.mode = 3;  // clock idles high, data sampled on the rising edge
  slave.spics_io_num = this->cs_pin_;
  slave.queue_size = PENDING_TRANSACTIONS;
  slave.flags = SPI_SLAVE_BIT_LSBFIRST;

  esp_err_t err = spi_slave_initialize(HOST, &bus, &slave, SPI_DMA_DISABLED);
  if (err != ESP_OK) {
    ESP_LOGE(TAG, "spi_slave_initialize failed: %s", esp_err_to_name(err));
    this->mark_failed();
    return;
  }

  // The amplifier drives these lines: no internal pull resistor.
  for (int pin : {this->data_pin_, this->clk_pin_, this->cs_pin_})
    gpio_set_pull_mode(static_cast<gpio_num_t>(pin), GPIO_FLOATING);

  if (xTaskCreatePinnedToCore(DenonVfd::capture_task, "denon_vfd", 4096, this, 10, nullptr, portNUM_PROCESSORS - 1) != pdPASS) {
    this->mark_failed();
    return;
  }
  this->publish_active_(false);
}

void DenonVfd::capture_task(void *arg) {
  auto *self = static_cast<DenonVfd *>(arg);
  static WORD_ALIGNED_ATTR uint8_t buffers[PENDING_TRANSACTIONS][MAX_FRAME_BYTES];
  static spi_slave_transaction_t transactions[PENDING_TRANSACTIONS];

  for (size_t i = 0; i < PENDING_TRANSACTIONS; i++) {
    transactions[i].length = MAX_FRAME_BYTES * 8;
    transactions[i].rx_buffer = buffers[i];
    spi_slave_queue_trans(HOST, &transactions[i], portMAX_DELAY);
  }

  while (true) {
    spi_slave_transaction_t *done;
    if (spi_slave_get_trans_result(HOST, &done, portMAX_DELAY) != ESP_OK)
      continue;
    if (done->trans_len > 0) {
      Frame frame;
      frame.bits = done->trans_len;
      memcpy(frame.data, done->rx_buffer, MAX_FRAME_BYTES);
      if (xQueueSend(self->frames_, &frame, 0) != pdTRUE)
        self->dropped_++;
    }
    spi_slave_queue_trans(HOST, done, portMAX_DELAY);
  }
}

void DenonVfd::loop() {
  Frame frame;
  bool changed = false;
  for (int n = 0; n < MAX_FRAMES_PER_LOOP && xQueueReceive(this->frames_, &frame, 0) == pdTRUE; n++) {
    this->last_frame_ms_ = millis();
    if (!this->active_)
      this->publish_active_(true);
    changed |= this->decoder_.feed(frame.bits, frame.data);
  }
  if (this->active_ && millis() - this->last_frame_ms_ > ACTIVE_TIMEOUT_MS) {
    this->publish_active_(false);
    this->decoder_.reset();
    changed = true;
  }
  if (changed)
    this->publish_state_();

  uint32_t dropped = this->dropped_;
  if (dropped != this->reported_dropped_) {
    ESP_LOGW(TAG, "%u frames lost (queue full)", static_cast<unsigned>(dropped - this->reported_dropped_));
    this->reported_dropped_ = dropped;
  }
}

void DenonVfd::publish_active_(bool active) {
  this->active_ = active;
  ESP_LOGD(TAG, "Display bus %s", active ? "active" : "silent");
  if (this->active_sensor_ != nullptr)
    this->active_sensor_->publish_state(active);
}

static void append(std::string &list, bool lit, const char *name) {
  if (!lit)
    return;
  if (!list.empty())
    list += ", ";
  list += name;
}

void DenonVfd::publish_state_() {
  const DisplayState &state = this->decoder_.state();

  uint8_t raw[Decoder::RAW_BYTES];
  this->decoder_.raw(raw);
  char raw_hex[format_hex_size(sizeof(raw))];
  format_hex_to(raw_hex, raw, sizeof(raw));
  if (this->display_raw_ != raw_hex) {
    this->display_raw_ = raw_hex;
    if (this->display_raw_sensor_ != nullptr)
      this->display_raw_sensor_->publish_state(this->display_raw_);
  }

  std::string text = state.text;
  size_t first = text.find_first_not_of(' ');
  size_t last = text.find_last_not_of(' ');
  text = first == std::string::npos ? "" : text.substr(first, last - first + 1);
  if (text != this->display_text_) {
    this->display_text_ = text;
    ESP_LOGD(TAG, "Text: '%s'", text.c_str());
    if (this->display_text_sensor_ != nullptr)
      this->display_text_sensor_->publish_state(text);
  }

  std::string indicators;
  append(indicators, state.lit18(grid18::AUTO), "AUTO");
  append(indicators, state.lit18(grid18::HDMI), "HDMI");
  append(indicators, state.lit18(grid18::DIGITAL), "DIGITAL");
  append(indicators, state.lit18(grid18::ANALOG), "ANALOG");
  append(indicators, state.lit18(grid18::DOLBY), "DOLBY");
  append(indicators, state.lit18(grid18::DTS), "DTS");
  append(indicators, state.lit18(grid18::TUNED), "TUNED");
  append(indicators, state.lit18(grid18::STEREO), "STEREO");
  append(indicators, state.lit18(grid18::SLEEP), "SLEEP");
  append(indicators, state.lit17(grid17::PCM), "PCM");
  append(indicators, state.anodes17 & ANODE_DIGITAL_SIGNAL, "DIG.");
  append(indicators, state.anodes17 & ANODE_ANALOG_SIGNAL, "ANA.");
  if (indicators != this->indicators_) {
    this->indicators_ = indicators;
    ESP_LOGD(TAG, "Indicators: %s", indicators.c_str());
    if (this->indicators_sensor_ != nullptr)
      this->indicators_sensor_->publish_state(indicators);
  }

  bool mute = state.lit17(grid17::MUTE);
  if (this->mute_sensor_ != nullptr && (!this->mute_sensor_->has_state() || this->mute_sensor_->state != mute))
    this->mute_sensor_->publish_state(mute);

  float volume;
  if (this->decoder_.volume(&volume) && this->volume_sensor_ != nullptr &&
      (!this->volume_sensor_->has_state() || this->volume_sensor_->state != volume)) {
    ESP_LOGD(TAG, "Volume: %.1f", volume);
    this->volume_sensor_->publish_state(volume);
  }
}

void DenonVfd::dump_config() {
  ESP_LOGCONFIG(TAG,
                "Denon VFD listener (receive only):\n"
                "  DATA: GPIO%d\n"
                "  CLK: GPIO%d\n"
                "  CS: GPIO%d",
                this->data_pin_, this->clk_pin_, this->cs_pin_);
  LOG_BINARY_SENSOR("  ", "Active", this->active_sensor_);
  LOG_TEXT_SENSOR("  ", "Display text", this->display_text_sensor_);
  LOG_TEXT_SENSOR("  ", "Display raw", this->display_raw_sensor_);
  LOG_TEXT_SENSOR("  ", "Indicators", this->indicators_sensor_);
  LOG_BINARY_SENSOR("  ", "Mute", this->mute_sensor_);
  LOG_SENSOR("  ", "Volume", this->volume_sensor_);
  if (this->is_failed())
    ESP_LOGE(TAG, "Setup failed");
}

}  // namespace esphome::denon_vfd
