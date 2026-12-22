#include <Arduino.h>
#include <WiFi.h>
#include <PubSubClient.h> // Instalar "PubSubClient" de Nick O'Leary
#define UMBRAL 50

const int pinLed = 5;
const int pinPIR = 4;

// --- Configuración MQTT / FIWARE ---
// Rellena estos dos datos con los valores reales de tu compañero:
const char* MQTT_TOKEN  = "4jggokgpepnvsb2uv4s40d59ov";
String DEVICE_NAME = "";
const int   MQTT_PORT   = 1883; // Puerto estándar de Mosquitto

String mqttTopic = "";
String serverIP  = "";
String pruebasIP = "test";

// Variables de interrupción para flancos en tiempo real
volatile bool cambioPendiente = false;
volatile bool estadoActualPIR = false;

portMUX_TYPE mux = portMUX_INITIALIZER_UNLOCKED;

String ssid = "";
String pass = "";

WiFiClient espClient;
PubSubClient mqttClient(espClient);

volatile uint32_t tiempoActual;
volatile uint32_t tiempoAnterior;

void IRAM_ATTR cambioPIR();
String leerLineaSerial();
void configurarRedPorSerial();
void reconectarMQTT();

void setup() {
  Serial.begin(115200);
  delay(2000);

  pinMode(pinLed, OUTPUT);
  pinMode(pinPIR, INPUT);
  digitalWrite(pinLed, LOW);

  Serial.print("Device name: ");
  DEVICE_NAME = leerLineaSerial();
  Serial.println(DEVICE_NAME);

  // Construimos el topic: /TOKEN_DEL_SERVICIO/NOMBRE_DISPOSITIVO/attrs
  mqttTopic = "/" + String(MQTT_TOKEN) + "/" + String(DEVICE_NAME) + "/attrs";

  // Pedir WiFi e IP del servidor por Serial
  configurarRedPorSerial();

  // Configurar broker MQTT
  mqttClient.setServer(serverIP.c_str(), MQTT_PORT);
  if (serverIP!=pruebasIP){
    reconectarMQTT();
  }

  tiempoAnterior=millis();
  tiempoActual=millis();

  // Activar interrupción del PIR una vez conectada toda la red
  attachInterrupt(digitalPinToInterrupt(pinPIR), cambioPIR, CHANGE);
}

void loop() {
  // Mantener viva la conexión MQTT y reconectar si se cae
  if (!mqttClient.connected() && serverIP!=pruebasIP) {
    reconectarMQTT();
  }
  if (serverIP!=pruebasIP){
    mqttClient.loop();
  }
  // Si hubo un flanco en el sensor PIR, enviamos el paquete MQTT
  if (cambioPendiente) {
    bool estado;

    portENTER_CRITICAL(&mux);
    estado = estadoActualPIR;
    cambioPendiente = false;
    portEXIT_CRITICAL(&mux);

    if (tiempoActual-tiempoAnterior>UMBRAL){
      // Formato UltraLight 2.0: "p|true" o "p|false"
      const char* payload = estado ? "p|true" : "p|false";
      if (serverIP!=pruebasIP){
        if (mqttClient.publish(mqttTopic.c_str(), payload)) {
          Serial.printf("MQTT enviado -> Topic: %s | Mensaje: %s\n\r", mqttTopic.c_str(), payload);
        } else {
          Serial.println("Error al publicar el mensaje MQTT");
        }
      } else {
        Serial.printf("Mensaje: %s\n\r", payload);
      }
    }
  }
}

void IRAM_ATTR cambioPIR() {
  bool estado = digitalRead(pinPIR);
  digitalWrite(pinLed, estado);

  estadoActualPIR = estado;
  cambioPendiente = true;

  tiempoAnterior=tiempoActual;
  tiempoActual=millis();
}

String leerLineaSerial() {
  while (Serial.available() > 0) {
    Serial.read();
  }

  String entrada = "";
  while (true) {
    if (Serial.available() > 0) {
      char c = Serial.read();

      if (c == '\n' || c == '\r') {
        if (entrada.length() == 0) {
          continue;
        }
        break;
      }

      if (c == '\b' || c == 127) {
        if (entrada.length() > 0) {
          entrada.remove(entrada.length() - 1);
          Serial.print("\b \b");
        }
      } else {
        entrada += c;
      }
    }
    delay(5);
  }

  entrada.trim();
  return entrada;
}

void configurarRedPorSerial() {
  while (WiFi.status() != WL_CONNECTED) {
    Serial.println("\n--- Configuracion WiFi ---");
    
    Serial.print("Introduce el SSID: ");
    ssid = leerLineaSerial();
    Serial.println(ssid);

    Serial.print("Introduce la contrasena: ");
    pass = leerLineaSerial();
    Serial.println("********");

    Serial.printf("Conectando a '%s'...\n", ssid.c_str());
    WiFi.begin(ssid.c_str(), pass.c_str());

    uint32_t t0 = millis();
    while (WiFi.status() != WL_CONNECTED && millis() - t0 < 10000) {
      delay(500);
      Serial.print(".");
    }
    Serial.println();

    if (WiFi.status() == WL_CONNECTED) {
      Serial.print("WiFi conectado. IP del ESP32: ");
      Serial.println(WiFi.localIP());
    } else {
      Serial.println("No se pudo conectar. Intentalo de nuevo.");
      WiFi.disconnect(true);
    }
  }

  Serial.print("\nIntroduce la IP del servidor MQTT (ej. 192.168.1.50): ");
  serverIP = leerLineaSerial();
  Serial.println(serverIP);
}

void reconectarMQTT() {
  while (!mqttClient.connected()) {
    Serial.printf("Conectando al broker MQTT en %s:%d...\n", serverIP.c_str(), MQTT_PORT);
    
    // ID de cliente único usando la MAC del ESP32
    String clientId = "ESP32S3-PIR-" + String((uint32_t)ESP.getEfuseMac(), HEX);

    if (mqttClient.connect(clientId.c_str())) {
      Serial.println("Conectado al broker MQTT.");
    } else {
      Serial.printf("Fallo conexion MQTT (rc=%d). Reintentando en 3s...\n", mqttClient.state());
      delay(3000);
    }
  }
}
