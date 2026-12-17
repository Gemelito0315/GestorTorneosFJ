import { bindings, defineConfig } from 'cf/config';

export default defineConfig({
  worker: {
    name: 'gestordetorneosfj',
    compatibilityDate: '2026-12-01',
    assets: {
      notFoundHandling: 'single-page-application',
      runWorkerFirst: ['/api', '/api/*', '/uploads/*'],
    },
    env: {
      ASSETS: bindings.assets(),
    },
  },
});
