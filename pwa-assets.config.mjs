const flat = { padding: 0, resizeOptions: { background: '#1b4d3b' } }
export default {
  images: ['public/logo.svg'],
  preset: {
    transparent: { sizes: [64, 192, 512], favicons: [[48, 'favicon.ico']], padding: 0 },
    maskable: { sizes: [512], ...flat },
    apple: { sizes: [180], ...flat },
  },
}
