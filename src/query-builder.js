import dayjs from 'dayjs';
import { validateAirports } from './airports.js';

export default class FlightQueryBuilder {
    constructor() {
        this.query = {
            type: null,
            origins: [],
            destinations: [],
            dateFrom: null,
            dateTo: null
        };
    }

    setTripType(type) {
        const validTypes = ['ONE_WAY', 'ROUND_TRIP', 'RETURN'];
        if (!validTypes.includes(type)) {
            throw new Error(`Tipo de viaje inválido. Debe ser uno de: ${validTypes.join(', ')}`);
        }
        this.query.type = type;
        return this;
    }

    setOrigins(origins) {
        this.query.origins = validateAirports(Array.isArray(origins) ? origins : [origins]);
        return this;
    }

    setDestinations(destinations) {
        this.query.destinations = validateAirports(Array.isArray(destinations) ? destinations : [destinations]);
        return this;
    }

    setDateRange(dateFrom, dateTo) {
        const from = dayjs(dateFrom);
        const to = dayjs(dateTo);

        if (!from.isValid()) {
            throw new Error('Fecha de inicio inválida');
        }
        if (!to.isValid()) {
            throw new Error('Fecha de fin inválida');
        }
        if (from.isAfter(to)) {
            throw new Error('La fecha de inicio debe ser anterior a la fecha de fin');
        }

        this.query.dateFrom = from;
        this.query.dateTo = to;
        return this;
    }

    getOriginDestinationCombinations() {
        const combinations = [];
        for (const origin of this.query.origins) {
            for (const destination of this.query.destinations) {
                if (origin !== destination) {
                    combinations.push({ origin, destination });
                }
            }
        }
        return combinations;
    }

    getDateRange() {
        if (!this.query.dateFrom || !this.query.dateTo) {
            throw new Error('Rango de fechas no configurado');
        }
        return {
            from: this.query.dateFrom,
            to: this.query.dateTo
        };
    }

    getTripType() {
        return this.query.type;
    }

    validate() {
        if (!this.query.type) {
            throw new Error('Tipo de viaje no especificado');
        }
        if (this.query.origins.length === 0) {
            throw new Error('No se especificaron orígenes');
        }
        if (this.query.destinations.length === 0) {
            throw new Error('No se especificaron destinos');
        }
        if (!this.query.dateFrom || !this.query.dateTo) {
            throw new Error('Rango de fechas no especificado');
        }
        return true;
    }

    build() {
        this.validate();
        return {
            type: this.query.type,
            origins: this.query.origins,
            destinations: this.query.destinations,
            dateFrom: this.query.dateFrom,
            dateTo: this.query.dateTo,
            combinations: this.getOriginDestinationCombinations()
        };
    }
}
