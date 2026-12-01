const readline = require('readline');
const cron = require('node-cron');
const defaultStore = require('../store');
const defaultLogger = require('../logger');
const defaultNotifier = require('../notifier');
const { normalizeKeypress } = require('./keys');
const {
    TABS,
    renderScreen,
    getDashboardActions,
    getFilteredAirports,
    getCronSettingsItems,
    getEmailSettingsItems
} = require('./views');
const { CRON_PRESETS } = require('../cronUtils');
const { ESC, formatARS } = require('./ansi');

class TuiApp {
    constructor({
        store = defaultStore,
        botService,
        notifier = defaultNotifier,
        logger = defaultLogger,
        stdin = process.stdin,
        stdout = process.stdout
    }) {
        this.store = store;
        this.botService = botService;
        this.notifier = notifier;
        this.logger = logger;
        this.stdin = stdin;
        this.stdout = stdout;

        this.running = false;
        this.renderScheduled = false;
        this.tickTimer = null;

        this.state = {
            activeTab: 0,
            config: this.store.getConfig(),
            botState: this.botService.getState(),
            logs: this.logger.getRecentLogs(),
            spinnerIdx: 0,
            savedPulseUntil: 0,
            toast: null,
            now: new Date(),

            dashboardCursor: 0,
            resultsScroll: 0,
            airportCursor: { origins: 0, destinations: 0 },
            airportScroll: { origins: 0, destinations: 0 },
            filterQuery: '',
            filterActive: false,

            cronCursor: 0,
            emailCursor: 0,
            revealEmailPass: false,
            testingEmail: false,
            pendingEmailEnable: false,
            modal: null
        };

        this._onKeypress = (str, key) => {
            const ev = normalizeKeypress(str, key);
            if (!ev) return;
            this.handleKey(ev);
            if (this.running) {
                this.scheduleRender();
            }
        };
        this._onResize = () => this.scheduleRender();
        this._onConfigChange = (cfg) => {
            this.state.config = cfg;
            this.state.savedPulseUntil = Date.now() + 2000;
            this.scheduleRender();
        };
        this._onBotState = (botState) => {
            this.state.botState = botState;
            this.scheduleRender();
        };
        this._onLog = (entry) => {
            this.state.logs.push(entry);
            if (this.state.logs.length > 200) {
                this.state.logs.shift();
            }
            this.scheduleRender();
        };
    }

    start() {
        if (this.running) return;
        this.running = true;

        this.logger.disableConsole();
        this.store.on('change', this._onConfigChange);
        this.botService.on('state', this._onBotState);
        this.logger.onLog(this._onLog);

        readline.emitKeypressEvents(this.stdin);
        if (this.stdin.isTTY && typeof this.stdin.setRawMode === 'function') {
            this.stdin.setRawMode(true);
        }
        this.stdin.resume();
        this.stdin.on('keypress', this._onKeypress);
        this.stdout.on('resize', this._onResize);

        this.stdout.write(`${ESC}[?1049h${ESC}[?25l${ESC}[2J${ESC}[H`);

        this.botService.init();
        this.render();

        this.tickTimer = setInterval(() => {
            this.state.now = new Date();
            if (this.state.botState.isSearching) {
                this.state.spinnerIdx = (this.state.spinnerIdx + 1) % 4;
            }
            const hasActiveCron = this.state.config.bot.cronEnabled;
            const hasToast = this.state.toast && Date.now() < this.state.toast.expiresAt + 1500;
            const hasPulse = this.state.savedPulseUntil && Date.now() < this.state.savedPulseUntil + 1500;
            if (this.state.botState.isSearching || hasActiveCron || hasToast || hasPulse) {
                this.scheduleRender();
            }
        }, 1000);
    }

    stop(exitCode = null) {
        if (!this.running) return;
        this.running = false;

        if (this.tickTimer) {
            clearInterval(this.tickTimer);
            this.tickTimer = null;
        }

        this.stdin.off('keypress', this._onKeypress);
        this.stdout.off('resize', this._onResize);
        this.store.off('change', this._onConfigChange);
        this.botService.off('state', this._onBotState);
        this.logger.offLog(this._onLog);

        if (this.stdin.isTTY && typeof this.stdin.setRawMode === 'function') {
            try {
                this.stdin.setRawMode(false);
            } catch (err) {
                // Ignorar al cerrar
            }
        }
        this.stdin.pause();

        this.botService.destroy();

        this.stdout.write(`${ESC}[?25h${ESC}[?1049l`);

        if (exitCode !== null) {
            process.exit(exitCode);
        }
    }

    showToast(message, type = 'info', durationMs = 3500) {
        this.state.toast = {
            message,
            type,
            expiresAt: Date.now() + durationMs
        };
        this.scheduleRender();
    }

    scheduleRender() {
        if (!this.running || this.renderScheduled) return;
        this.renderScheduled = true;
        setImmediate(() => {
            this.renderScheduled = false;
            if (this.running) this.render();
        });
    }

    render() {
        const width = this.stdout.columns || 100;
        const height = this.stdout.rows || 30;
        this.state.now = new Date();
        const frame = renderScreen(this.state, width, height);
        this.stdout.write(`${ESC}[H${frame}${ESC}[J`);
    }

    handleKey(ev) {
        if (ev.ctrl && ev.name === 'c') {
            this.stop(0);
            return;
        }

        if (this.state.modal) {
            this.handleModalKey(ev);
            return;
        }

        const activeTabId = TABS[this.state.activeTab]?.id;

        if (this.state.filterActive && (activeTabId === 'origins' || activeTabId === 'destinations')) {
            if (ev.name === 'escape') {
                this.state.filterQuery = '';
                this.state.filterActive = false;
                this.state.airportCursor[activeTabId] = 0;
                return;
            }
            if (ev.name === 'enter') {
                this.state.filterActive = false;
                return;
            }
            if (ev.name === 'backspace') {
                this.state.filterQuery = this.state.filterQuery.slice(0, -1);
                this.state.airportCursor[activeTabId] = 0;
                return;
            }
            if (ev.name === 'char' || ev.name === 'space') {
                this.state.filterQuery += ev.char;
                this.state.airportCursor[activeTabId] = 0;
                return;
            }
            return;
        }

        // Atajos globales
        if (ev.name === 'char' && (ev.char === 'q' || ev.char === 'Q')) {
            this.stop(0);
            return;
        }

        if (ev.name === 'char' && ev.char === '?') {
            this.state.modal = { type: 'help' };
            return;
        }

        // Navegación entre pestañas con Tab, Shift+Tab, ← / → y 1-5
        if (ev.name === 'tab' || ev.name === 'left' || ev.name === 'right') {
            const back = (ev.name === 'tab' && ev.shift) || ev.name === 'left';
            const delta = back ? -1 : 1;
            this.switchTab((this.state.activeTab + delta + TABS.length) % TABS.length);
            return;
        }

        if (ev.name === 'char' && ['1', '2', '3', '4', '5'].includes(ev.char)) {
            this.switchTab(parseInt(ev.char, 10) - 1);
            return;
        }

        if (ev.name === 'char' && (ev.char === 's' || ev.char === 'S')) {
            this.triggerSearch();
            return;
        }

        if (ev.name === 'char' && (ev.char === 'c' || ev.char === 'C')) {
            this.toggleCron();
            return;
        }

        if (ev.name === 'char' && (ev.char === 'e' || ev.char === 'E')) {
            this.toggleEmail();
            return;
        }

        if (activeTabId === 'dashboard') {
            this.handleDashboardKey(ev);
        } else if (activeTabId === 'origins' || activeTabId === 'destinations') {
            this.handleChecklistKey(ev, activeTabId);
        } else if (activeTabId === 'cron') {
            this.handleCronKey(ev);
        } else if (activeTabId === 'email') {
            this.handleEmailKey(ev);
        }
    }

    switchTab(index) {
        this.state.activeTab = index;
        this.state.filterActive = false;
        this.state.filterQuery = '';
    }

    triggerSearch() {
        const cfg = this.store.getConfig();
        if (cfg.search.origins.length === 0 || cfg.search.destinations.length === 0) {
            this.showToast('Selecciona al menos 1 origen y 1 destino antes de buscar', 'warn');
            return;
        }
        if (this.state.botState.isSearching) {
            this.showToast('Ya hay una búsqueda en progreso', 'warn');
            return;
        }
        this.state.resultsScroll = 0;
        this.showToast('Iniciando búsqueda de vuelos...', 'info', 2500);
        this.botService.runSearchNow('manual').then((res) => {
            if (!this.running) return;
            if (res?.error) {
                this.showToast(res.error, 'error', 4500);
            } else if (res?.flights) {
                this.showToast(
                    res.flights.length > 0
                        ? `Encontrados ${res.flights.length} vuelos baratos`
                        : 'Búsqueda finalizada sin vuelos bajo el umbral',
                    res.flights.length > 0 ? 'info' : 'warn',
                    4000
                );
            }
        });
    }

    toggleCron() {
        const next = !this.state.config.bot.cronEnabled;
        this.store.setCronEnabled(next);
        this.showToast(
            next
                ? `Cron activado (${this.state.config.bot.checkInterval})`
                : 'Cron desactivado',
            next ? 'info' : 'warn'
        );
    }

    toggleEmail() {
        const current = this.state.config.email.enabled;
        if (!current && !this.store.hasValidEmailConfig()) {
            this.state.pendingEmailEnable = true;
            this.switchTab(4);
            const cfg = this.store.getConfig();
            if (!cfg.email.user) this.state.emailCursor = 1;
            else if (!cfg.email.pass) this.state.emailCursor = 2;
            else this.state.emailCursor = 3;
            this.showToast('Configura Email, Key (App Password) y Destinatarios para activar', 'warn', 4500);
            return;
        }
        const next = !current;
        this.store.setEmailEnabled(next);
        this.showToast(
            next ? 'Notificaciones por Email activadas' : 'Notificaciones por Email desactivadas',
            next ? 'info' : 'warn'
        );
    }

    handleDashboardKey(ev) {
        const actions = getDashboardActions(this.state.config, this.state.botState);
        const flightsCount = this.state.botState.lastFlights?.length || 0;
        const maxCursor = Math.max(0, actions.length + flightsCount - 1);

        if (ev.name === 'up') {
            this.state.dashboardCursor = Math.max(0, this.state.dashboardCursor - 1);
        } else if (ev.name === 'down') {
            this.state.dashboardCursor = Math.min(maxCursor, this.state.dashboardCursor + 1);
        } else if (ev.name === 'pageup') {
            this.state.dashboardCursor = Math.max(0, this.state.dashboardCursor - 8);
        } else if (ev.name === 'pagedown') {
            this.state.dashboardCursor = Math.min(maxCursor, this.state.dashboardCursor + 8);
        } else if (ev.name === 'home') {
            this.state.dashboardCursor = 0;
        } else if (ev.name === 'end') {
            this.state.dashboardCursor = maxCursor;
        } else if (ev.name === 'enter' || ev.name === 'space') {
            const act = actions[this.state.dashboardCursor];
            if (act?.id === 'search') this.triggerSearch();
            else if (act?.id === 'cron') this.toggleCron();
            else if (act?.id === 'email') this.toggleEmail();
            return;
        }

        // Mantener visible la fila de vuelo enfocada
        const flightIdx = this.state.dashboardCursor - actions.length;
        if (flightIdx >= 0) {
            if (flightIdx < this.state.resultsScroll) {
                this.state.resultsScroll = flightIdx;
            } else if (flightIdx >= this.state.resultsScroll + 6) {
                this.state.resultsScroll = flightIdx - 5;
            }
        } else {
            this.state.resultsScroll = 0;
        }
    }

    handleChecklistKey(ev, mode) {
        const items = getFilteredAirports(this.state, mode);
        const maxIdx = Math.max(0, items.length - 1);
        let cursor = Math.min(Math.max(0, this.state.airportCursor[mode] || 0), maxIdx);

        if (ev.name === 'up') {
            cursor = Math.max(0, cursor - 1);
            this.state.airportCursor[mode] = cursor;
        } else if (ev.name === 'down') {
            cursor = Math.min(maxIdx, cursor + 1);
            this.state.airportCursor[mode] = cursor;
        } else if (ev.name === 'pageup') {
            cursor = Math.max(0, cursor - 10);
            this.state.airportCursor[mode] = cursor;
        } else if (ev.name === 'pagedown') {
            cursor = Math.min(maxIdx, cursor + 10);
            this.state.airportCursor[mode] = cursor;
        } else if (ev.name === 'home') {
            this.state.airportCursor[mode] = 0;
        } else if (ev.name === 'end') {
            this.state.airportCursor[mode] = maxIdx;
        } else if (ev.name === 'space' || ev.name === 'enter') {
            const target = items[cursor];
            if (!target) return;
            if (mode === 'origins') {
                this.store.toggleOrigin(target.code);
            } else {
                this.store.toggleDestination(target.code);
            }
        } else if (ev.name === 'escape' && this.state.filterQuery) {
            this.state.filterQuery = '';
            this.state.airportCursor[mode] = 0;
        } else if (ev.name === 'char' && ev.char === '/') {
            this.state.filterActive = true;
        } else if (ev.name === 'char' && (ev.char === 'a' || ev.char === 'A')) {
            const current = mode === 'origins'
                ? this.state.config.search.origins
                : this.state.config.search.destinations;
            const merged = Array.from(new Set([...current, ...items.map((a) => a.code)]));
            if (mode === 'origins') this.store.setOrigins(merged);
            else this.store.setDestinations(merged);
            this.showToast(`Tildados ${items.length} aeropuertos`);
        } else if (ev.name === 'char' && (ev.char === 'n' || ev.char === 'N')) {
            const visibleSet = new Set(items.map((a) => a.code));
            const current = mode === 'origins'
                ? this.state.config.search.origins
                : this.state.config.search.destinations;
            const remaining = current.filter((c) => !visibleSet.has(c));
            if (mode === 'origins') this.store.setOrigins(remaining);
            else this.store.setDestinations(remaining);
            this.showToast('Aeropuertos destildados', 'warn');
        } else if (ev.name === 'char' && ev.char === '+') {
            this.openInputModal({
                title: 'Agregar Aeropuerto IATA',
                description: 'Ingresa código IATA de 3 letras (ej: COR o MIA - Nombre opcional):',
                value: '',
                onSubmit: (val) => {
                    const parts = val.trim().split(/\s*-\s*|\s+/);
                    const code = (parts[0] || '').toUpperCase();
                    const name = parts.slice(1).join(' ').trim();
                    this.store.addCustomAirport(code, name);
                    if (mode === 'origins') {
                        const list = this.store.getConfig().search.origins;
                        if (!list.includes(code)) this.store.toggleOrigin(code);
                    } else {
                        const list = this.store.getConfig().search.destinations;
                        if (!list.includes(code)) this.store.toggleDestination(code);
                    }
                    this.showToast(`Aeropuerto ${code} agregado y tildado`);
                }
            });
        }
    }

    handleCronKey(ev) {
        const items = getCronSettingsItems(this.state.config);
        const maxIdx = items.length - 1;
        let cursor = Math.min(Math.max(0, this.state.cronCursor), maxIdx);

        if (ev.name === 'up') {
            this.state.cronCursor = Math.max(0, cursor - 1);
            return;
        }
        if (ev.name === 'down') {
            this.state.cronCursor = Math.min(maxIdx, cursor + 1);
            return;
        }

        const item = items[cursor];
        if (!item) return;

        const isPlus = ev.name === 'char' && ev.char === '+';
        const isMinus = ev.name === 'char' && ev.char === '-';

        if (item.id === 'cronEnabled') {
            if (ev.name === 'space' || ev.name === 'enter') {
                this.toggleCron();
            }
            return;
        }

        if (item.id === 'checkInterval') {
            if (ev.name === 'enter' || ev.name === 'space') {
                const currentIdx = CRON_PRESETS.findIndex((p) => p.expr === this.state.config.bot.checkInterval);
                this.state.modal = {
                    type: 'cronPicker',
                    cursor: currentIdx >= 0 ? currentIdx : CRON_PRESETS.length
                };
            } else if (isPlus || isMinus) {
                const idx = CRON_PRESETS.findIndex((p) => p.expr === this.state.config.bot.checkInterval);
                const dir = isPlus ? 1 : -1;
                const nextIdx = idx < 0
                    ? 0
                    : (idx + dir + CRON_PRESETS.length) % CRON_PRESETS.length;
                this.store.setCheckInterval(CRON_PRESETS[nextIdx].expr);
                this.showToast(`Frecuencia: ${CRON_PRESETS[nextIdx].label}`);
            }
            return;
        }

        if (item.id === 'maxPrice') {
            if (isPlus || isMinus) {
                const delta = isPlus ? 5000 : -5000;
                const nextPrice = Math.max(5000, this.state.config.bot.maxPrice + delta);
                this.store.setMaxPrice(nextPrice);
                this.showToast(`Umbral: ${formatARS(nextPrice)}`);
            } else if (ev.name === 'enter' || ev.name === 'space') {
                this.openInputModal({
                    title: 'Umbral de Precio Máximo (ARS)',
                    description: 'Ingresa el precio máximo en pesos argentinos (ej: 75000):',
                    value: String(this.state.config.bot.maxPrice),
                    onSubmit: (val) => {
                        const clean = val.replace(/[^0-9]/g, '');
                        const num = parseInt(clean, 10);
                        this.store.setMaxPrice(num);
                        this.showToast(`Umbral actualizado a ${formatARS(num)}`);
                    }
                });
            }
            return;
        }

        if (item.id === 'onlyOneWay') {
            if (ev.name === 'space' || ev.name === 'enter') {
                const next = !this.state.config.search.onlyOneWay;
                this.store.setFlightType(next);
                this.showToast(next ? 'Modo: Solo Ida (ONE_WAY)' : 'Modo: Ida y Vuelta (ROUND_TRIP)');
            }
            return;
        }

        if (item.id === 'adults') {
            if (isPlus || isMinus) {
                const delta = isPlus ? 1 : -1;
                const next = Math.min(9, Math.max(1, this.state.config.search.adults + delta));
                this.store.setAdults(next);
            } else if (ev.name === 'enter' || ev.name === 'space') {
                this.openInputModal({
                    title: 'Pasajeros Adultos',
                    description: 'Ingresa cantidad de pasajeros adultos (1 a 9):',
                    value: String(this.state.config.search.adults),
                    onSubmit: (val) => {
                        this.store.setAdults(parseInt(val, 10));
                        this.showToast('Pasajeros actualizados');
                    }
                });
            }
            return;
        }

        if (item.id === 'concurrency') {
            if (isPlus || isMinus) {
                const delta = isPlus ? 1 : -1;
                const current = this.state.config.bot.concurrency || 4;
                const next = Math.min(10, Math.max(1, current + delta));
                this.store.setConcurrency(next);
                this.showToast(`Concurrencia: ${next}x workers`);
            } else if (ev.name === 'enter' || ev.name === 'space') {
                this.openInputModal({
                    title: 'Concurrencia del Scraper (1-10)',
                    description: 'Cantidad de consultas en paralelo (recomendado 4, máximo 10):',
                    value: String(this.state.config.bot.concurrency || 4),
                    onSubmit: (val) => {
                        const next = parseInt(val, 10);
                        this.store.setConcurrency(next);
                        this.showToast(`Concurrencia actualizada a ${next}x workers`);
                    }
                });
            }
            return;
        }

        if (item.id.startsWith('month:')) {
            if (ev.name === 'space' || ev.name === 'enter') {
                this.store.toggleMonth(item.monthOffset);
            }
        }
    }

    handleEmailKey(ev) {
        const items = getEmailSettingsItems(this.state);
        const maxIdx = items.length - 1;
        let cursor = Math.min(Math.max(0, this.state.emailCursor), maxIdx);

        if (ev.name === 'up') {
            this.state.emailCursor = Math.max(0, cursor - 1);
            return;
        }
        if (ev.name === 'down') {
            this.state.emailCursor = Math.min(maxIdx, cursor + 1);
            return;
        }
        if (ev.name === 'char' && (ev.char === 'v' || ev.char === 'V')) {
            this.state.revealEmailPass = !this.state.revealEmailPass;
            return;
        }
        if (ev.name === 'char' && (ev.char === 't' || ev.char === 'T')) {
            this.triggerTestEmail();
            return;
        }

        const item = items[cursor];
        if (!item) return;

        if (item.id === 'emailEnabled') {
            if (ev.name === 'space' || ev.name === 'enter') {
                this.toggleEmail();
            }
            return;
        }

        if (item.id === 'emailUser' && (ev.name === 'enter' || ev.name === 'space')) {
            this.openInputModal({
                title: 'Email Remitente (Gmail)',
                description: 'Ingresa la dirección Gmail desde la que se enviarán alertas:',
                value: this.state.config.email.user || '',
                onSubmit: (val) => {
                    const email = val.trim();
                    if (!email || !email.includes('@')) {
                        throw new Error('Ingresa un correo electrónico válido');
                    }
                    this.store.setEmailConfig({ user: email });
                    this.maybeFinishPendingEmailEnable();
                }
            });
            return;
        }

        if (item.id === 'emailPass' && (ev.name === 'enter' || ev.name === 'space')) {
            this.openInputModal({
                title: 'Key / App Password de Gmail',
                description: 'Ingresa tu Contraseña de Aplicación de Google (16 caracteres):',
                value: this.state.config.email.pass || '',
                masked: true,
                onSubmit: (val) => {
                    const pass = val.trim();
                    if (!pass) {
                        throw new Error('La Key / App Password no puede estar vacía');
                    }
                    this.store.setEmailConfig({ pass });
                    this.maybeFinishPendingEmailEnable();
                }
            });
            return;
        }

        if (item.id === 'emailTo' && (ev.name === 'enter' || ev.name === 'space')) {
            this.openInputModal({
                title: 'Destinatarios de Alertas',
                description: 'Correos destino separados por coma (ej: vos@gmail.com, otro@gmail.com):',
                value: this.state.config.email.to || '',
                onSubmit: (val) => {
                    const to = val.trim();
                    if (!to || !to.includes('@')) {
                        throw new Error('Ingresa al menos un correo destinatario válido');
                    }
                    this.store.setEmailConfig({ to });
                    this.maybeFinishPendingEmailEnable();
                }
            });
            return;
        }

        if (item.id === 'testEmail' && (ev.name === 'enter' || ev.name === 'space')) {
            this.triggerTestEmail();
        }
    }

    maybeFinishPendingEmailEnable() {
        if (this.state.pendingEmailEnable && this.store.hasValidEmailConfig()) {
            this.state.pendingEmailEnable = false;
            this.store.setEmailEnabled(true);
            this.showToast('Credenciales completas — Notificaciones por Email ACTIVADAS');
        } else {
            this.showToast('Configuración de email guardada');
        }
    }

    triggerTestEmail() {
        if (this.state.testingEmail) return;
        if (!this.store.hasValidEmailConfig()) {
            this.showToast('Completa Email remitente, Key y Destinatarios antes de probar', 'warn', 4000);
            return;
        }
        this.state.testingEmail = true;
        this.showToast('Verificando SMTP y enviando correo de prueba...', 'info', 5000);
        this.scheduleRender();

        this.notifier.sendTestEmail()
            .then(() => {
                if (!this.running) return;
                this.state.testingEmail = false;
                this.showToast('Email de prueba enviado correctamente', 'info', 4500);
            })
            .catch((err) => {
                if (!this.running) return;
                this.state.testingEmail = false;
                this.showToast(`Error SMTP: ${err.message}`, 'error', 6000);
            });
    }

    openInputModal({ title, description, value = '', masked = false, onSubmit }) {
        this.state.modal = {
            type: 'input',
            title,
            description,
            value: String(value),
            masked,
            error: '',
            onSubmit
        };
    }

    handleModalKey(ev) {
        const modal = this.state.modal;

        if (modal.type === 'help') {
            if (['escape', 'enter', 'space'].includes(ev.name) || (ev.name === 'char' && ev.char === '?')) {
                this.state.modal = null;
            }
            return;
        }

        if (modal.type === 'cronPicker') {
            const total = CRON_PRESETS.length + 1;
            if (ev.name === 'escape') {
                this.state.modal = null;
                return;
            }
            if (ev.name === 'up') {
                modal.cursor = Math.max(0, modal.cursor - 1);
                return;
            }
            if (ev.name === 'down') {
                modal.cursor = Math.min(total - 1, modal.cursor + 1);
                return;
            }
            if (ev.name === 'enter' || ev.name === 'space') {
                if (modal.cursor < CRON_PRESETS.length) {
                    const preset = CRON_PRESETS[modal.cursor];
                    this.store.setCheckInterval(preset.expr);
                    this.state.modal = null;
                    this.showToast(`Frecuencia actualizada: ${preset.label}`);
                } else {
                    this.openInputModal({
                        title: 'Expresión Cron Personalizada',
                        description: 'Formato de 5 campos (min hora día mes díaSem), ej: */15 * * * *',
                        value: this.state.config.bot.checkInterval,
                        onSubmit: (val) => {
                            const expr = val.trim();
                            if (!cron.validate(expr)) {
                                throw new Error('Expresión cron inválida (ej: */20 * * * *)');
                            }
                            this.store.setCheckInterval(expr);
                            this.showToast(`Cron actualizado: ${expr}`);
                        }
                    });
                }
            }
            return;
        }

        if (modal.type === 'input') {
            if (ev.name === 'escape') {
                this.state.modal = null;
                return;
            }
            if (ev.name === 'enter') {
                try {
                    modal.onSubmit(modal.value);
                    this.state.modal = null;
                } catch (err) {
                    modal.error = err.message;
                }
                return;
            }
            if (ev.name === 'backspace') {
                modal.value = modal.value.slice(0, -1);
                modal.error = '';
                return;
            }
            if (ev.ctrl && ev.name === 'u') {
                modal.value = '';
                modal.error = '';
                return;
            }
            if (ev.name === 'char' || ev.name === 'space') {
                modal.value += ev.char;
                modal.error = '';
            }
        }
    }
}

module.exports = TuiApp;
