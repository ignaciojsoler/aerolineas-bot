import 'dotenv/config';
import { fileURLToPath } from 'url';
import path from 'path';

const config = {
    email: {
        user: process.env.EMAIL_USER || '',
        pass: process.env.EMAIL_PASS || '',
        to: process.env.EMAIL_TO || '',
    },
    bot: {
        checkInterval: process.env.CHECK_INTERVAL || '*/30 * * * *', // Default: cada 30 minutos
        maxPrice: process.env.MAX_PRICE ? parseInt(process.env.MAX_PRICE) : null, // Opcional para modo AI
    },
    gemini: {
        apiKey: process.env.GEMINI_API_KEY || '',
    },
    search: {
        origins: (process.env.ORIGIN || 'BUE').split(','),
        destinations: (process.env.DESTINATIONS || 'MDZ,SLA,BRC,MDQ,RIO').split(','),
        daysToSearch: parseInt(process.env.DAYS_TO_SEARCH || '30'),
        months: (process.env.MONTHS_TO_SEARCH || '0,1,2,3').split(',').map(m => parseInt(m)), // Por defecto busca el mes actual y los próximos 3 meses
    },
    api: {
        baseUrl: 'https://api.aerolineas.com.ar/v1'
    }
};

// Validación básica de configuración
const validateConfig = () => {
    // Solo validar email si se está usando el modo automático (index.js)
    // En modo CLI, estas validaciones no son necesarias
    if (process.env.VALIDATE_EMAIL_CONFIG !== 'false') {
        if (!config.email.user || !config.email.pass || !config.email.to) {
            // Solo warning, no error fatal para permitir uso en modo CLI
            console.warn('Advertencia: Configuración de email incompleta. Necesaria para modo automático.');
        }
    }
    if (!config.search.destinations || config.search.destinations.length === 0) {
        // Solo warning para modo CLI
        console.warn('Advertencia: No se especificaron destinos en configuración. Usa CLI para búsquedas interactivas.');
    }
    if (!config.search.origins || config.search.origins.length === 0) {
        // Solo warning para modo CLI
        console.warn('Advertencia: No se especificaron orígenes en configuración. Usa CLI para búsquedas interactivas.');
    }
};

// Solo validar si no estamos en modo CLI
// En ESM, verificamos si el archivo actual es el punto de entrada
const currentFile = fileURLToPath(import.meta.url);
const mainFile = process.argv[1] ? path.resolve(process.argv[1]) : '';
const isMainModule = currentFile === mainFile;
if (!isMainModule || !process.argv.includes('cli')) {
    validateConfig();
}

export default config;
