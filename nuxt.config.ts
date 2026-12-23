import { DEMO_CLINIC_PHONE, DEMO_SQNS_URL } from './shared/constants/clinic'
import tailwindcss from '@tailwindcss/vite'

const publicOriginDefault =
  process.env.NUXT_PUBLIC_APP_ORIGIN ||
  process.env.PUBLIC_APP_ORIGIN ||
  process.env.APP_ORIGIN ||
  'http://localhost:3000'

const adminOriginDefault =
  process.env.NUXT_PUBLIC_ADMIN_ORIGIN ||
  process.env.ADMIN_APP_ORIGIN ||
  process.env.BETTER_AUTH_URL ||
  process.env.APP_ORIGIN ||
  'http://localhost:3000'

export default defineNuxtConfig({
  compatibilityDate: '2026-12-01',
  devtools: { enabled: false },

  experimental: { externalVue: false },

  modules: ['@nuxt/eslint'],

  css: ['~/assets/css/main.css'],

  hooks: {
    'nitro:config'(config) {
      // Keep Nuxt's HTML error pages for visitors. API errors have their own JSON contract.
      const handlers = config.errorHandler ?? []
      config.errorHandler = ['~~/server/api-error', ...[handlers].flat()]
    },
    // Nuxt supplies the legacy flag for both bundles. Vite 8 reads dev.sourcemap.css.
    'vite:extendConfig'(config) {
      if (config.css?.devSourcemap === undefined) return
      const css = config.css.devSourcemap
      delete config.css.devSourcemap
      const sourcemap = config.dev?.sourcemap
      if (typeof sourcemap !== 'boolean') {
        Object.assign(config, { dev: { ...config.dev, sourcemap: { css, ...sourcemap } } })
      }
    },
    'pages:extend'(pages) {
      if (process.env.NODE_ENV === 'development') return
      // The Tilda playground would frame a live campaign with real spins and analytics.
      const devOnly = new Set(['/design-gallery', '/admin/tilda-playground'])
      for (let i = pages.length - 1; i >= 0; i--) {
        if (devOnly.has(pages[i]!.path)) pages.splice(i, 1)
      }
    },
  },

  vite: {
    plugins: [tailwindcss()],
    // All components using inject() must share the bundled Vue SSR runtime.
    ssr: {
      noExternal: [
        '@lucide/vue',
        'reka-ui',
        '@floating-ui/vue',
        '@tanstack/vue-virtual',
        /^@vueuse\//,
      ],
    },
    optimizeDeps: {
      include: ['altcha-lib/v1'],
      // Keep mappings without shipping a second copy of each dependency's sources in dev.
      rolldownOptions: { output: { sourcemapExcludeSources: true } },
    },
    // Rolldown's timing report only describes this machine's CPU, not a build defect.
    build: { rolldownOptions: { checks: { bundlerTimings: false } } },
  },

  nitro: {
    preset: 'node-server',
    externals: {
      external: ['better-sqlite3', 'sharp'],
    },
  },

  runtimeConfig: {
    public: {
      appOrigin: publicOriginDefault,
      clinicPhone: DEMO_CLINIC_PHONE,
      sqnsBookingUrl: DEMO_SQNS_URL,
      adminOrigin: adminOriginDefault,
    },
  },

  app: {
    head: {
      htmlAttrs: { lang: 'ru' },
      meta: [
        { charset: 'utf-8' },
        { name: 'viewport', content: 'width=device-width, initial-scale=1' },
        { name: 'theme-color', content: '#FAF8F4' },
      ],
      link: [
        { rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' },
        { rel: 'icon', type: 'image/png', sizes: '32x32', href: '/favicon-32x32.png' },
        { rel: 'apple-touch-icon', sizes: '180x180', href: '/apple-touch-icon.png' },
      ],
    },
  },

  typescript: {
    strict: true,
    typeCheck: false,
  },

  eslint: {
    config: {
      stylistic: false,
    },
  },
})
