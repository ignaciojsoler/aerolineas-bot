const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createStore } = require('../src/store');

function createTempConfigPath() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aerolineas-bot-test-'));
    return path.join(dir, 'bot-config.json');
}

describe('Persistent Config Store', () => {
    it('siembra configuración inicial desde variables de entorno y persiste en disco', () => {
        const cfgPath = createTempConfigPath();
        const store = createStore(cfgPath, {
            ORIGIN: 'ros,aep',
            DESTINATIONS: 'mdz,brc,ush',
            MAX_PRICE: '85000',
            CHECK_INTERVAL: '*/15 * * * *',
            ONLY_DESTINATIONS: 'true',
            MONTHS_TO_SEARCH: '0,2'
        });

        const cfg = store.getConfig();
        assert.deepEqual(cfg.search.origins, ['ROS', 'AEP']);
        assert.deepEqual(cfg.search.destinations, ['MDZ', 'BRC', 'USH']);
        assert.equal(cfg.bot.maxPrice, 85000);
        assert.equal(cfg.bot.checkInterval, '*/15 * * * *');
        assert.equal(cfg.search.onlyOneWay, true);
        assert.deepEqual(cfg.search.months, [0, 2]);
        assert.equal(cfg.email.enabled, false);
        assert.equal(fs.existsSync(cfgPath), true);
    });

    it('recuerda orígenes, destinos, umbral, cron y email/key entre reinicios', () => {
        const cfgPath = createTempConfigPath();
        const store1 = createStore(cfgPath, {});

        store1.setOrigins(['ROS', 'COR']);
        store1.toggleOrigin('AEP');
        store1.setDestinations(['BRC', 'USH']);
        store1.toggleDestination('MDZ');
        store1.setMaxPrice(92500);
        store1.setCronEnabled(false);
        store1.setCheckInterval('0 */2 * * *');
        store1.setEmailConfig({
            enabled: true,
            user: 'bot@gmail.com',
            pass: 'abcd efgh ijkl mnop',
            to: 'dest1@gmail.com, dest2@gmail.com'
        });
        store1.addCustomAirport('BHI', 'Bahía Blanca');

        // Simular reinicio creando nueva instancia apuntando al mismo archivo
        const store2 = createStore(cfgPath, {});
        const reloaded = store2.getConfig();

        assert.deepEqual(reloaded.search.origins, ['ROS', 'COR', 'AEP']);
        assert.deepEqual(reloaded.search.destinations, ['BRC', 'USH', 'MDZ']);
        assert.equal(reloaded.bot.maxPrice, 92500);
        assert.equal(reloaded.bot.cronEnabled, false);
        assert.equal(reloaded.bot.checkInterval, '0 */2 * * *');
        assert.equal(reloaded.email.enabled, true);
        assert.equal(reloaded.email.user, 'bot@gmail.com');
        assert.equal(reloaded.email.pass, 'abcd efgh ijkl mnop');
        assert.equal(reloaded.email.to, 'dest1@gmail.com, dest2@gmail.com');
        assert.equal(store2.hasValidEmailConfig(), true);
        assert.equal(reloaded.search.customAirports.some((a) => a.code === 'BHI'), true);
    });

    it('valida entradas inválidas al modificar configuración', () => {
        const cfgPath = createTempConfigPath();
        const store = createStore(cfgPath, {});

        assert.throws(() => store.setMaxPrice(-100), /mayor a 0/);
        assert.throws(() => store.setCheckInterval('invalid cron'), /inválida/);
        assert.throws(() => store.addCustomAirport('AB', 'Corto'), /3 letras/);
        assert.throws(() => store.setAdults(0), /entre 1 y 9/);
        assert.throws(() => store.setConcurrency(11), /entre 1 y 10/);
    });
});
