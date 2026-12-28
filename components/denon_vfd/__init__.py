"""Denon AVR-1513 front display listener: decodes the Futaba VFD serial bus (CS, CLK, DATA), receive only."""

from esphome import pins
import esphome.codegen as cg
from esphome.components import binary_sensor, sensor, text_sensor
from esphome.components.esp32 import include_builtin_idf_component
import esphome.config_validation as cv
from esphome.const import (
    CONF_CLK_PIN,
    CONF_CS_PIN,
    CONF_DATA_PIN,
    CONF_ID,
    DEVICE_CLASS_POWER,
    STATE_CLASS_MEASUREMENT,
)

AUTO_LOAD = ["binary_sensor", "sensor", "text_sensor"]

CONF_ACTIVE = "active"
CONF_DISPLAY_RAW = "display_raw"
CONF_DISPLAY_TEXT = "display_text"
CONF_INDICATORS = "indicators"
CONF_MUTE = "mute"
CONF_VOLUME = "volume"

denon_vfd_ns = cg.esphome_ns.namespace("denon_vfd")
DenonVfd = denon_vfd_ns.class_("DenonVfd", cg.Component)

CONFIG_SCHEMA = cv.All(
    cv.Schema(
        {
            cv.GenerateID(): cv.declare_id(DenonVfd),
            cv.Required(CONF_DATA_PIN): pins.internal_gpio_input_pin_number,
            cv.Required(CONF_CLK_PIN): pins.internal_gpio_input_pin_number,
            cv.Required(CONF_CS_PIN): pins.internal_gpio_input_pin_number,
            cv.Optional(CONF_ACTIVE): binary_sensor.binary_sensor_schema(
                device_class=DEVICE_CLASS_POWER
            ),
            cv.Optional(CONF_DISPLAY_RAW): text_sensor.text_sensor_schema(),
            cv.Optional(CONF_DISPLAY_TEXT): text_sensor.text_sensor_schema(),
            cv.Optional(CONF_INDICATORS): text_sensor.text_sensor_schema(),
            cv.Optional(CONF_MUTE): binary_sensor.binary_sensor_schema(),
            cv.Optional(CONF_VOLUME): sensor.sensor_schema(
                accuracy_decimals=1, state_class=STATE_CLASS_MEASUREMENT
            ),
        }
    ).extend(cv.COMPONENT_SCHEMA),
    cv.only_on_esp32,
)


async def to_code(config):
    include_builtin_idf_component("esp_driver_spi")
    var = cg.new_Pvariable(config[CONF_ID])
    await cg.register_component(var, config)
    cg.add(var.set_pins(config[CONF_DATA_PIN], config[CONF_CLK_PIN], config[CONF_CS_PIN]))
    if conf := config.get(CONF_ACTIVE):
        cg.add(var.set_active_binary_sensor(await binary_sensor.new_binary_sensor(conf)))
    if conf := config.get(CONF_DISPLAY_RAW):
        cg.add(var.set_display_raw_text_sensor(await text_sensor.new_text_sensor(conf)))
    if conf := config.get(CONF_DISPLAY_TEXT):
        cg.add(var.set_display_text_sensor(await text_sensor.new_text_sensor(conf)))
    if conf := config.get(CONF_INDICATORS):
        cg.add(var.set_indicators_text_sensor(await text_sensor.new_text_sensor(conf)))
    if conf := config.get(CONF_MUTE):
        cg.add(var.set_mute_binary_sensor(await binary_sensor.new_binary_sensor(conf)))
    if conf := config.get(CONF_VOLUME):
        cg.add(var.set_volume_sensor(await sensor.new_sensor(conf)))
