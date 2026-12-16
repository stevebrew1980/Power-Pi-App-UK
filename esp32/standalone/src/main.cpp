#include <Arduino.h>
#include <ArduinoJson.h>
#include <Preferences.h>
#include <WebServer.h>
#include <WiFi.h>
#include <time.h>

#include "../common/license_guard.h"

static const char* WIFI_SSID = "YOUR_WIFI_SSID";
static const char* WIFI_PASS = "YOUR_WIFI_PASSWORD";
static const char* AP_FALLBACK_SSID = "VirtaPi-ESP32-Setup";
static const char* DEVICE_LICENSE_TOKEN = "PASTE_SIGNED_ED25519_LICENSE_TOKEN";

// Safe DIN-Rail Opto-Isolated Contactor Pilot GPIOs
static const int RELAY_COUNT = 4;
static const int RELAY_PINS[RELAY_COUNT] = {16, 17, 18, 19};
static const bool RELAY_ACTIVE_HIGH = true;
static const uint32_t MIN_HOLD_SECONDS = 15 * 60;

Preferences nvs;
WebServer server(80);

// 24h hourly day-ahead spot array (c/kWh) stored locally in NVS flash
float hourlyPricesCents[24];
struct ApplianceSlotConfig {
  char name[32];
  int runHours;
  int earliestHour;
  int latestFinishHour;
  bool enabled;
  bool activeHours[24];
};
ApplianceSlotConfig channels[RELAY_COUNT];
bool relayState[RELAY_COUNT] = {false, false, false, false};
uint32_t lastSwitchEpoch[RELAY_COUNT] = {0, 0, 0, 0};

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

void recomputeCheapestHours() {
  for (int ch = 0; ch < RELAY_COUNT; ch++) {
    memset(channels[ch].activeHours, 0, sizeof(channels[ch].activeHours));
    if (!channels[ch].enabled || channels[ch].runHours <= 0) continue;

    // Collect candidate hours inside [earliestHour, latestFinishHour)
    int candidates[24];
    int candCount = 0;
    for (int h = 0; h < 24; h++) {
      bool inside = (channels[ch].earliestHour < channels[ch].latestFinishHour)
                        ? (h >= channels[ch].earliestHour && h < channels[ch].latestFinishHour)
                        : (h >= channels[ch].earliestHour || h < channels[ch].latestFinishHour);
      if (inside) candidates[candCount++] = h;
    }

    // Greedy cheapest-hour selection directly on-chip
    for (int r = 0; r < channels[ch].runHours && r < candCount; r++) {
      int bestIdx = -1;
      float bestPrice = 1e9f;
      for (int i = 0; i < candCount; i++) {
        int h = candidates[i];
        if (!channels[ch].activeHours[h] && hourlyPricesCents[h] < bestPrice) {
          bestPrice = hourlyPricesCents[h];
          bestIdx = h;
        }
      }
      if (bestIdx >= 0) channels[ch].activeHours[bestIdx] = true;
    }
  }
}

void handleRoot() {
  uint64_t nowEpoch = static_cast<uint64_t>(time(nullptr));
  VirtaPiLicenseClaims claims = verifyHardwareLicense(
      nvs.getString("license", DEVICE_LICENSE_TOKEN), "esp32-standalone", nowEpoch);

  String html = "<!doctype html><html><head><meta charset='utf-8'>"
                "<meta name='viewport' content='width=device-width,initial-scale=1'>"
                "<title>VirtaPi ESP32 Controller</title>"
                "<style>body{font-family:system-ui,sans-serif;max-width:720px;margin:24px auto;padding:0 16px;background:#0f172a;color:#e2e8f0}"
                ".card{border:1px solid #334155;border-radius:10px;padding:16px;margin-bottom:16px;background:#1e293b}"
                "button,input{padding:8px 10px;border-radius:6px;border:1px solid #475569;background:#0f172a;color:#f8fafc}</style></head><body>";
  html += "<h1>VirtaPi ESP32 Consumer Unit Controller</h1>";
  html += "<div class='card'><strong>Device eFuse MAC:</strong> " + getFactoryEfuseMac() + "<br>";
  html += "<strong>License Status:</strong> " + String(claims.valid ? "ACTIVE (" + claims.planTier + ")" : "LOCKED: " + claims.reason) + "</div>";
  html += "<div class='card'><h3>Update 24h Day-Ahead Prices (JSON array of 24 c/kWh values)</h3>"
          "<form method='POST' action='/api/prices'><input name='prices' style='width:100%' placeholder='[2.1,1.8,...]'> "
          "<button type='submit' style='margin-top:8px'>Save &amp; Schedule</button></form></div>";
  html += "<div class='card'><h3>Update Hardware License Token</h3>"
          "<form method='POST' action='/api/license'><input name='token' style='width:100%' placeholder='MAC|variant|plan|exp.sig'> "
          "<button type='submit' style='margin-top:8px'>Activate License</button></form></div>";
  html += "</body></html>";
  server.send(200, "text/html", html);
}

void handlePostPrices() {
  if (!server.hasArg("prices")) {
    server.send(400, "text/plain", "Missing prices");
    return;
  }
  JsonDocument doc;
  if (deserializeJson(doc, server.arg("prices"))) {
    server.send(400, "text/plain", "Invalid JSON array");
    return;
  }
  JsonArray arr = doc.as<JsonArray>();
  if (arr.size() != 24) {
    server.send(400, "text/plain", "Expected 24 hourly values");
    return;
  }
  for (int i = 0; i < 24; i++) {
    hourlyPricesCents[i] = arr[i].as<float>();
  }
  nvs.putBytes("prices24", hourlyPricesCents, sizeof(hourlyPricesCents));
  recomputeCheapestHours();
  server.sendHeader("Location", "/");
  server.send(303);
}

void handlePostLicense() {
  if (!server.hasArg("token")) {
    server.send(400, "text/plain", "Missing token");
    return;
  }
  String tok = server.arg("token");
  tok.trim();
  uint64_t nowEpoch = static_cast<uint64_t>(time(nullptr));
  VirtaPiLicenseClaims claims = verifyHardwareLicense(tok, "esp32-standalone", nowEpoch);
  if (!claims.valid) {
    server.send(403, "text/plain", "Rejected: " + claims.reason);
    return;
  }
  nvs.putString("license", tok);
  server.sendHeader("Location", "/");
  server.send(303);
}

void setup() {
  for (int i = 0; i < RELAY_COUNT; i++) {
    pinMode(RELAY_PINS[i], OUTPUT);
    writeRelayHardware(i, false);
  }

  nvs.begin("virtapi_sa", false);
  if (!nvs.isKey("license")) {
    nvs.putString("license", DEVICE_LICENSE_TOKEN);
  }

  if (nvs.getBytesLength("prices24") == sizeof(hourlyPricesCents)) {
    nvs.getBytes("prices24", hourlyPricesCents, sizeof(hourlyPricesCents));
  } else {
    float defaults[24] = {2.1,1.7,1.4,1.3,1.5,2.4,5.8,9.4,11.2,9.8,7.5,6.4,5.9,5.7,6.2,7.8,10.5,12.1,11.4,9.6,7.1,5.2,3.4,2.5};
    memcpy(hourlyPricesCents, defaults, sizeof(defaults));
  }

  const char* names[RELAY_COUNT] = {"EV Contactor", "Boiler Contactor", "Floor Heating", "Aux Relay"};
  for (int i = 0; i < RELAY_COUNT; i++) {
    strncpy(channels[i].name, names[i], sizeof(channels[i].name) - 1);
    channels[i].runHours = (i == 0) ? 4 : 3;
    channels[i].earliestHour = 22;
    channels[i].latestFinishHour = 7;
    channels[i].enabled = (i < 2);
  }
  recomputeCheapestHours();

  WiFi.mode(WIFI_AP_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASS);
  uint32_t startMs = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - startMs < 12000) {
    delay(250);
  }
  if (WiFi.status() != WL_CONNECTED) {
    WiFi.softAP(AP_FALLBACK_SSID);
  } else {
    configTzTime("EET-2EEST,M3.5.0/3,M10.5.0/4", "fi.pool.ntp.org", "pool.ntp.org");
  }

  server.on("/", HTTP_GET, handleRoot);
  server.on("/api/prices", HTTP_POST, handlePostPrices);
  server.on("/api/license", HTTP_POST, handlePostLicense);
  server.begin();
}

void loop() {
  server.handleClient();

  uint64_t nowEpoch = static_cast<uint64_t>(time(nullptr));
  String token = nvs.getString("license", DEVICE_LICENSE_TOKEN);
  VirtaPiLicenseClaims claims = verifyHardwareLicense(token, "esp32-standalone", nowEpoch);
  if (!claims.valid) {
    forceAllRelaysSafeOff();
    return;
  }

  struct tm tmNow;
  if (getLocalTime(&tmNow, 100)) {
    int hr = tmNow.tm_hour;
    if (hr >= 0 && hr < 24) {
      for (int ch = 0; ch < RELAY_COUNT; ch++) {
        bool wantOn = channels[ch].activeHours[hr];
        if (wantOn != relayState[ch]) {
          if (nowEpoch - lastSwitchEpoch[ch] >= MIN_HOLD_SECONDS || lastSwitchEpoch[ch] == 0) {
            writeRelayHardware(ch, wantOn);
            lastSwitchEpoch[ch] = static_cast<uint32_t>(nowEpoch);
          }
        }
      }
    }
  }
}
