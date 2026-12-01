/**
 * Catálogo de aeropuertos frecuentes de Aerolíneas Argentinas (nacionales e internacionales).
 */
const PRESET_AIRPORTS = [
    // Principales hubs y cabeceras en Argentina
    { code: 'BUE', name: 'Buenos Aires (Todos)', group: 'Argentina' },
    { code: 'AEP', name: 'Buenos Aires (Aeroparque)', group: 'Argentina' },
    { code: 'EZE', name: 'Buenos Aires (Ezeiza)', group: 'Argentina' },
    { code: 'ROS', name: 'Rosario', group: 'Argentina' },
    { code: 'COR', name: 'Córdoba', group: 'Argentina' },
    { code: 'MDZ', name: 'Mendoza', group: 'Argentina' },
    { code: 'BRC', name: 'San Carlos de Bariloche', group: 'Argentina' },
    { code: 'SLA', name: 'Salta', group: 'Argentina' },
    { code: 'IGR', name: 'Puerto Iguazú', group: 'Argentina' },
    { code: 'USH', name: 'Ushuaia', group: 'Argentina' },
    { code: 'FTE', name: 'El Calafate', group: 'Argentina' },
    { code: 'NQN', name: 'Neuquén', group: 'Argentina' },
    { code: 'TUC', name: 'San Miguel de Tucumán', group: 'Argentina' },
    { code: 'MDQ', name: 'Mar del Plata', group: 'Argentina' },
    { code: 'JUJ', name: 'San Salvador de Jujuy', group: 'Argentina' },
    { code: 'PMY', name: 'Puerto Madryn', group: 'Argentina' },
    { code: 'CPC', name: 'San Martín de los Andes (Chapelco)', group: 'Argentina' },
    { code: 'CRD', name: 'Comodoro Rivadavia', group: 'Argentina' },
    { code: 'REL', name: 'Trelew', group: 'Argentina' },
    { code: 'RES', name: 'Resistencia', group: 'Argentina' },
    { code: 'CNQ', name: 'Corrientes', group: 'Argentina' },
    { code: 'PSS', name: 'Posadas', group: 'Argentina' },
    { code: 'LUQ', name: 'San Luis', group: 'Argentina' },
    { code: 'VLG', name: 'Villa Gesell', group: 'Argentina' },
    { code: 'BHI', name: 'Bahía Blanca', group: 'Argentina' },
    { code: 'RGL', name: 'Río Gallegos', group: 'Argentina' },
    { code: 'RGA', name: 'Río Grande', group: 'Argentina' },
    { code: 'EQS', name: 'Esquel', group: 'Argentina' },
    { code: 'SDE', name: 'Santiago del Estero', group: 'Argentina' },
    { code: 'UAQ', name: 'San Juan', group: 'Argentina' },
    { code: 'IRJ', name: 'La Rioja', group: 'Argentina' },
    { code: 'CTC', name: 'Catamarca', group: 'Argentina' },
    { code: 'SFN', name: 'Santa Fe', group: 'Argentina' },
    { code: 'PRA', name: 'Paraná', group: 'Argentina' },
    { code: 'FMA', name: 'Formosa', group: 'Argentina' },
    { code: 'RSA', name: 'Santa Rosa', group: 'Argentina' },
    { code: 'VDM', name: 'Viedma', group: 'Argentina' },

    // Internacionales
    { code: 'RIO', name: 'Río de Janeiro (Todos)', group: 'Internacional' },
    { code: 'GIG', name: 'Río de Janeiro (Galeão)', group: 'Internacional' },
    { code: 'GRU', name: 'São Paulo (Guarulhos)', group: 'Internacional' },
    { code: 'FLN', name: 'Florianópolis', group: 'Internacional' },
    { code: 'POA', name: 'Porto Alegre', group: 'Internacional' },
    { code: 'CWB', name: 'Curitiba', group: 'Internacional' },
    { code: 'BPS', name: 'Porto Seguro', group: 'Internacional' },
    { code: 'SSA', name: 'Salvador de Bahía', group: 'Internacional' },
    { code: 'SCL', name: 'Santiago de Chile', group: 'Internacional' },
    { code: 'MVD', name: 'Montevideo', group: 'Internacional' },
    { code: 'PDP', name: 'Punta del Este', group: 'Internacional' },
    { code: 'ASU', name: 'Asunción', group: 'Internacional' },
    { code: 'VVI', name: 'Santa Cruz de la Sierra', group: 'Internacional' },
    { code: 'LIM', name: 'Lima', group: 'Internacional' },
    { code: 'BOG', name: 'Bogotá', group: 'Internacional' },
    { code: 'CUN', name: 'Cancún', group: 'Internacional' },
    { code: 'PUJ', name: 'Punta Cana', group: 'Internacional' },
    { code: 'MIA', name: 'Miami', group: 'Internacional' },
    { code: 'MAD', name: 'Madrid', group: 'Internacional' },
    { code: 'FCO', name: 'Roma', group: 'Internacional' }
];

/**
 * Devuelve la lista combinada de aeropuertos predefinidos, personalizados y códigos sueltos presentes en config.
 */
function getAllAirports(customAirports = [], extraCodes = []) {
    const byCode = new Map();

    for (const airport of PRESET_AIRPORTS) {
        byCode.set(airport.code, { ...airport, custom: false });
    }

    for (const airport of customAirports) {
        if (!airport || !airport.code) continue;
        const code = String(airport.code).trim().toUpperCase();
        if (!code) continue;
        const existing = byCode.get(code);
        byCode.set(code, {
            code,
            name: airport.name || existing?.name || 'Aeropuerto personalizado',
            group: airport.group || existing?.group || 'Personalizado',
            custom: !existing
        });
    }

    for (const rawCode of extraCodes) {
        const code = String(rawCode || '').trim().toUpperCase();
        if (!code || byCode.has(code)) continue;
        byCode.set(code, {
            code,
            name: 'Código personalizado',
            group: 'Personalizado',
            custom: true
        });
    }

    return Array.from(byCode.values());
}

function getAirportLabel(code, customAirports = []) {
    const upper = String(code || '').trim().toUpperCase();
    const found = PRESET_AIRPORTS.find((a) => a.code === upper)
        || customAirports.find((a) => a.code === upper);
    return found ? `${upper} (${found.name})` : upper;
}

module.exports = {
    PRESET_AIRPORTS,
    getAllAirports,
    getAirportLabel
};
