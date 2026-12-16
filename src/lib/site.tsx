import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { supabase, supabaseConfigured } from './supabase';
import type { Catalog, ContentPage, LookCategory, StudioSettings, SwitchKey } from './types';
import { telHref, whatsappHref } from './format';

/** Generic fallbacks — every tenant value comes from the database (Admin → Settings → Branding). */
export const DEFAULT_COLORS = {
  bg: '#F7F2EA', bg_alt: '#FCFAF6', bg_soft: '#EADBD0', text: '#1A1517', muted: '#6B5E59', line: '#DCCFBF',
  primary: '#9C1C33', primary_dark: '#4E1420', accent: '#B08D57', accent_dark: '#8A6A3B',
};
export const DEFAULT_FONTS = { display: 'Cormorant Garamond', body: 'Inter', local: 'Noto Serif Bengali' };

interface SiteState {
  loading: boolean;
  error: string | null;
  settings: StudioSettings | null;
  switches: Record<SwitchKey, boolean>;
  looks: LookCategory[];
  pages: Pick<ContentPage, 'slug' | 'title' | 'show_in_footer'>[];
  catalog: Catalog | null;
  hasArtists: boolean;
  hasReviews: boolean;
  reload: () => Promise<void>;
  /** Show the local-language line only once the owner has approved it. */
  local: (text: string | null | undefined) => string | null;
  whatsapp: (text?: string) => string;
  tel: string;
}

const SiteContext = createContext<SiteState | null>(null);

const SWITCH_DEFAULTS: Record<SwitchKey, boolean> = { online_booking_confirmation: false, price_display: false, shop_products: false };

function loadFonts(fonts: Record<string, string>) {
  const families = Array.from(new Set(Object.values(fonts).filter(Boolean)));
  const spec = families.map((f) => {
    const fam = f.trim().replace(/\s+/g, '+');
    if (/garamond|serif|playfair|cormorant|bodoni|marcellus/i.test(f) && !/sans/i.test(f) && !/noto serif bengali/i.test(f)) {
      return `family=${fam}:ital,wght@0,400;0,500;0,600;1,400;1,500`;
    }
    return `family=${fam}:wght@400;500;600`;
  }).join('&');
  const href = `https://fonts.googleapis.com/css2?${spec}&display=swap`;
  let link = document.getElementById('brand-fonts') as HTMLLinkElement | null;
  if (!link) {
    link = document.createElement('link');
    link.id = 'brand-fonts';
    link.rel = 'stylesheet';
    document.head.appendChild(link);
  }
  if (link.href !== href) link.href = href;
}

export function applyTheme(settings: Pick<StudioSettings, 'colors' | 'fonts' | 'wordmark_primary'> | null) {
  const colors = { ...DEFAULT_COLORS, ...(settings?.colors ?? {}) };
  const fonts = { ...DEFAULT_FONTS, ...(settings?.fonts ?? {}) };
  const root = document.documentElement.style;
  Object.entries(colors).forEach(([k, v]) => root.setProperty(`--${k.replace(/_/g, '-')}`, v));
  root.setProperty('--font-display', `'${fonts.display}', Georgia, serif`);
  root.setProperty('--font-body', `'${fonts.body}', system-ui, -apple-system, 'Segoe UI', sans-serif`);
  root.setProperty('--font-local', `'${fonts.local}', 'Noto Sans Bengali', serif`);
  loadFonts(fonts);
  // Typographic favicon from the wordmark initial
  const initial = (settings?.wordmark_primary || 'S').trim().charAt(0).toUpperCase();
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'><rect width='64' height='64' fill='${colors.primary_dark}'/><text x='32' y='45' font-family='Georgia,serif' font-size='38' font-style='italic' text-anchor='middle' fill='${colors.bg}'>${initial}</text></svg>`;
  let icon = document.querySelector("link[rel='icon']") as HTMLLinkElement | null;
  if (!icon) { icon = document.createElement('link'); icon.rel = 'icon'; document.head.appendChild(icon); }
  icon.type = 'image/svg+xml';
  icon.href = `data:image/svg+xml,${encodeURIComponent(svg)}`;
  const meta = document.querySelector("meta[name='theme-color']") as HTMLMetaElement | null;
  if (meta) meta.content = colors.primary_dark;
  else { const m = document.createElement('meta'); m.name = 'theme-color'; m.content = colors.primary_dark; document.head.appendChild(m); }
}

export function SiteProvider({ children }: { children: ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [settings, setSettings] = useState<StudioSettings | null>(null);
  const [switches, setSwitches] = useState(SWITCH_DEFAULTS);
  const [looks, setLooks] = useState<LookCategory[]>([]);
  const [pages, setPages] = useState<SiteState['pages']>([]);
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [hasArtists, setHasArtists] = useState(false);
  const [hasReviews, setHasReviews] = useState(false);

  const reload = useCallback(async () => {
    if (!supabaseConfigured) {
      setError('This site is not connected to its backend yet. Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY.');
      applyTheme(null);
      setLoading(false);
      return;
    }
    const [s, sw, lk, pg, cat, art, rev] = await Promise.all([
      supabase.from('studio_settings').select('*').eq('id', 1).maybeSingle(),
      supabase.from('feature_switches').select('key,enabled'),
      supabase.from('look_categories').select('*').eq('visible', true).order('sort_order'),
      supabase.from('content_pages').select('slug,title,show_in_footer').eq('state', 'published'),
      supabase.rpc('public_catalog'),
      supabase.rpc('public_artists'),
      supabase.from('reviews').select('id', { count: 'exact', head: true }).eq('state', 'approved').eq('permission_to_publish', true),
    ]);
    if (s.error) setError(s.error.message);
    setSettings((s.data as StudioSettings) ?? null);
    applyTheme((s.data as StudioSettings) ?? null);
    const map = { ...SWITCH_DEFAULTS };
    (sw.data ?? []).forEach((r: { key: SwitchKey; enabled: boolean }) => { map[r.key] = r.enabled; });
    setSwitches(map);
    setLooks((lk.data as LookCategory[]) ?? []);
    setPages((pg.data as SiteState['pages']) ?? []);
    setCatalog((cat.data as Catalog) ?? null);
    setHasArtists(Array.isArray(art.data) && art.data.length > 0);
    setHasReviews((rev.count ?? 0) > 0);
    setLoading(false);
  }, []);

  useEffect(() => { void reload(); }, [reload]);

  const value = useMemo<SiteState>(() => {
    const dial = settings?.country_dial_code || '91';
    return {
      loading, error, settings, switches, looks, pages, catalog, hasArtists, hasReviews, reload,
      local: (text) => (settings?.local_language_enabled && text ? text : null),
      whatsapp: (text) => whatsappHref(settings?.whatsapp_number || settings?.phone_primary, dial, text),
      tel: telHref(settings?.phone_primary, dial),
    };
  }, [loading, error, settings, switches, looks, pages, catalog, hasArtists, hasReviews, reload]);

  return <SiteContext.Provider value={value}>{children}</SiteContext.Provider>;
}

export function useSite(): SiteState {
  const ctx = useContext(SiteContext);
  if (!ctx) throw new Error('useSite must be used inside SiteProvider');
  return ctx;
}

/** Set document title + description for a page. */
export function usePageMeta(title?: string | null, description?: string | null) {
  const { settings } = useSite();
  useEffect(() => {
    const brand = settings?.business_name ?? '';
    document.title = title ? `${title} — ${brand}` : (settings?.seo_title || brand || 'Makeup Studio');
    const desc = description || settings?.seo_description || '';
    let m = document.querySelector("meta[name='description']") as HTMLMetaElement | null;
    if (!m) { m = document.createElement('meta'); m.name = 'description'; document.head.appendChild(m); }
    m.content = desc;
  }, [title, description, settings]);
}
