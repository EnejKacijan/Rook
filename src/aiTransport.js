import { CapacitorHttp } from '@capacitor/core';
import { rookPlatform } from './platform.js';

export const NATIVE_AI_ORIGIN = 'https://rook-training.netlify.app';
const paths = new Set(['/api/account/delete', '/api/ai', '/api/ai/status', '/api/expert-lab/status', '/api/expert-feedback']);
const aborted = () => new DOMException('Aborted', 'AbortError');

export function aiEndpoint(endpoint, { platform = rookPlatform, env = import.meta.env || {} } = {}) {
  if (!paths.has(endpoint)) throw new Error('Unsupported ROOK API endpoint.');
  if (!platform.isNative) return endpoint;
  // An authorization token or photo may never follow a configurable URL to an
  // arbitrary host. Additional release hosts require an explicit code review.
  const origin = env.VITE_ROOK_NATIVE_API_ORIGIN || NATIVE_AI_ORIGIN;
  if (!platform.isIOSNative || origin !== NATIVE_AI_ORIGIN)
    throw new Error('The native ROOK API connection is not configured.');
  return `${origin}${endpoint}`;
}

export async function aiFetch(endpoint, options = {}, {
  platform = rookPlatform, env = import.meta.env || {}, http = CapacitorHttp,
} = {}) {
  const url = aiEndpoint(endpoint, { platform, env });
  const { nativeTimeoutMs = 60000, ...requestOptions } = options;
  if (!platform.isNative) return globalThis.fetch(url, requestOptions);
  if (!platform.hasPlugin('CapacitorHttp')) throw new TypeError('The native network connection is unavailable.');
  const { signal, method = 'GET', body, headers = {} } = requestOptions;
  if (signal?.aborted) throw aborted();
  const result = await new Promise((resolve, reject) => {
    let settled = false;
    let timer;
    const finish = (callback, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', cancel);
      callback(value);
    };
    const cancel = () => finish(reject, aborted());
    signal?.addEventListener('abort', cancel, { once: true });
    timer = setTimeout(cancel, nativeTimeoutMs);
    if (signal?.aborted) { cancel(); return; }
    // Explicit native HTTP avoids WKWebView CORS and does not patch Firebase's
    // network stack, fetch or XHR. Server-side Firebase verification and quotas
    // remain authoritative. Do not retry an aborted paid request automatically.
    Promise.resolve().then(() => {
      if (settled) throw aborted();
      return http.request({ url, method, headers: { accept: 'application/json', ...headers },
        ...(body === undefined ? {} : { data: body }),
        responseType: 'json', connectTimeout: Math.min(10000, nativeTimeoutMs),
        readTimeout: nativeTimeoutMs, disableRedirects: true,
      });
    }).then(value => finish(resolve, value), error => finish(reject,
      error?.name === 'AbortError' ? error : new TypeError('The ROOK server could not be reached.')));
  });
  if (signal?.aborted) throw aborted();
  if (result.status >= 300 && result.status < 400 || result.url && result.url !== url)
    throw new TypeError('The ROOK server returned an unexpected redirect.');
  const responseHeaders = new Map(Object.entries(result.headers || {}).map(([key, value]) => [key.toLowerCase(), value]));
  return {
    status: result.status, ok: result.status >= 200 && result.status < 300,
    headers: { get: name => responseHeaders.get(name.toLowerCase()) ?? null },
    async json() {
      if (signal?.aborted) throw aborted();
      return typeof result.data === 'string' ? JSON.parse(result.data) : result.data;
    },
  };
}
