'use client'

import {
  Box,
  Container,
  Heading,
  VStack,
  HStack,
  FormControl,
  FormLabel,
  Select,
  Button,
  useToast,
  Text,
  SimpleGrid,
  Card,
  CardBody,
  Badge,
  Spinner,
} from '@chakra-ui/react'
import { useState, ChangeEvent } from 'react'
import { useSearchFlights } from '@/hooks/useSearchFlights'
import { formatCurrency } from '@/utils/format'

const AIRPORTS = [
  { code: 'BUE', name: 'Buenos Aires' },
  { code: 'MDZ', name: 'Mendoza' },
  { code: 'SLA', name: 'Salta' },
  { code: 'BRC', name: 'Bariloche' },
  { code: 'MDQ', name: 'Mar del Plata' },
  { code: 'RIO', name: 'Río Gallegos' },
  { code: 'FTE', name: 'El Calafate' },
  { code: 'JUJ', name: 'Jujuy' },
  { code: 'NQN', name: 'Neuquén' },
  { code: 'IGR', name: 'Puerto Iguazú' },
  { code: 'PMY', name: 'Puerto Madryn' },
  { code: 'LUQ', name: 'San Luis' },
  { code: 'TUC', name: 'Tucumán' },
  { code: 'CPC', name: 'San Martín de los Andes' },
  { code: 'USH', name: 'Ushuaia' },
  { code: 'VLG', name: 'Villa Gesell' },
  { code: 'GRU', name: 'São Paulo' },
  { code: 'FLN', name: 'Florianópolis' },
  { code: 'LIM', name: 'Lima' },
  { code: 'BOG', name: 'Bogotá' },
  { code: 'SCL', name: 'Santiago de Chile' },
  { code: 'MVD', name: 'Montevideo' },
  { code: 'PDP', name: 'Punta del Este' },
  { code: 'CUN', name: 'Cancún' },
  { code: 'GIG', name: 'Río de Janeiro' },
  { code: 'ROS', name: 'Rosario' },
  { code: 'COR', name: 'Córdoba' }
].sort((a, b) => a.name.localeCompare(b.name)) // Sort alphabetically by name

export default function Home() {
  const [origin, setOrigin] = useState('BUE')
  const [destination, setDestination] = useState('MDZ')
  const [month, setMonth] = useState('1')
  const toast = useToast()

  const { flights, isLoading, error, searchFlights } = useSearchFlights()

  const handleSearch = async () => {
    if (origin === destination) {
      toast({
        title: 'Error',
        description: 'El origen y destino no pueden ser iguales',
        status: 'error',
        duration: 3000,
        isClosable: true,
      })
      return
    }

    await searchFlights({
      origin,
      destination,
      month: parseInt(month),
    })
  }

  return (
    <Container maxW="container.xl" py={8}>
      <VStack spacing={8} align="stretch">
        <Box textAlign="center">
          <Heading as="h1" size="2xl" mb={2}>
            Buscador de Vuelos
          </Heading>
          <Text fontSize="xl" color="gray.600">
            Encuentra los mejores precios en Aerolíneas Argentinas
          </Text>
        </Box>

        <Card>
          <CardBody>
            <VStack spacing={4}>
              <SimpleGrid columns={{ base: 1, md: 3 }} spacing={4} w="full">
                <FormControl>
                  <FormLabel>Origen</FormLabel>
                  <Select value={origin} onChange={(e: ChangeEvent<HTMLSelectElement>) => setOrigin(e.target.value)}>
                    {AIRPORTS.map((airport) => (
                      <option key={airport.code} value={airport.code}>
                        {airport.name} ({airport.code})
                      </option>
                    ))}
                  </Select>
                </FormControl>

                <FormControl>
                  <FormLabel>Destino</FormLabel>
                  <Select value={destination} onChange={(e: ChangeEvent<HTMLSelectElement>) => setDestination(e.target.value)}>
                    {AIRPORTS.map((airport) => (
                      <option key={airport.code} value={airport.code}>
                        {airport.name} ({airport.code})
                      </option>
                    ))}
                  </Select>
                </FormControl>

                <FormControl>
                  <FormLabel>Mes</FormLabel>
                  <Select value={month} onChange={(e: ChangeEvent<HTMLSelectElement>) => setMonth(e.target.value)}>
                    <option value="1">Próximo mes</option>
                    <option value="2">En 2 meses</option>
                    <option value="3">En 3 meses</option>
                    <option value="4">En 4 meses</option>
                    <option value="5">En 5 meses</option>
                    <option value="6">En 6 meses</option>
                    <option value="7">En 7 meses</option>
                    <option value="8">En 8 meses</option>
                    <option value="9">En 9 meses</option>
                    <option value="10">En 10 meses</option>
                    <option value="11">En 11 meses</option>
                    <option value="12">En 12 meses</option>
                  </Select>
                </FormControl>
              </SimpleGrid>

              <Button
                colorScheme="brand"
                size="lg"
                w="full"
                onClick={handleSearch}
                isLoading={isLoading}
                loadingText="Buscando vuelos..."
              >
                Buscar Vuelos
              </Button>
            </VStack>
          </CardBody>
        </Card>

        {error && (
          <Text color="red.500" textAlign="center">
            {error}
          </Text>
        )}

        {isLoading && (
          <Box textAlign="center" py={8}>
            <Spinner size="xl" color="brand.500" />
          </Box>
        )}

        {flights && flights.length > 0 && (
          <VStack spacing={4} align="stretch">
            <Heading size="md">Vuelos encontrados</Heading>
            <SimpleGrid columns={{ base: 1, md: 2, lg: 3 }} spacing={4}>
              {flights.map((flight, index) => (
                <Card key={index}>
                  <CardBody>
                    <VStack align="stretch" spacing={2}>
                      <HStack justify="space-between">
                        <Text fontWeight="bold" fontSize="lg">
                          {flight.origin} → {flight.destination}
                        </Text>
                        <Badge colorScheme={flight.lowAvailability ? 'red' : 'green'}>
                          {flight.lowAvailability ? 'Últimas plazas' : 'Disponible'}
                        </Badge>
                      </HStack>
                      
                      <Text color="brand.500" fontSize="2xl" fontWeight="bold">
                        {formatCurrency(flight.totalPrice)}
                      </Text>
                      
                      <Text>
                        {flight.date} - {flight.departureTime}
                      </Text>
                      
                      <Text>
                        Vuelo {flight.flightNumber} • {flight.duration} min
                      </Text>
                      
                      <Text fontSize="sm" color="gray.600">
                        {flight.seatsAvailable} asientos disponibles
                      </Text>
                    </VStack>
                  </CardBody>
                </Card>
              ))}
            </SimpleGrid>
          </VStack>
        )}

        {flights && flights.length === 0 && !isLoading && (
          <Text textAlign="center" color="gray.500">
            No se encontraron vuelos para los criterios seleccionados
          </Text>
        )}
      </VStack>
    </Container>
  )
} 