import { NextResponse } from 'next/server'
import { FlightScraper } from '@/lib/scraper'

export async function POST(request: Request) {
  try {
    const { origin, destination, month } = await request.json()

    if (!origin || !destination || !month) {
      return NextResponse.json(
        { error: 'Faltan parámetros requeridos' },
        { status: 400 }
      )
    }

    const scraper = new FlightScraper()
    const flights = await scraper.searchFlights({
      origins: [origin],
      destinations: [destination],
      months: [month],
    })

    return NextResponse.json(flights)
  } catch (error) {
    console.error('Error searching flights:', error)
    return NextResponse.json(
      { error: 'Error al buscar vuelos' },
      { status: 500 }
    )
  }
} 