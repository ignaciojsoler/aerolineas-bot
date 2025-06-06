const axios = require('axios');
const dayjs = require('dayjs');
const utc = require('dayjs/plugin/utc');
const timezone = require('dayjs/plugin/timezone');
const config = require('./config');
const logger = require('./logger');

// Configure dayjs plugins
dayjs.extend(utc);
dayjs.extend(timezone);
dayjs.locale('es');

class FlightScraper {
    constructor() {
        this.api = axios.create({
            baseURL: config.api.baseUrl,
            headers: {
                'Content-Type': 'application/json',
                'Accept': 'application/json',
                'x-channel-id': 'WEB_AR'
            }
        });
        this.token = null;
        this.tokenExpiry = null;
    }

    async getAccessToken() {
        try {
            // If we have a valid token, return it
            if (this.token && this.tokenExpiry && dayjs().isBefore(this.tokenExpiry)) {
                return this.token;
            }

            logger.info('Fetching new access token from Aerolineas website...');
            const response = await axios.get('https://www.aerolineas.com.ar/');
            const html = response.data;

            // Extract token using regex
            const tokenMatch = html.match(/window\.__ACCESS_TOKEN__\s*=\s*"([^"]+)"/);
            if (!tokenMatch || !tokenMatch[1]) {
                throw new Error('Could not find access token in response');
            }

            const token = tokenMatch[1];
            
            // Decode the JWT token to get expiration
            const tokenParts = token.split('.');
            if (tokenParts.length !== 3) {
                throw new Error('Invalid token format');
            }

            const payload = JSON.parse(Buffer.from(tokenParts[1], 'base64').toString());
            this.tokenExpiry = dayjs.unix(payload.exp);
            this.token = token;

            // Update the axios instance with the new token
            this.api.defaults.headers['Authorization'] = `Bearer ${token}`;
            
            logger.info('Successfully fetched new access token');
            return token;
        } catch (error) {
            logger.error('Error fetching access token:', error.message);
            throw error;
        }
    }

    async ensureValidToken() {
        await this.getAccessToken();
    }

    async searchFlights() {
        // Ensure we have a valid token before searching
        await this.ensureValidToken();
        
        const allFlights = [];
        const monthsToSearch = config.search.months || [1]; // Por defecto busca solo el próximo mes si no se especifica

        // Buscar vuelos para cada mes, origen y destino
        for (const monthsAhead of monthsToSearch) {
            let searchDate;
            if (monthsAhead === 0) {
                // Si es el mes actual, comenzar desde hoy
                searchDate = dayjs();
            } else {
                // Para meses futuros, comenzar desde el primer día del mes
                searchDate = dayjs().add(monthsAhead, 'month').startOf('month');
            }
            const returnDate = searchDate.add(30, 'day');

            logger.info(`Buscando vuelos para el mes de ${searchDate.format('MMMM YYYY')} desde el día ${searchDate.format('DD')}`);

            const formatDate = (date) => date.format('YYYYMMDD');

            for (const origin of config.search.origins) {
                for (const destination of config.search.destinations) {
                    if (origin === destination) continue; // Evitar buscar vuelos al mismo aeropuerto
                    try {
                        logger.info(`Buscando vuelos de ${origin} a ${destination} para ${searchDate.format('MMMM YYYY')}`);

                        const searchParams = new URLSearchParams({
                            adt: '2',
                            inf: '0',
                            chd: '0',
                            flexDates: 'true',
                            cabinClass: 'Economy',
                            flightType: process.env.ONLY_DESTINATIONS ? 'ONE_WAY' : 'ROUND_TRIP'
                        });

                        searchParams.append('leg', `${origin}-${destination}-${formatDate(searchDate)}`);
                        if (!process.env.ONLY_DESTINATIONS) {
                            searchParams.append('leg', `${destination}-${origin}-${formatDate(returnDate)}`);
                        }

                        const response = await this.api.get(`/flights/offers?${searchParams.toString()}`);
                        logger.debug('Payload:', `/flights/offers?${searchParams.toString()}`);

                        if (!response.data || !response.data.calendarOffers) {
                            logger.warn(`No se encontraron ofertas para ${origin}-${destination} en ${searchDate.format('MMMM YYYY')}`);
                            continue;
                        }

                        // Procesar vuelos de ida
                        const outboundFlights = this.processFlights(
                            response.data.calendarOffers[0],
                            'outbound',
                            origin,
                            destination
                        );

                        // Procesar vuelos de vuelta
                        const returnFlights = this.processFlights(
                            response.data.calendarOffers[1],
                            'return',
                            destination,
                            origin
                        );

                        allFlights.push(...outboundFlights, ...returnFlights);

                    } catch (error) {
                        logger.error(`Error buscando vuelos de ${origin} a ${destination} para ${searchDate.format('MMMM YYYY')}:`, error.message);
                        if (error.response) {
                            logger.error('Detalles del error:', error.response.data);
                        }
                    }
                }
            }
        }

        // Filtrar vuelos por precio máximo y ordenar por precio
        const affordableFlights = allFlights
            .filter(flight => flight.totalPrice <= config.bot.maxPrice)
            .sort((a, b) => a.totalPrice - b.totalPrice);

        return affordableFlights;
    }

    processFlights(calendarOffers, type, origin, destination) {
        if (!calendarOffers || !Array.isArray(calendarOffers)) return [];

        return calendarOffers
            .filter(offer => offer.leg && offer.offerDetails) // Filtrar ofertas válidas
            .map(offer => {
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

                // Log para debug
                logger.info(`Vuelo encontrado: ${origin}-${destination} | ${date} | ${departureTime} | $${totalPrice} | ${seatsAvailable} asientos | ${lowAvailability ? 'ÚLTIMAS PLAZAS' : 'DISPONIBLE'}`);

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
                    // Agregar información formateada para el email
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
        console.log('test: ', formatDateSimple(flight.date).toString());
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