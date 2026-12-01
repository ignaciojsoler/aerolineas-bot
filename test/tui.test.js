const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const EventEmitter = require('events');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { createStore } = require('../src/store');
const { parseKeyEvents } = require('../src/tui/keys');
const { renderScreen } = require('../src/tui/views');
const { visibleLength } = require('../src/tui/ansi');
const TuiApp = require('../src/tui/app');

function createFakeStream() {
    const emitter = new EventEmitter();
    emitter.isTTY = false;
    emitter.columns = 100;
    emitter.rows = 30;
    emitter.chunks = [];
    emitter.resume = () => {};
    emitter.pause = () => {};
    emitter.write = (data) => {
        emitter.chunks.push(String(data));
    };
    return emitter;
}

function createFakeBotService(store) {
    const emitter = new EventEmitter();
    return {
        on: (ev, fn) => emitter.on(ev, fn),
        off: (ev, fn) => emitter.off(ev, fn),
        init: () => {},
        destroy: () => {},
        getState: () => ({
            isSearching: false,
            progress: null,
            lastSearchAt: null,
            lastSearchDurationMs: null,
            lastFlights: [
                {
                    type: 'outbound',
                    route: 'ROS-BRC',
                    date: '2026-12-15',
                    departureTime: '08:45',
                    totalPrice: 54200,
                    seatsAvailable: 4,
                    lowAvailability: true,
                    stops: 0
                }
            ],
            lastScannedCount: 25,
            lastError: null,
            nextRunAt: store.getConfig().bot.cronEnabled ? new Date(Date.now() + 600000) : null
        }),
        runSearchNow: async () => ({ flights: [] })
    };
}

function createFakeLogger() {
    const emitter = new EventEmitter();
    return {
        disableConsole: () => {},
        enableConsole: () => {},
        getRecentLogs: () => [{ timestamp: '2026-12-01 16:00:00', level: 'info', message: 'Sistema listo' }],
        onLog: (fn) => emitter.on('log', fn),
        offLog: (fn) => emitter.off('log', fn)
    };
}

describe('Terminal UI Keys, Layout & Interactions', () => {
    it('parsea teclas especiales, atajos Ctrl y texto pegado', () => {
        const evs = parseKeyEvents(Buffer.from('\x1b[A\x1b[B\x1b[Z\t\r \x7f\x03hola'));
        assert.deepEqual(
            evs.map((e) => e.name),
            ['up', 'down', 'tab', 'tab', 'enter', 'space', 'backspace', 'c', 'char', 'char', 'char', 'char']
        );
        assert.equal(evs[2].shift, true);
        assert.equal(evs[7].ctrl, true);
    });

    it('renderiza todas las pestañas y modales respetando exactamente ancho y alto', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aerolineas-tui-render-'));
        const store = createStore(path.join(dir, 'bot-config.json'), {});
        const width = 96;
        const height = 28;

        for (let tab = 0; tab < 5; tab++) {
            const state = {
                activeTab: tab,
                config: store.getConfig(),
                botState: createFakeBotService(store).getState(),
                logs: [{ timestamp: '2026-12-01 16:00:00', level: 'info', message: 'Log de prueba' }],
                spinnerIdx: 0,
                savedPulseUntil: 0,
                toast: null,
                now: new Date(),
                resultsScroll: 0,
                airportCursor: { origins: 0, destinations: 0 },
                airportScroll: { origins: 0, destinations: 0 },
                filterQuery: '',
                filterActive: false,
                cronCursor: 0,
                emailCursor: 0,
                revealEmailPass: false,
                testingEmail: false,
                modal: null
            };
            const output = renderScreen(state, width, height);
            const lines = output.split('\n');
            assert.equal(lines.length, height, `Pestaña ${tab} debe tener exactamente ${height} filas`);
            lines.forEach((line, idx) => {
                assert.equal(visibleLength(line), width, `Pestaña ${tab} línea ${idx} debe medir ${width} columnas`);
            });
        }

        // Probar render de modales
        const modalState = {
            activeTab: 4,
            config: store.getConfig(),
            botState: createFakeBotService(store).getState(),
            logs: [],
            spinnerIdx: 0,
            savedPulseUntil: 0,
            toast: null,
            now: new Date(),
            resultsScroll: 0,
            airportCursor: { origins: 0, destinations: 0 },
            airportScroll: { origins: 0, destinations: 0 },
            filterQuery: '',
            filterActive: false,
            cronCursor: 0,
            emailCursor: 0,
            revealEmailPass: false,
            testingEmail: false,
            modal: { type: 'input', title: 'Key', description: 'Ingresa key', value: 'secreto123', masked: true, error: '' }
        };
        const modalLines = renderScreen(modalState, width, height).split('\n');
        assert.equal(modalLines.length, height);
        assert.equal(modalLines.some((l) => l.includes('secreto123')), false, 'La key debe renderizarse enmascarada');
        assert.equal(modalLines.some((l) => l.includes('••••••••••')), true);
    });

    it('permite tildar orígenes/destinos, ajustar cron/precio y activar email con key guardando todo', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aerolineas-tui-flow-'));
        const cfgPath = path.join(dir, 'bot-config.json');
        const store = createStore(cfgPath, {
            ORIGIN: 'ROS',
            DESTINATIONS: 'MDZ',
            MAX_PRICE: '60000'
        });

        const stdin = createFakeStream();
        const stdout = createFakeStream();
        const botService = createFakeBotService(store);
        const logger = createFakeLogger();

        const app = new TuiApp({
            store,
            botService,
            notifier: { sendTestEmail: async () => true },
            logger,
            stdin,
            stdout
        });

        app.start();

        // Verificar navegación con flechas ← / → entre pestañas y ↑ / ↓ en Resumen
        stdin.emit('data', '\x1b[B'); // Baja en Panel de Control (a Cron)
        assert.equal(app.state.dashboardCursor, 1);
        stdin.emit('data', '\x1b[C'); // Flecha derecha -> Orígenes (tab 1)
        assert.equal(app.state.activeTab, 1);
        stdin.emit('data', '\x1b[D'); // Flecha izquierda -> Resumen (tab 0)
        assert.equal(app.state.activeTab, 0);

        // Ir a pestaña Orígenes [2] con flecha derecha y tildar AEP (índice 1)
        stdin.emit('data', '\x1b[C');
        stdin.emit('data', '\x1b[B'); // Bajar a AEP
        stdin.emit('data', ' ');      // Tildar AEP
        assert.deepEqual(store.getConfig().search.origins, ['ROS', 'AEP']);

        // Ir a pestaña Destinos con flecha derecha, filtrar "brc" y tildar BRC
        stdin.emit('data', '\x1b[C');
        stdin.emit('data', '/');
        stdin.emit('data', 'brc\r');
        stdin.emit('data', ' ');
        assert.equal(store.getConfig().search.destinations.includes('BRC'), true);

        // Ir a Cron & Precio con flecha derecha, desactivar cron y subir umbral con '+'
        stdin.emit('data', '\x1b[C');
        stdin.emit('data', ' '); // Desactiva cron
        stdin.emit('data', '\x1b[B\x1b[B'); // Ir a Umbral de precio
        stdin.emit('data', '+'); // +5000
        stdin.emit('data', '\x1b[B\x1b[B\x1b[B'); // Ir a Concurrencia
        stdin.emit('data', '+'); // 4 -> 5
        assert.equal(store.getConfig().bot.cronEnabled, false);
        assert.equal(store.getConfig().bot.maxPrice, 65000);
        assert.equal(store.getConfig().bot.concurrency, 5);

        // Presionar 'e' para activar Email sin credenciales -> redirige a Email & Key
        stdin.emit('data', 'e');
        assert.equal(app.state.activeTab, 4);

        // Completar Email remitente, Key y Destinatario
        stdin.emit('data', '\rbot@gmail.com\r');
        stdin.emit('data', '\x1b[B\rmy-app-key-123456\r');
        stdin.emit('data', '\x1b[B\ralertas@gmail.com\r');

        const finalCfg = store.getConfig();
        assert.equal(finalCfg.email.user, 'bot@gmail.com');
        assert.equal(finalCfg.email.pass, 'my-app-key-123456');
        assert.equal(finalCfg.email.to, 'alertas@gmail.com');
        assert.equal(finalCfg.email.enabled, true);

        app.stop();

        // Verificar persistencia releyendo desde disco
        const reloadedStore = createStore(cfgPath, {});
        assert.deepEqual(reloadedStore.getConfig().search.origins, ['ROS', 'AEP']);
        assert.equal(reloadedStore.getConfig().bot.maxPrice, 65000);
        assert.equal(reloadedStore.getConfig().email.enabled, true);
    });
});
