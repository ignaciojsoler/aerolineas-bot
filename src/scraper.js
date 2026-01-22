import axios from 'axios';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc.js';
import timezone from 'dayjs/plugin/timezone.js';
import config from './config.js';
import logger from './logger.js';

// Configure dayjs plugins
dayjs.extend(utc);
dayjs.extend(timezone);
dayjs.locale('es');

export default class FlightScraper {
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

    async searchFlightsByDateRange(query) {
        await this.ensureValidToken();
        
        const allFlights = [];
        const { type, origins, destinations, dateFrom, dateTo } = query;
        const formatDate = (date) => date.format('YYYYMMDD');
        
        // La API devuelve ±15 días alrededor de la fecha solicitada
        // Calculamos puntos estratégicos cada ~15 días para cubrir todo el rango
        const searchDates = [];
        const daysDiff = dateTo.diff(dateFrom, 'day');
        
        if (daysDiff <= 30) {
            // Si el rango es corto (≤30 días), usar la fecha del medio
            const middleDate = dateFrom.add(Math.floor(daysDiff / 2), 'day');
            searchDates.push(middleDate);
        } else {
            // Si el rango es largo, hacer requests cada ~15 días
            let currentDate = dateFrom.clone();
            while (currentDate.isBefore(dateTo) || currentDate.isSame(dateTo, 'day')) {
                searchDates.push(currentDate.clone());
                currentDate = currentDate.add(15, 'day');
                // Asegurar que no nos pasemos del rango
                if (currentDate.isAfter(dateTo)) {
                    searchDates.push(dateTo.clone());
                    break;
                }
            }
        }
        
        logger.info(`Optimizando búsqueda: usando ${searchDates.length} fecha(s) estratégica(s) para cubrir rango ${dateFrom.format('DD/MM/YYYY')} - ${dateTo.format('DD/MM/YYYY')}`);
        
        // Buscar vuelos para cada combinación origen-destino usando fechas estratégicas
        for (const origin of origins) {
            for (const destination of destinations) {
                if (origin === destination) continue;
                
                for (const searchDate of searchDates) {
                    try {
                        logger.info(`Buscando vuelos de ${origin} a ${destination} alrededor de ${searchDate.format('DD/MM/YYYY')} (±15 días)`);
                        
                        const searchParams = new URLSearchParams({
                            adt: '2',
                            inf: '0',
                            chd: '0',
                            flexDates: 'true',
                            cabinClass: 'Economy',
                            flightType: type
                        });
                        
                        searchParams.append('leg', `${origin}-${destination}-${formatDate(searchDate)}`);
                        
                        if (type === 'ROUND_TRIP') {
                            // Para ida y vuelta, usar fecha del medio del rango para vuelta
                            const returnDate = searchDate.clone().add(7, 'day');
                            if (returnDate.isBefore(dateTo) || returnDate.isSame(dateTo, 'day')) {
                                searchParams.append('leg', `${destination}-${origin}-${formatDate(returnDate)}`);
                            } else {
                                // Si la fecha de vuelta está fuera del rango, usar la fecha máxima permitida
                                const maxReturnDate = dateTo.clone();
                                searchParams.append('leg', `${destination}-${origin}-${formatDate(maxReturnDate)}`);
                            }
                        }
                        
                        const response = await this.api.get(`/flights/offers?${searchParams.toString()}`);
                        
                        if (!response.data || !response.data.calendarOffers) {
                            logger.warn(`No se encontraron ofertas para ${origin}-${destination} alrededor de ${searchDate.format('DD/MM/YYYY')}`);
                            continue;
                        }
                        
                        // Procesar vuelos de ida
                        const outboundFlights = this.processFlights(
                            response.data.calendarOffers[0],
                            'outbound',
                            origin,
                            destination
                        );
                        
                        // Filtrar vuelos que estén dentro del rango solicitado
                        const filteredOutbound = outboundFlights.filter(flight => {
                            const flightDate = dayjs(flight.date);
                            return (flightDate.isAfter(dateFrom) || flightDate.isSame(dateFrom, 'day')) &&
                                   (flightDate.isBefore(dateTo) || flightDate.isSame(dateTo, 'day'));
                        });
                        
                        allFlights.push(...filteredOutbound);
                        
                        // Procesar vuelos de vuelta si es round trip
                        if (type === 'ROUND_TRIP' && response.data.calendarOffers[1]) {
                            const returnFlights = this.processFlights(
                                response.data.calendarOffers[1],
                                'return',
                                destination,
                                origin
                            );
                            
                            // Filtrar vuelos de vuelta que estén dentro del rango
                            const filteredReturn = returnFlights.filter(flight => {
                                const flightDate = dayjs(flight.date);
                                return (flightDate.isAfter(dateFrom) || flightDate.isSame(dateFrom, 'day')) &&
                                       (flightDate.isBefore(dateTo) || flightDate.isSame(dateTo, 'day'));
                            });
                            
                            allFlights.push(...filteredReturn);
                        }
                        
                    } catch (error) {
                        logger.error(`Error buscando vuelos de ${origin} a ${destination} alrededor de ${searchDate.format('DD/MM/YYYY')}:`, error.message);
                        if (error.response) {
                            logger.error('Detalles del error:', error.response.data);
                        }
                    }
                }
            }
        }
        
        // Eliminar duplicados (por si hay overlap entre las fechas estratégicas)
        const uniqueFlights = [];
        const seenFlights = new Set();
        
        for (const flight of allFlights) {
            const flightKey = `${flight.origin}-${flight.destination}-${flight.date}-${flight.departureTime}`;
            if (!seenFlights.has(flightKey)) {
                seenFlights.add(flightKey);
                uniqueFlights.push(flight);
            }
        }
        
        // Agrupar vuelos por tipo (outbound/return) para análisis
        const groupedFlights = {
            outbound: uniqueFlights.filter(f => f.type === 'outbound'),
            return: uniqueFlights.filter(f => f.type === 'return')
        };
        
        return {
            all: uniqueFlights,
            outbound: groupedFlights.outbound,
            return: groupedFlights.return
        };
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

        // Ordenar por precio (sin filtrar por maxPrice para modo AI)
        const sortedFlights = allFlights.sort((a, b) => a.totalPrice - b.totalPrice);
        
        // Si hay maxPrice configurado, filtrar (para compatibilidad con modo automático)
        if (config.bot.maxPrice) {
            return sortedFlights.filter(flight => flight.totalPrice <= config.bot.maxPrice);
        }
        
        return sortedFlights;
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
