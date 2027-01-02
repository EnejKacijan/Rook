import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { configDefaults } from 'vitest/config';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { readdirSync,readFileSync,writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

function buildId(){
  const root=fileURLToPath(new URL('./src/',import.meta.url));
  const sources=readdirSync(root,{recursive:true,withFileTypes:true})
    .filter(f=>f.isFile() && /\.(jsx?|css|json|svg)$/.test(f.name) && !/\.test\./.test(f.name))
    .map(f=>'src/'+(f.parentPath.slice(root.length)+'/'+f.name).replaceAll('\\','/').replace(/^\//,'')).sort();
  const hash=createHash('sha256');
  for(const path of [...sources,'package-lock.json','index.html','public/sw.js','public/privacy.html','public/support.html','vite.config.js'])
    hash.update(path).update('\0').update(readFileSync(new URL(path,import.meta.url))).update('\0');
  return hash.digest('hex').slice(0,16);
}

const hostedAiRoutes = '^/api/ai(?:/status)?$';

function rookLocalApi({ hostedAi = false } = {}) {
  let handlerPromise;
  const handleApi = async (request, response, next) => {
    if (!String(request.url || '').split('?')[0].startsWith('/api/')) {
      next();
      return;
    }
    // Let Vite's HTTPS proxy handle only the normal authenticated AI routes.
    // Expert/admin endpoints continue to use the local, closed-by-default API.
    if (hostedAi && new RegExp(hostedAiRoutes).test(request.url || '')) {
      next();
      return;
    }
    try {
      const { rookRequestHandler } = await (handlerPromise ||= import(
        './server.mjs'
      ));
      await rookRequestHandler(request, response);
    } catch (error) {
      if (response.headersSent) {
        response.end();
        return;
      }
      response.writeHead(500, { 'content-type': 'application/json' });
      response.end(
        JSON.stringify({ error: error?.message || 'Local API unavailable.' })
      );
    }
  };
  return {
    name: 'rook-local-api',
    configureServer(server) {
      server.middlewares.use(handleApi);
    },
    configurePreviewServer(server) {
      server.middlewares.use(handleApi);
    },
  };
}

export default defineConfig(({ mode, command }) => {
  const env = loadEnv(mode, process.cwd(), '');
  // Opt-in local preview only; no server credentials are copied to the device
  // or browser. The hosted API still verifies identity and enforces its quotas.
  const contact=env.VITE_ROOK_SUPPORT_EMAIL?.trim()||'';
  if(contact&&!/^[a-z0-9._+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(contact))throw new Error('Invalid ROOK support email.');
  const hostedAi = command === 'serve' && mode !== 'test' && env.ROOK_DEV_USE_HOSTED_AI === 'true';
  const proxy = hostedAi ? {
    [hostedAiRoutes]: { target: 'https://rook-training.netlify.app', changeOrigin: true, secure: true },
  } : undefined;
  // These values remain server-only. Loading them here lets local Vite use
  // the same /api routes as the production Netlify function.
  for (const [key, value] of Object.entries(env))
    if (/^(?:OPENAI_|EXPERT_|ROOK_AI_|ROOK_FIREBASE_|ROOK_APPLE_|GOOGLE_APPLICATION_CREDENTIALS$)/.test(key)) process.env[key] = value;
  return {
    plugins: [react(), rookLocalApi({ hostedAi }), {
      name:'rook-support-contact',
      writeBundle({dir}){
        if(!contact||!dir)return;
        const path=resolve(dir,'support.html');
        const page=readFileSync(path,'utf8').replace('Reports are public. ','')
          .replace('https://github.com/EnejKacijan/Rook/issues','mailto:'+contact)
          .replace('Open public issue tracker','Email ROOK support');
        writeFileSync(path,page);
      }
    },{
      name:'rook-offline-stories',
      // Record the lazy entry and its styles for shellAssets() without executing it on Today.
      transformIndexHtml:{order:'post',handler(html,ctx){
        const tags=Object.values(ctx.bundle||{}).filter(item=>item.type==='chunk'&&item.isDynamicEntry&&
          item.facadeModuleId?.endsWith('/YearInReview.jsx')).flatMap(item=>
            [item.fileName,...(item.viteMetadata?.importedCss||[])].map(name=>({
              tag:'link',attrs:{rel:'prefetch',href:'/'+name,as:name.endsWith('.css')?'style':'script'},injectTo:'head'
            })));
        return tags;
      }},
    }],
    server: { proxy },
    preview: { proxy },
    define: {
      'import.meta.env.VITE_ROOK_SUPPORT_EMAIL':JSON.stringify(contact),
      __ROOK_APP_VERSION__: JSON.stringify(process.env.npm_package_version || '1.0.0'),
      __ROOK_BUILD_ID__: JSON.stringify(buildId()),
    },
    test: { environment: 'jsdom', globals: true, testTimeout: 10000,
      setupFiles: ['./src/testStorageSession.js'],
      exclude: [...configDefaults.exclude, 'artifacts/**', 'tmp/**', 'output/**'],
    },
  };
});
