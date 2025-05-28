require('dotenv').config();

const config = {
    email: {
        user: process.env.EMAIL_USER || '',
        pass: process.env.EMAIL_PASS || '',
        to: process.env.EMAIL_TO || '',
    },
    bot: {
        checkInterval: process.env.CHECK_INTERVAL || '*/30 * * * *', // Default: cada 30 minutos
        maxPrice: parseInt(process.env.MAX_PRICE || '70000'),
    },
    search: {
        origins: (process.env.ORIGIN || 'BUE').split(','),
        destinations: (process.env.DESTINATIONS || 'MDZ,SLA,BRC,MDQ,RIO').split(','),
        daysToSearch: parseInt(process.env.DAYS_TO_SEARCH || '30'),
        months: (process.env.MONTHS_TO_SEARCH || '1,2,3').split(',').map(m => parseInt(m)), // Por defecto busca los próximos 3 meses
    },
    api: {
        authToken: process.env.AEROLINEAS_AUTH_TOKEN || '',
        baseUrl: 'https://api.aerolineas.com.ar/v1'
    }
};

// Validación básica de configuración
const validateConfig = () => {
    if (!config.email.user || !config.email.pass || !config.email.to) {
        throw new Error('Faltan configuraciones de email. Por favor, configura EMAIL_USER, EMAIL_PASS y EMAIL_TO en el archivo .env');
    }
    if (!config.api.authToken) {
        logger.warn('No se encontró token de autorización de Aerolíneas. Algunas búsquedas podrían fallar.');
    }
    if (!config.search.destinations || config.search.destinations.length === 0) {
        throw new Error('Debes especificar al menos un destino en la configuración DESTINATIONS');
    }
    if (!config.search.origins || config.search.origins.length === 0) {
        throw new Error('Debes especificar al menos un origen en la configuración ORIGIN');
    }
    if (!config.search.months || config.search.months.length === 0) {
        throw new Error('Debes especificar al menos un mes en la configuración MONTHS_TO_SEARCH');
    }
};

validateConfig();

module.exports = config;

const funcion = () => {
    console.log('Esta es una función de ejemplo');
}