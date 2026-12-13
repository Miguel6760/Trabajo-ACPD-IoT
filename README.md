# Guía de Referencia FIWARE (Orion Context Broker, IoT Agent UL y Mosquitto)

Un proyecto de despliegue de servidor FIWARE con Orion Context Broker para la gestión de sensores IoT mediante MQTT y el protocolo Ultralight 2.0.

---

## 📋 Tabla de contenidos

- [Guía de Instalación](#-guía-de-instalación)
- [Conceptos clave](#-conceptos-clave-qué-es-cada-pieza)
- [Comandos del IoT Agent](#-comandos-del-iot-agent-puerto-4041)
- [Comandos de Orion Context Broker](#-comandos-de-orion-context-broker-puerto-1026)
- [Pruebas y Diagnóstico](#-pruebas-diagnostico-y-mantenimiento)

---

## 🚀 Guía de Instalación

### Requisitos previos

Antes de comenzar, asegúrate de tener instalados los siguientes componentes:

| Requisito | Versión | Comando de verificación |
|-----------|---------|--------------------------|
| **Docker Engine** | ≥ 20.10 | `docker --version` |
| **Docker Compose** | ≥ 2.0 (integrado en Docker Desktop) | `docker compose version` |

> **Nota:** En Windows, Docker Desktop incluye ambos componentes. Asegúrate de usar WSL 2 como backend.

### Pasos de instalación

1. **Clonar o descargar el proyecto**

   ```bash
   cd /ruta/al/directorio
   ```

2. **(Opcional) Verificar que los archivos necesarios existen**

   ```bash
   # Verifica los archivos principales
   ls -la docker-compose.yml Dockerfile package.json README.md
   ```

3. **Construir la imagen del dashboard**

   ```bash
   # Instala dependencias y construye la imagen Docker
   docker compose build webapp
   ```

4. **Iniciar el stack completo**

   ```bash
   # Levanta todos los servicios en segundo plano
   docker compose up -d
   ```

5. **Verificar el estado de los contenedores**

   ```bash
   # Lista los contenedores en ejecución
   docker compose ps
   ```

6. **Acceder al dashboard**

   Abre tu navegador y visita: `http://localhost:3000`

### Variables de configuración

Puedes personalizar el comportamiento del stack modificando el archivo `docker-compose.yml` o creando un archivo `.env`:

```bash
# Archivo .env (opcional)
ORION_URL=http://orion:1026
IOTA_URL=http://iot-agent:4041
FIWARE_SERVICE=openiot
IOTA_API_KEY=4jggokgpepnvsb2uv4s40d59ov
```

---

## 🧠 Conceptos clave: ¿Qué es cada pieza?

| Concepto | Dónde vive | Qué es y para qué sirve |
|-----------|---------|--------------------------|
| **Servicio (`Service Group`)** | IoT Agent (`4041`) | Es el grupo de configuración que vincula una **API Key** con un proyecto (`fiware-service: openiot`), un tipo de entidad por defecto (`MotionSensor`) y la dirección de Orion (`cbroker`). Permite que el IoT Agent sepa a qué cuenta pertenece un mensaje MQTT que llega con esa API Key. |
| **Dispositivo (`Device`)** | IoT Agent (`4041`) | Es la ficha técnica y de traducción del sensor físico (ej. `pir002`). Define cómo se identifica el hardware en MQTT (`device_id`), cómo se traducen sus claves cortas Ultralight (`p` $\rightarrow$ `presence`), sus datos fijos (`location: Pasillo`) y en qué entidad de Orion debe volcar la información. |
| **Entidad (`Entity`)** | Orion (`1026`) | Es la representación digital en tiempo real ("gemelo digital") del objeto en el Context Broker (`urn:ngsi-ld:MotionSensor:PIR002`). Guarda el último estado conocido de todos sus atributos (`presence`, `location`, `TimeInstant`) para que cualquier aplicación o dashboard pueda consultarlo. |

**Resumen del flujo de datos:**  
`Sensor físico (ESP32)` $\rightarrow$ publica en `Mosquitto (MQTT)` $\rightarrow$ `IoT Agent` valida el **Servicio** y traduce el **Dispositivo** $\rightarrow$ `Orion` crea o actualiza la **Entidad`.

---

## 🔌 Comandos del IoT Agent (Puerto `4041`)

### 4.1. Crear un grupo de servicios
Vincula una `apikey` con el tenant `openiot` y apunta al contenedor de Orion.
```bash
curl -iX POST 'http://localhost:4041/iot/services' \
  -H 'Content-Type: application/json' \
  -H 'fiware-service: openiot' \
  -H 'fiware-servicepath: /' \
  -d '{
    "services": [
      {
        "apikey": "4jggokgpepnvsb2uv4s40d59ov",
        "cbroker": "http://orion:1026",
        "entity_type": "MotionSensor",
        "resource": ""
      }
    ]
  }'
```

### 4.1.1. Crear un grupo de servicios con autoprovisionamiento
Permite que cualquier sensor nuevo que publique con esta `apikey` cree automáticamente su dispositivo y su entidad en Orion sin darlo de alta previamente en `/iot/devices`. Requiere definir `"resource": "/iot/d"`, los `attributes` por defecto y tener `IOTA_AUTOPROVISION=true` en el contenedor `iot-agent`.
```bash
curl -iX POST 'http://localhost:4041/iot/services' \
  -H 'Content-Type: application/json' \
  -H 'fiware-service: openiot' \
  -H 'fiware-servicepath: /' \
  -d '{
    "services": [
      {
        "apikey": "4jggokgpepnvsb2uv4s40d59ov",
        "cbroker": "http://orion:1026",
        "entity_type": "MotionSensor",
        "resource": "/iot/d",
        "attributes": [
          { "object_id": "p", "name": "presence", "type": "Boolean" }
        ]
      }
    ]
  }'
```
*(Nota: Para eliminar este servicio autoprovisionado, usa `resource=/iot/d` en la URL del `DELETE`).*

### 4.2. Ver todos los servicios creados
Lista las API Keys y configuraciones de servicio registradas.
```bash
curl -X GET 'http://localhost:4041/iot/services' \
  -H 'fiware-service: openiot' \
  -H 'fiware-servicepath: /'
```

### 4.3. Eliminar un grupo de servicios
Borra un servicio indicando su `resource` (normalmente vacío) y su `apikey` como parámetros de URL.
```bash
curl -iX DELETE 'http://localhost:4041/iot/services?resource=&apikey=4jggokgpepnvsb2uv4s40d59ov' \
  -H 'fiware-service: openiot' \
  -H 'fiware-servicepath: /'
```

### 4.4. Crear un dispositivo
Registra un sensor individual y mapea sus atributos Ultralight (`p`) a atributos NGSI (`presence`). Puedes añadir varios objetos dentro del array `"devices"` o lanzarlo de uno en uno para escalar.
```bash
curl -iX POST 'http://localhost:4041/iot/devices' \
  -H 'Content-Type: application/json' \
  -H 'fiware-service: openiot' \
  -H 'fiware-servicepath: /' \
  -d '{
    "devices": [
      {
        "device_id": "pir002",
        "entity_name": "urn:ngsi-ld:MotionSensor:PIR002",
        "entity_type": "MotionSensor",
        "transport": "MQTT",
        "attributes": [
          { "object_id": "p", "name": "presence", "type": "Boolean" }
        ],
        "static_attributes": [
          { "name": "model", "type": "Text", "value": "HC-SR501" },
          { "name": "location", "type": "Text", "value": "Pasillo" }
        ]
      }
    ]
  }'
```

### 4.5. Ver todos los dispositivos registrados
Muestra el inventario completo de sensores dados de alta en el IoT Agent.
```bash
curl -X GET 'http://localhost:4041/iot/devices' \
  -H 'fiware-service: openiot' \
  -H 'fiware-servicepath: /'
```

### 4.6. Ver un dispositivo concreto
Consulta la ficha de un único sensor sustituyendo `{device_id}` (por ejemplo, `pir002`).
```bash
curl -X GET 'http://localhost:4041/iot/devices/{device_id}' \
  -H 'fiware-service: openiot' \
  -H 'fiware-servicepath: /'
```

### 4.7. Actualizar un dispositivo existente
Permite modificar atributos (como cambiar `location` de `"Pasillo"` a `"Entrada"`) sin necesidad de borrar y recrear el dispositivo.
```bash
curl -iX PUT 'http://localhost:4041/iot/devices/{device_id}' \
  -H 'Content-Type: application/json' \
  -H 'fiware-service: openiot' \
  -H 'fiware-servicepath: /' \
  -d '{
    "static_attributes": [
      { "name": "model", "type": "Text", "value": "HC-SR501" },
      { "name": "location", "type": "Text", "value": "Entrada" }
    ]
  }'
```

### 4.8. Eliminar un dispositivo concreto
Borra el registro del sensor en el IoT Agent (no borra la entidad existente en Orion).
```bash
curl -iX DELETE 'http://localhost:4041/iot/devices/{device_id}' \
  -H 'fiware-service: openiot' \
  -H 'fiware-servicepath: /'
```

---

## 🌐 Comandos de Orion Context Broker (Puerto `1026`)

### 5.1. Ver todas las entidades (formato simplificado)
Devuelve un JSON limpio (`keyValues`) con los IDs y valores actuales de todas las entidades bajo `openiot`. *(Nota: Las entidades creadas desde el IoT Agent aparecen aquí tras recibir su primera lectura MQTT).*
```bash
curl -X GET 'http://localhost:1026/v2/entities?options=keyValues' \
  -H 'fiware-service: openiot' \
  -H 'fiware-servicepath: /'
```

### 5.2. Ver una entidad concreta
Consulta el estado de un único sensor en Orion usando su `entity_name` completo (ejemplo: `urn:ngsi-ld:MotionSensor:PIR002`).
```bash
curl -X GET 'http://localhost:1026/v2/entities/urn:ngsi-ld:MotionSensor:PIR002?options=keyValues' \
  -H 'fiware-service: openiot' \
  -H 'fiware-servicepath: /'
```

### 5.3. Filtrar entidades por tipo
Útil cuando tengas varios tipos de dispositivos (sensores PIR, relés, temperatura) y solo quieras listar los de un tipo concreto.
```bash
curl -X GET 'http://localhost:1026/v2/entities?type=MotionSensor&options=keyValues' \
  -H 'fiware-service: openiot' \
  -H 'fiware-servicepath: /'
```

### 5.4. Eliminar una entidad concreta
Borra la entidad del Context Broker (complemento necesario cuando eliminas un dispositivo en el IoT Agent y quieres limpiar también su estado).
```bash
curl -iX DELETE 'http://localhost:1026/v2/entities/urn:ngsi-ld:MotionSensor:PIR002' \
  -H 'fiware-service: openiot' \
  -H 'fiware-servicepath: /'
```

### 5.5. Suscribirse a cambios en Orion
Permite que Orion notifique automáticamente por HTTP (`POST`) a otra aplicación externa (Node-RED, backend propio, QuantumLeap) cada vez que cambie el atributo `presence`.
```bash
curl -iX POST 'http://localhost:1026/v2/subscriptions' \
  -H 'Content-Type: application/json' \
  -H 'fiware-service: openiot' \
  -H 'fiware-servicepath: /' \
  -d '{
    "description": "Notificar cambios de movimiento",
    "subject": {
      "entities": [{ "idPattern": ".*", "type": "MotionSensor" }],
      "condition": { "attrs": ["presence"] }
    },
    "notification": {
      "http": { "url": "http://tu-servidor-destino:8080/webhook" },
      "attrs": ["presence", "location"]
    }
  }'
```

### 5.6. Ver y eliminar suscripciones
Lista las suscripciones activas o elimina una concreta usando su `subscription_id`.
```bash
# Listar suscripciones
curl -X GET 'http://localhost:1026/v2/subscriptions' \
  -H 'fiware-service: openiot' \
  -H 'fiware-servicepath: /'

# Eliminar una suscripción
curl -iX DELETE 'http://localhost:1026/v2/subscriptions/{subscription_id}' \
  -H 'fiware-service: openiot' \
  -H 'fiware-servicepath: /'
```

---

## 🔧 Pruebas, Diagnostico y Mantenimiento

### 6.1. Simular envío de lectura desde un sensor (Mosquitto)
Publica un mensaje Ultralight 2.0 en el tópico del dispositivo. **Importante:** No incluir barra `/` al inicio del tópico para evitar el error `MEASURES-004`.
```bash
docker exec mosquitto mosquitto_pub -t "4jggokgpepnvsb2uv4s40d59ov/pir002/attrs" -m "p|true"
```

### 6.2. Escuchar en tiempo real todo el tráfico MQTT
Abre una consola de monitorización para ver exactamente qué tópicos y mensajes llegan al broker Mosquitto.
```bash
docker exec mosquitto mosquitto_sub -t "#" -v
```

### 6.3. Comprobar el estado (Healthcheck) de Orion y el IoT Agent
Devuelven la versión activa de cada servicio si están operativos.
```bash
curl -X GET 'http://localhost:1026/version'
curl -X GET 'http://localhost:4041/iot/about'
```

### 6.4. Comandos útiles de Docker Compose para FIWARE
```bash
# Ver logs en tiempo real del IoT Agent
docker compose logs -f --tail=30 iot-agent

# Reiniciar el IoT Agent (útil para recargar servicios/dispositivos en caché)
docker compose restart iot-agent

# Recrear solo Orion si queda bloqueado por un archivo PID tras un corte abrupto
docker compose rm -sf orion && docker compose up -d orion
```

---

## 📊 Arquitectura del sistema

```
┌─────────────────────────────────────────────────────────────────────┐
│                        Puerto 3000                                  │
│                    (Dashboard Web)                                  │
│                      server.js                                      │
│                                                                     │
│  ┌─────────────────┐  ┌─────────────────┐  ┌─────────────────┐      │
│  │     Client      │  │   Orion CB      │  │   IoT Agent UL  │      │
│  │   Navegador     │◄─│   Puerto 1026   │◄─│   Puerto 4041   │      │
│  │ (puerto 3000)   │  │  Context Broker │  │   (MQTT→UL)     │      │
│  └─────────────────┘  └─────────────────┘  └─────────────────┘      │
│                              │                                      │
│                              ▼                                      │
│                       ┌─────────────┐                               │
│                       │    Mongo    │                               │
│                       │ Puerto 27017│                               │
│                       └─────────────┘                               │
│                              │                                      │
│                              ▼                                      │
│                        ┌───────────┐                                │
│                        │ Mosquitto │                                │
│                        │ Puerto    │                                │
│                        │   1883    │                                │
│                        └───────────┘                                │
└─────────────────────────────────────────────────────────────────────┘
```

---

## 📁 Estructura del proyecto

```
FIWARE/
├── docker-compose.yml      # Definición de servicios Docker
├── Dockerfile              # Imagen del dashboard web
├── package.json            # Dependencias Node.js
├── server.js               # Servidor Express del dashboard
├── README.md               # Este archivo
├── .dockerignore           # Archivos a excluir de la imagen
├── mosquitto/
│   └── config/
│       └── mosquitto.conf  # Configuración del broker MQTT
└── public/
    ├── index.html          # Interfaz web
    ├── style.css           # Estilos CSS
    └── app.js              # Lógica JavaScript del cliente
```

---

## 🧪 Próximos pasos

1. Inicia los servicios: `docker compose up -d`
2. Accede al dashboard en `http://localhost:3000`
3. Simula un sensor: `docker exec mosquitto mosquitto_pub -t "4jggokgpepnvsb2uv4s40d59ov/pir002/attrs" -m "p|true"`
4. Observa la entidad creada en `http://localhost:1026/v2/entities?options=keyValues`
