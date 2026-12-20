# AquaSense: Blynk Setup and Code

This folder holds everything AquaSense needs on the Blynk side:

- `BLYNK_SETUP.md` (this file): the template, datastreams, events and app widgets
- `esp32_blynk_code.cpp`: the Blynk code from the ESP32 firmware
- `backend_blynk_code.js`: the Blynk code from the backend server

The full firmware is in `esp32/AquaSense/AquaSense.ino`, and the full backend is in `backend/server.js`.

---

## 1. Create the template

1. Go to **blynk.cloud** and log in.
2. Click **Templates > + New Template**.
3. Enter:
   - Name: `AquaSense` (must match `BLYNK_TEMPLATE_NAME` exactly)
   - Hardware: **ESP32**
   - Connection type: **WiFi**
4. Click **Done** and copy the **Template ID**.

Put these values at the top of `AquaSense.ino`:

```cpp
#define BLYNK_TEMPLATE_ID   "your_template_id"
#define BLYNK_TEMPLATE_NAME "AquaSense"
#define BLYNK_AUTH_TOKEN    "your_auth_token"
```

---

## 2. Datastreams (virtual pins)

Open the template, go to **Datastreams**, and click **+ New Datastream > Virtual Pin** for each row.

| Pin | Name | Data type | Unit | Min | Max | Used by |
|---|---|---|---|---|---|---|
| V0 | Water Level | Integer | % | 0 | 100 | Firmware sends level |
| V1 | Current Volume | Double | L | 0 | 10 | Firmware sends volume |
| V2 | Tank Status | String | | | | Firmware sends NORMAL, HIGH, LOW, SENSOR ERROR, STARTING |
| V3 | Level Chart | Integer | % | 0 | 100 | Firmware sends level for the chart |
| V4 | Daily Usage | Double | L | 0 | 10 | Firmware sends today's usage |
| V5 | Monthly Usage | Double | L | 0 | 1000 | Firmware sends monthly total |
| V6 | Average Daily Usage | Double | L | 0 | 100 | Firmware sends monthly average |
| V7 | Tank Capacity | Double | L | 0.1 | 1000 | App changes it, firmware reads it |
| V8 | Tank Height | Double | cm | 5 | 100 | App changes it, firmware reads it |
| V9 | High Threshold | Integer | % | 50 | 100 | App changes it, firmware reads it |
| V10 | Low Threshold | Integer | % | 0 | 50 | App changes it, firmware reads it |
| V11 | Overflow Alert Enable | Integer | | 0 | 1 | App switch |
| V12 | Refill Alert Enable | Integer | | 0 | 1 | App switch |
| V13 | Daily Summary Enable | Integer | | 0 | 1 | App switch, used by backend |
| V14 | Monthly Summary Enable | Integer | | 0 | 1 | App switch, used by backend |
| V15 | Device Status | String | | | | Firmware sends ONLINE |
| V16 | Medium Alert Enable | Integer | | 0 | 1 | App switch |

Click **Save** at the top of the template.

---

## 3. Events

Events send push notifications to the phone. The codes are case-sensitive and must match the firmware.

| Event code | Event name | Severity | Push notification | Sent when |
|---|---|---|---|---|
| `overflow_warning` | Water Overflow Warning | Critical | On | Level reaches the high threshold (default 80%) |
| `refill_required` | Refill Required | Warning | On | Level falls to the low threshold (default 20%) |
| `medium_level` | Medium Water Level | Info | On | Level reaches 50% |

For device offline alerts, turn on the built-in **Device offline** notification in the template if Blynk shows that option. The backend also records the offline alert in the web dashboard.

---

## 4. Device and token

1. Click **Devices > + New Device > From template**, and select **AquaSense**.
2. Open the device and copy its **Auth Token**.
3. Put the token in `BLYNK_AUTH_TOKEN` in the firmware, and in `backend/.env`.

Keep the token private. Never commit it to GitHub.

---

## 5. Mobile app dashboard

1. Open the Blynk app and log in with the same account.
2. Open the **AquaSense** device and tap the pencil (edit) icon.
3. Add these widgets:

| Widget | Pin | Settings |
|---|---|---|
| Gauge | V0 | Range 0 to 100, title "Current water level" |
| Value Display | V1 | Title "Current volume", unit L, decimals 2 |
| Label | V2 | Title "Tank Status" |
| Value Display | V4 | Title "Daily usage", unit L, decimals 2 |
| Value Display | V5 | Title "Monthly usage", unit L, decimals 2 |
| Value Display | V6 | Title "Average daily usage", unit L, decimals 2 |
| History Graph | V3 | Title "Water Usage", show last day or week |
| Numeric Input | V7 | Title "Tank Capacity", unit L |
| Numeric Input | V8 | Title "Tank Height", unit cm |
| Slider | V9 | Range 50 to 100, title "High threshold" |
| Slider | V10 | Range 0 to 50, title "Low threshold" |
| Switch | V11 | Title "Overflow alert" |
| Switch | V12 | Title "Refill alert" |
| Switch | V13 | Title "Daily summary" |
| Switch | V14 | Title "Monthly summary" |
| Switch | V16 | Title "Medium alert" |
| Label | V15 | Title "Device status" |

4. Tap the play button to leave edit mode.
5. Turn on phone notifications for Blynk in your phone settings.

---

## 6. How the Blynk code works

**ESP32 (`esp32_blynk_code.cpp`)**

- `Blynk.virtualWrite` sends level, volume, status, usage and capacity every 10 seconds.
- `Blynk.logEvent` fires one alert per threshold crossing. The alert re-arms after the level moves 5% back past the threshold.
- `BLYNK_CONNECTED()` reads the saved settings from the app when the device connects.
- `BLYNK_WRITE(Vx)` receives each change made in the app, so thresholds and sizes update without re-uploading.

**Backend (`backend_blynk_code.js`)**

- `blynk()` calls the Blynk REST API with the token from `.env`.
- `poll()` reads all values every 5 seconds and checks the device connection.
- `pushToBlynk()` writes settings changed on the website back to Blynk, so the app and the device stay in sync.

---

## 7. Test the Blynk setup

1. Open the Serial Monitor at 115200 baud and confirm `Blynk connected`.
2. Check that the app's Water Level and Tank Status change within about 10 seconds.
3. Change the high threshold in the app to a lower value and confirm the Overflow alert triggers when the level passes it.
4. Change a threshold in the web dashboard and confirm the app's slider updates.

---

## Troubleshooting

| Problem | Fix |
|---|---|
| Blynk shows offline | Check Wi-Fi and the Auth Token, and make sure the hotspot or router is 2.4 GHz |
| App values show `--` | Check each pin matches the table above, and that the device is online |
| No push notifications | Check the event codes match exactly, and that phone notifications for Blynk are on |
| Backend says `HTTP 401` | The token in `backend/.env` is wrong. Copy it again from the device page |
| Thresholds don't change on the device | Check that the firmware's `BLYNK_WRITE` handlers match the pin numbers above |
