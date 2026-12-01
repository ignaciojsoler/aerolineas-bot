const cron = require('node-cron');

const CRON_PRESETS = [
    { label: 'Cada 5 minutos', expr: '*/5 * * * *' },
    { label: 'Cada 15 minutos', expr: '*/15 * * * *' },
    { label: 'Cada 30 minutos', expr: '*/30 * * * *' },
    { label: 'Cada 1 hora', expr: '0 * * * *' },
    { label: 'Cada 2 horas', expr: '0 */2 * * *' },
    { label: 'Cada 6 horas', expr: '0 */6 * * *' },
    { label: 'Cada 12 horas', expr: '0 */12 * * *' },
    { label: '1 vez al día (09:00)', expr: '0 9 * * *' }
];

function describeCron(expr) {
    const clean = String(expr || '').trim();
    const preset = CRON_PRESETS.find((p) => p.expr === clean);
    if (preset) return preset.label;
    if (!cron.validate(clean)) return `Inválido (${clean})`;

    const parts = clean.split(/\s+/);
    if (parts.length === 5) {
        const [min, hour, dom, mon, dow] = parts;
        if (/^\*\/(\d+)$/.test(min) && hour === '*' && dom === '*' && mon === '*' && dow === '*') {
            const n = parseInt(min.slice(2), 10);
            return `Cada ${n} min`;
        }
        if (/^\d+$/.test(min) && /^\*\/(\d+)$/.test(hour) && dom === '*' && mon === '*' && dow === '*') {
            const n = parseInt(hour.slice(2), 10);
            return `Cada ${n} h`;
        }
    }
    return `Cron: ${clean}`;
}

function matchField(field, value, minVal, maxVal) {
    if (field === '*') return true;
    const segments = field.split(',');
    for (const seg of segments) {
        let rangePart = seg;
        let step = 1;
        if (seg.includes('/')) {
            const [r, s] = seg.split('/');
            rangePart = r;
            step = parseInt(s, 10);
            if (!Number.isFinite(step) || step <= 0) continue;
        }

        if (rangePart === '*') {
            if ((value - minVal) % step === 0) return true;
            continue;
        }

        if (rangePart.includes('-')) {
            const [aStr, bStr] = rangePart.split('-');
            const a = parseInt(aStr, 10);
            const b = parseInt(bStr, 10);
            if (value >= a && value <= b && (value - a) % step === 0) return true;
            continue;
        }

        const exact = parseInt(rangePart, 10);
        if (exact === value) return true;
    }
    return false;
}

/**
 * Calcula la próxima ejecución aproximada de una expresión cron de 5 campos.
 */
function getNextCronRun(expr, fromDate = new Date()) {
    const clean = String(expr || '').trim();
    if (!cron.validate(clean)) return null;
    const parts = clean.split(/\s+/);
    if (parts.length !== 5) return null;

    const [minF, hourF, domF, monF, dowF] = parts;
    const cursor = new Date(fromDate.getTime());
    cursor.setSeconds(0, 0);
    cursor.setMinutes(cursor.getMinutes() + 1);

    // Buscar hasta 32 días hacia adelante (46080 minutos)
    const maxSteps = 46080;
    for (let i = 0; i < maxSteps; i++) {
        const minute = cursor.getMinutes();
        const hour = cursor.getHours();
        const dom = cursor.getDate();
        const month = cursor.getMonth() + 1;
        const dow = cursor.getDay();

        const dowMatch = matchField(dowF.replace(/7/g, '0'), dow, 0, 6);
        const domMatch = matchField(domF, dom, 1, 31);
        const dayMatch = (domF !== '*' && dowF !== '*')
            ? (domMatch || dowMatch)
            : (domMatch && dowMatch);

        if (
            matchField(minF, minute, 0, 59) &&
            matchField(hourF, hour, 0, 23) &&
            matchField(monF, month, 1, 12) &&
            dayMatch
        ) {
            return cursor;
        }

        cursor.setMinutes(cursor.getMinutes() + 1);
    }
    return null;
}

function formatCountdown(targetDate, now = new Date()) {
    if (!targetDate) return '--:--';
    const diffMs = Math.max(0, targetDate.getTime() - now.getTime());
    const totalSec = Math.floor(diffMs / 1000);
    const hours = Math.floor(totalSec / 3600);
    const mins = Math.floor((totalSec % 3600) / 60);
    const secs = totalSec % 60;
    if (hours > 0) {
        return `${hours}h ${String(mins).padStart(2, '0')}m`;
    }
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

module.exports = {
    CRON_PRESETS,
    describeCron,
    getNextCronRun,
    formatCountdown
};
