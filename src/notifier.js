const nodemailer = require('nodemailer');
const config = require('./config');
const logger = require('./logger');

class Notifier {
    constructor() {
        this.transporter = nodemailer.createTransport({
            service: 'gmail',
            auth: {
                user: config.email.user,
                pass: config.email.pass
            }
        });
    }

    async sendNotification(flights) {
        if (!flights || flights.length === 0) {
            logger.info('No hay vuelos para notificar');
            return;
        }

        // Agrupar vuelos por ruta
        const flightsByRoute = flights.reduce((acc, flight) => {
            if (!acc[flight.route]) {
                acc[flight.route] = [];
            }
            acc[flight.route].push(flight);
            return acc;
        }, {});

        // Crear el contenido del email
        let emailContent = `
🚨 ¡ENCONTRAMOS VUELOS BARATOS! 🚨

Precio máximo configurado: ${new Intl.NumberFormat('es-AR', {
            style: 'currency',
            currency: 'ARS'
        }).format(config.bot.maxPrice)}

`;

        // Agregar vuelos agrupados por ruta
        Object.entries(flightsByRoute).forEach(([route, routeFlights]) => {
            emailContent += `\n📌 RUTA: ${route}\n`;
            routeFlights.forEach(flight => {
                emailContent += flight.formattedInfo;
            });
            emailContent += '\n';
        });

        // Agregar footer
        emailContent += `
-------------------
🔍 Búsqueda realizada: ${new Date().toLocaleString('es-AR')}
💡 Los precios pueden variar según disponibilidad
⚠️ Reserva rápido si encuentras un buen precio!

Para modificar la configuración de búsqueda, edita el archivo .env
`;

        const mailOptions = {
            from: config.email.user,
            to: config.email.to.split(','),
            subject: `🚨 ¡${flights.length} VUELOS BARATOS ENCONTRADOS! - ${new Date().toLocaleDateString('es-AR')}`,
            text: emailContent
        };

        try {
            await this.transporter.sendMail(mailOptions);
            logger.info(`Notificación enviada con ${flights.length} vuelos encontrados`);
            flights.forEach(flight => {
                logger.info(`- ${flight.route} | $${flight.totalPrice} | ${flight.seatsAvailable} asientos | ${flight.lowAvailability ? 'ÚLTIMAS PLAZAS' : 'DISPONIBLE'}`);
            });
        } catch (error) {
            logger.error('Error enviando notificación:', error);
            throw error;
        }
    }
}

module.exports = new Notifier(); 