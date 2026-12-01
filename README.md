# Aerolíneas Bot

Bot con **Terminal UI interactiva** para monitorear y encontrar vuelos baratos en Aerolíneas Argentinas.

## Características

- **UI de terminal interactiva** (navegación con teclado, pestañas, checklists y modales)
- **Múltiples orígenes y destinos** tildables/destildables, filtro rápido (`/`) y soporte para códigos IATA personalizados (`+`)
- **Umbral de precio máximo** editable en tiempo real
- **Cron configurable**: activar/desactivar búsqueda automática con presets o expresión cron personalizada y cuenta regresiva en vivo
- **Notificaciones por Email (Gmail)**: activar/desactivar, configurar remitente, **Key / App Password** (enmascarada) y destinatarios, con prueba de envío SMTP integrada
- **Persistencia automática**: todas las configuraciones se guardan en `data/bot-config.json` y se recuerdan en cada inicio
- **Modo headless** opcional (`npm run headless`) para servidores sin UI

## Requisitos

- Node.js 18 o superior
- npm

## Instalación

```bash
npm install
```

Opcionalmente, podés copiar `.env.example` a `.env` para precargar valores iniciales en el primer arranque.

## Uso

Iniciar la Terminal UI:

```bash
npm start
```

Iniciar en modo headless (sin UI interactiva):

```bash
npm run headless
```

Ejecutar pruebas:

```bash
npm test
```

## Atajos de teclado en la UI

- `1` - `5` / `←` `→` / `Tab`: Cambiar entre pestañas (*Resumen*, *Orígenes*, *Destinos*, *Cron & Precio*, *Email & Key*)
- `↑` / `↓`: Mover cursor por opciones, aeropuertos o resultados
- `Space` / `Enter`: Tildar, destildar, ejecutar acción o editar opción
- `+` / `-`: Ajuste rápido de valores (umbral de precio, frecuencia, pasajeros) en *Cron & Precio*
- `/`: Filtrar aeropuertos por código o ciudad
- `A` / `N`: Tildar todos / destildar todos (en listas de aeropuertos)
- `+`: Agregar código IATA personalizado
- `S`: Ejecutar búsqueda manual ahora
- `C`: Activar / desactivar Cron
- `E`: Activar / desactivar Email
- `V` / `T`: Mostrar/ocultar Key y enviar email de prueba (en pestaña *Email & Key*)
- `?`: Ver ayuda
- `Q` / `Ctrl+C`: Salir

## Notas sobre Gmail (Key / App Password)

Para activar las notificaciones por Gmail necesitás generar una **Contraseña de aplicación** (16 caracteres) en la configuración de seguridad de tu cuenta de Google (`myaccount.google.com/apppasswords`) e ingresarla en la pestaña **[5] Email & Key**.
