# FIWARE Dashboard

Panel web (Node + Express, sin build ni frameworks) para tu stack FIWARE:

- **Lista** todas las entidades/dispositivos del Orion Context Broker.
- **Crea** dispositivos enviando la petición al **IoT Agent** (`POST /iot/devices`), nunca a Orion.
- **Tiempo real**: el servidor se suscribe a Orion (`/v2/subscriptions`); Orion avisa a `/notify` y el
  servidor reenvía cada cambio al navegador con Server-Sent Events. El atributo modificado se resalta.
- Al arrancar crea el *service group* del IoT Agent y la suscripción automáticamente.

## Requisitos
- Node.js 18 o superior (usa `fetch` nativo)
- Tu `docker-compose.yml` levantado (`docker compose up -d`)

## Ejecutar con Docker Compose (recomendado)
Todo el stack, incluido el panel, se levanta con un solo comando:
```bash
docker compose up -d --build
```
Abre http://localhost:3000. El servicio `webapp` se construye con el `Dockerfile` y habla con Orion y el
IoT Agent por la red interna de Docker (`NOTIFY_URL=http://webapp:3000/notify`), así que no hace falta
ningun ajuste de `host.docker.internal`. Si cambias el codigo, repite con `--build`.

`mosquitto/config/mosquitto.conf` es una configuracion minima (puerto 1883, acceso anonimo); sustituyela por la tuya si ya tienes una.

## Ejecutar solo Node en tu maquina (desarrollo)
```bash
npm install
npm start          # o: npm run dev  (reinicia al guardar)
```
Abre http://localhost:3000

## Importante: que Orion alcance a la app
Orion corre en Docker y debe poder llamar a `http://<tu app>:3000/notify`.
Por defecto se usa `http://host.docker.internal:3000/notify`. En **Linux** añade esto al servicio `orion`
de tu compose para que ese nombre resuelva:

```yaml
  orion:
    extra_hosts:
      - "host.docker.internal:host-gateway"
```
En Windows/macOS (Docker Desktop) ya funciona sin más. Puedes cambiarlo con `NOTIFY_URL`.

## Variables de entorno
| Variable | Por defecto |
|---|---|
| `PORT` | `3000` |
| `ORION_URL` | `http://localhost:1026` |
| `IOTA_URL` | `http://localhost:4041` |
| `NOTIFY_URL` | `http://host.docker.internal:3000/notify` |
| `ORION_INTERNAL_URL` | `http://orion:1026` (como ve Orion el IoT Agent) |
| `FIWARE_SERVICE` / `FIWARE_SERVICEPATH` | `openiot` / `/` |
| `IOTA_API_KEY` | `4jggokgpepnvsb2uv4s40d59ov` |

## Probar con MQTT
Crea un dispositivo en el formulario (por ejemplo `motion001`, atributo `m` → `motion`, Number) y publica:
```bash
mosquitto_pub -h localhost -t /4jggokgpepnvsb2uv4s40d59ov/motion001/attrs -m "m|1"
```
La entidad aparece/cambia en la tabla al instante.

## Estructura
```
server.js          API REST + SSE + arranque (service group y suscripción)
public/index.html  interfaz
public/app.js      lógica del navegador (EventSource)
public/style.css   estilos
```

## API
- `GET /api/devices` lista entidades de Orion
- `POST /api/devices` crea dispositivo en el IoT Agent
- `DELETE /api/devices/by-entity/:entityId` borra dispositivo (IoTA) y entidad (Orion)
- `GET /api/events` stream SSE
- `POST /notify` webhook de Orion
