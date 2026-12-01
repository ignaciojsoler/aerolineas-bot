const https = require('https');
const axios = require('axios');
const dayjs = require('dayjs');
const utc = require('dayjs/plugin/utc');
const timezone = require('dayjs/plugin/timezone');
require('dayjs/locale/es');
const defaultStore = require('./store');
const defaultLogger = require('./logger');

dayjs.extend(utc);
dayjs.extend(timezone);
dayjs.locale('es');

const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Ejecuta tareas asíncronas con un límite máximo de workers concurrentes.
 */
async function runWithConcurrency(tasks, concurrency, workerFn) {
    if (!tasks || tasks.length === 0) return [];
    const limit = Math.min(Math.max(1, concurrency), tasks.length);
    const results = new Array(tasks.length);
    let nextIndex = 0;

    async function worker() {
        while (true) {
            const currentIdx = nextIndex;
            nextIndex += 1;
            if (currentIdx >= tasks.length) break;
            results[currentIdx] = await workerFn(tasks[currentIdx], currentIdx);
        }
    }

    const workers = Array.from({ length: limit }, () => worker());
    await Promise.all(workers);
    return results;
}

class FlightScraper {
    constructor({ store = defaultStore, logger = defaultLogger, httpClient = axios, sleep = defaultSleep } = {}) {
        this.store = store;
        this.logger = logger;
        this.httpClient = httpClient;
        this.sleep = sleep;

        const cfg = this.store.getConfig();
        this.httpsAgent = new https.Agent({
            keepAlive: true,
            maxSockets: 10
        });
        this.api = this.httpClient.create({
            baseURL: cfg.api.baseUrl,
            httpsAgent: this.httpsAgent,
            headers: {
                'Content-Type': 'application/json',
                'Accept': 'application/json',
                'x-channel-id': 'WEB_AR'
            }
        });

        this.token = null;
        this.tokenExpiry = null;
        this._tokenPromise = null;
        this._cooldownUntil = 0;

        this.lastStats = {
            scannedOffers: 0,
            matchedCount: 0,
            routeRequests: 0
        };
    }

    isTokenValid() {
        return Boolean(
            this.token &&
            this.tokenExpiry &&
            dayjs().add(60, 'second').isBefore(this.tokenExpiry)
        );
    }

    async getAccessToken(forceRefresh = false) {
        if (!forceRefresh && this.isTokenValid()) {
            return this.token;
        }

        if (this._tokenPromise) {
            return this._tokenPromise;
        }

        this._tokenPromise = (async () => {
            try {
                this.logger.info('Obteniendo token de acceso desde Aerolíneas Argentinas...');
                const response = await this.httpClient.get('https://www.aerolineas.com.ar/', {
                    timeout: 20000,
                    httpsAgent: this.httpsAgent
                });
                const html = response.data;

                const tokenMatch = html.match(/window\.__ACCESS_TOKEN__\s*=\s*"([^"]+)"/);
                if (!tokenMatch || !tokenMatch[1]) {
                    throw new Error('No se encontró el token de acceso en la respuesta de Aerolíneas');
                }

                const token = tokenMatch[1];
                const tokenParts = token.split('.');
                if (tokenParts.length !== 3) {
                    throw new Error('Formato de token JWT inválido');
                }

                const payload = JSON.parse(Buffer.from(tokenParts[1], 'base64').toString());
                this.tokenExpiry = dayjs.unix(payload.exp);
                this.token = token;
                this.api.defaults.headers['Authorization'] = `Bearer ${token}`;

                this.logger.info('Token de acceso obtenido correctamente');
                return token;
            } catch (error) {
                this.logger.error(`Error obteniendo token de acceso: ${error.message}`);
                throw error;
            } finally {
                this._tokenPromise = null;
            }
        })();

        return this._tokenPromise;
    }

    async ensureValidToken() {
        await this.getAccessToken(false);
    }

    async waitCooldown() {
        const remaining = this._cooldownUntil - Date.now();
        if (remaining > 0) {
            await this.sleep(remaining);
        }
    }

    computeRetryDelayMs(error, attempt) {
        const retryAfterHeader = error?.response?.headers?.['retry-after'];
        if (retryAfterHeader) {
            const parsedSec = parseInt(retryAfterHeader, 10);
            if (Number.isFinite(parsedSec) && parsedSec > 0) {
                return Math.min(30000, parsedSec * 1000);
            }
        }
        const base = error?.response?.status === 429 ? 1500 : 600;
        const jitter = Math.floor(Math.random() * 400);
        return base * Math.pow(2, attempt) + jitter;
    }

    isRetryableError(error) {
        const status = error?.response?.status;
        if (status === 429 || status === 503 || status === 502 || status === 504) {
            return true;
        }
        const code = error?.code;
        return ['ECONNRESET', 'ETIMEDOUT', 'ECONNABORTED', 'EAI_AGAIN'].includes(code);
    }

    async fetchRouteWithRetry(task, searchParams, maxRetries = 2) {
        let refreshedAuth = false;

        for (let attempt = 0; attempt <= maxRetries; attempt++) {
            await this.waitCooldown();

            try {
                return await this.api.get(`/flights/offers?${searchParams.toString()}`, { timeout: 20000 });
            } catch (error) {
                const status = error?.response?.status;

                if (status === 401 && !refreshedAuth) {
                    refreshedAuth = true;
                    await this.getAccessToken(true);
                    continue;
                }

                if (attempt < maxRetries && this.isRetryableError(error)) {
                    const delayMs = this.computeRetryDelayMs(error, attempt);
                    if (status === 429) {
                        this._cooldownUntil = Math.max(this._cooldownUntil, Date.now() + delayMs);
                        this.logger.warn(`Rate limit (429) en ${task.origin}-${task.destination}; reintentando en ${delayMs}ms`);
                    }
                    await this.sleep(delayMs);
                    continue;
                }

                throw error;
            }
        }
        return null;
    }

    async searchFlights({ onProgress } = {}) {
        const cfg = this.store.getConfig();
        const origins = cfg.search.origins || [];
        const destinations = cfg.search.destinations || [];
        const monthsToSearch = cfg.search.months && cfg.search.months.length > 0 ? cfg.search.months : [1];
        const maxPrice = cfg.bot.maxPrice;
        const onlyOneWay = Boolean(cfg.search.onlyOneWay);
        const adults = String(cfg.search.adults || 2);
        const concurrency = Math.min(10, Math.max(1, Number(cfg.bot.concurrency) || 4));

        if (origins.length === 0) {
            throw new Error('Debes seleccionar al menos un aeropuerto de origen');
        }
        if (destinations.length === 0) {
            throw new Error('Debes seleccionar al menos un aeropuerto de destino');
        }

        this.api.defaults.baseURL = cfg.api.baseUrl;
        this.httpsAgent.maxSockets = Math.max(4, concurrency);
        this._cooldownUntil = 0;

        await this.ensureValidToken();

        const validPairs = [];
        for (const origin of origins) {
            for (const destination of destinations) {
                if (origin !== destination) {
                    validPairs.push([origin, destination]);
                }
            }
        }

        const formatDate = (date) => date.format('YYYYMMDD');
        const tasks = [];

        for (const monthsAhead of monthsToSearch) {
            const searchDate = monthsAhead === 0
                ? dayjs()
                : dayjs().add(monthsAhead, 'month').startOf('month');
            const returnDate = searchDate.add(30, 'day');
            const monthLabel = searchDate.format('MMM YYYY');

            for (const [origin, destination] of validPairs) {
                tasks.push({
                    origin,
                    destination,
                    searchDate,
                    returnDate,
                    monthLabel
                });
            }
        }

        const totalRequests = tasks.length;
        let completedRequests = 0;

        if (typeof onProgress === 'function') {
            onProgress({
                current: 0,
                total: totalRequests,
                origin: '',
                destination: '',
                monthLabel: ''
            });
        }

        this.logger.info(`Consultando ${totalRequests} rutas/meses con ${Math.min(concurrency, Math.max(1, totalRequests))} workers en paralelo...`);

        const taskResults = await runWithConcurrency(tasks, concurrency, async (task) => {
            const { origin, destination, searchDate, returnDate, monthLabel } = task;
            const flights = [];

            try {
                const searchParams = new URLSearchParams({
                    adt: adults,
                    inf: '0',
                    chd: '0',
                    flexDates: 'true',
                    cabinClass: 'Economy',
                    flightType: onlyOneWay ? 'ONE_WAY' : 'ROUND_TRIP'
                });

                searchParams.append('leg', `${origin}-${destination}-${formatDate(searchDate)}`);
                if (!onlyOneWay) {
                    searchParams.append('leg', `${destination}-${origin}-${formatDate(returnDate)}`);
                }

                const response = await this.fetchRouteWithRetry(task, searchParams);

                if (!response?.data?.calendarOffers) {
                    this.logger.warn(`Sin ofertas para ${origin}-${destination} en ${monthLabel}`);
                } else {
                    const outboundFlights = this.processFlights(
                        response.data.calendarOffers[0],
                        'outbound',
                        origin,
                        destination
                    );
                    flights.push(...outboundFlights);

                    if (!onlyOneWay && response.data.calendarOffers[1]) {
                        const returnFlights = this.processFlights(
                            response.data.calendarOffers[1],
                            'return',
                            destination,
                            origin
                        );
                        flights.push(...returnFlights);
                    }
                }
            } catch (error) {
                this.logger.error(`Error buscando ${origin}-${destination} (${monthLabel}): ${error.message}`);
            } finally {
                completedRequests += 1;
                if (typeof onProgress === 'function') {
                    onProgress({
                        current: completedRequests,
                        total: totalRequests,
                        origin,
                        destination,
                        monthLabel
                    });
                }
            }

            return flights;
        });

        const allFlights = taskResults.flat();
        const scannedOffers = allFlights.length;

        // Deduplicar ofertas solapadas por ventanas flexDates entre meses consecutivos
        const seenKeys = new Set();
        const uniqueAffordable = [];
        for (const flight of allFlights) {
            if (flight.totalPrice > maxPrice) continue;
            const dedupKey = `${flight.type}|${flight.route}|${flight.date}|${flight.flightNumber}|${flight.departureTime}|${flight.totalPrice}`;
            if (seenKeys.has(dedupKey)) continue;
            seenKeys.add(dedupKey);
            uniqueAffordable.push(flight);
        }

        uniqueAffordable.sort((a, b) => a.totalPrice - b.totalPrice);

        this.lastStats = {
            scannedOffers,
            matchedCount: uniqueAffordable.length,
            routeRequests: totalRequests
        };

        return uniqueAffordable;
    }

    processFlights(calendarOffers, type, origin, destination) {
        if (!calendarOffers || !Array.isArray(calendarOffers)) return [];

        return calendarOffers
            .filter((offer) => offer.leg && offer.offerDetails && offer.leg.segments && offer.leg.segments[0])
            .map((offer) => {
                const flight = offer.leg.segments[0];
                const offerDetails = offer.offerDetails;
                const totalPrice = offerDetails.fare.total;
                const departureTime = flight.departure.split('T')[1].substring(0, 5);
                const flightNumber = flight.flightNumber;
                const date = flight.departure.split('T')[0];
                const duration = offer.leg.totalDuration;
                const stops = offer.leg.stops;
                const airline = flight.airline;
                const seatsAvailable = offerDetails.seatAvailability.seats;
                const lowAvailability = offerDetails.seatAvailability.lowAvailability;
                const cabinClass = offerDetails.cabinClass;
                const fareBasis = offerDetails.fareBasis;
                const baseFare = offerDetails.fare.baseFare;
                const taxes = offerDetails.fare.taxes;

                return {
                    type,
                    route: `${origin}-${destination}`,
                    totalPrice,
                    departureTime,
                    flightNumber,
                    date,
                    origin,
                    destination,
                    duration,
                    stops,
                    airline,
                    seatsAvailable,
                    lowAvailability,
                    cabinClass,
                    fareBasis,
                    baseFare,
                    taxes,
                    formattedInfo: this.formatFlightInfo({
                        type,
                        route: `${origin}-${destination}`,
                        totalPrice,
                        departureTime,
                        date,
                        duration,
                        stops,
                        airline,
                        seatsAvailable,
                        lowAvailability,
                        cabinClass,
                        fareBasis
                    })
                };
            });
    }

    formatFlightInfo(flight) {
        const formatDateSimple = (dateStr) => {
            return dayjs(dateStr)
                .tz('America/Argentina/Buenos_Aires')
                .format('DD/MM/YYYY');
        };

        const formatPrice = (price) => {
            return new Intl.NumberFormat('es-AR', {
                style: 'currency',
                currency: 'ARS'
            }).format(price);
        };

        const formatDuration = (duration) => {
            const hours = Math.floor(duration / 60);
            const minutes = duration % 60;
            return `${hours}h ${minutes}m`;
        };

        const typeText = flight.type === 'outbound' ? 'IDA' : 'VUELTA';
        const stopsText = flight.stops === 0 ? 'DIRECTO' : `${flight.stops} ESCALA${flight.stops > 1 ? 'S' : ''}`;
        const availabilityText = flight.lowAvailability ? '⚠️ ÚLTIMAS PLAZAS' : '✅ DISPONIBLE';
        const cabinClassText = flight.cabinClass === 'Economy' ? 'Económica' : flight.cabinClass;
        const durationText = formatDuration(flight.duration);

        return `
🛫 VUELO DE ${typeText} - ${flight.route}
📅 ${formatDateSimple(flight.date)}
⏰ ${flight.departureTime}
💰 ${formatPrice(flight.totalPrice)}
✈️ ${flight.airline} - ${stopsText}
💺 ${flight.seatsAvailable} asientos disponibles
🕒 ${durationText}
🎫 Clase: ${cabinClassText} (${flight.fareBasis})
${availabilityText}
-------------------`;
    }
}

module.exports = FlightScraper;
module.exports.runWithConcurrency = runWithConcurrency;
