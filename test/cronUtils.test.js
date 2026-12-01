const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { describeCron, getNextCronRun, formatCountdown } = require('../src/cronUtils');

describe('Cron Utils', () => {
    it('describe expresiones cron comunes y personalizadas', () => {
        assert.equal(describeCron('*/30 * * * *'), 'Cada 30 minutos');
        assert.equal(describeCron('0 * * * *'), 'Cada 1 hora');
        assert.equal(describeCron('*/7 * * * *'), 'Cada 7 min');
    });

    it('calcula la próxima ejecución cron correctamente', () => {
        const base = new Date(2026, 11, 1, 16, 10, 25);
        const next = getNextCronRun('*/30 * * * *', base);
        assert.ok(next instanceof Date);
        assert.equal(next.getHours(), 16);
        assert.equal(next.getMinutes(), 30);
    });

    it('formatea la cuenta regresiva en mm:ss y horas', () => {
        const now = new Date(2026, 11, 1, 16, 0, 0);
        const in5m = new Date(now.getTime() + 5 * 60 * 1000 + 9 * 1000);
        const in2h = new Date(now.getTime() + 2 * 3600 * 1000 + 15 * 60 * 1000);
        assert.equal(formatCountdown(in5m, now), '05:09');
        assert.equal(formatCountdown(in2h, now), '2h 15m');
    });
});
