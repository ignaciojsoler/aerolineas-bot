import 'dotenv/config';
import inquirer from 'inquirer';
import chalk from 'chalk';
import dayjs from 'dayjs';
import FlightScraper from './scraper.js';
import GeminiAnalyzer from './gemini-analyzer.js';
import FlightQueryBuilder from './query-builder.js';
import { getAirportsList, validateAirports, getAirportName } from './airports.js';
import logger from './logger.js';

const airportsList = getAirportsList();

async function promptTripType() {
    const { type } = await inquirer.prompt([
        {
            type: 'list',
            name: 'type',
            message: 'Selecciona el tipo de viaje:',
            choices: [
                { name: '✈️  IDA - Solo viaje de ida', value: 'ONE_WAY' },
                { name: '🔄 IDA Y VUELTA - Viaje de ida y regreso', value: 'ROUND_TRIP' },
                { name: '✈️  VUELTA - Solo viaje de vuelta', value: 'RETURN' }
            ]
        }
    ]);
    return type;
}

async function promptAirports(message) {
    let selectedAirports = [];
    const messageText = message === 'orígenes' ? 'aeropuertos de ORIGEN' : 'aeropuertos de DESTINO';

    // Primero seleccionar del checkbox (sin opción manual)
    while (true) {
        const { airports } = await inquirer.prompt([
            {
                type: 'checkbox',
                name: 'airports',
                message: `Selecciona los ${messageText} (Espacio = seleccionar, Enter = confirmar):`,
                choices: airportsList,
                pageSize: 15,
                validate: (input) => {
                    if (input.length === 0 && selectedAirports.length === 0) {
                        return `Debes seleccionar al menos un ${messageText}`;
                    }
                    return true;
                }
            }
        ]);

        // Agregar los seleccionados
        selectedAirports = [...new Set([...selectedAirports, ...airports])];

        // Si ya tiene selecciones, preguntar si quiere agregar más (del checkbox o manualmente)
        if (selectedAirports.length > 0) {
            const { addMore } = await inquirer.prompt([
                {
                    type: 'list',
                    name: 'addMore',
                    message: `Tienes ${selectedAirports.length} ${messageText} seleccionados: ${selectedAirports.join(', ')}. ¿Qué quieres hacer?`,
                    choices: [
                        { name: '✅ Finalizar selección', value: 'done' },
                        { name: '➕ Agregar más del listado', value: 'more' },
                        { name: '✏️  Agregar código manualmente', value: 'manual' }
                    ]
                }
            ]);

            if (addMore === 'done') {
                break;
            } else if (addMore === 'manual') {
                // Pedir ingreso manual
                const { airportsInput } = await inquirer.prompt([
                    {
                        type: 'input',
                        name: 'airportsInput',
                        message: `Ingresa códigos de aeropuertos separados por comas (ej: BUE,ROS,SNF):`,
                        validate: (input) => {
                            if (!input || input.trim().length === 0) {
                                return 'Debes ingresar al menos un código';
                            }
                            const codes = input.split(',').map(c => c.trim().toUpperCase());
                            try {
                                validateAirports(codes);
                                return true;
                            } catch (error) {
                                return error.message;
                            }
                        }
                    }
                ]);
                const manualCodes = airportsInput.split(',').map(c => c.trim().toUpperCase());
                selectedAirports = [...new Set([...selectedAirports, ...manualCodes])];
                console.log(chalk.green(`✓ Agregados manualmente: ${manualCodes.join(', ')}`));
                
                // Después de agregar manualmente, preguntar si quiere agregar más
                const { continueAdding } = await inquirer.prompt([
                    {
                        type: 'confirm',
                        name: 'continueAdding',
                        message: `Ahora tienes ${selectedAirports.length} ${messageText}. ¿Quieres agregar más?`,
                        default: false
                    }
                ]);
                if (!continueAdding) {
                    break;
                }
            }
            // Si seleccionó 'more', continúa el loop para seleccionar más del checkbox
        } else {
            // Si no tiene selecciones, debe continuar
            continue;
        }
    }

    return selectedAirports;
}

function generateDateChoices(startDate, endDate, labelPrefix = '') {
    const choices = [];
    let current = startDate;
    while (current.isBefore(endDate) || current.isSame(endDate, 'day')) {
        const dateStr = current.format('DD/MM/YYYY');
        const dayName = current.format('dddd');
        choices.push({
            name: `${labelPrefix}${dateStr} (${dayName})`,
            value: current
        });
        current = current.add(1, 'day');
    }
    return choices;
}

async function promptDateRange() {
    const today = dayjs();
    const startDate = today.add(1, 'day');
    const endDate = today.add(6, 'months');
    
    // Generar lista de fechas para los próximos 6 meses
    const dateChoices = generateDateChoices(startDate, endDate);
    
    const { dateFrom } = await inquirer.prompt([
        {
            type: 'list',
            name: 'dateFrom',
            message: '📅 Selecciona la fecha de INICIO de tus vacaciones:',
            choices: dateChoices,
            pageSize: 15
        }
    ]);

    const fromDate = dateFrom;
    const maxEndDate = fromDate.add(30, 'day');
    const endDateChoices = generateDateChoices(fromDate.add(1, 'day'), maxEndDate);

    const { dateTo } = await inquirer.prompt([
        {
            type: 'list',
            name: 'dateTo',
            message: '📅 Selecciona la fecha de FIN de tus vacaciones:',
            choices: endDateChoices,
            pageSize: 15
        }
    ]);

    return {
        from: fromDate,
        to: dateTo
    };
}

function formatPrice(price) {
    return new Intl.NumberFormat('es-AR', {
        style: 'currency',
        currency: 'ARS'
    }).format(price);
}

function formatDuration(minutes) {
    const hours = Math.floor(minutes / 60);
    const mins = minutes % 60;
    return `${hours}h ${mins}m`;
}

function displayFlight(flight, index) {
    const date = dayjs(flight.date).format('DD/MM/YYYY');
    const stopsText = flight.stops === 0 ? 'DIRECTO' : `${flight.stops} escala${flight.stops > 1 ? 's' : ''}`;
    const availability = flight.lowAvailability ? chalk.red('⚠️ ÚLTIMAS PLAZAS') : chalk.green('✅ Disponible');
    
    console.log(chalk.bold(`\n${index}. ${flight.route} - ${date}`));
    console.log(`   Precio: ${chalk.cyan(formatPrice(flight.totalPrice))}`);
    console.log(`   Salida: ${chalk.yellow(flight.departureTime)} | Duración: ${formatDuration(flight.duration)}`);
    console.log(`   ${flight.airline} - ${stopsText} | ${flight.seatsAvailable} asientos`);
    console.log(`   ${availability}`);
}

function displayRoundTrip(combination, index) {
    const outbound = combination.outbound;
    const returnFlight = combination.return;
    
    // Verificar que correspondan al mismo destino
    const destination = getAirportName(outbound.destination);
    const origin = getAirportName(outbound.origin);
    
    console.log(chalk.bold(`\n${index}. ${outbound.route} → ${returnFlight.route}`));
    console.log(chalk.cyan(`   Destino: ${destination}`));
    console.log(chalk.cyan(`   Precio total: ${formatPrice(combination.totalPrice)}`));
    console.log(`   Ida: ${dayjs(outbound.date).format('DD/MM/YYYY')} ${outbound.departureTime} (${formatDuration(outbound.duration)})`);
    console.log(`   Vuelta: ${dayjs(returnFlight.date).format('DD/MM/YYYY')} ${returnFlight.departureTime} (${formatDuration(returnFlight.duration)})`);
    console.log(`   Total escalas: ${combination.totalStops}`);
}

async function main() {
    console.log(chalk.bold.blue('\n✈️  Buscador de Vuelos con IA ✈️\n'));
    
    try {
        // Recopilar información del usuario
        const tripType = await promptTripType();
        const origins = await promptAirports('orígenes');
        const destinations = await promptAirports('destinos');
        const dateRange = await promptDateRange();
        
        // Construir query
        const queryBuilder = new FlightQueryBuilder();
        queryBuilder
            .setTripType(tripType)
            .setOrigins(origins)
            .setDestinations(destinations)
            .setDateRange(dateRange.from, dateRange.to);
        
        const query = queryBuilder.build();
        
        console.log(chalk.gray('\n📡 Buscando vuelos...'));
        console.log(chalk.gray(`   Orígenes: ${origins.map(o => `${o} (${getAirportName(o)})`).join(', ')}`));
        console.log(chalk.gray(`   Destinos: ${destinations.map(d => `${d} (${getAirportName(d)})`).join(', ')}`));
        console.log(chalk.gray(`   Fechas: ${dateRange.from.format('DD/MM/YYYY')} - ${dateRange.to.format('DD/MM/YYYY')}`));
        
        // Buscar vuelos
        const scraper = new FlightScraper();
        const flightResults = await scraper.searchFlightsByDateRange(query);
        
        if (flightResults.all.length === 0) {
            console.log(chalk.red('\n❌ No se encontraron vuelos para los criterios especificados.'));
            return;
        }
        
        console.log(chalk.green(`\n✅ Se encontraron ${flightResults.all.length} vuelos`));
        console.log(chalk.gray('\n🤖 Analizando con IA...'));
        
        // Analizar con Gemini
        const analyzer = new GeminiAnalyzer();
        let analysis;
        
        if (tripType === 'ROUND_TRIP' && flightResults.outbound.length > 0 && flightResults.return.length > 0) {
            analysis = await analyzer.analyzeRoundTrip(flightResults.outbound, flightResults.return);
        } else {
            analysis = await analyzer.analyzeFlights(flightResults.all);
        }
        
        // Mostrar resultados
        console.log(chalk.bold.blue('\n' + '='.repeat(60)));
        console.log(chalk.bold.blue('🎯 RECOMENDACIONES DE IA'));
        console.log(chalk.bold.blue('='.repeat(60)));
        
        if (analysis.summary) {
            console.log(chalk.italic(`\n${analysis.summary}\n`));
        }
        
        if (tripType === 'ROUND_TRIP') {
            console.log(chalk.bold('\nTop combinaciones de ida y vuelta:\n'));
            const topRecommendations = analysis.recommendations.slice(0, 25);
            topRecommendations.forEach((rec, index) => {
                displayRoundTrip(rec.combination, index + 1);
                console.log(chalk.gray(`   💡 ${rec.reason}`));
                console.log(chalk.gray(`   ⭐ Score: ${rec.score.toFixed(1)}/10`));
            });
            if (analysis.recommendations.length > 25) {
                console.log(chalk.gray(`\n   ... y ${analysis.recommendations.length - 25} combinaciones más`));
            }
        } else {
            console.log(chalk.bold('\nTop vuelos recomendados:\n'));
            const topRecommendations = analysis.recommendations.slice(0, 20);
            topRecommendations.forEach((rec, index) => {
                displayFlight(rec.flight, index + 1);
                console.log(chalk.gray(`   💡 ${rec.reason}`));
                console.log(chalk.gray(`   ⭐ Score: ${rec.score.toFixed(1)}/10`));
            });
            if (analysis.recommendations.length > 20) {
                console.log(chalk.gray(`\n   ... y ${analysis.recommendations.length - 20} vuelos más`));
            }
        }
        
        console.log(chalk.bold.blue('\n' + '='.repeat(60)));
        
    } catch (error) {
        console.error(chalk.red('\n❌ Error:'), error.message);
        logger.error('Error en CLI:', error);
        process.exit(1);
    }
}

// Ejecutar main si es el módulo principal
import { fileURLToPath } from 'url';
import path from 'path';
const currentFile = fileURLToPath(import.meta.url);
const mainFile = process.argv[1] ? path.resolve(process.argv[1]) : '';
if (currentFile === mainFile) {
    main();
}

export { main };
