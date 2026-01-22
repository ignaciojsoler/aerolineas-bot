import { GoogleGenerativeAI } from '@google/generative-ai';
import config from './config.js';
import logger from './logger.js';

export default class GeminiAnalyzer {
    constructor() {
        if (!config.gemini?.apiKey) {
            throw new Error('GEMINI_API_KEY no configurado en las variables de entorno');
        }
        this.genAI = new GoogleGenerativeAI(config.gemini.apiKey);
        // Usar gemini-1.5-flash (más rápido) o gemini-1.5-pro (más potente)
        this.model = this.genAI.getGenerativeModel({ model: 'gemini-2.5-flash' });
    }

    async analyzeFlights(flights, criteria = {}) {
        if (!flights || flights.length === 0) {
            return {
                recommendations: [],
                summary: 'No se encontraron vuelos para analizar'
            };
        }

        const prompt = this.buildAnalysisPrompt(flights, criteria);
        
        try {
            const result = await this.model.generateContent(prompt);
            const response = await result.response;
            const text = response.text();
            
            return this.parseAIResponse(text, flights);
        } catch (error) {
            logger.error('Error analizando vuelos con Gemini:', error);
            throw new Error(`Error en análisis de AI: ${error.message}`);
        }
    }

    async analyzeRoundTrip(outboundFlights, returnFlights) {
        if (!outboundFlights || outboundFlights.length === 0 || !returnFlights || returnFlights.length === 0) {
            return {
                recommendations: [],
                summary: 'No se encontraron combinaciones de ida y vuelta'
            };
        }

        const combinations = this.generateRoundTripCombinations(outboundFlights, returnFlights);
        const prompt = this.buildRoundTripPrompt(combinations);
        
        try {
            const result = await this.model.generateContent(prompt);
            const response = await result.response;
            const text = response.text();
            
            return this.parseRoundTripResponse(text, combinations);
        } catch (error) {
            logger.error('Error analizando ida y vuelta con Gemini:', error);
            throw new Error(`Error en análisis de AI: ${error.message}`);
        }
    }

    buildAnalysisPrompt(flights, criteria) {
        const flightsData = flights.map((flight, index) => ({
            id: index,
            route: flight.route,
            date: flight.date,
            departureTime: flight.departureTime,
            price: flight.totalPrice,
            duration: flight.duration,
            stops: flight.stops,
            seatsAvailable: flight.seatsAvailable,
            lowAvailability: flight.lowAvailability,
            airline: flight.airline
        }));

        return `Eres un experto en análisis de vuelos. Analiza los siguientes vuelos y recomienda los mejores según estos criterios:
- Precio (más bajo es mejor)
- Duración del vuelo (más corto es mejor)
- Número de escalas (menos escalas es mejor)
- Disponibilidad de asientos
- Horarios convenientes

Vuelos a analizar:
${JSON.stringify(flightsData, null, 2)}

Responde en formato JSON con esta estructura:
{
  "recommendations": [
    {
      "flightId": 0,
      "score": 9.5,
      "reason": "Explicación detallada de por qué es una buena opción"
    }
  ],
  "summary": "Resumen general de las mejores opciones encontradas"
}

Ordena las recomendaciones de mejor a peor (score más alto = mejor). Incluye al menos las top 5 opciones.`;
    }

    buildRoundTripPrompt(combinations) {
        const combosData = combinations.map((combo, index) => ({
            id: index,
            outbound: {
                route: combo.outbound.route,
                date: combo.outbound.date,
                departureTime: combo.outbound.departureTime,
                price: combo.outbound.totalPrice,
                duration: combo.outbound.duration,
                stops: combo.outbound.stops
            },
            return: {
                route: combo.return.route,
                date: combo.return.date,
                departureTime: combo.return.departureTime,
                price: combo.return.totalPrice,
                duration: combo.return.duration,
                stops: combo.return.stops
            },
            totalPrice: combo.totalPrice,
            totalDuration: combo.totalDuration,
            totalStops: combo.totalStops
        }));

        return `Eres un experto en análisis de vuelos. Analiza las siguientes combinaciones de ida y vuelta y recomienda las mejores según estos criterios:
- Precio total (ida + vuelta, más bajo es mejor)
- Duración total del viaje
- Número total de escalas (menos escalas es mejor)
- Días de estadía (considera si es un buen rango)
- Disponibilidad de asientos en ambos vuelos

Combinaciones a analizar:
${JSON.stringify(combosData, null, 2)}

Responde en formato JSON con esta estructura:
{
  "recommendations": [
    {
      "combinationId": 0,
      "score": 9.5,
      "reason": "Explicación detallada de por qué es una buena opción"
    }
  ],
  "summary": "Resumen general de las mejores opciones encontradas"
}

Ordena las recomendaciones de mejor a peor (score más alto = mejor). Incluye al menos las top 5 opciones.`;
    }

    generateRoundTripCombinations(outboundFlights, returnFlights) {
        const combinations = [];
        
        for (const outbound of outboundFlights) {
            for (const returnFlight of returnFlights) {
                const outboundDate = new Date(outbound.date);
                const returnDate = new Date(returnFlight.date);
                
                if (returnDate > outboundDate) {
                    combinations.push({
                        outbound,
                        return: returnFlight,
                        totalPrice: outbound.totalPrice + returnFlight.totalPrice,
                        totalDuration: outbound.duration + returnFlight.duration,
                        totalStops: outbound.stops + returnFlight.stops
                    });
                }
            }
        }
        
        return combinations;
    }

    parseAIResponse(text, flights) {
        try {
            const jsonMatch = text.match(/\{[\s\S]*\}/);
            if (!jsonMatch) {
                throw new Error('No se encontró JSON en la respuesta');
            }
            
            const parsed = JSON.parse(jsonMatch[0]);
            
            const recommendations = parsed.recommendations.map(rec => ({
                flight: flights[rec.flightId],
                score: rec.score,
                reason: rec.reason
            })).sort((a, b) => b.score - a.score);
            
            return {
                recommendations,
                summary: parsed.summary || 'Análisis completado'
            };
        } catch (error) {
            logger.warn('Error parseando respuesta de AI, usando fallback:', error);
            return {
                recommendations: flights.slice(0, 5).map(flight => ({
                    flight,
                    score: 8.0,
                    reason: 'Recomendado por precio y disponibilidad'
                })),
                summary: 'Análisis básico: se muestran las primeras 5 opciones'
            };
        }
    }

    parseRoundTripResponse(text, combinations) {
        try {
            const jsonMatch = text.match(/\{[\s\S]*\}/);
            if (!jsonMatch) {
                throw new Error('No se encontró JSON en la respuesta');
            }
            
            const parsed = JSON.parse(jsonMatch[0]);
            
            const recommendations = parsed.recommendations.map(rec => ({
                combination: combinations[rec.combinationId],
                score: rec.score,
                reason: rec.reason
            })).sort((a, b) => b.score - a.score);
            
            return {
                recommendations,
                summary: parsed.summary || 'Análisis completado'
            };
        } catch (error) {
            logger.warn('Error parseando respuesta de AI, usando fallback:', error);
            return {
                recommendations: combinations.slice(0, 5).map(combo => ({
                    combination: combo,
                    score: 8.0,
                    reason: 'Recomendado por precio total y disponibilidad'
                })),
                summary: 'Análisis básico: se muestran las primeras 5 combinaciones'
            };
        }
    }
}
