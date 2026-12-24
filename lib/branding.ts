export type ThemePreference = 'light' | 'dark' | 'system'

export type PublicBranding = {
  organizationName: string
  organizationLogo: string
  organizationTagline: string
  organizationWebsite: string
  organizationEmail: string
  organizationPhone: string
  organizationAddress: string
  brandColor: string
  defaultTheme: ThemePreference
  timezone: string
}

export const DEFAULT_BRAND_COLOR = '#276b72'

export const BRAND_COLOR_PRESETS: ReadonlyArray<{ name: string; value: string }> = [
  { name: 'Daymark teal', value: '#276b72' },
  { name: 'Harbor blue', value: '#25549c' },
  { name: 'Pine green', value: '#2c6b47' },
  { name: 'Ember', value: '#a64b2a' },
  { name: 'Plum', value: '#6b3f7d' },
  { name: 'Graphite', value: '#3f4c5a' },
]

export const DEFAULT_THEME: ThemePreference = 'system'

export function isThemePreference(value: unknown): value is ThemePreference {
  return value === 'light' || value === 'dark' || value === 'system'
}

export function normalizeHexColor(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const raw = value.trim().toLowerCase()
  if (/^#[0-9a-f]{6}$/.test(raw)) return raw
  if (/^#[0-9a-f]{3}$/.test(raw)) return `#${raw[1]}${raw[1]}${raw[2]}${raw[2]}${raw[3]}${raw[3]}`
  return null
}

type Rgb = { r: number; g: number; b: number }

function hexToRgb(hex: string): Rgb {
  const value = normalizeHexColor(hex) ?? DEFAULT_BRAND_COLOR
  return {
    r: parseInt(value.slice(1, 3), 16),
    g: parseInt(value.slice(3, 5), 16),
    b: parseInt(value.slice(5, 7), 16),
  }
}

function rgbToHex({ r, g, b }: Rgb) {
  const channel = (value: number) => Math.max(0, Math.min(255, Math.round(value))).toString(16).padStart(2, '0')
  return `#${channel(r)}${channel(g)}${channel(b)}`
}

function mixHex(base: string, other: string, baseWeight: number) {
  const a = hexToRgb(base)
  const b = hexToRgb(other)
  return rgbToHex({
    r: a.r * baseWeight + b.r * (1 - baseWeight),
    g: a.g * baseWeight + b.g * (1 - baseWeight),
    b: a.b * baseWeight + b.b * (1 - baseWeight),
  })
}

function relativeLuminance(hex: string) {
  const { r, g, b } = hexToRgb(hex)
  const linear = (channel: number) => {
    const value = channel / 255
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b)
}

export function readableTextColor(background: string) {
  // Below ~0.18 luminance, white text keeps at least a 4.5:1 contrast ratio.
  return relativeLuminance(background) > 0.18 ? '#0d171a' : '#ffffff'
}

export type BrandPalette = {
  light: { brand: string; brandSoft: string; accent: string; accentForeground: string; ring: string; primaryForeground: string }
  dark: { brand: string; brandSoft: string; accent: string; accentForeground: string; ring: string; primaryForeground: string }
}

export function brandPalette(brandColor: string): BrandPalette {
  const brand = normalizeHexColor(brandColor) ?? DEFAULT_BRAND_COLOR
  const lightBrand = brand
  const darkBrand = mixHex(brand, '#ffffff', 0.62)
  return {
    light: {
      brand: lightBrand,
      brandSoft: mixHex(brand, '#ffffff', 0.1),
      accent: mixHex(brand, '#ffffff', 0.11),
      accentForeground: mixHex(brand, '#000000', 0.86),
      ring: mixHex(brand, '#ffffff', 0.45),
      primaryForeground: readableTextColor(lightBrand),
    },
    dark: {
      brand: darkBrand,
      brandSoft: mixHex(brand, '#0c1316', 0.24),
      accent: mixHex(brand, '#0c1316', 0.2),
      accentForeground: mixHex(brand, '#ffffff', 0.74),
      ring: mixHex(brand, '#ffffff', 0.42),
      primaryForeground: readableTextColor(darkBrand),
    },
  }
}

export type BrandingStyle = Record<string, string>

export function brandingStyleVars(brandColor: string): BrandingStyle {
  const palette = brandPalette(brandColor)
  return {
    '--brand-light': palette.light.brand,
    '--primary-fg-light': palette.light.primaryForeground,
    '--brand-soft-light': palette.light.brandSoft,
    '--accent-light': palette.light.accent,
    '--accent-fg-light': palette.light.accentForeground,
    '--ring-light': palette.light.ring,
    '--brand-dark': palette.dark.brand,
    '--primary-fg-dark': palette.dark.primaryForeground,
    '--brand-soft-dark': palette.dark.brandSoft,
    '--accent-dark': palette.dark.accent,
    '--accent-fg-dark': palette.dark.accentForeground,
    '--ring-dark': palette.dark.ring,
  }
}

export function isValidLogoDataUrl(value: unknown): value is string {
  return typeof value === 'string' && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/.test(value)
}

export const MAX_LOGO_DATA_LENGTH = 38_000
