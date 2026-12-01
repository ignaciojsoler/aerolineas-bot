const fs = require('fs');
const path = require('path');
const EventEmitter = require('events');
const cron = require('node-cron');
require('dotenv').config();

const DEFAULT_CONFIG_PATH = path.resolve(__dirname, '..', 'data', 'bot-config.json');

function parseCsvCodes(value, fallback = []) {
    if (!value) return [...fallback];
    const items = String(value)
        .split(',')
        .map((item) => item.trim().toUpperCase())
        .filter(Boolean);
    return items.length > 0 ? Array.from(new Set(items)) : [...fallback];
}

function parseMonths(value, fallback = [0, 1, 2, 3]) {
    if (!value) return [...fallback];
    const nums = String(value)
        .split(',')
        .map((m) => parseInt(m.trim(), 10))
        .filter((n) => Number.isInteger(n) && n >= 0 && n <= 11);
    return nums.length > 0 ? Array.from(new Set(nums)).sort((a, b) => a - b) : [...fallback];
}

function parseBooleanEnv(value, defaultValue = false) {
    if (value === undefined || value === null || value === '') return defaultValue;
    const normalized = String(value).trim().toLowerCase();
    if (['true', '1', 'yes', 'si', 'on'].includes(normalized)) return true;
    if (['false', '0', 'no', 'off'].includes(normalized)) return false;
    return defaultValue;
}

function buildSeedConfig(env = process.env) {
    const emailUser = (env.EMAIL_USER || '').trim();
    const emailPass = (env.EMAIL_PASS || '').trim();
    const emailTo = (env.EMAIL_TO || '').trim();
    const hasCompleteEmail = Boolean(emailUser && emailPass && emailTo);

    const parsedMaxPrice = parseInt(env.MAX_PRICE || '70000', 10);
    const maxPrice = Number.isFinite(parsedMaxPrice) && parsedMaxPrice > 0 ? parsedMaxPrice : 70000;

    const rawInterval = (env.CHECK_INTERVAL || '*/30 * * * *').trim();
    const checkInterval = cron.validate(rawInterval) ? rawInterval : '*/30 * * * *';

    const parsedConcurrency = parseInt(env.SCRAPER_CONCURRENCY || '4', 10);
    const concurrency = Number.isInteger(parsedConcurrency) && parsedConcurrency >= 1 && parsedConcurrency <= 10
        ? parsedConcurrency
        : 4;

    return {
        email: {
            enabled: hasCompleteEmail,
            user: emailUser,
            pass: emailPass,
            to: emailTo
        },
        bot: {
            cronEnabled: true,
            checkInterval,
            maxPrice,
            concurrency
        },
        search: {
            origins: parseCsvCodes(env.ORIGIN, ['BUE']),
            destinations: parseCsvCodes(env.DESTINATIONS, ['MDZ', 'SLA', 'BRC', 'MDQ', 'RIO']),
            months: parseMonths(env.MONTHS_TO_SEARCH, [0, 1, 2, 3]),
            onlyOneWay: parseBooleanEnv(env.ONLY_DESTINATIONS, true),
            adults: 2,
            daysToSearch: parseInt(env.DAYS_TO_SEARCH || '30', 10) || 30,
            customAirports: []
        },
        api: {
            baseUrl: 'https://api.aerolineas.com.ar/v1'
        }
    };
}

function normalizeConfig(raw, seed) {
    const merged = {
        email: {
            enabled: typeof raw?.email?.enabled === 'boolean' ? raw.email.enabled : seed.email.enabled,
            user: typeof raw?.email?.user === 'string' ? raw.email.user : seed.email.user,
            pass: typeof raw?.email?.pass === 'string' ? raw.email.pass : seed.email.pass,
            to: typeof raw?.email?.to === 'string' ? raw.email.to : seed.email.to
        },
        bot: {
            cronEnabled: typeof raw?.bot?.cronEnabled === 'boolean' ? raw.bot.cronEnabled : seed.bot.cronEnabled,
            checkInterval: (typeof raw?.bot?.checkInterval === 'string' && cron.validate(raw.bot.checkInterval))
                ? raw.bot.checkInterval
                : seed.bot.checkInterval,
            maxPrice: Number.isFinite(Number(raw?.bot?.maxPrice)) && Number(raw.bot.maxPrice) > 0
                ? Math.round(Number(raw.bot.maxPrice))
                : seed.bot.maxPrice,
            concurrency: Number.isInteger(Number(raw?.bot?.concurrency)) && Number(raw?.bot?.concurrency) >= 1 && Number(raw?.bot?.concurrency) <= 10
                ? Number(raw.bot.concurrency)
                : seed.bot.concurrency
        },
        search: {
            origins: Array.isArray(raw?.search?.origins)
                ? Array.from(new Set(raw.search.origins.map((c) => String(c).trim().toUpperCase()).filter(Boolean)))
                : [...seed.search.origins],
            destinations: Array.isArray(raw?.search?.destinations)
                ? Array.from(new Set(raw.search.destinations.map((c) => String(c).trim().toUpperCase()).filter(Boolean)))
                : [...seed.search.destinations],
            months: Array.isArray(raw?.search?.months)
                ? Array.from(new Set(raw.search.months.map((m) => parseInt(m, 10)).filter((n) => Number.isInteger(n) && n >= 0 && n <= 11))).sort((a, b) => a - b)
                : [...seed.search.months],
            onlyOneWay: typeof raw?.search?.onlyOneWay === 'boolean'
                ? raw.search.onlyOneWay
                : seed.search.onlyOneWay,
            adults: Number.isInteger(Number(raw?.search?.adults)) && Number(raw.search.adults) >= 1 && Number(raw.search.adults) <= 9
                ? Number(raw.search.adults)
                : seed.search.adults,
            daysToSearch: Number.isInteger(Number(raw?.search?.daysToSearch)) && Number(raw.search.daysToSearch) > 0
                ? Number(raw.search.daysToSearch)
                : seed.search.daysToSearch,
            customAirports: Array.isArray(raw?.search?.customAirports)
                ? raw.search.customAirports
                    .filter((a) => a && a.code)
                    .map((a) => ({
                        code: String(a.code).trim().toUpperCase(),
                        name: String(a.name || 'Aeropuerto personalizado').trim(),
                        group: 'Personalizado'
                    }))
                : []
        },
        api: {
            baseUrl: raw?.api?.baseUrl || seed.api.baseUrl
        }
    };

    return merged;
}

function createStore(configPath = DEFAULT_CONFIG_PATH, env = process.env) {
    const emitter = new EventEmitter();
    const seed = buildSeedConfig(env);
    let currentConfig = normalizeConfig({}, seed);
    let lastSavedAt = null;

    function saveToDisk() {
        const dir = path.dirname(configPath);
        if (!fs.existsSync(dir)) {
            fs.mkdirSync(dir, { recursive: true });
        }
        const tempPath = `${configPath}.tmp`;
        fs.writeFileSync(tempPath, JSON.stringify(currentConfig, null, 2), 'utf8');
        fs.renameSync(tempPath, configPath);
        lastSavedAt = new Date();
    }

    function loadFromDisk() {
        if (fs.existsSync(configPath)) {
            try {
                const rawText = fs.readFileSync(configPath, 'utf8');
                const parsed = JSON.parse(rawText);
                currentConfig = normalizeConfig(parsed, seed);
                return;
            } catch (err) {
                currentConfig = normalizeConfig({}, seed);
            }
        } else {
            currentConfig = normalizeConfig({}, seed);
            saveToDisk();
        }
    }

    loadFromDisk();

    function cloneConfig() {
        return JSON.parse(JSON.stringify(currentConfig));
    }

    function commit(mutator) {
        const draft = cloneConfig();
        mutator(draft);
        currentConfig = normalizeConfig(draft, seed);
        saveToDisk();
        const snapshot = cloneConfig();
        emitter.emit('change', snapshot);
        return snapshot;
    }

    function hasValidEmailConfig(cfg = currentConfig) {
        return Boolean(
            cfg.email.user.trim() &&
            cfg.email.pass.trim() &&
            cfg.email.to.trim()
        );
    }

    return {
        configPath,
        on: (event, listener) => emitter.on(event, listener),
        off: (event, listener) => emitter.off(event, listener),
        getConfig: () => cloneConfig(),
        getLastSavedAt: () => lastSavedAt,
        hasValidEmailConfig: () => hasValidEmailConfig(currentConfig),

        reload() {
            loadFromDisk();
            const snapshot = cloneConfig();
            emitter.emit('change', snapshot);
            return snapshot;
        },

        toggleOrigin(code) {
            const upper = String(code).trim().toUpperCase();
            return commit((draft) => {
                const idx = draft.search.origins.indexOf(upper);
                if (idx >= 0) {
                    draft.search.origins.splice(idx, 1);
                } else {
                    draft.search.origins.push(upper);
                }
            });
        },

        setOrigins(codes) {
            return commit((draft) => {
                draft.search.origins = codes;
            });
        },

        toggleDestination(code) {
            const upper = String(code).trim().toUpperCase();
            return commit((draft) => {
                const idx = draft.search.destinations.indexOf(upper);
                if (idx >= 0) {
                    draft.search.destinations.splice(idx, 1);
                } else {
                    draft.search.destinations.push(upper);
                }
            });
        },

        setDestinations(codes) {
            return commit((draft) => {
                draft.search.destinations = codes;
            });
        },

        addCustomAirport(code, name) {
            const upper = String(code).trim().toUpperCase();
            if (!/^[A-Z]{3}$/.test(upper)) {
                throw new Error('El código IATA debe tener exactamente 3 letras (ej: COR)');
            }
            return commit((draft) => {
                const existing = draft.search.customAirports.find((a) => a.code === upper);
                if (existing) {
                    if (name && name.trim()) existing.name = name.trim();
                } else {
                    draft.search.customAirports.push({
                        code: upper,
                        name: (name && name.trim()) || 'Aeropuerto personalizado',
                        group: 'Personalizado'
                    });
                }
            });
        },

        toggleMonth(monthOffset) {
            const m = parseInt(monthOffset, 10);
            if (!Number.isInteger(m) || m < 0 || m > 11) return cloneConfig();
            return commit((draft) => {
                const idx = draft.search.months.indexOf(m);
                if (idx >= 0) {
                    draft.search.months.splice(idx, 1);
                } else {
                    draft.search.months.push(m);
                }
            });
        },

        setMaxPrice(price) {
            const num = Math.round(Number(price));
            if (!Number.isFinite(num) || num <= 0) {
                throw new Error('El umbral de precio debe ser un número mayor a 0');
            }
            return commit((draft) => {
                draft.bot.maxPrice = num;
            });
        },

        setFlightType(onlyOneWay) {
            return commit((draft) => {
                draft.search.onlyOneWay = Boolean(onlyOneWay);
            });
        },

        setAdults(adults) {
            const num = parseInt(adults, 10);
            if (!Number.isInteger(num) || num < 1 || num > 9) {
                throw new Error('La cantidad de adultos debe estar entre 1 y 9');
            }
            return commit((draft) => {
                draft.search.adults = num;
            });
        },

        setConcurrency(concurrency) {
            const num = parseInt(concurrency, 10);
            if (!Number.isInteger(num) || num < 1 || num > 10) {
                throw new Error('La concurrencia debe estar entre 1 y 10 workers');
            }
            return commit((draft) => {
                draft.bot.concurrency = num;
            });
        },

        setCronEnabled(enabled) {
            return commit((draft) => {
                draft.bot.cronEnabled = Boolean(enabled);
            });
        },

        setCheckInterval(interval) {
            const expr = String(interval || '').trim();
            if (!cron.validate(expr)) {
                throw new Error('Expresión cron inválida (ej: */30 * * * *)');
            }
            return commit((draft) => {
                draft.bot.checkInterval = expr;
            });
        },

        setEmailConfig({ enabled, user, pass, to }) {
            return commit((draft) => {
                if (typeof user === 'string') draft.email.user = user.trim();
                if (typeof pass === 'string') draft.email.pass = pass.trim();
                if (typeof to === 'string') draft.email.to = to.trim();
                if (typeof enabled === 'boolean') draft.email.enabled = enabled;
            });
        },

        setEmailEnabled(enabled) {
            return commit((draft) => {
                draft.email.enabled = Boolean(enabled);
            });
        }
    };
}

const defaultStore = createStore();

module.exports = defaultStore;
module.exports.createStore = createStore;
module.exports.buildSeedConfig = buildSeedConfig;
