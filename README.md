# AquaSense
Low cost IoT based smart house hold water consumption monitoring system
# AquaSense: Smart Water Management System

AquaSense is a low-cost IoT prototype that shows families how much water they use, in real time. An ultrasonic sensor measures the water level in a tank, an ESP32 turns the reading into a percentage and litres, and the results appear on an OLED display, a Blynk mobile app and a web dashboard. It also tracks daily and monthly usage, counts refills and sends alerts for overflow, low levels and device disconnection.

**Theme:** Environment, Water and Wastage
**Subtopic (EW22):** Families do not know their water usage

**Team Aqua Nova**
- Nethra R (AIML-A), team leader
- Kayal vizhi (IT-B)
- Rajalakshmi (CSE-E)
- Suravika Jeshi (Chemical)
- Shamrutha (Chemical)

Built at the hackathon at KPR Institute of Engineering and Technology.

---

## Screenshots

| Prototype | OLED display |
|---|---|
| ![Prototype](docs/images/prototype.jpg) | ![OLED display](docs/images/oled-display.jpg) |

| Web dashboard | Mobile app (Blynk) |
|---|---|
| ![Web dashboard](docs/images/web-dashboard.jpg) | ![Mobile app](docs/images/mobile-app.jpg) |

---

## Features

- Live water level as a percentage and in litres
- OLED display showing level, volume, status and Wi-Fi state
- Usage tracking from level drops, with refills counted separately
- Daily, weekly and monthly usage statistics
- Alerts for overflow (80%), low level (20%) and medium level (50%), sent once per threshold crossing
- Device offline alert
- Remote settings from the app or web dashboard (tank size, thresholds, alert switches)
- Works offline: the ESP32 keeps measuring and saving usage when Wi-Fi drops, then syncs when it returns

---

## How it works

```
HC-SR04 sensor ──> ESP32 (firmware) ──> Blynk IoT Cloud ──> Node.js backend ──> Web dashboard
                        │                      │
                        └──> OLED display      └──> Blynk mobile app
```

1. The sensor measures the distance to the water surface.
2. The firmware takes five readings, keeps the valid ones, uses the median and smooths the result.
3. Water height = tank height − (distance − sensor offset).
4. Level (%) = height ÷ tank height × 100. Volume = height × (capacity ÷ tank height).
5. A drop in height counts as usage. A rise counts as a refill, not usage.

---

## Hardware

| Component | Purpose |
|---|---|
| ESP32 development board | Runs the firmware; Wi-Fi connection |
| HC-SR04 ultrasonic sensor | Measures distance to the water surface |
| SSD1306 OLED (0.96", 128×64, I2C) | Local display |
| 1 kΩ and 2 kΩ resistors | Voltage divider for the sensor's 5 V echo signal |
| 1-litre bottle, 20 cm tall | Prototype tank |
| Jumper wires | Connections |
| USB power bank or 5 V charger | Power |

### Wiring

| Module | Module pin | ESP32 pin | Notes |
|---|---|---|---|
| HC-SR04 | VCC | 5V / VIN | |
| HC-SR04 | GND | GND | |
| HC-SR04 | Trig | G5 (D5) | |
| HC-SR04 | Echo | G18 (D18) | **Through the 1 kΩ / 2 kΩ voltage divider** |
| OLED | VCC | 3V3 | |
| OLED | GND | GND | |
| OLED | SDA | G21 (D21) | |
| OLED | SCL | G22 (D22) | |

> **Important:** The HC-SR04 echo pin outputs 5 V, but the ESP32 pins accept only 3.3 V. Always use the voltage divider on the echo line.

The circuit diagram is in `docs/images/circuit-diagram.png`. It uses NodeMCU-style pin labels. Boards that print GPIO numbers (such as G5, G18, G21 and G22) use the same pins.

---

## Software

| Folder | Contents |
|---|---|
| `esp32/` | `AquaSense.ino`: ESP32 firmware for measurement, usage tracking, OLED, Blynk and flash storage |
| `backend/` | `server.js` and `package.json`: Node.js and Express server for history, notifications, reports and the API |
| `frontend/` | `index.html`, `style.css`, `script.js`: web dashboard with Home, Usage & Analytics, Notifications and Settings pages |
| `docs/images/` | Photos and circuit diagram used in this README |

### Requirements

- Arduino IDE with the **ESP32 Dev Module** board package (Espressif Systems)
- Arduino libraries: **Blynk**, **Adafruit SSD1306** and **Adafruit GFX Library**, plus **Adafruit BusIO** (installed as a dependency)
- USB-to-serial driver for your board (CP210x or CH340, depending on the chip)
- Node.js 18 or newer
- A Blynk account (free tier is enough)
- A 2.4 GHz Wi-Fi network or phone hotspot

---

## Setup

### 1. Create the Blynk template

1. In the Blynk Console, create a template named **AquaSense** with hardware **ESP32** and connection **WiFi**.
2. Add these datastreams (virtual pins):

| Pin | Name | Type | Notes |
|---|---|---|---|
| V0 | Water Level | Integer, % | 0 to 100 |
| V1 | Current Volume | Double, L | |
| V2 | Tank Status | String | |
| V3 | Level Chart | Integer, % | Enable history |
| V4 | Daily Usage | Double, L | |
| V5 | Monthly Usage | Double, L | |
| V6 | Average Daily Usage | Double, L | |
| V7 | Tank Capacity | Double, L | |
| V8 | Tank Height | Double, cm | |
| V9 | High Threshold | Integer, % | 50 to 100 |
| V10 | Low Threshold | Integer, % | 0 to 50 |
| V11 | Overflow Alert Enable | Integer | 0 or 1 |
| V12 | Refill Alert Enable | Integer | 0 or 1 |
| V13 | Daily Summary Enable | Integer | 0 or 1 |
| V14 | Monthly Summary Enable | Integer | 0 or 1 |
| V15 | Device Status | String | |
| V16 | Medium Alert Enable | Integer | 0 or 1 |

3. Add these events (codes are case-sensitive):
   - `overflow_warning`: Water Overflow Warning, Critical, push on
   - `refill_required`: Refill Required, Warning, push on
   - `medium_level`: Medium Water Level, Info, push on

4. Create a device from the template and copy its **Auth Token**.

### 2. Flash the ESP32

1. Open `esp32/AquaSense.ino` in the Arduino IDE.
2. Fill in your values at the top of the file:
   ```cpp
   #define BLYNK_TEMPLATE_ID   "your_template_id"
   #define BLYNK_TEMPLATE_NAME "AquaSense"
   #define BLYNK_AUTH_TOKEN    "your_auth_token"
   char WIFI_SSID[] = "your_wifi_name";
   char WIFI_PASS[] = "your_wifi_password";
   ```
3. Set the board to **ESP32 Dev Module** and select the port.
4. Upload. If the upload stalls at "Connecting", hold the **BOOT** button while it starts.
5. Open the Serial Monitor at **115200** baud. You should see distance and level readings, then `Blynk connected`.

Tank dimensions are set by default in the firmware (`DEFAULT_TANK_HEIGHT_CM` and `DEFAULT_TANK_CAPACITY_L`) and can also be changed from the app.

### 3. Run the backend and dashboard

```bash
cd backend
npm install
```

Create a file named `.env` inside `backend/`:

```
BLYNK_AUTH_TOKEN=your_auth_token
PORT=3000
```

Start the server:

```bash
npm start
```

Open **http://localhost:3000** in your browser.

> **Keep the token private.** Never commit `.env` or paste your Auth Token into the code. Add `.env` and `backend/data/` to `.gitignore`.

### 4. Open the dashboard from another device

Both devices must be on the same Wi-Fi network as the computer running the backend. Run `ipconfig` on that computer, find the IPv4 address (for example `192.168.1.5`), then open `http://192.168.1.5:3000` on the other device. Allow port 3000 through the firewall if the page does not load.

---

## Usage

| Page | What it shows |
|---|---|
| **Home** | Live gauge, tank illustration, volume, capacity, status, ESP32 and sensor condition, last update, and a level chart |
| **Usage & Analytics** | Today's usage and refills, weekly and monthly totals, highest and lowest usage days, and estimated time until empty |
| **Notifications** | Alert history with read and unread status |
| **Settings** | Tank name, height and capacity, thresholds, alert switches, report times and theme |

---

## Troubleshooting

| Problem | Fix |
|---|---|
| The board does not appear as a COM port | Install the CP210x or CH340 USB driver for your board, and use a data cable |
| Compile error about the OLED constructor | Remove any other Adafruit SSD1306 or Wemos OLED library and install the official Adafruit SSD1306 library |
| Upload fails with "No serial data received" | Set **Tools > Upload Speed** to 115200 and hold BOOT during upload |
| Backend says `Set BLYNK_AUTH_TOKEN` | The `.env` file must be named `.env` (not `.env.txt`) and sit inside `backend/` |
| Backend says `HTTP 401` | The token in `.env` is wrong. Copy it again from the device page in Blynk |
| Dashboard shows `SENSOR ERROR` but Serial shows distance | Check the Blynk link and reset the board |
| OLED is blank | Check SDA (G21), SCL (G22), 3V3 and GND. Run an I2C scanner to confirm the address is 0x3C |

---

## Limitations

- **Estimated usage:** one ultrasonic sensor measures the level, not the flow. Usage is calculated from level drops, so it cannot tell drinking from splashing or evaporation.
- **Tank shape:** the calculation assumes straight walls. Bottles and tapered tanks give approximate litre values.
- **Calibration:** readings have not yet been checked against measured volumes at several levels.
- **Connectivity:** the ESP32 needs Wi-Fi or a hotspot to reach Blynk. The web dashboard works only while the backend is running.
- **Prototype scale:** tested with a 1-litre bottle, not a household tank.

---

## Future work

- Calibrate with measured volumes and add a lookup table for real tank shapes
- Add a flow sensor for direct usage measurement
- Run the backend on an always-on device such as a Raspberry Pi
- Add user login and a multi-tank view
- Add battery or solar power for power cuts
- Suggest water-saving actions, such as checking for a leak when night-time usage is high

---

## Acknowledgements

Thanks to our guide, [Thanga mani], our department and KPR Institute of Engineering and Technology for hosting the hackathon.

---
