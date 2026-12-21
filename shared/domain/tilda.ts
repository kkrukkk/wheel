import { attributionKeys, campaignTag, clickId } from './attribution'

const FORWARDED_ATTRIBUTION_KEYS = Object.values(attributionKeys)

const copyTagScript = `function copyTag(from, to, key) {
    var tag = (from.get(key) || '').trim();
    var defaultSource = key === 'utm_source' && to.get(key) === 'tilda_banner';
    if (!tag || (to.has(key) && !defaultSource)) return;
    if (key.indexOf('utm_') === 0) {
      if (${campaignTag}.test(tag)) to.set(key, tag.toLowerCase().slice(0, 120));
    } else if (tag.length <= 120 && ${clickId}.test(tag)) to.set(key, tag);
  }`

export interface CampaignUrlOptions {
  publicOrigin: string
  slug: string
  utmSource?: string
  utmMedium?: string
  utmCampaign?: string
  embed?: boolean
}

export function buildCampaignPublicUrl(opts: CampaignUrlOptions): string {
  const base = opts.publicOrigin.trim().replace(/\/$/, '')
  const url = new URL(`${base}/c/${encodeURIComponent(opts.slug.trim())}`)
  if (opts.embed) url.searchParams.set('embed', '1')
  if (opts.utmSource?.trim()) url.searchParams.set('utm_source', opts.utmSource.trim())
  if (opts.utmMedium?.trim()) url.searchParams.set('utm_medium', opts.utmMedium.trim())
  if (opts.utmCampaign?.trim()) url.searchParams.set('utm_campaign', opts.utmCampaign.trim())
  return url.toString()
}

/**
 * Optional lightweight Tilda T123 / Footer script that forwards incoming ad UTM & click IDs
 * from reme-clinic.ru onto any outbound link pointing to wheel.reme-clinic.ru.
 */
export function buildTildaUtmPassthroughSnippet(publicOrigin: string): string {
  const cleanOrigin = publicOrigin.trim().replace(/\/$/, '')
  const keysJson = JSON.stringify(FORWARDED_ATTRIBUTION_KEYS)
  return `<!-- Re'Me Wheel: автопередача UTM-меток на кнопки акции (блок T123 в подвале сайта) -->
<script>
(function () {
  var wheelOrigin = ${JSON.stringify(cleanOrigin)};
  var keys = ${keysJson};
  var src = new URLSearchParams(window.location.search);
  ${copyTagScript}
  function decorate() {
    var links = document.querySelectorAll('a[href^="' + wheelOrigin + '"]');
    for (var i = 0; i < links.length; i++) {
      try {
        var u = new URL(links[i].href);
        if (u.origin !== wheelOrigin || (u.pathname !== '/' && !u.pathname.startsWith('/c/'))) continue;
        for (var k = 0; k < keys.length; k++) {
          var key = keys[k];
          copyTag(src, u.searchParams, key);
        }
        if (!u.searchParams.has('utm_source')) u.searchParams.set('utm_source', 'tilda_site');
        links[i].href = u.toString();
      } catch (e) {}
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', decorate);
  else decorate();
})();
</script>`
}

/**
 * Ready-to-copy Tilda T123 inline iframe snippet with automatic height sync (no double scrollbars).
 * The frame's corner repeats the campaign card radius (`--radius-card-token` on the campaign
 * surface) as a number: the pasted snippet cannot read the app's tokens.
 */
export function buildTildaInlineSnippet(params: { publicOrigin: string; slug: string }): string {
  const cleanOrigin = params.publicOrigin.trim().replace(/\/$/, '')
  const baseEmbedUrl = `${cleanOrigin}/c/${encodeURIComponent(params.slug.trim())}?embed=1`
  const keysJson = JSON.stringify(FORWARDED_ATTRIBUTION_KEYS)
  // One id per campaign, so two campaigns on one Tilda page each size their own frame.
  const frameId = `reme-wheel-${params.slug.trim().replace(/[^a-z0-9-]/gi, '')}`

  return `<!-- Re'Me Wheel: встроенный блок внутри страницы Tilda (блок T123) -->
<div style="max-width: 1160px; margin: 0 auto;">
  <iframe
    id="${frameId}"
    title="Подарки Re'Me Clinic"
    loading="lazy"
    allow="clipboard-write"
    referrerpolicy="origin"
    style="width: 100%; height: 680px; border: 0; border-radius: 12px; display: block;"
  ></iframe>
  <a href="${baseEmbedUrl.split('?')[0]}" target="_blank" rel="noopener noreferrer" style="display:inline-flex;align-items:center;min-height:44px">Открыть акцию на отдельной странице</a>
</div>
<script>
(function () {
  var baseUrl = ${JSON.stringify(baseEmbedUrl)};
  var expectedOrigin = ${JSON.stringify(cleanOrigin)};
  var keys = ${keysJson};
  var frame = document.getElementById(${JSON.stringify(frameId)});
  if (!frame) return;
  var u = new URL(baseUrl);
  var sp = new URLSearchParams(window.location.search);
  ${copyTagScript}
  for (var i = 0; i < keys.length; i++) {
    copyTag(sp, u.searchParams, keys[i]);
  }
  if (!u.searchParams.has('utm_source')) u.searchParams.set('utm_source', 'tilda_inline');
  var pending, timer;
  function cancelReveal() { clearTimeout(timer); pending = null; }
  function settle() {
    if (!pending) return;
    clearTimeout(timer);
    timer = setTimeout(function () {
      var target = pending;
      pending = null;
      if (!target || !frame.isConnected) return;
      var y = frame.getBoundingClientRect().top + Math.min(target.top, frame.offsetHeight);
      var viewport = window.visualViewport;
      var top = viewport ? viewport.offsetTop : 0;
      var height = viewport ? viewport.height : window.innerHeight;
      if (y >= top && y + target.height <= top + height) return;
      var margin = Math.max(0, (height - target.height) / 2);
      window.scrollBy({ top: y - top - margin, behavior:'instant' });
    }, 160);
  }
  ['touchstart','wheel','pointerdown','keydown'].forEach(function (event) {
    window.addEventListener(event, cancelReveal, { passive: true });
  });
  window.addEventListener('resize', settle);
  if (window.visualViewport) window.visualViewport.addEventListener('resize', settle);
  window.addEventListener('message', function (e) {
    if (e.origin !== expectedOrigin || e.source !== frame.contentWindow || !e.data) return;
    if (e.data.type === 'reme-wheel:resize' && Number.isFinite(e.data.height) && e.data.height > 0) {
      var height = Math.min(12000, Math.ceil(e.data.height)) + 'px';
      if (frame.style.height !== height) { frame.style.height = height; settle(); }
    }
    if (e.data.type === 'reme-wheel:reveal' && Number.isFinite(e.data.top) && e.data.top >= 0 && e.data.top <= 12000 &&
        Number.isFinite(e.data.height) && e.data.height > 0 && e.data.height <= 12000) {
      pending = {top:e.data.top, height:e.data.height};
      settle();
    }
  });
  frame.src = u.toString();
  u.searchParams.delete('embed');
  if (frame.nextElementSibling) frame.nextElementSibling.href = u.toString();
})();
</script>`
}
