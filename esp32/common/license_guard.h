#pragma once
#include <Arduino.h>
#include <esp_efuse.h>
#include <esp_mac.h>
#include <sodium.h>
#include <time.h>
#include "license_pubkey.h"

struct VirtaPiLicenseClaims {
  bool valid;
  String deviceMac;
  String variant;
  String planTier;
  uint64_t expEpoch;
  String reason;
};

inline String getFactoryEfuseMac() {
  uint8_t mac[6] = {0};
  esp_efuse_mac_get_default(mac);
  char buf[18];
  snprintf(buf, sizeof(buf), "%02X:%02X:%02X:%02X:%02X:%02X",
           mac[0], mac[1], mac[2], mac[3], mac[4], mac[5]);
  return String(buf);
}

inline bool decodeHex(const String& hex, uint8_t* out, size_t expectedLen) {
  if (hex.length() != expectedLen * 2) return false;
  for (size_t i = 0; i < expectedLen; i++) {
    char c1 = hex[i * 2];
    char c2 = hex[i * 2 + 1];
    auto hexVal = [](char c) -> int {
      if (c >= '0' && c <= '9') return c - '0';
      if (c >= 'a' && c <= 'f') return c - 'a' + 10;
      if (c >= 'A' && c <= 'F') return c - 'A' + 10;
      return -1;
    };
    int hi = hexVal(c1);
    int lo = hexVal(c2);
    if (hi < 0 || lo < 0) return false;
    out[i] = static_cast<uint8_t>((hi << 4) | lo);
  }
  return true;
}

// Token format: <payload_str>.<sig_hex>
// payload_str = "<MAC>|<VARIANT>|<PLAN>|<EXP_EPOCH>"
inline VirtaPiLicenseClaims verifyHardwareLicense(
    const String& token,
    const String& expectedVariant,
    uint64_t currentEpoch) {
  VirtaPiLicenseClaims out{false, "", "", "", 0, "Missing license token"};

  // Reject unprovisioned all-zero placeholder public key
  bool allZero = true;
  for (size_t i = 0; i < 32; i++) {
    if (VIRTAPI_LICENSE_PUBKEY[i] != 0) {
      allZero = false;
      break;
    }
  }
  if (allZero) {
    out.reason = "Firmware public key not provisioned";
    return out;
  }

  int dotIdx = token.lastIndexOf('.');
  if (dotIdx <= 0) {
    out.reason = "Malformed license token";
    return out;
  }

  String payload = token.substring(0, dotIdx);
  String sigHex = token.substring(dotIdx + 1);

  uint8_t sig[64];
  if (!decodeHex(sigHex, sig, sizeof(sig))) {
    out.reason = "Invalid signature encoding";
    return out;
  }

  if (sodium_init() < 0) {
    out.reason = "Crypto init failed";
    return out;
  }

  if (crypto_sign_ed25519_verify_detached(
          sig,
          reinterpret_cast<const unsigned char*>(payload.c_str()),
          payload.length(),
          VIRTAPI_LICENSE_PUBKEY) != 0) {
    out.reason = "Signature verification failed (counterfeit or tampered license)";
    return out;
  }

  int p1 = payload.indexOf('|');
  int p2 = payload.indexOf('|', p1 + 1);
  int p3 = payload.indexOf('|', p2 + 1);
  if (p1 < 0 || p2 < 0 || p3 < 0) {
    out.reason = "Invalid license payload structure";
    return out;
  }

  out.deviceMac = payload.substring(0, p1);
  out.variant = payload.substring(p1 + 1, p2);
  out.planTier = payload.substring(p2 + 1, p3);
  out.expEpoch = strtoull(payload.substring(p3 + 1).c_str(), nullptr, 10);

  String hwMac = getFactoryEfuseMac();
  if (!out.deviceMac.equalsIgnoreCase(hwMac)) {
    out.reason = "Hardware MAC mismatch (cloned firmware blocked)";
    return out;
  }

  if (out.variant != expectedVariant && out.variant != "esp32-any") {
    out.reason = "License variant mismatch";
    return out;
  }

  if (currentEpoch > 1700000000ULL && out.expEpoch < currentEpoch) {
    out.reason = "License expired";
    return out;
  }

  out.valid = true;
  out.reason = "Verified";
  return out;
}
