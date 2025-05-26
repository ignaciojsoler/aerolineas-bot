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
                'Authorization': `Bearer ${config.api.authToken}`,
                'Content-Type': 'application/json',
                'Accept': 'application/json',
                'x-channel-id': 'WEB_AR'
            }
        });
    }

    async searchFlights() {
        const allFlights = [];
        const monthsToSearch = config.search.months || [1]; // Por defecto busca solo el próximo mes si no se especifica

        // Buscar vuelos para cada mes y destino
        for (const monthsAhead of monthsToSearch) {
            const searchDate = dayjs().add(monthsAhead, 'month').startOf('month');
            const returnDate = searchDate.add(30, 'day');

            logger.info(`Buscando vuelos para el mes de ${searchDate.format('MMMM YYYY')}`);

            // Formatear fechas para la API
            const formatDate = (date) => {
                return date.format('YYYYMMDD');
            };

            // Buscar vuelos para cada destino en este mes
            for (const destination of config.search.destinations) {
                try {
                    logger.info(`Buscando vuelos de ${config.search.origin} a ${destination} para ${searchDate.format('MMMM YYYY')}`);
                    
                    // Construir los parámetros de búsqueda
                    const searchParams = new URLSearchParams({
                        adt: '2',  // Adultos
                        inf: '0',  // Infantes
                        chd: '0',  // Niños
                        flexDates: 'true',
                        cabinClass: 'Economy',
                        flightType: process.env.ONLY_DESTINATIONS ? 'ONE_WAY' : 'ROUND_TRIP'
                    });

                    // Agregar los legs como parámetros separados
                    searchParams.append('leg', `${config.search.origin}-${destination}-${formatDate(searchDate)}`);
                    if (!process.env.ONLY_DESTINATIONS) {
                        searchParams.append('leg', `${destination}-${config.search.origin}-${formatDate(returnDate)}`);
                    }

                    const response = await this.api.get(`/flights/offers?${searchParams.toString()}`);
                    logger.debug('Payload:', `/flights/offers?${searchParams.toString()}`);

                    if (!response.data || !response.data.calendarOffers) {
                        logger.warn(`No se encontraron ofertas para ${config.search.origin}-${destination} en ${searchDate.format('MMMM YYYY')}`);
                        continue;
                    }

                    // Procesar vuelos de ida
                    const outboundFlights = this.processFlights(
                        response.data.calendarOffers[0],
                        'outbound',
                        config.search.origin,
                        destination
                    );

                    // Procesar vuelos de vuelta
                    const returnFlights = this.processFlights(
                        response.data.calendarOffers[1],
                        'return',
                        destination,
                        config.search.origin
                    );

                    // Agregar los vuelos encontrados al array general
                    allFlights.push(...outboundFlights, ...returnFlights);

                } catch (error) {
                    logger.error(`Error buscando vuelos a ${destination} para ${searchDate.format('MMMM YYYY')}:`, error.message);
                    if (error.response) {
                        logger.error('Detalles del error:', error.response.data);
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
                const duration = flight.duration;
                const stops = flight.stopAirports.length;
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

        const typeText = flight.type === 'outbound' ? 'IDA' : 'VUELTA';
        const stopsText = flight.stops === 0 ? 'DIRECTO' : `${flight.stops} ESCALA${flight.stops > 1 ? 'S' : ''}`;
        const availabilityText = flight.lowAvailability ? '⚠️ ÚLTIMAS PLAZAS' : '✅ DISPONIBLE';
        const cabinClassText = flight.cabinClass === 'Economy' ? 'Económica' : flight.cabinClass;
        console.log('test: ', formatDateSimple(flight.date).toString());
        return `
🛫 VUELO DE ${typeText} - ${flight.route}
📅 ${formatDateSimple(flight.date)}
⏰ ${flight.departureTime}
💰 ${formatPrice(flight.totalPrice)}
✈️ ${flight.airline} - ${stopsText}
💺 ${flight.seatsAvailable} asientos disponibles
🎫 Clase: ${cabinClassText} (${flight.fareBasis})
${availabilityText}
-------------------`;
    }
}

module.exports = FlightScraper; 