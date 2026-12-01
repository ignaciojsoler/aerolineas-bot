const nodemailer = require('nodemailer');
const store = require('./store');
const logger = require('./logger');

class Notifier {
    constructor() {
        this.transporter = null;
        this.lastAuthKey = null;
    }

    getTransporter(emailConfig) {
        const authKey = `${emailConfig.user}::${emailConfig.pass}`;
        if (!this.transporter || this.lastAuthKey !== authKey) {
            this.transporter = nodemailer.createTransport({
                service: 'gmail',
                auth: {
                    user: emailConfig.user,
                    pass: emailConfig.pass
                }
            });
            this.lastAuthKey = authKey;
        }
        return this.transporter;
    }

    async sendNotification(flights) {
        const cfg = store.getConfig();

        if (!cfg.email.enabled) {
            logger.info('Notificaciones por email desactivadas — omitiendo envío');
            return { sent: false, reason: 'disabled' };
        }

        if (!store.hasValidEmailConfig()) {
            logger.warn('Email activado pero faltan credenciales (EMAIL_USER / EMAIL_PASS / EMAIL_TO)');
            return { sent: false, reason: 'missing_credentials' };
        }

        if (!flights || flights.length === 0) {
            logger.info('No hay vuelos para notificar');
            return { sent: false, reason: 'no_flights' };
        }

        const flightsByRoute = flights.reduce((acc, flight) => {
            if (!acc[flight.route]) {
                acc[flight.route] = [];
            }
            acc[flight.route].push(flight);
            return acc;
        }, {});

        let emailContent = `
🚨 ¡ENCONTRAMOS VUELOS BARATOS! 🚨

Precio máximo configurado: ${new Intl.NumberFormat('es-AR', {
            style: 'currency',
            currency: 'ARS'
        }).format(cfg.bot.maxPrice)}

`;

        Object.entries(flightsByRoute).forEach(([route, routeFlights]) => {
            emailContent += `\n📌 RUTA: ${route}\n`;
            routeFlights.forEach((flight) => {
                emailContent += flight.formattedInfo;
            });
            emailContent += '\n';
        });

        emailContent += `
-------------------
🔍 Búsqueda realizada: ${new Date().toLocaleString('es-AR')}
💡 Los precios pueden variar según disponibilidad
⚠️ Reserva rápido si encuentras un buen precio!

Para modificar la configuración, abre la Terminal UI del bot.
`;

        const recipients = cfg.email.to
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean);

        const mailOptions = {
            from: cfg.email.user,
            to: recipients,
            subject: `🚨 ¡${flights.length} VUELOS BARATOS ENCONTRADOS! - ${new Date().toLocaleDateString('es-AR')}`,
            text: emailContent
        };

        try {
            const transporter = this.getTransporter(cfg.email);
            await transporter.sendMail(mailOptions);
            logger.info(`Notificación enviada a ${recipients.join(', ')} con ${flights.length} vuelos encontrados`);
            flights.forEach((flight) => {
                logger.info(`- ${flight.route} | $${flight.totalPrice} | ${flight.seatsAvailable} asientos | ${flight.lowAvailability ? 'ÚLTIMAS PLAZAS' : 'DISPONIBLE'}`);
            });
            return { sent: true, count: flights.length };
        } catch (error) {
            logger.error(`Error enviando notificación: ${error.message}`);
            throw error;
        }
    }

    async sendTestEmail() {
        const cfg = store.getConfig();
        if (!store.hasValidEmailConfig()) {
            throw new Error('Completa Email remitente, Key (App Password) y Destinatarios antes de probar.');
        }

        const transporter = this.getTransporter(cfg.email);
        await transporter.verify();

        const recipients = cfg.email.to
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean);

        await transporter.sendMail({
            from: cfg.email.user,
            to: recipients,
            subject: '✈️ Aerolíneas Bot - Prueba de notificación exitosa',
            text: [
                '¡Tu configuración de email para Aerolíneas Bot funciona correctamente!',
                '',
                `Remitente: ${cfg.email.user}`,
                `Destinatarios: ${recipients.join(', ')}`,
                `Umbral actual: ARS ${cfg.bot.maxPrice}`,
                `Fecha: ${new Date().toLocaleString('es-AR')}`
            ].join('\n')
        });

        logger.info(`Email de prueba enviado correctamente a ${recipients.join(', ')}`);
        return true;
    }
}

module.exports = new Notifier();
