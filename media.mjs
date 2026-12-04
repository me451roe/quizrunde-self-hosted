import { need, requireHost, sameOriginWrite, secret } from './auth.mjs';

const limit = 2 * 1024 * 1024;
export function imageType(bytes) {
  if (bytes.length > 12 && bytes.slice(0, 8).every((value, i) => value === [137, 80, 78, 71, 13, 10, 26, 10][i])) return 'image/png';
  if (bytes.length > 12 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return 'image/jpeg';
  const signature = new TextDecoder('ascii').decode(bytes.slice(0, 12));
  if (signature.startsWith('RIFF') && signature.endsWith('WEBP')) return 'image/webp';
  return null;
}
export async function mediaAPI(request, store, context, bucket) {
  const path = new URL(request.url).pathname;
  need(bucket, 503, 'Image storage is not configured.');
  if (path === '/api/media' && request.method === 'POST') {
    requireHost(context, 'quiz:write'); sameOriginWrite(request);
    need(await store.rate('media:' + context.userId, 30, 86_400_000), 429, 'Daily image upload limit reached.');
    need(!request.headers.get('content-length') || Number(request.headers.get('content-length')) <= limit, 413, 'Images must be at most 2 MB.');
    need(request.body, 400, 'Choose an image.');
    const reader = request.body.getReader(); const parts = []; let size = 0;
    for (;;) {
      const { done, value } = await reader.read(); if (done) break;
      size += value.length; if (size > limit) { await reader.cancel(); throw Object.assign(new Error('Images must be at most 2 MB.'), { status: 413 }); }
      parts.push(value);
    }
    const bytes = new Uint8Array(size); let offset = 0;
    for (const part of parts) { bytes.set(part, offset); offset += part.length; }
    const type = imageType(bytes);
    need(type && request.headers.get('content-type') === type, 415, 'Only PNG, JPEG and WebP images are allowed.');
    const id = secret();
    await bucket.put(id, bytes, { httpMetadata: { contentType: type } });
    await store.authCreate('media', id, { subject: context.userId, size, type, created: Date.now() });
    return Response.json({ image: '/media/' + id }, { status: 201 });
  }
  const match = path.match(/^\/media\/([a-f0-9]{64})$/);
  need(match && ['GET', 'HEAD'].includes(request.method), 404, 'Image not found.');
  const object = await bucket.get(match[1]);
  need(object, 404, 'Image not found.');
  return new Response(request.method === 'HEAD' ? null : object.body, { headers: {
    'content-type': object.httpMetadata.contentType, 'cache-control': 'public, max-age=604800, immutable',
    'content-security-policy': "default-src 'none'; sandbox", 'x-content-type-options': 'nosniff',
    'content-disposition': 'inline',
  } });
}
