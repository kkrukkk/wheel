import withNuxt from './.nuxt/eslint.config.mjs'

export default withNuxt(
  {
    ignores: [
      '.tmp/**',
      'data/**',
      'test-results/**',
      'playwright-report/**',
      'docs/**',
      'drizzle/**',
      '.github/**',
    ],
  },
  {
    rules: {
      'vue/multi-word-component-names': 'off',
      'vue/html-self-closing': 'off',
    },
  }
)
