#include <Arduino.h>
#include <ArduinoJson.h>
#include <HTTPClient.h>
#include <Preferences.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <time.h>

#include "../common/license_guard.h"

// Configure before provisioning or load via NVS provisioning portal
static const char* WIFI_SSID = "YOUR_WIFI_SSID";
static const char* WIFI_PASS = "YOUR_WIFI_PASSWORD";
static const char* SERVER_BASE_URL = "https://your-virtapi-server.example";
static const char* DEVICE_LICENSE_TOKEN = "PASTE_SIGNED_ED25519_LICENSE_TOKEN";

// Safe ESP32 DIN-Rail Opto-Isolated Contactor Pilot GPIOs (avoids strapping/flash pins)
static const int RELAY_COUNT = 4;
static const int RELAY_PINS[RELAY_COUNT] = {16, 17, 18, 19};
static const bool RELAY_ACTIVE_HIGH = true;
static const uint32_t MIN_HOLD_SECONDS = 15 * 60;

Preferences nvs;
bool relayState[RELAY_COUNT] = {false, false, false, false};
uint32_t lastSwitchEpoch[RELAY_COUNT] = {0, 0, 0, 0};
bool slotSchedule[RELAY_COUNT][96]; // 96 x 15-min slots per 24h (Helsinki day)

void writeRelayHardware(int idx, bool on) {
  int level = RELAY_ACTIVE_HIGH ? (on ? HIGH : LOW) : (on ? LOW : HIGH);
  digitalWrite(RELAY_PINS[idx], level);
  relayState[idx] = on;
}

void forceAllRelaysSafeOff() {
  for (int i = 0; i < RELAY_COUNT; i++) {
    writeRelayHardware(i, false);
  }
}

void syncHelsinkiClock() {
  configTzTime("EET-2EEST,M3.5.0/3,M10.5.0/4", "fi.pool.ntp.org", "pool.ntp.org");
  struct tm tmInfo;
  for (int i = 0; i < 20; i++) {
    if (getLocalTime(&tmInfo, 500)) break;
  }
}

bool fetchSignedSchedule(const String& licenseToken) {
  if (WiFi.status() != WL_CONNECTED) return false;

  WiFiClientSecure client;
  // In production, pin your root CA via client.setCACert(ROOT_CA_PEM)
  client.setInsecure();

  HTTPClient http;
  String url = String(SERVER_BASE_URL) + "/api/esp32/schedule?mac=" + getFactoryEfuseMac();
  if (!http.begin(client, url)) return false;

  http.addHeader("X-VirtaPi-License", licenseToken);
  int code = http.GET();
  if (code != 200) {
    http.end();
    return false;
  }

  String body = http.getString();
  http.end();

  JsonDocument doc;
  if (deserializeJson(doc, body)) return false;

  // Verify server Ed25519 signature over schedule payload so MITM cannot spoof relay commands
  String payload = doc["payload"].as<String>();
  String sigHex = doc["signature"].as<String>();
  uint8_t sig[64];
  if (!decodeHex(sigHex, sig, sizeof(sig))) return false;
  if (crypto_sign_ed25519_verify_detached(
          sig,
          reinterpret_cast<const unsigned char*>(payload.c_str()),
          payload.length(),
          VIRTAPI_LICENSE_PUBKEY) != 0) {
    return false;
  }

  JsonDocument schedDoc;
  if (deserializeJson(schedDoc, payload)) return false;

  JsonArray channels = schedDoc["channels"].as<JsonArray>();
  for (int ch = 0; ch < RELAY_COUNT && ch < (int)channels.size(); ch++) {
    String mask = channels[ch]["mask96"].as<String>();
    for (int s = 0; s < 96 && s < (int)mask.length(); s++) {
      slotSchedule[ch][s] = (mask[s] == '1');
    }
  }

  nvs.putString("last_sched", payload);
  return true;
}

void setup() {
  for (int i = 0; i < RELAY_COUNT; i++) {
    pinMode(RELAY_PINS[i], OUTPUT);
    writeRelayHardware(i, false);
  }

  nvs.begin("virtapi", false);
  if (nvs.isKey("license")) {
    // Prefer NVS-stored provisioned license
  } else {
    nvs.putString("license", DEVICE_LICENSE_TOKEN);
  }

  memset(slotSchedule, 0, sizeof(slotSchedule));
  String cachedSched = nvs.getString("last_sched", "");
  if (cachedSched.length() > 0) {
    JsonDocument doc;
    if (!deserializeJson(doc, cachedSched)) {
      JsonArray channels = doc["channels"].as<JsonArray>();
      for (int ch = 0; ch < RELAY_COUNT && ch < (int)channels.size(); ch++) {
        String mask = channels[ch]["mask96"].as<String>();
        for (int s = 0; s < 96 && s < (int)mask.length(); s++) {
          slotSchedule[ch][s] = (mask[s] == '1');
        }
      }
    }
  }

  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASS);
  uint32_t startMs = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - startMs < 15000) {
    delay(250);
  }
  syncHelsinkiClock();
}

void loop() {
  static uint32_t lastSyncMs = 0;
  uint64_t nowEpoch = static_cast<uint64_t>(time(nullptr));
  String token = nvs.getString("license", DEVICE_LICENSE_TOKEN);

  VirtaPiLicenseClaims claims = verifyHardwareLicense(token, "esp32-hybrid", nowEpoch);
  if (!claims.valid) {
    // Hardware-bound Ed25519 license invalid or expired -> cut all DIN contactor coils
    forceAllRelaysSafeOff();
    delay(5000);
    return;
  }

  if (millis() - lastSyncMs > 300000 || lastSyncMs == 0) {
    fetchSignedSchedule(token);
    lastSyncMs = millis();
  }

  struct tm tmNow;
  if (getLocalTime(&tmNow, 200)) {
    int slotIdx = (tmNow.tm_hour * 4) + (tmNow.tm_min / 15);
    if (slotIdx >= 0 && slotIdx < 96) {
      for (int ch = 0; ch < RELAY_COUNT; ch++) {
        bool wantOn = slotSchedule[ch][slotIdx];
        if (wantOn != relayState[ch]) {
          if (nowEpoch - lastSwitchEpoch[ch] >= MIN_HOLD_SECONDS || lastSwitchEpoch[ch] == 0) {
            writeRelayHardware(ch, wantOn);
            lastSwitchEpoch[ch] = static_cast<uint32_t>(nowEpoch);
          }
        }
      }
    }
  }

  delay(2000);
}
