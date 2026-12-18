# XuperTV Web (base 2.6.1 + despliegue web)

Base: servicio/UI de **XuperTV webOS/Desktop 2.6.1** (`service/` + `ui/`).
Objetivo: ejecutar en un servidor/IP y acceder desde navegador.

## Qué incluye (base XuperTV)
- Portal Magis/Xuper (`masnew`) con hosts, semillas, catálogo, detalle, búsqueda, resolve VOD/live.
- Fuentes extra integradas por el servicio: MovieZone, TvPlus, IPTV-org (fallback), Xtream (si se configura), videoteca/radio según servicio.
- Proxy/relay local para streams.

## Mejoras tomadas del enfoque Sup3rTB--Linux (para navegador/IP)
- Arranque simple con un solo comando (`node server.js`).
- Servidor web público en `0.0.0.0` (accesible por IP/LAN/VPS).
- UI estática servida por HTTP + proxy al servicio interno tokenizado.
- Reescritura de URLs de relay/servicio para que funcionen desde navegador remoto.

## Ejecutar local
```bash
npm install   # no hay dependencias, pero deja el proyecto listo
npm start
```
Abrir: `http://127.0.0.1:8080`

## Ejecutar en VPS / IP pública
```bash
# en el servidor
export PORT=8080
export HOST=0.0.0.0
node server.js
```
Luego abre: `http://IP_DEL_SERVIDOR:8080`

Recomendado:
- Abrir puerto `PORT` en firewall/security group.
- Poner HTTPS con Nginx/Caddy (reverse proxy) si será público.
- No exponer sin control: el servicio incluye credenciales/semillas embebidas del upstream original.

## Variables útiles
- `PORT` (default `8080`) puerto web público.
- `HOST` (default `0.0.0.0`).
- `XUPER_SERVICE_PORT` (default `8915`) servicio interno.
- `XUPER_RELAY_PORT` (default `8795`) relay interno.
- `XUPER_DATA_DIR` (default `./data-runtime`) datos/sesión/cache.
- `XUPER_SERVICE_TOKEN` (opcional) token fijo para el servicio interno.

## Estructura
- `server.js` — servidor web público + proxy + arranque del servicio.
- `service/` — backend XuperTV (base 2.6.1).
- `ui/` — UI web XuperTV.
- `data-runtime/` — runtime (se crea al iniciar).

## Nota
Este proyecto reutiliza la lógica/servicios del paquete XuperTV 2.6.1 como base. Revisa términos/licencias del upstream antes de distribuir públicamente.
