const AIRPORTS = [
    'MDZ', 'SLA', 'BRC', 'MDQ', 'RIO', 'FTE', 'JUJ', 'NQN', 
    'IGR', 'PMY', 'LUQ', 'TUC', 'CPC', 'USH', 'VLG', 'GRU', 
    'FLN', 'LIM', 'BOG', 'SCL', 'MVD', 'PDP', 'CUN', 'GIG', 
    'ADZ', 'PUJ', 'ROS', 'SNF', 'BUE', 'BUZ'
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
    'BUZ': 'Buzios'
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
