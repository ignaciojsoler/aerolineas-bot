const axios = require('axios');
const dayjs = require('dayjs');
const utc = require('dayjs/plugin/utc');
const timezone = require('dayjs/plugin/timezone');
require('dayjs/locale/es');
const store = require('./store');
const logger = require('./logger');

dayjs.extend(utc);
dayjs.extend(timezone);
dayjs.locale('es');

class FlightScraper {
    constructor() {
        const cfg = store.getConfig();
        this.api = axios.create({
            baseURL: cfg.api.baseUrl,
            headers: {
                'Content-Type': 'application/json',
                'Accept': 'application/json',
                'x-channel-id': 'WEB_AR'
            }
        });
        this.token = null;
        this.tokenExpiry = null;
        this.lastStats = {
            scannedOffers: 0,
            matchedCount: 0,
            routeRequests: 0
        };
    }

    async getAccessToken() {
        try {
            if (this.token && this.tokenExpiry && dayjs().isBefore(this.tokenExpiry)) {
                return this.token;
            }

            logger.info('Obteniendo token de acceso desde Aerolíneas Argentinas...');
            const response = await axios.get('https://www.aerolineas.com.ar/', { timeout: 20000 });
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

            logger.info('Token de acceso obtenido correctamente');
            return token;
        } catch (error) {
            logger.error(`Error obteniendo token de acceso: ${error.message}`);
            throw error;
        }
    }

    async ensureValidToken() {
        await this.getAccessToken();
    }

    async searchFlights({ onProgress } = {}) {
        const cfg = store.getConfig();
        const origins = cfg.search.origins || [];
        const destinations = cfg.search.destinations || [];
        const monthsToSearch = cfg.search.months && cfg.search.months.length > 0 ? cfg.search.months : [1];
        const maxPrice = cfg.bot.maxPrice;
        const onlyOneWay = Boolean(cfg.search.onlyOneWay);
        const adults = String(cfg.search.adults || 2);

        if (origins.length === 0) {
            throw new Error('Debes seleccionar al menos un aeropuerto de origen');
        }
        if (destinations.length === 0) {
            throw new Error('Debes seleccionar al menos un aeropuerto de destino');
        }

        this.api.defaults.baseURL = cfg.api.baseUrl;

        await this.ensureValidToken();

        const allFlights = [];
        let scannedOffers = 0;

        // Calcular total de combinaciones válidas para barra de progreso
        const validPairs = [];
        for (const origin of origins) {
            for (const destination of destinations) {
                if (origin !== destination) {
                    validPairs.push([origin, destination]);
                }
            }
        }

        const totalRequests = monthsToSearch.length * validPairs.length;
        let currentRequest = 0;

        const formatDate = (date) => date.format('YYYYMMDD');

        for (const monthsAhead of monthsToSearch) {
            let searchDate;
            if (monthsAhead === 0) {
                searchDate = dayjs();
            } else {
                searchDate = dayjs().add(monthsAhead, 'month').startOf('month');
            }
            const returnDate = searchDate.add(30, 'day');
            const monthLabel = searchDate.format('MMM YYYY');

            logger.info(`Buscando vuelos para ${searchDate.format('MMMM YYYY')} desde el día ${searchDate.format('DD')}`);

            for (const [origin, destination] of validPairs) {
                currentRequest += 1;
                if (typeof onProgress === 'function') {
                    onProgress({
                        current: currentRequest,
                        total: totalRequests,
                        origin,
                        destination,
                        monthLabel
                    });
                }

                try {
                    logger.info(`Consultando ${origin} -> ${destination} (${monthLabel})`);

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

                    const response = await this.api.get(`/flights/offers?${searchParams.toString()}`, { timeout: 20000 });

                    if (!response.data || !response.data.calendarOffers) {
                        logger.warn(`Sin ofertas para ${origin}-${destination} en ${monthLabel}`);
                        continue;
                    }

                    const outboundFlights = this.processFlights(
                        response.data.calendarOffers[0],
                        'outbound',
                        origin,
                        destination
                    );
                    scannedOffers += outboundFlights.length;
                    allFlights.push(...outboundFlights);

                    if (!onlyOneWay && response.data.calendarOffers[1]) {
                        const returnFlights = this.processFlights(
                            response.data.calendarOffers[1],
                            'return',
                            destination,
                            origin
                        );
                        scannedOffers += returnFlights.length;
                        allFlights.push(...returnFlights);
                    }
                } catch (error) {
                    logger.error(`Error buscando ${origin}-${destination} (${monthLabel}): ${error.message}`);
                }
            }
        }

        const affordableFlights = allFlights
            .filter((flight) => flight.totalPrice <= maxPrice)
            .sort((a, b) => a.totalPrice - b.totalPrice);

        this.lastStats = {
            scannedOffers,
            matchedCount: affordableFlights.length,
            routeRequests: totalRequests
        };

        return affordableFlights;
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
