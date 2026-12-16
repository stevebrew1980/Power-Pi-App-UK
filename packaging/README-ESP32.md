# VirtaPi ESP32 Consumer Unit Controller & Anti-Cloning Guide

VirtaPi provides **two ESP32 firmware variants** plus DIN-rail consumer unit contactor profiles:

1. **Hybrid ESP32 DIN Relay Node (`esp32/hybrid`)**:
   - Connects over HTTPS to your VirtaPi server (`/api/esp32/schedule`) using its hardware-bound Ed25519 license token.
   - Verifies server-signed switching timetables using the embedded Ed25519 public key (`license_pubkey.h`) and caches them in encrypted NVS flash so switching survives Wi-Fi drops.
2. **Standalone ESP32 Controller (`esp32/standalone`)**:
   - Serves an embedded Web UI on port 80, syncs Finnish time (`Europe/Helsinki`) via NTP, stores 24h day-ahead prices in NVS flash, and runs the cheapest-slot scheduler on-chip.
   - Enforces the offline Ed25519 hardware-bound license token before energizing any DIN contactor coils.

## Anti-Reverse-Engineering & Anti-Counterfeit Protections

1. **Asymmetric Ed25519 Hardware Binding**:
   - The licensing private key (`LICENSE_SIGNING_PRIVATE_KEY`) stays exclusively on the VirtaPi server.
   - Only the 32-byte public key (`VIRTAPI_LICENSE_PUBKEY`) is compiled into firmware.
   - Every license token binds the chip's factory-burned eFuse MAC (`esp_efuse_mac_get_default()`), target variant, plan tier, and expiration epoch. Copying firmware flash to a clone board with a different eFuse MAC automatically fails verification and forces all relays OFF.
2. **ESP32 Hardware Flash Encryption & Secure Boot V2**:
   - Copy `esp32/common/sdkconfig.release.defaults` into your ESP-IDF / PlatformIO build before production flashing:
     - `CONFIG_SECURE_BOOT_V2_ENABLED=y`: ROM bootloader verifies RSA-3072/ECDSA firmware signatures.
     - `CONFIG_SECURE_FLASH_ENC_ENABLED=y`: AES-256 XTS hardware flash encryption prevents reading firmware binaries or NVS keys with an external SPI flash programmer.
     - `CONFIG_SECURE_BOOT_DISABLE_JTAG=y` & `CONFIG_ESP_CONSOLE_NONE=y`: Disables JTAG and serial debug readout.
     - `CONFIG_BOOTLOADER_APP_ANTI_ROLLBACK=y`: Blocks downgrading to older firmware versions.

## Consumer Unit Wiring (Finland / SFS 6000)

- **Pilot Relays -> DIN Contactors:** Never switch 16A immersion heaters, underfloor heating, or 3-phase EV loads directly through tiny PCB relays. Use ESP32 opto-isolated pilot relays to energize **DIN-rail modular contactors** (e.g., ABB ESB20/ESB24/ESB40, Hager ESC, Finder 22 series) with RC snubbers across coils.
- **Upstream Protection:** Keep MCBs and RCDs (`vikavirtasuoja`) upstream of the contactor load terminals, and have permanent `sähkökeskus` wiring installed by a licensed Finnish electrician.
