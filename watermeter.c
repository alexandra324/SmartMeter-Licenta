#include <WiFi.h>
#include <HTTPClient.h>
#include "watermeter_config.h"

const char* ssid = WIFI_SSID;
const char* password = WIFI_PASSWORD;
const char* serverName = SERVER_URL;
const char* deviceId = DEVICE_ID;

#define SENSOR_PIN 25

volatile unsigned long pulseCount = 0;
unsigned long totalPulses = 0;
unsigned long lastMeasureTime = 0;
unsigned long lastSendTime = 0;

const float pulsesPerLiter = 450.0;

void IRAM_ATTR pulseCounter() {
  pulseCount++;
}

void connectWiFi() {
  Serial.print("Connecting to WiFi: ");
  Serial.println(ssid);

  WiFi.disconnect(true, true);
  delay(1000);

  WiFi.mode(WIFI_STA);
  WiFi.begin(ssid, password);

  int attempts = 0;
  while (WiFi.status() != WL_CONNECTED && attempts < 30) {
    delay(500);
    Serial.print(".");
    attempts++;
  }

  Serial.println();

  if (WiFi.status() == WL_CONNECTED) {
    Serial.println("WiFi connected!");
    Serial.print("IP address: ");
    Serial.println(WiFi.localIP());
  } else {
    Serial.println("WiFi connection failed.");
    Serial.print("WiFi status: ");
    Serial.println(WiFi.status());
  }
}

void sendData(unsigned long pulses,
   float flowRateLmin, 
   float totalLiters,
   float totalMilliLiters
  ) {
  if (WiFi.status() == WL_CONNECTED) {
    HTTPClient http;

    http.begin(serverName);
    http.addHeader("Content-Type", "application/json");

    String jsonData = "{";
    jsonData += "\"device\":\"" + String(deviceId) + "\",";
    jsonData += "\"pulses_per_sec\":" + String(pulses) + ",";
    jsonData += "\"flow_rate\":" + String(flowRateLmin, 2) + ",";
    jsonData += "\"total_consumption_l\":" + String(totalLiters, 3) + ",";
    jsonData += "\"total_consumption_ml\":" + String(totalMilliLiters, 0);
    jsonData += "}";

    int httpResponseCode = http.POST(jsonData);

    Serial.print("HTTP Response code: ");
    Serial.println(httpResponseCode);
    Serial.print("Sent JSON: ");
    Serial.println(jsonData);

    http.end();
  } else {
    Serial.println("WiFi disconnected. Data not sent.");
  }
}

void setup() {
  Serial.begin(115200);

  connectWiFi();

  pinMode(SENSOR_PIN, INPUT_PULLUP);
  attachInterrupt(
    digitalPinToInterrupt(SENSOR_PIN), 
    pulseCounter, 
    FALLING
  );

  Serial.println("Sistem monitorizare apa pornit.");
  Serial.println("Trimite 'r' in Serial Monitor pentru resetarea consumului.");
}

void loop() {
  if (Serial.available()) {
    char c = Serial.read();
    if (c == 'r' || c == 'R') {
      totalPulses = 0;
      Serial.println("Consum resetat la 0.");
    }
  }

  unsigned long now = millis();

  if (now - lastMeasureTime >= 1000) {
    lastMeasureTime = now;

    noInterrupts();
    unsigned long pulses = pulseCount;
    pulseCount = 0;
    interrupts();

    totalPulses += pulses;

    float flowRateLmin = (pulses * 60.0) / pulsesPerLiter;
    float totalLiters = totalPulses / pulsesPerLiter;
    float totalMilliLiters = totalLiters * 1000.0;

    Serial.print("Debit: ");
    Serial.print(flowRateLmin, 2);
    Serial.print(" L/min | Consum total: ");
    Serial.print(totalLiters, 3);
    Serial.print(" L (");
    Serial.print(totalMilliLiters, 0);
    Serial.println(" ml)");

    // trimite date la fiecare 5 secunde
    if (now - lastSendTime >= 15000) {
      lastSendTime = now;
      sendData(pulses, flowRateLmin, totalLiters, totalMilliLiters);
    }
  }
}
