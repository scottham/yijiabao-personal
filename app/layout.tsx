import type { Metadata, Viewport } from 'next'
import { brand } from '@/lib/brand'
import './style.css'
import './chart.css'
export const metadata: Metadata = {
  applicationName: brand.short,
  description:
    `${brand.zh} · ${brand.en} (${brand.short}) — Track prices, premiums, discounts and historical data for Nasdaq and S&P 500 ETFs listed in Shanghai and Shenzhen.`,
  icons: { icon: '/brand.svg' },
}
export const viewport: Viewport = { colorScheme: 'dark light', themeColor: '#0d1015' }
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-theme="dark" data-palette="cn" data-mobile-tab="chart">
      <body>{children}</body>
    </html>
  )
}
