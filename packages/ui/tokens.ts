export const COSMIVO_TOKENS = {
  brand: {
    name: 'cosmivo.',
    tagline: 'Beyond human hours.',
    parent: 'Cosmic Digitalz',
    logoPath: '/brand/cosmivo-logo.png',
  },
  colors: {
    deepForestGreen: '#173F32',
    primaryGreen: '#2F6B4F',
    sageGreen: '#61766B',
    warmBeige: '#F3E6D2',
    warmBeigeSoft: '#F9F3E8',
    offWhite: '#F6F5EF',
    surfaceWhite: '#FFFFFF',
    nearBlack: '#111111',
    borderSubtle: '#DDD6C8',
    status: {
      successBg: '#E6F2EB',
      successText: '#173F32',
      warningBg: '#FDF3DF',
      warningText: '#7A4B00',
      dangerBg: '#FCEAE8',
      dangerText: '#8C2318',
      neutralBg: '#EDE9DF',
      neutralText: '#3E4B44',
    },
  },
  typography: {
    heading: '"Space Grotesk", ui-sans-serif, system-ui, sans-serif',
    body: '"Geist", "Inter", ui-sans-serif, system-ui, sans-serif',
    mono: '"JetBrains Mono", ui-monospace, SFMono-Regular, monospace',
  },
} as const;
