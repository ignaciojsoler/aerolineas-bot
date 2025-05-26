# Aerolíneas Bot

Bot para monitorear y encontrar vuelos baratos en Aerolíneas Argentinas.

## Características

- Búsqueda automática de vuelos en Aerolíneas Argentinas
- Notificaciones por email cuando se encuentran vuelos baratos
- Monitoreo periódico configurable
- Logging de actividades
- Configuración mediante variables de entorno

## Requisitos

- Node.js 16 o superior
- npm o yarn

## Instalación

1. Clonar el repositorio:
```bash
git clone https://github.com/tu-usuario/aerolineas-bot.git
cd aerolineas-bot
```

2. Instalar dependencias:
```bash
npm install
```

3. Configurar variables de entorno:
Crear un archivo `.env` en la raíz del proyecto con las siguientes variables:
```env
EMAIL_USER=tu_email@gmail.com
EMAIL_PASS=tu_contraseña_de_aplicacion
EMAIL_TO=email_destino@ejemplo.com
CHECK_INTERVAL=*/30 * * * *  # Ejemplo: cada 30 minutos
MAX_PRICE=50000  # Precio máximo en pesos para considerar un vuelo como "barato"
```

## Uso

Para iniciar el bot en modo desarrollo:
```bash
npm run dev
```

Para iniciar el bot en producción:
```bash
npm start
```

## Configuración

El bot se puede configurar mediante las siguientes variables de entorno:

- `EMAIL_USER`: Email del remitente (Gmail)
- `EMAIL_PASS`: Contraseña de aplicación de Gmail
- `EMAIL_TO`: Email del destinatario de las notificaciones
- `CHECK_INTERVAL`: Intervalo de verificación en formato cron
- `MAX_PRICE`: Precio máximo en pesos para considerar un vuelo como "barato"

## Notas

- Para usar Gmail, necesitas generar una "contraseña de aplicación" en la configuración de seguridad de tu cuenta de Google
- El bot utiliza Puppeteer para el web scraping, por lo que requiere una conexión estable a internet
- Se recomienda usar un servidor con Node.js para mantener el bot funcionando 24/7 