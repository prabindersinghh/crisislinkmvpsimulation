import type { Metadata } from 'next'
import './globals.css'

export const metadata: Metadata = {
  title: 'CrisisLink — AI Emergency Co-Pilot',
  description: 'AI Emergency Co-Pilot Simulation — Solution Challenge 2026',
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  )
}
