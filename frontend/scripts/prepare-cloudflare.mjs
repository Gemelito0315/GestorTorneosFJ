import {
  cleanBuildOutputDir,
  getWorkerBundleDir,
  writeAssets,
  writeRootConfig,
  writeWorkerConfig,
} from '@cloudflare/build-output-utils';
import { cpSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';

const frontendRoot = resolve(import.meta.dirname, '..');
const browserDistDir = join(frontendRoot, 'dist', 'frontend', 'browser');
const cloudflareAssetsDir = join(frontendRoot, 'dist', 'cloudflare-assets');
const workerEntrySource = join(frontendRoot, 'worker', 'index.mjs');

if (!existsSync(browserDistDir)) {
  throw new Error(
    `No existe ${browserDistDir}. Ejecuta primero "npm run build" en frontend/.`,
  );
}

rmSync(cloudflareAssetsDir, { recursive: true, force: true });
mkdirSync(cloudflareAssetsDir, { recursive: true });
cpSync(browserDistDir, cloudflareAssetsDir, { recursive: true });

// Angular con outputMode="server" genera index.csr.html en lugar de index.html.
// Cloudflare Workers Static Assets sirve index.html en "/" y como fallback SPA.
const csrIndex = join(cloudflareAssetsDir, 'index.csr.html');
const spaIndex = join(cloudflareAssetsDir, 'index.html');
if (!existsSync(spaIndex) && existsSync(csrIndex)) {
  cpSync(csrIndex, spaIndex);
}

await cleanBuildOutputDir(frontendRoot);

const backendOrigin = (process.env.BACKEND_ORIGIN ?? '').trim().replace(/\/+$/, '');
const workerEnv = {
  ASSETS: { type: 'assets' },
  ...(backendOrigin
    ? { BACKEND_ORIGIN: { type: 'text', value: backendOrigin } }
    : {}),
};

await writeRootConfig({
  root: frontendRoot,
  buildContext: { isPreview: false },
  producer: { name: 'torneo-billar-prepare-cloudflare', version: '1.0.0' },
});

await writeAssets({
  root: frontendRoot,
  sourceDirectory: cloudflareAssetsDir,
});

const bundleDir = getWorkerBundleDir(frontendRoot);
mkdirSync(bundleDir, { recursive: true });
cpSync(workerEntrySource, join(bundleDir, 'index.mjs'));

await writeWorkerConfig({
  root: frontendRoot,
  config: {
    name: 'gestordetorneosfj',
    compatibilityDate: '2026-12-01',
    assets: {
      notFoundHandling: 'single-page-application',
      runWorkerFirst: ['/api', '/api/*', '/uploads/*'],
    },
    env: workerEnv,
  },
  manifest: {
    type: 'complete',
    mainModule: 'index.mjs',
    modules: {
      'index.mjs': { type: 'esm' },
    },
  },
});

console.log(`Salida prebuilt de Cloudflare lista en: ${join(frontendRoot, '.cloudflare', 'output')}`);
