import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

type PreviewSettings = {
  business_name?: string | null;
  seo_title?: string | null;
  seo_description?: string | null;
  tagline?: string | null;
  share_image_url?: string | null;
  hero_image_url?: string | null;
};

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/**
 * Link previews (WhatsApp, Facebook, iMessage, Slack, X) come from the HTML the server returns;
 * those crawlers don't run JavaScript. This writes the title, description and Open Graph /
 * Twitter tags into index.html at build time from Studio settings, so a settings change shows
 * up in previews after the next deploy. Every route shares these tags, so there's deliberately no
 * canonical link or og:url: a fixed one would mark every page as a copy of the home page.
 */
function linkPreviews(env: Record<string, string>): Plugin {
  let settings: PreviewSettings | null = null;
  return {
    name: 'studio-link-previews',
    async buildStart() {
      const url = env.VITE_SUPABASE_URL;
      const key = env.VITE_SUPABASE_PUBLISHABLE_KEY;
      if (!url || !key) return;
      try {
        const cols = 'business_name,seo_title,seo_description,tagline,share_image_url,hero_image_url';
        const res = await fetch(`${url}/rest/v1/studio_settings?id=eq.1&select=${cols}`, {
          headers: { apikey: key, Authorization: `Bearer ${key}` },
          signal: AbortSignal.timeout(10000),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        settings = ((await res.json()) as PreviewSettings[])[0] ?? null;
      } catch (err) {
        this.warn(`Link previews: couldn't read studio settings (${String(err)}); building with default tags.`);
      }
    },
    transformIndexHtml(html) {
      const s = settings;
      if (!s) return html;
      const name = s.business_name?.trim() || '';
      const title = s.seo_title?.trim() || name;
      const description = s.seo_description?.trim() || s.tagline?.trim() || '';
      const image = s.share_image_url?.trim() || s.hero_image_url?.trim() || '';

      const meta = (attr: 'name' | 'property', key: string, value: string) =>
        value ? `<meta ${attr}="${key}" content="${esc(value)}" />` : '';
      const tags = [
        title && `<title>${esc(title)}</title>`,
        meta('name', 'description', description),
        meta('property', 'og:type', 'website'),
        meta('property', 'og:site_name', name),
        meta('property', 'og:title', title),
        meta('property', 'og:description', description),
        meta('property', 'og:image', image),
        image && meta('property', 'og:image:alt', name),
        meta('name', 'twitter:card', image ? 'summary_large_image' : 'summary'),
        meta('name', 'twitter:title', title),
        meta('name', 'twitter:description', description),
        meta('name', 'twitter:image', image),
      ].filter(Boolean).join('\n    ');

      return html
        .replace(/<title>[\s\S]*?<\/title>\s*/, '')
        .replace(/<meta name="description"[^>]*>\s*/, '')
        .replace('</head>', `  ${tags}\n  </head>`);
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = { ...loadEnv(mode, process.cwd(), ''), ...process.env } as Record<string, string>;
  return {
    plugins: [react(), linkPreviews(env)],
    build: {
      outDir: 'dist',
      sourcemap: false,
      rolldownOptions: {
        output: {
          // Long-lived vendor chunks: they change far less often than app code, so browsers keep them cached across deploys.
          codeSplitting: {
            groups: [
              { name: 'react', test: /node_modules[\\/](react|react-dom|scheduler|react-router|react-router-dom)[\\/]/, priority: 20 },
              { name: 'supabase', test: /node_modules[\\/]@supabase[\\/]/, priority: 10 },
            ],
          },
        },
      },
    },
  };
});
