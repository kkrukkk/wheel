import cyrillic from '@fontsource-variable/geologica/files/geologica-cyrillic-wght-normal.woff2?url'
import latin from '@fontsource-variable/geologica/files/geologica-latin-wght-normal.woff2?url'
import type { campaignTheme } from '~/utils/campaignTheme'

/**
 * Dialogs live outside the campaign's root, and a browser paints its own bars and overscroll:
 * <html> carries the theme as well.
 */
export function useCampaignDocument(theme: Ref<ReturnType<typeof campaignTheme>>) {
  useHead({
    meta: [
      { name: 'viewport', content: 'width=device-width, initial-scale=1, viewport-fit=cover' },
      { name: 'theme-color', content: () => theme.value.style['--cmp-block'] },
    ],
    // The headline is the first thing read: its letters arrive with the page, not after the styles.
    link: [cyrillic, latin].map((href) => ({
      rel: 'preload',
      as: 'font',
      type: 'font/woff2',
      href,
      crossorigin: '',
    })),
    htmlAttrs: {
      'data-surface': 'campaign',
      'data-preset': () => theme.value['data-preset'],
      style: () =>
        Object.entries(theme.value.style)
          .filter(([name]) => name.startsWith('--cmp-'))
          .map((pair) => pair.join(':'))
          .join(';'),
    },
  })
}
