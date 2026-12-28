#pragma once

#include <atomic>
#include <string>

#include <driver/spi_slave.h>
#include <freertos/FreeRTOS.h>
#include <freertos/queue.h>
#include <freertos/task.h>

#include "esphome/components/binary_sensor/binary_sensor.h"
#include "esphome/components/sensor/sensor.h"
#include "esphome/components/text_sensor/text_sensor.h"
#include "esphome/core/component.h"

#include "decoder.h"

namespace esphome::denon_vfd {

// Without DMA the ESP32 SPI slave takes at most 64 bytes per transaction, which covers
// the longest frame (41 bytes), and it reports the bit count of short frames.
static constexpr size_t MAX_FRAME_BYTES = 64;

struct Frame {
  uint16_t bits;
  uint8_t data[MAX_FRAME_BYTES];
};

class DenonVfd : public Component {
 public:
  void set_pins(int data, int clk, int cs) {
    this->data_pin_ = data;
    this->clk_pin_ = clk;
    this->cs_pin_ = cs;
  }
  void set_active_binary_sensor(binary_sensor::BinarySensor *sensor) { this->active_sensor_ = sensor; }
  void set_display_text_sensor(text_sensor::TextSensor *sensor) { this->display_text_sensor_ = sensor; }
  void set_display_raw_text_sensor(text_sensor::TextSensor *sensor) { this->display_raw_sensor_ = sensor; }
  void set_indicators_text_sensor(text_sensor::TextSensor *sensor) { this->indicators_sensor_ = sensor; }
  void set_mute_binary_sensor(binary_sensor::BinarySensor *sensor) { this->mute_sensor_ = sensor; }
  void set_volume_sensor(sensor::Sensor *sensor) { this->volume_sensor_ = sensor; }

  void setup() override;
  void loop() override;
  void dump_config() override;

 protected:
  static void capture_task(void *arg);
  void publish_state_();
  void publish_active_(bool active);

  int data_pin_{-1};
  int clk_pin_{-1};
  int cs_pin_{-1};
  binary_sensor::BinarySensor *active_sensor_{nullptr};
  text_sensor::TextSensor *display_text_sensor_{nullptr};
  text_sensor::TextSensor *display_raw_sensor_{nullptr};
  text_sensor::TextSensor *indicators_sensor_{nullptr};
  binary_sensor::BinarySensor *mute_sensor_{nullptr};
  sensor::Sensor *volume_sensor_{nullptr};

  QueueHandle_t frames_{nullptr};
  std::atomic<uint32_t> dropped_{0};
  uint32_t reported_dropped_{0};
  Decoder decoder_;
  uint32_t last_frame_ms_{0};
  bool active_{false};
  std::string display_text_;
  std::string display_raw_;
  std::string indicators_;
};

}  // namespace esphome::denon_vfd
