require('dotenv').config();
const cron = require('node-cron');
const FlightScraper = require('./scraper');
const notifier = require('./notifier');
const logger = require('./logger');
const config = require('./config');

// Crear directorio de logs si no existe
const fs = require('fs');
const path = require('path');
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