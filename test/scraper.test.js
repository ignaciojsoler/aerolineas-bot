const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createStore } = require('../src/store');
const FlightScraper = require('../src/scraper');
const { runWithConcurrency } = FlightScraper;

function makeFakeJwt(expUnix) {
    const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64');
    const payload = Buffer.from(JSON.stringify({ exp: expUnix })).toString('base64');
    return `${header}.${payload}.sig`;
}

function makeOffer({ price, date = '2026-12-20', time = '10:00', flightNumber = 'AR1234' }) {
    return {
        leg: {
            totalDuration: 120,
            stops: 0,
            segments: [
                {
                    departure: `${date}T${time}:00`,
                    flightNumber,
                    airline: 'AR'
                }
            ]
        },
        offerDetails: {
            fare: { total: price, baseFare: price * 0.7, taxes: price * 0.3 },
            seatAvailability: { seats: 5, lowAvailability: false },
            cabinClass: 'Economy',
            fareBasis: 'TEST'
        }
    };
}

function createSilentLogger() {
    return {
        info: () => {},
        warn: () => {},
        error: () => {},
        debug: () => {}
    };
}

describe('FlightScraper Concurrency & Resilience', () => {
    it('runWithConcurrency respeta el límite de workers simultáneos', async () => {
        let inFlight = 0;
        let maxObserved = 0;
        const tasks = Array.from({ length: 12 }, (_, i) => i);

        const res = await runWithConcurrency(tasks, 4, async (n) => {
            inFlight += 1;
            maxObserved = Math.max(maxObserved, inFlight);
            await new Promise((r) => setTimeout(r, 15));
            inFlight -= 1;
            return n * 2;
        });

        assert.equal(maxObserved, 4);
        assert.deepEqual(res, tasks.map((n) => n * 2));
    });

    it('busca en paralelo con workers acotados, deduplica y reporta progreso', async () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aerolineas-scraper-'));
        const store = createStore(path.join(dir, 'bot-config.json'), {
            ORIGIN: 'ROS,AEP',
            DESTINATIONS: 'BRC,MDZ,USH',
            MONTHS_TO_SEARCH: '0,1',
            MAX_PRICE: '70000',
            ONLY_DESTINATIONS: 'true',
            SCRAPER_CONCURRENCY: '3'
        });

        const jwt = makeFakeJwt(Math.floor(Date.now() / 1000) + 3600);
        let inFlight = 0;
        let maxInFlight = 0;

        const fakeHttp = {
            get: async (url) => {
                assert.equal(url, 'https://www.aerolineas.com.ar/');
                return { data: `<script>window.__ACCESS_TOKEN__ = "${jwt}";</script>` };
            },
            create: () => ({
                defaults: { baseURL: '', headers: {} },
                get: async (reqUrl) => {
                    inFlight += 1;
                    maxInFlight = Math.max(maxInFlight, inFlight);
                    await new Promise((r) => setTimeout(r, 12));
                    inFlight -= 1;

                    // Devolver la misma oferta en ambos meses para probar deduplicación + ordenamiento
                    if (reqUrl.includes('ROS-BRC')) {
                        return {
                            data: {
                                calendarOffers: [
                                    [makeOffer({ price: 45000, date: '2026-12-22', flightNumber: 'AR1600' })]
                                ]
                            }
                        };
                    }
                    if (reqUrl.includes('AEP-USH')) {
                        return {
                            data: {
                                calendarOffers: [
                                    [
                                        makeOffer({ price: 62000, date: '2026-12-25', flightNumber: 'AR1880' }),
                                        makeOffer({ price: 95000, date: '2026-12-26', flightNumber: 'AR1882' })
                                    ]
                                ]
                            }
                        };
                    }
                    return { data: { calendarOffers: [[]] } };
                }
            })
        };

        const scraper = new FlightScraper({
            store,
            logger: createSilentLogger(),
            httpClient: fakeHttp,
            sleep: async () => {}
        });

        const progressEvents = [];
        const flights = await scraper.searchFlights({
            onProgress: (p) => progressEvents.push(p)
        });

        assert.equal(maxInFlight, 3);
        assert.equal(progressEvents[0].current, 0);
        assert.equal(progressEvents[progressEvents.length - 1].current, 12);
        assert.equal(progressEvents[progressEvents.length - 1].total, 12);

        // ROS-BRC (45k) y AEP-USH (62k) deduplicados entre los 2 meses; 95k filtrado por umbral
        assert.equal(flights.length, 2);
        assert.equal(flights[0].route, 'ROS-BRC');
        assert.equal(flights[0].totalPrice, 45000);
        assert.equal(flights[1].route, 'AEP-USH');
        assert.equal(flights[1].totalPrice, 62000);
    });

    it('usa single-flight al refrescar token en 401 y reintenta ante 429', async () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aerolineas-retry-'));
        const store = createStore(path.join(dir, 'bot-config.json'), {
            ORIGIN: 'ROS',
            DESTINATIONS: 'BRC,MDZ,USH,SLA',
            MONTHS_TO_SEARCH: '1',
            MAX_PRICE: '80000',
            ONLY_DESTINATIONS: 'true',
            SCRAPER_CONCURRENCY: '4'
        });

        const jwt1 = makeFakeJwt(Math.floor(Date.now() / 1000) + 3600);
        const jwt2 = makeFakeJwt(Math.floor(Date.now() / 1000) + 7200);
        let tokenFetchCount = 0;
        const attemptsByLeg = new Map();

        const fakeHttp = {
            get: async () => {
                tokenFetchCount += 1;
                await new Promise((r) => setTimeout(r, 15));
                const tok = tokenFetchCount === 1 ? jwt1 : jwt2;
                return { data: `<script>window.__ACCESS_TOKEN__ = "${tok}";</script>` };
            },
            create: () => {
                const instance = {
                    defaults: { baseURL: '', headers: {} },
                    get: async (reqUrl) => {
                        const leg = reqUrl.match(/leg=([A-Z]{3}-[A-Z]{3})/)?.[1] || 'UNK';
                        const count = (attemptsByLeg.get(leg) || 0) + 1;
                        attemptsByLeg.set(leg, count);

                        // Todos los workers reciben 401 en el primer intento con jwt1
                        if (instance.defaults.headers.Authorization === `Bearer ${jwt1}`) {
                            const err = new Error('Unauthorized');
                            err.response = { status: 401, headers: {} };
                            throw err;
                        }

                        // Simular 429 en el primer intento tras refresh para ROS-BRC
                        if (leg === 'ROS-BRC' && count === 2) {
                            const err = new Error('Too Many Requests');
                            err.response = { status: 429, headers: {} };
                            throw err;
                        }

                        return {
                            data: {
                                calendarOffers: [[makeOffer({ price: 50000, flightNumber: `AR-${leg}` })]]
                            }
                        };
                    }
                };
                return instance;
            }
        };

        const scraper = new FlightScraper({
            store,
            logger: createSilentLogger(),
            httpClient: fakeHttp,
            sleep: async () => {}
        });

        const flights = await scraper.searchFlights();

        // 1 fetch inicial + 1 único refresh compartido para los 4 workers en 401
        assert.equal(tokenFetchCount, 2);
        assert.equal(flights.length, 4);
    });
});
