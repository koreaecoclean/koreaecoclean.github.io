/**
 * quote/quote.js — 1번 사이트(견적서 · 계약서) 입구 (v2.27.0)
 * 같은 코드(app/js)를 쓰고, 화면만 견적 · 계약 미팅에 맞춥니다.
 */
import { createQuoteSiteView } from '../app/js/views/quote-site.js';

const view = createQuoteSiteView(document.getElementById('quote-app'));
view.boot();

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js', { scope: './', updateViaCache: 'none' }).catch(() => null);
  });
}
