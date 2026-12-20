// ===== Blynk configuration (top of AquaSense.ino) =====
#define BLYNK_TEMPLATE_ID   "YOUR_TEMPLATE_ID"
#define BLYNK_TEMPLATE_NAME "AquaSense"
#define BLYNK_AUTH_TOKEN    "YOUR_AUTH_TOKEN"
#define BLYNK_PRINT Serial

// ===== Blynk events, data sending, app-to-device writes =====
// ===================== BLYNK EVENTS =====================
// Returns false if Blynk is offline, so the alert is retried on the next reading
bool sendEvent(const char *code, const String &msg) {
  if (!Blynk.connected()) return false;
  Blynk.logEvent(code, msg);
  Serial.printf("Event sent: %s\n", code);
  return true;
}

void checkEvents() {
  // Overflow: fires once above the high threshold, re-arms 5% below it
  if (!highAlerted && lastPct >= highThr) {
    if (!enOverflow ||
        sendEvent("overflow_warning",
                  "Water level has exceeded " + String(highThr) + "%. Check the tank."))
      highAlerted = true;
  }
  if (lastPct < highThr - 5) highAlerted = false;

  // Refill required: fires once below the low threshold, re-arms 5% above it
  if (!lowAlerted && lastPct <= lowThr) {
    if (!enRefill ||
        sendEvent("refill_required",
                  "Water level is below " + String(lowThr) + "%. Please arrange a refill."))
      lowAlerted = true;
  }
  if (lastPct > lowThr + 5) lowAlerted = false;

  // Medium level: fires once when the level reaches 50%, re-arms below 45%
  if (!medAlerted && lastPct >= 50) {
    if (!enMedium || sendEvent("medium_level", "Your tank is currently at 50%."))
      medAlerted = true;
  }
  if (lastPct < 45) medAlerted = false;
}

// ===================== BLYNK DATA =====================
void sendToBlynk() {
  if (!Blynk.connected()) return;
  float monthTotal, monthAvg;
  monthlyStats(monthTotal, monthAvg);

  Blynk.virtualWrite(V0, lastPct);          // Water level (%)
  Blynk.virtualWrite(V1, volumeL);          // Current volume (L)
  Blynk.virtualWrite(V2, status.c_str());   // Tank status
  Blynk.virtualWrite(V3, lastPct);          // Level chart
  Blynk.virtualWrite(V4, todayUsedL);       // Today's usage (L)
  Blynk.virtualWrite(V5, monthTotal);       // Monthly usage (L)
  Blynk.virtualWrite(V6, monthAvg);         // Average daily usage (L)
  Blynk.virtualWrite(V7, tankCapacityL);    // Tank capacity (L)
  Blynk.virtualWrite(V8, tankHeightCm);     // Tank height (cm)
  Blynk.virtualWrite(V15, "ONLINE");        // Device status
}

// Values changed in the app arrive here
BLYNK_CONNECTED() {
  Blynk.syncVirtual(V7);
  Blynk.syncVirtual(V8);
  Blynk.syncVirtual(V9);
  Blynk.syncVirtual(V10);
  Blynk.syncVirtual(V11);
  Blynk.syncVirtual(V12);
  Blynk.syncVirtual(V16);
  Serial.println("Blynk connected");
}

BLYNK_WRITE(V7)  { float v = param.asFloat(); if (v > 0)   tankCapacityL = v; }
BLYNK_WRITE(V8)  { float v = param.asFloat(); if (v >= 5)  tankHeightCm  = v; }
BLYNK_WRITE(V9)  { highThr = constrain(param.asInt(), 50, 100); }
BLYNK_WRITE(V10) { lowThr  = constrain(param.asInt(), 0, 50); }
BLYNK_WRITE(V11) { enOverflow = param.asInt() == 1; }
BLYNK_WRITE(V12) { enRefill   = param.asInt() == 1; }
BLYNK_WRITE(V16) { enMedium   = param.asInt() == 1; }
// V13 and V14 (daily and monthly summaries) are handled by the backend.

