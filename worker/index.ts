interface AssetsFetcher {
  fetch: (request: Request) => Promise<Response>;
}

interface WorkerEnv {
  ASSETS: AssetsFetcher;
}

const ALLOWED_HF_PREFIXES = [
  'KittenML/kitten-tts-2-nano/',
  'KittenML/kitten-tts-2-mini/',
];

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname.startsWith('/hf/')) {
      if (request.method === 'OPTIONS') {
        return new Response(null, {
          status: 204,
          headers: {
            'Access-Control-Allow-Origin': '*',
            'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
            'Access-Control-Allow-Headers': '*',
          },
        });
      }

      if (request.method !== 'GET' && request.method !== 'HEAD') {
        return new Response('Method Not Allowed', { status: 405 });
      }

      const subpath = url.pathname.slice('/hf/'.length);
      if (
        subpath.includes('..') ||
        !ALLOWED_HF_PREFIXES.some((prefix) => subpath.startsWith(prefix))
      ) {
        return new Response('Forbidden', { status: 403 });
      }

      const targetUrl = `https://huggingface.co/${subpath}${url.search}`;
      const upstream = await fetch(targetUrl, {
        method: request.method,
        redirect: 'follow',
        headers: {
          Accept: request.headers.get('Accept') || '*/*',
        },
        cf: {
          cacheEverything: true,
          cacheTtl: 86400,
        },
      } as RequestInit);

      const headers = new Headers();
      const hasContentEncoding = upstream.headers.has('content-encoding');
      const copyHeaders = hasContentEncoding
        ? ['content-type', 'etag', 'last-modified']
        : ['content-type', 'content-length', 'etag', 'last-modified'];
      for (const h of copyHeaders) {
        const val = upstream.headers.get(h);
        if (val) headers.set(h, val);
      }
      headers.set('Access-Control-Allow-Origin', '*');
      headers.set('Cache-Control', upstream.ok ? 'public, max-age=86400' : 'no-store');

      return new Response(upstream.body, {
        status: upstream.status,
        statusText: upstream.statusText,
        headers,
      });
    }

    return env.ASSETS.fetch(request);
  },
};
