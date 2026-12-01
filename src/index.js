const store = require('./store');
const logger = require('./logger');
const notifier = require('./notifier');
const BotService = require('./botService');
const TuiApp = require('./tui/app');

const args = process.argv.slice(2);
const isHeadless = args.includes('--headless') || process.env.HEADLESS === 'true';

const botService = new BotService({ store, notifier, logger });

if (isHeadless) {
    logger.enableConsole();
    logger.info('Iniciando Aerolíneas Bot en modo headless...');
    botService.init();

    if (store.getConfig().bot.cronEnabled) {
        logger.info(`Cron activo: ${store.getConfig().bot.checkInterval}`);
    } else {
        logger.warn('Cron desactivado en configuración');
    }

    botService.runSearchNow('startup');

    const shutdown = () => {
        logger.info('Deteniendo bot...');
        botService.destroy();
        process.exit(0);
    };
    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
} else {
    const app = new TuiApp({ store, botService, notifier, logger });

    const onFatal = (err) => {
        app.stop();
        console.error('Error inesperado en la UI:', err);
        process.exit(1);
    };

    process.on('SIGINT', () => app.stop(0));
    process.on('SIGTERM', () => app.stop(0));
    process.on('uncaughtException', onFatal);

    app.start();
}
