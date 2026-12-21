/**
 * The campaign page switches to its compact one-column layout below 56rem of container width,
 * the same breakpoint as the `campaign-page` container queries. rem follows the root font size.
 */
export function isCompactCampaignWidth(widthPx: number): boolean {
  const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16
  return widthPx < 56 * rem
}
