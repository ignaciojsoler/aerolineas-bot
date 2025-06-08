import axios from 'axios'
import dayjs from 'dayjs'
import utc from 'dayjs/plugin/utc'
import timezone from 'dayjs/plugin/timezone'
import { logger } from './logger'

// Configure dayjs plugins
dayjs.extend(utc)
dayjs.extend(timezone)
dayjs.locale('es')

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
  formattedInfo: string
}

interface SearchParams {
  origins: string[]
  destinations: string[]
  months: number[]
}

interface CalendarOffer {
  leg: {
    segments: Array<{
      departure: string
      flightNumber: string
      airline: string
    }>
    totalDuration: number
    stops: number
  }
  offerDetails: {
    seatAvailability: {
      seats: number
      lowAvailability: boolean
    }
    cabinClass: string
    fareBasis: string
    fare: {
      total: number
      baseFare: number
      taxes: number
    }
  }
}

export class FlightScraper {
  private api: ReturnType<typeof axios.create>
  private token: string | null
  private tokenExpiry: dayjs.Dayjs | null

  constructor() {
    this.api = axios.create({
      baseURL: 'https://api.aerolineas.com.ar/v1',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
        'x-channel-id': 'WEB_AR'
      }
    })
    this.token = null
    this.tokenExpiry = null
  }

  private async getAccessToken(): Promise<string> {
    try {
      // If we have a valid token, return it
      if (this.token && this.tokenExpiry && dayjs().isBefore(this.tokenExpiry)) {
        return this.token
      }

      logger.info('Fetching new access token from Aerolineas website...')
      const response = await axios.get('https://www.aerolineas.com.ar/')
      const html = response.data

      // Extract token using regex
      const tokenMatch = html.match(/window\.__ACCESS_TOKEN__\s*=\s*"([^"]+)"/)
      if (!tokenMatch || !tokenMatch[1]) {
        throw new Error('Could not find access token in response')
      }

      const token = tokenMatch[1]
      
      // Decode the JWT token to get expiration
      const tokenParts = token.split('.')
      if (tokenParts.length !== 3) {
        throw new Error('Invalid token format')
      }

      const payload = JSON.parse(Buffer.from(tokenParts[1], 'base64').toString())
      this.tokenExpiry = dayjs.unix(payload.exp)
      this.token = token

      // Update the axios instance with the new token
      this.api.defaults.headers['Authorization'] = `Bearer ${token}`
      
      logger.info('Successfully fetched new access token')
      return token
    } catch (error) {
      logger.error('Error fetching access token:', error instanceof Error ? error.message : 'Unknown error')
      throw error
    }
  }

  private async ensureValidToken(): Promise<void> {
    await this.getAccessToken()
  }

  private formatFlightInfo(flight: Partial<Flight>): string {
    const formatDateSimple = (dateStr: string) => {
      return dayjs(dateStr)
        .tz('America/Argentina/Buenos_Aires')
        .format('DD/MM/YYYY')
    }

    const formatPrice = (price: number) => {
      return new Intl.NumberFormat('es-AR', {
        style: 'currency',
        currency: 'ARS'
      }).format(price)
    }

    const formatDuration = (duration: number) => {
      const hours = Math.floor(duration / 60)
      const minutes = duration % 60
      return `${hours}h ${minutes}m`
    }

    const typeText = flight.type === 'outbound' ? 'IDA' : 'VUELTA'
    const stopsText = flight.stops === 0 ? 'DIRECTO' : `${flight.stops} ESCALA${flight.stops && flight.stops > 1 ? 'S' : ''}`
    const availabilityText = flight.lowAvailability ? '⚠️ ÚLTIMAS PLAZAS' : '✅ DISPONIBLE'
    const cabinClassText = flight.cabinClass === 'Economy' ? 'Económica' : flight.cabinClass
    const durationText = flight.duration ? formatDuration(flight.duration) : ''

    return `
🛫 VUELO DE ${typeText} - ${flight.route}
📅 ${flight.date ? formatDateSimple(flight.date) : ''}
⏰ ${flight.departureTime}
💰 ${flight.totalPrice ? formatPrice(flight.totalPrice) : ''}
✈️ ${flight.airline} - ${stopsText}
💺 ${flight.seatsAvailable} asientos disponibles
🕒 ${durationText}
🎫 Clase: ${cabinClassText} (${flight.fareBasis})
${availabilityText}
-------------------`
  }

  private processFlights(
    calendarOffers: CalendarOffer[] | undefined,
    type: 'outbound' | 'return',
    origin: string,
    destination: string
  ): Flight[] {
    if (!calendarOffers || !Array.isArray(calendarOffers)) return []

    return calendarOffers
      .filter(offer => offer.leg && offer.offerDetails)
      .map(offer => {
        const flight = offer.leg.segments[0]
        const offerDetails = offer.offerDetails
        const totalPrice = offerDetails.fare.total
        const departureTime = flight.departure.split('T')[1].substring(0, 5)
        const flightNumber = flight.flightNumber
        const date = flight.departure.split('T')[0]
        const duration = offer.leg.totalDuration
        const stops = offer.leg.stops
        const airline = flight.airline
        const seatsAvailable = offerDetails.seatAvailability.seats
        const lowAvailability = offerDetails.seatAvailability.lowAvailability
        const cabinClass = offerDetails.cabinClass
        const fareBasis = offerDetails.fareBasis
        const baseFare = offerDetails.fare.baseFare
        const taxes = offerDetails.fare.taxes

        const flightData = {
          type,
          route: `${origin}-${destination}`,
          totalPrice,
          departureTime,
          flightNumber,
          date,
          origin,
          destination,
          duration,
          stops,
          airline,
          seatsAvailable,
          lowAvailability,
          cabinClass,
          fareBasis,
          baseFare,
          taxes,
        }

        return {
          ...flightData,
          formattedInfo: this.formatFlightInfo(flightData)
        }
      })
  }

  async searchFlights(params: SearchParams): Promise<Flight[]> {
    // Ensure we have a valid token before searching
    await this.ensureValidToken()
    
    const allFlights: Flight[] = []

    // Search flights for each month, origin and destination
    for (const monthsAhead of params.months) {
      const searchDate = dayjs().add(monthsAhead, 'month').startOf('month')
      const returnDate = searchDate.add(30, 'day')

      logger.info(`Buscando vuelos para el mes de ${searchDate.format('MMMM YYYY')}`)

      const formatDate = (date: dayjs.Dayjs) => date.format('YYYYMMDD')

      for (const origin of params.origins) {
        for (const destination of params.destinations) {
          if (origin === destination) continue // Skip same airport

          try {
            logger.info(`Buscando vuelos de ${origin} a ${destination} para ${searchDate.format('MMMM YYYY')}`)

            const searchParams = new URLSearchParams({
              adt: '2',
              inf: '0',
              chd: '0',
              flexDates: 'true',
              cabinClass: 'Economy',
              flightType: 'ROUND_TRIP'
            })

            searchParams.append('leg', `${origin}-${destination}-${formatDate(searchDate)}`)
            searchParams.append('leg', `${destination}-${origin}-${formatDate(returnDate)}`)

            const response = await this.api.get(`/flights/offers?${searchParams.toString()}`)
            logger.debug('Payload:', `/flights/offers?${searchParams.toString()}`)

            if (!response.data || !response.data.calendarOffers) {
              logger.warn(`No se encontraron ofertas para ${origin}-${destination} en ${searchDate.format('MMMM YYYY')}`)
              continue
            }

            // Process outbound flights
            const outboundFlights = this.processFlights(
              response.data.calendarOffers[0],
              'outbound',
              origin,
              destination
            )

            // Process return flights
            const returnFlights = this.processFlights(
              response.data.calendarOffers[1],
              'return',
              destination,
              origin
            )

            allFlights.push(...outboundFlights, ...returnFlights)

          } catch (error) {
            logger.error(
              `Error buscando vuelos de ${origin} a ${destination} para ${searchDate.format('MMMM YYYY')}:`,
              error instanceof Error ? error.message : 'Unknown error'
            )
            if (axios.isAxiosError(error) && error.response) {
              logger.error('Detalles del error:', error.response.data)
            }
          }
        }
      }
    }

    // Sort flights by price
    return allFlights.sort((a, b) => a.totalPrice - b.totalPrice)
  }
} 