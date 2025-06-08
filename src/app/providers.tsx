'use client'

import { CacheProvider } from '@chakra-ui/next-js'
import { ChakraProvider, extendTheme } from '@chakra-ui/react'

const theme = extendTheme({
  colors: {
    brand: {
      50: '#e6f1ff',
      100: '#c0d4ff',
      200: '#99b7ff',
      300: '#739aff',
      400: '#4c7dff',
      500: '#2660ff',
      600: '#1e4dcc',
      700: '#173a99',
      800: '#0f2666',
      900: '#081333',
    },
  },
  fonts: {
    heading: 'var(--font-inter)',
    body: 'var(--font-inter)',
  },
})

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <CacheProvider>
      <ChakraProvider theme={theme}>
        {children}
      </ChakraProvider>
    </CacheProvider>
  )
} 