import { GoogleGenerativeAI } from '@google/generative-ai';
import config from './config.js';
import logger from './logger.js';
import { getAirportName } from './airports.js';

export default class GeminiAnalyzer {
    constructor() {
        if (!config.gemini?.apiKey) {
            throw new Error('GEMINI_API_KEY no configurado en las variables de entorno');
        }
        this.genAI = new GoogleGenerativeAI(config.gemini.apiKey);
        // Usar gemini-1.5-flash (más rápido) o gemini-1.5-pro (más potente)
        this.model = this.genAI.getGenerativeModel({ model: 'gemini-1.5-flash' });
    }

    async analyzeFlights(flights, criteria = {}) {
        if (!flights || flights.length === 0) {
            return {
                recommendations: [],
                summary: 'No se encontraron vuelos para analizar'
            };
        }

        // Optimización: Pre-filtrar y limitar a top 50 vuelos para análisis más rápido
        const MAX_FLIGHTS_TO_ANALYZE = 50;
        const flightsToAnalyze = flights
            .sort((a, b) => a.totalPrice - b.totalPrice) // Ordenar por precio
            .slice(0, MAX_FLIGHTS_TO_ANALYZE);

        const prompt = this.buildAnalysisPrompt(flightsToAnalyze, criteria);
        
        try {
            const generationConfig = {
                maxOutputTokens: 1000, // Limitar respuesta para ser más rápido
                temperature: 0.3, // Más determinista = más rápido
            };
            
            const result = await this.retryWithBackoff(() => 
                this.model.generateContent(prompt, { generationConfig })
            );
            const response = await result.response;
            const text = response.text();
            
            return this.parseAIResponse(text, flightsToAnalyze);
        } catch (error) {
            logger.error('Error analizando vuelos con Gemini:', error);
            // Fallback: retornar recomendaciones básicas sin AI
            return this.getFallbackRecommendations(flightsToAnalyze);
        }
    }

    async analyzeRoundTrip(outboundFlights, returnFlights) {
        if (!outboundFlights || outboundFlights.length === 0 || !returnFlights || returnFlights.length === 0) {
            return {
                recommendations: [],
                summary: 'No se encontraron combinaciones de ida y vuelta'
            };
        }

        // Optimización: Pre-filtrar vuelos antes de generar combinaciones
        const MAX_FLIGHTS_FOR_COMBINATIONS = 30;
        const topOutbound = outboundFlights
            .sort((a, b) => a.totalPrice - b.totalPrice)
            .slice(0, MAX_FLIGHTS_FOR_COMBINATIONS);
        const topReturn = returnFlights
            .sort((a, b) => a.totalPrice - b.totalPrice)
            .slice(0, MAX_FLIGHTS_FOR_COMBINATIONS);

        const combinations = this.generateRoundTripCombinations(topOutbound, topReturn);
        
        // Limitar combinaciones a top 100 por precio total
        const MAX_COMBINATIONS = 100;
        const topCombinations = combinations
            .sort((a, b) => a.totalPrice - b.totalPrice)
            .slice(0, MAX_COMBINATIONS);
        
        const prompt = this.buildRoundTripPrompt(topCombinations);
        
        try {
            const generationConfig = {
                maxOutputTokens: 1000, // Limitar respuesta para ser más rápido
                temperature: 0.3, // Más determinista = más rápido
            };
            
            const result = await this.retryWithBackoff(() => 
                this.model.generateContent(prompt, { generationConfig })
            );
            const response = await result.response;
            const text = response.text();
            
            return this.parseRoundTripResponse(text, topCombinations);
        } catch (error) {
            logger.error('Error analizando ida y vuelta con Gemini:', error);
            // Fallback: retornar recomendaciones básicas sin AI
            return this.getFallbackRoundTripRecommendations(topCombinations);
        }
    }

    buildAnalysisPrompt(flights, criteria) {
        const flightsData = flights.map((flight, index) => ({
            id: index,
            route: flight.route,
            destination: getAirportName(flight.destination),
            destinationCode: flight.destination,
            date: flight.date,
            departureTime: flight.departureTime,
            price: flight.totalPrice,
            duration: flight.duration,
            stops: flight.stops,
            seatsAvailable: flight.seatsAvailable,
            lowAvailability: flight.lowAvailability,
            airline: flight.airline
        }));

        return `Eres un experto en análisis de vuelos y destinos turísticos. Analiza los siguientes vuelos y recomienda los mejores según estos criterios:
- Precio (más bajo es mejor)
- Duración del vuelo (más corto es mejor)
- Número de escalas (menos escalas es mejor)
- Disponibilidad de asientos
- Horarios convenientes
- **Belleza y atractivo del destino** (considera paisajes, playas, montañas, cultura, turismo)

Vuelos:
${JSON.stringify(flightsData)}

Responde SOLO en JSON:
{
  "recommendations": [{"flightId": 0, "score": 9.5, "reason": "breve explicación que incluya atractivo del destino"}],
  "summary": "resumen corto"
}

Top 15 recomendaciones ordenadas por score (más alto = mejor). Considera el destino como factor importante.`;
    }

    buildRoundTripPrompt(combinations) {
        const combosData = combinations.map((combo, index) => {
            const outboundDate = new Date(combo.outbound.date);
            const returnDate = new Date(combo.return.date);
            const days = Math.floor((returnDate - outboundDate) / (1000 * 60 * 60 * 24));
            
            return {
                id: index,
                outbound: {
                    route: combo.outbound.route,
                    destination: getAirportName(combo.outbound.destination),
                    destinationCode: combo.outbound.destination,
                    date: combo.outbound.date,
                    departureTime: combo.outbound.departureTime,
                    price: combo.outbound.totalPrice,
                    duration: combo.outbound.duration,
                    stops: combo.outbound.stops
                },
                return: {
                    route: combo.return.route,
                    origin: getAirportName(combo.return.origin),
                    date: combo.return.date,
                    departureTime: combo.return.departureTime,
                    price: combo.return.totalPrice,
                    duration: combo.return.duration,
                    stops: combo.return.stops
                },
                totalPrice: combo.totalPrice,
                totalDuration: combo.totalDuration,
                totalStops: combo.totalStops,
                daysOfStay: days
            };
        });

        return `Analiza estas combinaciones ida/vuelta. CRITERIOS PRIORITARIOS:
1. **Belleza y atractivo del destino** (destination): Considera paisajes, playas, montañas, cultura, turismo, belleza natural. Destinos más bellos/atractivos tienen mayor prioridad.
2. Días de estadía (daysOfStay): PREFIERE 3-7 días. Evita 1 día (solo si precio es excepcional, ahorra mucho). Más de 7 días es aceptable.
3. Precio total: más bajo mejor, pero balance con belleza del destino y días de estadía. Si volver 1 día antes ahorra mucho dinero, puede valer la pena.
4. Escalas: menos mejor (0 escalas = ideal).
5. Duración: más corta mejor.

IMPORTANTE: 
- Si un destino es muy bello/atractivo (ej: playas paradisíacas, montañas impresionantes), dale mayor score incluso si el precio es ligeramente mayor.
- Si una opción tiene pocos días pero ahorra mucho dinero vs otra con más días, explícalo en la razón. Analiza trade-offs.
- Menciona en la razón el atractivo del destino (ej: "destino con hermosas playas", "montañas impresionantes", "ciudad cultural").

Combinaciones:
${JSON.stringify(combosData)}

Responde SOLO en JSON:
{
  "recommendations": [{"combinationId": 0, "score": 9.5, "reason": "explicación que incluya belleza del destino, días de estadía y trade-offs precio/días"}],
  "summary": "resumen corto"
}

Top 15 recomendaciones ordenadas por score (más alto = mejor). Prioriza destinos bellos/atractivos.`;
    }

    generateRoundTripCombinations(outboundFlights, returnFlights) {
        const combinations = [];
        
        for (const outbound of outboundFlights) {
            for (const returnFlight of returnFlights) {
                // Verificar que el vuelo de vuelta corresponda al mismo destino y origen
                // Si ida es ROS-FLN, vuelta debe ser FLN-ROS (mismo destino, mismo origen)
                if (outbound.destination === returnFlight.origin && 
                    outbound.origin === returnFlight.destination) {
                    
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

    async retryWithBackoff(fn, maxRetries = 3) {
        for (let attempt = 0; attempt < maxRetries; attempt++) {
            try {
                return await fn();
            } catch (error) {
                const isRetryable = error.status === 503 || error.status === 429 || error.message?.includes('overloaded');
                
                if (!isRetryable || attempt === maxRetries - 1) {
                    throw error;
                }
                
                // Backoff exponencial: 1s, 2s, 4s
                const delay = Math.pow(2, attempt) * 1000;
                logger.warn(`Intento ${attempt + 1} falló, reintentando en ${delay}ms...`);
                await new Promise(resolve => setTimeout(resolve, delay));
            }
        }
    }

    getFallbackRecommendations(flights) {
        // Ordenar por score simple: precio (40%), duración (30%), escalas (30%)
        const scoredFlights = flights.map(flight => {
            const maxPrice = Math.max(...flights.map(f => f.totalPrice));
            const maxDuration = Math.max(...flights.map(f => f.duration));
            
            const priceScore = (1 - flight.totalPrice / maxPrice) * 0.4;
            const durationScore = (1 - flight.duration / maxDuration) * 0.3;
            const stopsScore = flight.stops === 0 ? 0.3 : (flight.stops === 1 ? 0.15 : 0) * 0.3;
            
            const score = (priceScore + durationScore + stopsScore) * 10;
            
            let reason = `Precio: $${flight.totalPrice.toLocaleString()}, Duración: ${Math.floor(flight.duration / 60)}h ${flight.duration % 60}m`;
            if (flight.stops === 0) reason += ', Vuelo directo';
            else reason += `, ${flight.stops} escala${flight.stops > 1 ? 's' : ''}`;
            
            return { flight, score, reason };
        }).sort((a, b) => b.score - a.score);

        return {
            recommendations: scoredFlights.slice(0, 10),
            summary: `Análisis básico: ${scoredFlights.length} vuelos evaluados por precio, duración y escalas`
        };
    }

    getFallbackRoundTripRecommendations(combinations) {
        if (combinations.length === 0) {
            return {
                recommendations: [],
                summary: 'No se encontraron combinaciones válidas'
            };
        }

        // Calcular días de estadía para cada combinación
        const combinationsWithDays = combinations.map(combo => {
            const outboundDate = new Date(combo.outbound.date);
            const returnDate = new Date(combo.return.date);
            const days = Math.floor((returnDate - outboundDate) / (1000 * 60 * 60 * 24));
            return { ...combo, days };
        });

        // Filtrar combinaciones con menos de 1 día (no tiene sentido)
        const validCombinations = combinationsWithDays.filter(c => c.days >= 1);

        if (validCombinations.length === 0) {
            return {
                recommendations: [],
                summary: 'No se encontraron combinaciones con estadía válida'
            };
        }

        // Calcular valores máximos para normalización
        const maxPrice = Math.max(...validCombinations.map(c => c.totalPrice));
        const minPrice = Math.min(...validCombinations.map(c => c.totalPrice));
        const maxDuration = Math.max(...validCombinations.map(c => c.totalDuration));
        const maxDays = Math.max(...validCombinations.map(c => c.days));
        const minDays = Math.min(...validCombinations.map(c => c.days));

        // Scoring mejorado: precio (35%), días estadía (35%), escalas (20%), duración (10%)
        const scoredCombinations = validCombinations.map(combo => {
            // Score de precio (normalizado entre 0 y 1, más bajo = mejor)
            const priceRange = maxPrice - minPrice;
            const priceScore = priceRange > 0 ? (1 - (combo.totalPrice - minPrice) / priceRange) * 0.35 : 0.35;
            
            // Score de días de estadía (más días = mejor, pero con límite razonable)
            // Preferir 3-7 días, penalizar menos de 2 días
            let daysScore = 0;
            if (combo.days >= 3 && combo.days <= 7) {
                daysScore = 0.35; // Rango ideal
            } else if (combo.days === 2) {
                daysScore = 0.25; // Aceptable
            } else if (combo.days === 1) {
                daysScore = 0.10; // Muy corto, solo si el precio es muy bueno
            } else if (combo.days > 7) {
                daysScore = 0.30; // Muchos días, ligeramente menos preferido
            }
            
            // Score de escalas
            const stopsScore = combo.totalStops === 0 ? 0.20 : (combo.totalStops === 1 ? 0.10 : 0) * 0.20;
            
            // Score de duración (más corta = mejor)
            const durationScore = (1 - combo.totalDuration / maxDuration) * 0.10;
            
            const totalScore = (priceScore + daysScore + stopsScore + durationScore) * 10;
            
            // Generar razón más detallada
            let reason = '';
            if (combo.days === 1) {
                reason = `⚠️ Solo 1 día de estadía, pero precio excelente: $${combo.totalPrice.toLocaleString()}`;
            } else if (combo.days >= 3 && combo.days <= 7) {
                reason = `✅ ${combo.days} días de estadía (ideal), precio: $${combo.totalPrice.toLocaleString()}`;
            } else if (combo.days === 2) {
                reason = `${combo.days} días de estadía, precio: $${combo.totalPrice.toLocaleString()}`;
            } else {
                reason = `${combo.days} días de estadía, precio: $${combo.totalPrice.toLocaleString()}`;
            }
            
            if (combo.totalStops === 0) {
                reason += ', ambos vuelos directos';
            } else {
                reason += `, ${combo.totalStops} escala${combo.totalStops > 1 ? 's' : ''} total`;
            }
            
            return { combination: combo, score: totalScore, reason, days: combo.days };
        }).sort((a, b) => {
            // Ordenar primero por score, luego por días (más días = mejor si mismo score)
            if (Math.abs(a.score - b.score) < 0.1) {
                return b.days - a.days;
            }
            return b.score - a.score;
        });

        return {
            recommendations: scoredCombinations.slice(0, 25), // Mostrar top 25
            summary: `Análisis básico: ${scoredCombinations.length} combinaciones evaluadas. Priorizando días de estadía (3-7 días ideal) y precio.`
        };
    }
}
