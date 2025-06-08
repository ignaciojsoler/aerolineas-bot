# Aerolíneas Bot - Buscador de Vuelos

Una aplicación web moderna para buscar vuelos baratos en Aerolíneas Argentinas. Esta aplicación te permite buscar vuelos entre diferentes destinos y encontrar las mejores ofertas.

## Características

- 🔍 Búsqueda de vuelos en tiempo real
- 📅 Búsqueda por mes
- 🎯 Múltiples destinos
- 💰 Ordenamiento por precio
- 📱 Interfaz moderna y responsive
- 🔔 Notificaciones de precios bajos

## Tecnologías

- Next.js 14
- React 18
- TypeScript
- Chakra UI
- Axios
- Winston (logging)

## Requisitos

- Node.js 18 o superior
- npm 9 o superior

## Instalación

1. Clona el repositorio:
```bash
git clone https://github.com/yourusername/aerolineas-bot.git
cd aerolineas-bot
```

2. Instala las dependencias:
```bash
npm install
```

3. Crea un archivo `.env` en la raíz del proyecto con las siguientes variables:
```env
# Configuración de email (opcional, para notificaciones)
EMAIL_USER=tu_email@gmail.com
EMAIL_PASS=tu_contraseña_de_aplicación
EMAIL_TO=destinatario@email.com

# Configuración de búsqueda
ORIGIN=BUE
DESTINATIONS=MDZ,SLA,BRC,MDQ,RIO
MONTHS_TO_SEARCH=1,2,3
MAX_PRICE=70000
CHECK_INTERVAL=*/30 * * * *
```

## Desarrollo

Para iniciar el servidor de desarrollo:

```bash
npm run dev
```

La aplicación estará disponible en `http://localhost:3000`

## Producción

Para construir la aplicación para producción:

```bash
npm run build
npm start
```

## Estructura del Proyecto

```
aerolineas-bot/
├── src/
│   ├── app/                 # Next.js app directory
│   │   ├── api/            # API routes
│   │   └── page.tsx        # Página principal
│   ├── components/         # Componentes React
│   ├── hooks/             # Custom hooks
│   ├── lib/               # Utilidades y lógica de negocio
│   └── utils/             # Funciones de utilidad
├── public/                # Archivos estáticos
├── logs/                 # Logs de la aplicación
└── package.json
```

## Contribuir

1. Fork el repositorio
2. Crea una rama para tu feature (`git checkout -b feature/AmazingFeature`)
3. Commit tus cambios (`git commit -m 'Add some AmazingFeature'`)
4. Push a la rama (`git push origin feature/AmazingFeature`)
5. Abre un Pull Request

## Licencia

Este proyecto está bajo la Licencia MIT - ver el archivo [LICENSE](LICENSE) para más detalles.

## Disclaimer

Esta aplicación es solo para fines educativos. No está afiliada con Aerolíneas Argentinas y utiliza su API pública. Por favor, usa la aplicación de manera responsable y respeta los términos de servicio de Aerolíneas Argentinas. 