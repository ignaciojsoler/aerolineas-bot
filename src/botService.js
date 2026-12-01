const EventEmitter = require('events');
const cron = require('node-cron');
const FlightScraper = require('./scraper');
const defaultNotifier = require('./notifier');
const defaultStore = require('./store');
const defaultLogger = require('./logger');
const { getNextCronRun } = require('./cronUtils');

class BotService extends EventEmitter {
    constructor({ store = defaultStore, scraper = new FlightScraper(), notifier = defaultNotifier, logger = defaultLogger } = {}) {
        super();
        this.store = store;
        this.scraper = scraper;
        this.notifier = notifier;
        this.logger = logger;

        this.cronTask = null;
        this.activeInterval = null;
        this.state = {
            isSearching: false,
            progress: null,
            lastSearchAt: null,
            lastSearchDurationMs: null,
            lastFlights: [],
            lastScannedCount: 0,
            lastError: null,
            nextRunAt: null
        };

        this._onConfigChange = (cfg) => {
            this.syncCron(cfg);
            this.emitState();
        };
        this.store.on('change', this._onConfigChange);
    }

    init() {
        const cfg = this.store.getConfig();
        this.syncCron(cfg);
        this.emitState();
    }

    getState() {
        return {
            ...this.state,
            lastFlights: [...this.state.lastFlights]
        };
    }

    emitState() {
        this.emit('state', this.getState());
    }

    syncCron(cfg = this.store.getConfig()) {
        const shouldRun = Boolean(cfg.bot.cronEnabled);
        const interval = cfg.bot.checkInterval;

        if (!shouldRun) {
            if (this.cronTask) {
                this.cronTask.stop();
                this.cronTask = null;
                this.activeInterval = null;
                this.logger.info('Cron detenido');
            }
            this.state.nextRunAt = null;
            return;
        }

        if (!cron.validate(interval)) {
            this.logger.error(`Expresión cron inválida: ${interval}`);
            this.state.nextRunAt = null;
            return;
        }

        if (this.cronTask && this.activeInterval === interval) {
            if (!this.state.nextRunAt) {
                this.state.nextRunAt = getNextCronRun(interval);
            }
            return;
        }

        if (this.cronTask) {
            this.cronTask.stop();
            this.cronTask = null;
        }

        this.activeInterval = interval;
        this.cronTask = cron.schedule(interval, () => {
            this.state.nextRunAt = getNextCronRun(interval);
            this.runSearchNow('cron');
        });
        this.state.nextRunAt = getNextCronRun(interval);
        this.logger.info(`Cron programado: ${interval}`);
    }

    async runSearchNow(trigger = 'manual') {
        if (this.state.isSearching) {
            this.logger.warn('Ya hay una búsqueda en curso');
            return { skipped: true };
        }

        const cfg = this.store.getConfig();
        if (cfg.search.origins.length === 0 || cfg.search.destinations.length === 0) {
            const msg = 'Selecciona al menos 1 origen y 1 destino antes de buscar';
            this.state.lastError = msg;
            this.logger.warn(msg);
            this.emitState();
            return { error: msg };
        }

        const startedAt = Date.now();
        this.state.isSearching = true;
        this.state.lastError = null;
        this.state.progress = { current: 0, total: 0, origin: '', destination: '', monthLabel: '' };
        this.emitState();

        try {
            this.logger.info(`Iniciando búsqueda (${trigger}) | Umbral: $${cfg.bot.maxPrice} | Workers: ${cfg.bot.concurrency || 4}x`);
            const flights = await this.scraper.searchFlights({
                onProgress: (progress) => {
                    this.state.progress = progress;
                    this.emitState();
                }
            });

            const stats = this.scraper.lastStats || { scannedOffers: flights.length, matchedCount: flights.length };
            this.state.lastFlights = flights;
            this.state.lastScannedCount = stats.scannedOffers || 0;
            this.state.lastSearchAt = new Date();
            this.state.lastSearchDurationMs = Date.now() - startedAt;

            if (flights.length > 0) {
                this.logger.info(`Encontrados ${flights.length} vuelos <= $${cfg.bot.maxPrice} (de ${this.state.lastScannedCount} ofertas)`);
                if (cfg.email.enabled) {
                    try {
                        await this.notifier.sendNotification(flights);
                    } catch (mailErr) {
                        this.state.lastError = `Búsqueda OK, error al enviar email: ${mailErr.message}`;
                    }
                }
            } else {
                this.logger.info(`Sin vuelos <= $${cfg.bot.maxPrice} (se revisaron ${this.state.lastScannedCount} ofertas)`);
            }

            return { flights, scannedOffers: this.state.lastScannedCount };
        } catch (error) {
            this.state.lastError = error.message;
            this.logger.error(`Error en búsqueda de vuelos: ${error.message}`);
            return { error: error.message };
        } finally {
            this.state.isSearching = false;
            this.state.progress = null;
            if (this.store.getConfig().bot.cronEnabled) {
                this.state.nextRunAt = getNextCronRun(this.store.getConfig().bot.checkInterval);
            }
            this.emitState();
        }
    }

    destroy() {
        this.store.off('change', this._onConfigChange);
        if (this.cronTask) {
            this.cronTask.stop();
            this.cronTask = null;
        }
    }
}

module.exports = BotService;
