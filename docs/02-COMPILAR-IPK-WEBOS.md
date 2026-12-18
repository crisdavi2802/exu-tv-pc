# 02 — Compilar el IPK para webOS (TV LG / webOS)

El IPK es un paquete Debian-style: `ar` con tres miembros:

```
debian-binary     -> "2.0\n"
control.tar.gz   -> ./control
data.tar.gz      -> ./usr/palm/applications/<id>/... (el contenido de la app)
```

`appinfo.json` define el id y la versión:

```json
{ "id": "com.tizenxuper.tv", "version": "1.24.4", "main": "index.html" }
```

## Opción A: con el SDK de webOS (recomendado)

Instala el CLI de webOS (`ares`):

```bash
npm install -g ares-cli   # o: npm i -g @webosose/ares-cli
```

Luego desde `exu-tv-desktop/app`:

```bash
ares-package . -o dist-ipk
```

Resultado: `dist-ipk/com.tizenxuper.tv_1.24.4_all.ipk`.

Instalar en un televisor (con devmode activado o modo webOS):

```bash
ares-install -d <IP-del-TV> dist-ipk/com.tizenxuper.tv_1.24.4_all.ipk
```

Si el SDK no está disponible, usa la Opción B (incluida `scripts/build-ipk.sh`).

## Opción B: sin SDK (incluido en `scripts/build-ipk.sh`)

```bash
cd exu-tv-desktop
bash ../scripts/build-ipk.sh
```

El script genera `exu-tv-desktop/dist-ipk/com.tizenxuper.tv_1.24.4_all.ipk`
sin instalar nada.

## Control de ejemplo

```text
Package: com.tizenxuper.tv
Version: 1.24.4
Section: misc
Priority: optional
Architecture: all
Installed-Size: 7371147
Maintainer: N/A <nobody@example.com>
Description: This is a webOS application.
webOS-Package-Format-Version: 2
```

## Detalles importantes

- El contenido de la app es el contenido de `app/` (index.html, js/, css/, assets/,
  data/, images/, icon.png, webos_icon_80.png, webos_icon_130.png, appinfo.json,
  config.xml).
- El id del paquete es el `id` de `appinfo.json` (`com.tizenxuper.tv`).
- El nombre del archivo sigue la convención `<id>_<version>_all.ipk`.
- El paquete ya venía en `ipk/` (`WebOSExuTV.ipk`, `TizenXuperTV_1.24.7_webos.ipk`,
  `com.webosflux.xuptertv.fidelity_3.1.116_all.ipk`). Copiar uno no es un nuevo build,
  solo son los IPK ya compilados por otros equipos.

## Verificar un IPK

```bash
ar t WebOSExuTV.ipk
# debian-binary, control.tar.gz, data.tar.gz
```

Un script de inspección está en `scripts/build-ipk.sh --check <ipk>`.

## Instalación en la TV

- Con devmode: `ares-install -d <tv> <ipk>`.
- O descargar el IPK por navegador y abrirlo en el TV (si el TV acepta instalación por
  navegador desde la webOS Store).
