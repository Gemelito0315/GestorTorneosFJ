/**
 * Worker de borde para GestorDeTorneosFJ en Cloudflare Workers.
 * - Redirige /api/* y /uploads/* hacia BACKEND_ORIGIN cuando esté configurado.
 * - Devuelve 503 JSON claro si BACKEND_ORIGIN aún no se ha definido.
 * - Sirve los archivos estáticos de Angular SPA mediante env.ASSETS.
 */
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const isBackendRoute =
      url.pathname === '/api' ||
      url.pathname.startsWith('/api/') ||
      url.pathname.startsWith('/uploads/');

    if (isBackendRoute) {
      const origin = (env.BACKEND_ORIGIN ?? '').trim().replace(/\/+$/, '');
      if (!origin) {
        return Response.json(
          {
            statusCode: 503,
            message:
              'Backend no configurado aún. Define la variable o secreto BACKEND_ORIGIN en el Worker.',
          },
          { status: 503 },
        );
      }

      const targetUrl = `${origin}${url.pathname}${url.search}`;
      const headers = new Headers(request.headers);
      headers.set('x-forwarded-host', url.host);
      headers.set('x-forwarded-proto', url.protocol.replace(':', ''));

      return fetch(targetUrl, {
        method: request.method,
        headers,
        body: request.method === 'GET' || request.method === 'HEAD' ? undefined : request.body,
        redirect: 'manual',
      });
    }

    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return new Response('Recurso no encontrado', { status: 404 });
  },
};
