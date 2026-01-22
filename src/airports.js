const AIRPORTS = [
    'MDZ', 'SLA', 'BRC', 'MDQ', 'RIO', 'FTE', 'JUJ', 'NQN',
    'IGR', 'PMY', 'LUQ', 'TUC', 'CPC', 'USH', 'VLG', 'GRU',
    'FLN', 'LIM', 'BOG', 'SCL', 'MVD', 'PDP', 'CUN', 'GIG',
    'ADZ', 'PUJ', 'ROS', 'SNF', 'BUE', 'BUZ',
    // Nuevos destinos de playa
    'CNF', 'REC', 'FOR', 'NAT', 'SSA', 'MAO', 'CUR', 'AUA',
    'PAP', 'SJU', 'LIR', 'TFS', 'ACE', 'FNC', 'MBJ', 'PUJ', 'GND'
];

const AIRPORT_NAMES = {
    'MDZ': 'Mendoza',
    'SLA': 'Salta',
    'BRC': 'Bariloche',
    'MDQ': 'Mar del Plata',
    'RIO': 'Río Gallegos',
    'FTE': 'El Calafate',
    'JUJ': 'Jujuy',
    'NQN': 'Neuquén',
    'IGR': 'Iguazú',
    'PMY': 'Puerto Madryn',
    'LUQ': 'San Luis',
    'TUC': 'Tucumán',
    'CPC': 'Chapelco',
    'USH': 'Ushuaia',
    'VLG': 'Villa Gesell',
    'GRU': 'São Paulo',
    'FLN': 'Florianópolis',
    'LIM': 'Lima',
    'BOG': 'Bogotá',
    'SCL': 'Santiago de Chile',
    'MVD': 'Montevideo',
    'PDP': 'Punta del Este',
    'CUN': 'Cancún',
    'GIG': 'Río de Janeiro',
    'ADZ': 'San Andrés',
    'PUJ': 'Punta Cana',
    'ROS': 'Rosario',
    'SNF': 'Santa Fe',
    'BUE': 'Buenos Aires',
    'BUZ': 'Buzios',
    // Nuevos destinos de playa
    'CNF': 'Belo Horizonte / Costa de Ouro (Brasil)',
    'REC': 'Recife, Brasil',
    'FOR': 'Fortaleza, Brasil',
    'NAT': 'Natal, Brasil',
    'SSA': 'Salvador de Bahía, Brasil',
    'MAO': 'Manaos, Brasil (cerca de playas amazónicas)',
    'CUR': 'Curazao',
    'AUA': 'Aruba',
    'PAP': 'Puerto Príncipe, Haití',
    'SJU': 'San Juan, Puerto Rico',
    'LIR': 'Liberia, Costa Rica',
    'TFS': 'Tenerife, España',
    'ACE': 'Lanzarote, España',
    'FNC': 'Funchal, Madeira, Portugal',
    'MBJ': 'Montego Bay, Jamaica',
    'GND': 'Grenada, Caribe'
};


export function isValidAirport(code) {
    return AIRPORTS.includes(code.toUpperCase());
}

export function getAirportName(code) {
    return AIRPORT_NAMES[code.toUpperCase()] || code;
}

export function getAirportsList() {
    return AIRPORTS.map(code => ({
        value: code,
        name: `${code} - ${getAirportName(code)}`
    }));
}

export function validateAirports(codes) {
    const invalid = codes.filter(code => !isValidAirport(code));
    if (invalid.length > 0) {
        throw new Error(`Códigos de aeropuerto inválidos: ${invalid.join(', ')}`);
    }
    return codes.map(code => code.toUpperCase());
}

export { AIRPORTS, AIRPORT_NAMES };
