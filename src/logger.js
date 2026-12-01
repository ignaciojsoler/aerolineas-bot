const fs = require('fs');
const path = require('path');
const EventEmitter = require('events');
const { Writable } = require('stream');
const winston = require('winston');

const logsDir = path.resolve(__dirname, '..', 'logs');
if (!fs.existsSync(logsDir)) {
    fs.mkdirSync(logsDir, { recursive: true });
}

const logEmitter = new EventEmitter();
const recentLogs = [];
const MAX_RECENT_LOGS = 250;

const memoryStream = new Writable({
    write(chunk, encoding, callback) {
        try {
            const raw = chunk.toString().trim();
            if (raw) {
                const parsed = JSON.parse(raw);
                const entry = {
                    timestamp: parsed.timestamp || new Date().toISOString().replace('T', ' ').slice(0, 19),
                    level: parsed.level || 'info',
                    message: parsed.message || String(raw)
                };
                recentLogs.push(entry);
                if (recentLogs.length > MAX_RECENT_LOGS) {
                    recentLogs.shift();
                }
                logEmitter.emit('log', entry);
            }
        } catch (err) {
            // Ignorar errores de parseo en buffer de logs
        }
        callback();
    }
});

const logger = winston.createLogger({
    level: 'info',
    format: winston.format.combine(
        winston.format.timestamp({
            format: 'YYYY-MM-DD HH:mm:ss'
        }),
        winston.format.errors({ stack: true }),
        winston.format.splat(),
        winston.format.json()
    ),
    defaultMeta: { service: 'aerolineas-bot' },
    transports: [
        new winston.transports.File({
            filename: path.join(logsDir, 'error.log'),
            level: 'error'
        }),
        new winston.transports.File({
            filename: path.join(logsDir, 'combined.log')
        }),
        new winston.transports.Stream({
            stream: memoryStream
        })
    ]
});

let consoleTransport = null;

logger.enableConsole = () => {
    if (consoleTransport) return;
    consoleTransport = new winston.transports.Console({
        format: winston.format.combine(
            winston.format.colorize(),
            winston.format.simple()
        )
    });
    logger.add(consoleTransport);
};

logger.disableConsole = () => {
    if (!consoleTransport) return;
    logger.remove(consoleTransport);
    consoleTransport = null;
};

logger.getRecentLogs = () => [...recentLogs];
logger.onLog = (fn) => logEmitter.on('log', fn);
logger.offLog = (fn) => logEmitter.off('log', fn);

module.exports = logger;
