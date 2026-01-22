import 'dotenv/config';
import cron from 'node-cron';
import FlightScraper from './scraper.js';
import notifier from './notifier.js';
import logger from './logger.js';
import config from './config.js';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Crear directorio de logs si no existe
if (!fs.existsSync('logs')) {
    fs.mkdirSync('logs');
}

// Crear una instancia del scraper
const scraper = new FlightScraper();

// Función para verificar vuelos
async function checkFlights() {
    try {
        logger.info('Iniciando búsqueda de vuelos...');
        const flights = await scraper.searchFlights();
        
        if (flights.length > 0) {
            logger.info(`Se encontraron ${flights.length} vuelos por debajo de $${config.bot.maxPrice}`);
            await notifier.sendNotification(flights);
        } else {
            logger.info('No se encontraron vuelos por debajo del precio máximo configurado');
        }
    } catch (error) {
        logger.error('Error en la búsqueda de vuelos:', error);
    }
}

// Programar la búsqueda según el intervalo configurado
logger.info(`Programando búsqueda de vuelos cada ${config.bot.checkInterval}`);
cron.schedule(config.bot.checkInterval, checkFlights);

// Ejecutar una búsqueda inicial
checkFlights();
