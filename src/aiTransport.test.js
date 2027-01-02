import { afterEach, expect, it, vi } from 'vitest';
import { aiEndpoint, aiFetch, NATIVE_AI_ORIGIN } from './aiTransport.js';

const platform = { isNative: true, isIOSNative: true, hasPlugin: name => name === 'CapacitorHttp' };
const setup = (response = { status: 200, data: { data: { text: 'Reply' } }, headers: {} }) => ({
  platform, env: {}, http: { request: vi.fn(async () => response) },
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it('keeps web URLs and fetch options unchanged', async () => {
  const response = {}; vi.stubGlobal('fetch', vi.fn(async () => response));
  expect(await aiFetch('/api/ai/status', { cache: 'no-store', nativeTimeoutMs: 10000 }, { platform: { isNative: false } })).toBe(response);
  expect(fetch).toHaveBeenCalledWith('/api/ai/status', { cache: 'no-store' });
});
it.each(['/api/ai', '/api/ai/status', '/api/expert-lab/status', '/api/expert-feedback'])('routes the native endpoint to the reviewed HTTPS backend: %s', endpoint => {
  expect(aiEndpoint(endpoint, { platform, env: {} })).toBe(`${NATIVE_AI_ORIGIN}${endpoint}`);
});
it.each(['http://rook-training.netlify.app', 'https://rook-training.netlify.app.evil.test', 'https://example.test', 'https://rook-training.netlify.app/path'])('rejects unsafe or unreviewed API origins: %s', origin => {
  expect(() => aiEndpoint('/api/ai', { platform, env: { VITE_ROOK_NATIVE_API_ORIGIN: origin } })).toThrow(/not configured/);
});
it('never uses arbitrary URLs or falls back to WebView fetch for unsupported native hosts', async () => {
  vi.stubGlobal('fetch', vi.fn());
  await expect(aiFetch('https://example.test/api/ai', {}, setup())).rejects.toThrow(/Unsupported/);
  await expect(aiFetch('/api/ai', {}, { ...setup(), platform: { ...platform, isIOSNative: false } })).rejects.toThrow(/not configured/);
  await expect(aiFetch('/api/ai', {}, { ...setup(), platform: { ...platform, hasPlugin: () => false } })).rejects.toThrow(/unavailable/);
  expect(fetch).not.toHaveBeenCalled();
});
it('sends JSON and the Firebase bearer token in headers without redirects or changing global fetch', async () => {
  vi.stubGlobal('fetch', vi.fn());
  const options = setup(); const body = JSON.stringify({ operation: 'coach', payload: { message: 'Hello' } });
  const response = await aiFetch('/api/ai', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer synthetic' }, body }, options);
  expect(await response.json()).toEqual({ data: { text: 'Reply' } });
  expect(options.http.request).toHaveBeenCalledWith(expect.objectContaining({
    url: `${NATIVE_AI_ORIGIN}/api/ai`, method: 'POST', data: body, disableRedirects: true,
    headers: expect.objectContaining({ authorization: 'Bearer synthetic', 'content-type': 'application/json' }),
  }));
  expect(fetch).not.toHaveBeenCalled();
});
it('preserves error status and case-insensitive retry-after for canonical error handling', async () => {
  const response = await aiFetch('/api/ai', {}, setup({ status: 429, data: '{"code":"rate-limit"}', headers: { 'Retry-After': '120' } }));
  expect(response.ok).toBe(false); expect(response.status).toBe(429);
  expect(response.headers.get('retry-after')).toBe('120');
  expect(await response.json()).toEqual({ code: 'rate-limit' });
});
it('does not start an already-aborted request', async () => {
  const options = setup(), controller = new AbortController(); controller.abort();
  await expect(aiFetch('/api/ai', { signal: controller.signal }, options)).rejects.toMatchObject({ name: 'AbortError' });
  expect(options.http.request).not.toHaveBeenCalled();
});
it('ignores a late native result after cancellation and never retries', async () => {
  const options = setup(), controller = new AbortController(); let resolve;
  options.http.request.mockReturnValueOnce(new Promise(done => { resolve = done; }));
  const pending = aiFetch('/api/ai', { signal: controller.signal }, options);
  const assertion = expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  await vi.waitFor(() => expect(options.http.request).toHaveBeenCalled());
  controller.abort(); await assertion;
  resolve({ status: 200, data: { data: { text: 'Late reply' } } });
  await Promise.resolve(); expect(options.http.request).toHaveBeenCalledOnce();
});
it('bounds a stalled native bridge by the caller deadline', async () => {
  vi.useFakeTimers(); const options = setup(); options.http.request.mockReturnValueOnce(new Promise(() => {}));
  const pending = aiFetch('/api/ai/status', { nativeTimeoutMs: 10000 }, options);
  const assertion = expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  await vi.advanceTimersByTimeAsync(10000); await assertion;
  expect(options.http.request).toHaveBeenCalledOnce();
});
it.each([{ status: 302, headers: {}, data: {} }, { status: 200, headers: {}, data: {}, url: 'https://example.test/api/ai' }])('rejects redirects without following them', async response => {
  await expect(aiFetch('/api/ai', {}, setup(response))).rejects.toThrow(/unexpected redirect/);
});
it('maps bridge network failures to a safe network error', async () => {
  const options = setup(); options.http.request.mockRejectedValueOnce(new Error('PRIVATE NATIVE DIAGNOSTIC'));
  await expect(aiFetch('/api/ai/status', {}, options)).rejects.toThrow('The ROOK server could not be reached.');
});
