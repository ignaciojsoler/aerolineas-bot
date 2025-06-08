import { useState } from 'react'

interface Flight {
  type: 'outbound' | 'return'
  route: string
  totalPrice: number
  departureTime: string
  flightNumber: string
  date: string
  origin: string
  destination: string
  duration: number
  stops: number
  airline: string
  seatsAvailable: number
  lowAvailability: boolean
  cabinClass: string
  fareBasis: string
  baseFare: number
  taxes: number
}

interface SearchParams {
  origin: string
  destination: string
  month: number
}

export function useSearchFlights() {
  const [flights, setFlights] = useState<Flight[]>([])
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const searchFlights = async (params: SearchParams) => {
    setIsLoading(true)
    setError(null)

    try {
      const response = await fetch('/api/flights/search', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(params),
      })

      if (!response.ok) {
        throw new Error('Error al buscar vuelos')
      }

      const data = await response.json()
      setFlights(data)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error desconocido')
      setFlights([])
    } finally {
      setIsLoading(false)
    }
  }

  return {
    flights,
    isLoading,
    error,
    searchFlights,
  }
} 