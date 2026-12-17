import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useSite, usePageMeta } from '../lib/site';
import { supabase, errorText } from '../lib/supabase';
import { PRICE_ON_ENQUIRY, formatMoney } from '../lib/format';
import type { OptionGroup, PackageTemplate, Selections } from '../lib/types';
import { Help, Icon, Loading, Local, PageHead, tint } from '../components/ui';
import EnquiryForm, { type PackageSummary } from '../components/EnquiryForm';
import { useMobileBar } from '../components/MobileBar';

const STORAGE_KEY = 'package-builder';

function eventsOf(sel: Selections): string[] {
  const v = sel.events;
  return Array.isArray(v) ? v : [];
}

function optionVisible(rules: { events?: string[] } | undefined, events: string[]) {
  if (!rules?.events?.length) return true;
  return rules.events.some((e) => events.includes(e));
}

/** Remove selections whose options no longer apply to the chosen events. */
function prune(groups: OptionGroup[], sel: Selections): { next: Selections; removed: string[] } {
  const events = eventsOf(sel);
  const next: Selections = { ...sel };
  const removed: string[] = [];
  groups.forEach((g) => {
    if (g.key === 'events') return;
    const v = sel[g.key];
    if (g.type === 'single' && typeof v === 'string') {
      const o = g.options.find((x) => x.key === v);
      if (o && !optionVisible(o.rules, events)) { delete next[g.key]; removed.push(`${g.name}: ${o.name}`); }
    } else if (g.type === 'multi' && Array.isArray(v)) {
      const keep = v.filter((k) => { const o = g.options.find((x) => x.key === k); const ok = !o || optionVisible(o.rules, events); if (!ok && o) removed.push(`${g.name}: ${o.name}`); return ok; });
      next[g.key] = keep;
    }
  });
  return { next, removed };
}

function lookToEvent(slug: string | null, groups: OptionGroup[]): string | null {
  if (!slug) return null;
  const events = groups.find((g) => g.key === 'events')?.options ?? [];
  const k = slug.replace(/-/g, '_');
  if (events.some((o) => o.key === k)) return k;
  if (slug === 'bride' && events.some((o) => o.key === 'wedding')) return 'wedding';
  return events.find((o) => k.startsWith(o.key) || o.key.startsWith(k))?.key ?? null;
}

export function SavedPackage() {
  const { token } = useParams();
  const [state, setState] = useState<{ template_id: string | null; selections: Selections } | null | undefined>(undefined);
  useEffect(() => {
    supabase.rpc('get_saved_package', { p_token: token }).then(({ data }) => setState((data as never) ?? null));
  }, [token]);
  if (state === undefined) return <Loading />;
  if (state === null) return <section className="section"><div className="wrap empty">This package link has expired or does not exist. <Link className="link" to="/packages/builder">Start a new package</Link></div></section>;
  return <Builder initial={state} token={token ?? null} />;
}

export default function Builder({ initial, token }: { initial?: { template_id: string | null; selections: Selections }; token?: string | null }) {
  const { catalog, loading, settings, switches } = useSite();
  usePageMeta('Package builder');
  const [params] = useSearchParams();
  const groups = useMemo(() => catalog?.groups ?? [], [catalog]);
  const templates = catalog?.templates ?? [];
  const pricesOn = Boolean(catalog?.prices_visible);
  const [templateId, setTemplateId] = useState<string | null>(null);
  const [sel, setSel] = useState<Selections>({});
  const [ready, setReady] = useState(false);
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const [shareToken, setShareToken] = useState<string | null>(token ?? null);
  const [notice, setNotice] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const formRef = useRef<HTMLDivElement>(null);

  // Initialise: shared link → URL params → saved in browser
  useEffect(() => {
    if (!catalog || ready) return;
    if (initial) { setTemplateId(initial.template_id); setSel(initial.selections ?? {}); setReady(true); return; }
    const tSlug = params.get('template');
    const look = params.get('look');
    if (tSlug) {
      const t = templates.find((x) => x.slug === tSlug);
      if (t) { setTemplateId(t.id); setSel({ ...t.default_selections }); setReady(true); return; }
    }
    if (look) {
      const ev = lookToEvent(look, groups);
      const base: Selections = { events: ev ? [ev] : [], people: { bride: 1 } };
      if (look === 'saree-draping' && groups.some((g) => g.key === 'draping')) base.draping = 'yes';
      setSel(base); setReady(true); return;
    }
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) { const s = JSON.parse(raw); setTemplateId(s.templateId ?? null); setSel(s.sel ?? {}); }
    } catch { /* ignore */ }
    setReady(true);
  }, [catalog, ready, initial, params, templates, groups]);

  // Guests: keep the configuration in this browser
  useEffect(() => {
    if (ready) localStorage.setItem(STORAGE_KEY, JSON.stringify({ templateId, sel }));
  }, [ready, templateId, sel]);

  const events = eventsOf(sel);
  const template = templates.find((t) => t.id === templateId) ?? null;

  const pickTemplate = (t: PackageTemplate | null) => {
    setTemplateId(t?.id ?? null);
    setSel(t ? { ...t.default_selections } : {});
    setShareUrl(null); setShareToken(null);
  };

  const update = (key: string, value: Selections[string]) => {
    setShareUrl(null); setShareToken(null);
    if (key === 'events') {
      const candidate = { ...sel, events: value };
      const { next, removed } = prune(groups, candidate);
      if (removed.length && !window.confirm(`Changing events will remove:\n\n${removed.join('\n')}\n\nContinue?`)) return;
      setSel(next);
      return;
    }
    setSel((cur) => ({ ...cur, [key]: value }));
  };

  // Live breakdown
  const breakdown = useMemo(() => {
    const lines: { group: string; value: string; price: number | null; included: boolean }[] = [];
    let total = pricesOn && template?.price != null ? Number(template.price) : 0;
    let unpriced = pricesOn && template != null && template.price == null;
    groups.forEach((g) => {
      const v = sel[g.key];
      if (g.type === 'counter' && v && typeof v === 'object' && !Array.isArray(v)) {
        const parts: string[] = [];
        g.options.forEach((o) => {
          const n = Number((v as Record<string, number>)[o.key] ?? 0);
          if (n > 0) {
            parts.push(`${o.name} × ${n}`);
            if (pricesOn && !o.included) { if (o.price == null) unpriced = true; else total += o.price * n; }
          }
        });
        if (parts.length) lines.push({ group: g.name, value: parts.join(', '), price: null, included: false });
      } else if (g.type === 'multi' && Array.isArray(v) && v.length) {
        const opts = g.options.filter((o) => v.includes(o.key));
        opts.forEach((o) => { if (pricesOn && !o.included) { if (o.price == null) unpriced = true; else total += o.price; } });
        lines.push({ group: g.name, value: opts.map((o) => o.name).join(', '), price: null, included: false });
      } else if (g.type === 'single' && typeof v === 'string') {
        const o = g.options.find((x) => x.key === v);
        if (o) {
          if (pricesOn && !o.included && o.key !== 'no') { if (o.price == null) unpriced = true; else total += o.price; }
          lines.push({ group: g.name, value: o.name, price: o.price, included: o.included });
        }
      }
    });
    return { lines, total, unpriced };
  }, [groups, sel, template, pricesOn]);

  const estimateText = !pricesOn ? PRICE_ON_ENQUIRY : breakdown.total > 0 ? `${formatMoney(breakdown.total)}${breakdown.unpriced ? ' + items on enquiry' : ''}` : PRICE_ON_ENQUIRY;
  const pkgSummary: PackageSummary = { template: template?.name ?? null, lines: breakdown.lines.map((l) => ({ group: l.group, value: l.value })), estimate: pricesOn && breakdown.total > 0 ? estimateText : null };
  const onlyMasterclass = events.length > 0 && events.every((e) => e === 'masterclass');
  const peopleTotal = (() => { const p = sel.people; if (p && typeof p === 'object' && !Array.isArray(p)) return Object.values(p).reduce((a, b) => a + Number(b || 0), 0); return 0; })();
  const eventsGroup = groups.find((g) => g.key === 'events');
  const eventTint = (key: string) => tint(Math.max(0, eventsGroup?.options.findIndex((o) => o.key === key) ?? 0)) as CSSProperties;
  const visibleGroups = groups.filter((g) => g.key === 'events' || g.options.some((o) => optionVisible(o.rules, events)));
  const isDone = (g: OptionGroup) => {
    const v = sel[g.key];
    if (g.type === 'counter') return Boolean(v && typeof v === 'object' && !Array.isArray(v) && Object.values(v).some((n) => Number(n) > 0));
    if (g.type === 'multi') return Array.isArray(v) && v.length > 0;
    return typeof v === 'string' && v !== '';
  };
  const doneCount = visibleGroups.filter(isDone).length;
  const looksFromEvents = (groups.find((g) => g.key === 'events')?.options ?? []).filter((o) => events.includes(o.key) && o.key !== 'masterclass').map((o) => o.name);

  const save = async () => {
    setNotice(null);
    const { data, error } = await supabase.rpc('save_package', { p_template: templateId, p_selections: sel, p_total: pricesOn ? breakdown.total : null });
    if (error) { setNotice(errorText(error)); return null; }
    const url = `${window.location.origin}/p/${data}`;
    setShareToken(data as string); setShareUrl(url);
    return url;
  };

  const share = async () => {
    const url = shareUrl ?? (await save());
    if (!url) return;
    const nav = navigator as Navigator & { share?: (d: ShareData) => Promise<void> };
    if (nav.share) { try { await nav.share({ title: 'My package', url }); return; } catch { /* cancelled */ } }
    try { await navigator.clipboard.writeText(url); setNotice('Link copied. Anyone with the link can open this package.'); } catch { setNotice(url); }
  };

  const openForm = () => {
    if (!shareToken && events.length) void save();
    setShowForm(true);
    setTimeout(() => formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
  };

  useMobileBar(
    <nav className="mobile-bar builder-bar" aria-label="Package">
      <button className="est" onClick={() => document.getElementById('summary')?.scrollIntoView({ behavior: 'smooth' })}><span className="small">Estimated total</span><strong>{estimateText}</strong></button>
      <button className="cta" onClick={openForm}>Send on WhatsApp</button>
    </nav>, [estimateText],
  );

  if (loading || !ready) return <Loading />;

  return (
    <>
      <PageHead eyebrow="Package builder" title="Build your package" intro="Choose your events and styling, then send it on WhatsApp. Nothing is paid here." crumbs={[{ to: '/packages', label: 'Packages' }]} />
      <section className="section tight">
        <div className="wrap builder">
          <div>
            <div className="progress" aria-label={`${doneCount} of ${visibleGroups.length} steps chosen`}>
              <span className="progress-dots" aria-hidden="true">{visibleGroups.map((g) => <i key={g.id} className={isDone(g) ? 'done' : ''} />)}</span>
              <span className="progress-text"><strong>{doneCount}</strong> of {visibleGroups.length} chosen</span>
            </div>
            <div className="builder-group" style={{ borderTop: 0 }}>
              <h3><span className={`step${templateId ? ' done' : ''}`}>{templateId ? <Icon name="check" size={14} /> : <Icon name="sparkle" size={14} />}</span> Start from a package
                <Help label="About starting packages">Pick a package to pre-fill the choices below, or start from scratch. You can change anything afterwards.</Help>
              </h3>
              <div className="pill-options">
                <label className={!templateId ? 'on' : ''}><input type="radio" name="tpl" checked={!templateId} onChange={() => pickTemplate(null)} /> From scratch</label>
                {templates.map((t) => (
                  <label key={t.id} className={templateId === t.id ? 'on' : ''}><input type="radio" name="tpl" checked={templateId === t.id} onChange={() => pickTemplate(t)} /> {t.name}</label>
                ))}
              </div>
            </div>
            {visibleGroups.map((g, gi) => {
              const visibleOpts = g.options.filter((o) => g.key === 'events' || optionVisible(o.rules, events));
              const v = sel[g.key];
              const done = isDone(g);
              return (
                <div key={g.id} className="builder-group">
                  <h3>
                    <span className={`step${done ? ' done' : ''}`}>{done ? <Icon name="check" size={14} /> : gi + 1}</span> {g.name}
                    {g.help_text && <Help label={`About ${g.name.toLowerCase()}`}>{g.help_text}</Help>}
                  </h3>
                  <Local text={g.name_local} />
                  {g.type === 'counter' ? (
                    <div>{visibleOpts.map((o) => {
                      const cur = (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, number>)[o.key] : 0) ?? 0;
                      const set = (n: number) => update(g.key, { ...((v as Record<string, number>) ?? {}), [o.key]: Math.max(0, Math.min(30, n)) });
                      return (
                        <div key={o.id} className="counter-row">
                          <span>{o.name}{pricesOn && o.price != null && <span className="small muted"> · {formatMoney(o.price)} each</span>}</span>
                          <div className="counter"><button type="button" aria-label={`Fewer ${o.name}`} onClick={() => set(cur - 1)}><Icon name="minus" size={16} /></button><span aria-live="polite">{cur}</span><button type="button" aria-label={`More ${o.name}`} onClick={() => set(cur + 1)}><Icon name="plus" size={16} /></button></div>
                        </div>
                      );
                    })}</div>
                  ) : (
                    <div className="pill-options">
                      {visibleOpts.map((o) => {
                        const on = g.type === 'multi' ? Array.isArray(v) && v.includes(o.key) : v === o.key;
                        return (
                          <label key={o.id} className={on ? 'on' : ''}>
                            <input
                              type={g.type === 'multi' ? 'checkbox' : 'radio'} name={g.key} checked={on}
                              onChange={() => {
                                if (g.type === 'multi') { const arr = Array.isArray(v) ? v : []; update(g.key, on ? arr.filter((x) => x !== o.key) : [...arr, o.key]); }
                                else update(g.key, o.key);
                              }}
                            />
                            {g.key === 'events' && <span className="swatch" style={eventTint(o.key)} aria-hidden="true" />}
                            {o.name}
                            {pricesOn && (o.included ? <span className="small muted">· included</span> : o.price != null ? <span className="small muted">· {formatMoney(o.price)}</span> : null)}
                          </label>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <aside className="summary" id="summary" aria-label="Your package">
            <div className="eyebrow">Your package</div>
            <h3>{template?.name ?? 'Custom package'}</h3>
            {breakdown.lines.length ? (
              <dl>{breakdown.lines.map((l) => (
                <div key={l.group}><dt>{l.group}</dt><dd>
                  {l.group === eventsGroup?.name
                    ? eventsGroup.options.filter((o) => events.includes(o.key)).map((o) => <span key={o.key} className="row" style={{ gap: 6 }}><span className="swatch" style={eventTint(o.key)} />{o.name}</span>)
                    : l.value}
                </dd></div>
              ))}</dl>
            ) : <p className="small" style={{ opacity: .85 }}>Choose your events to begin.</p>}
            <div className="total">
              <span key={estimateText}>{estimateText}</span>
              <Help label="About the estimate">{pricesOn ? 'This is an estimate. ' : ''}{settings?.owner_display_name ?? 'The studio'} confirms the final price personally once your dates and details are known.</Help>
            </div>
            <div className="stack" style={{ marginTop: 18 }}>
              <button className="btn light block" onClick={openForm} disabled={!events.length}><Icon name="chat" /> Send this package on WhatsApp</button>
              <div className="row" style={{ flexWrap: 'nowrap', gap: 4 }}>
                <button className="btn outline-light block" onClick={share}><Icon name="share" /> {shareUrl ? 'Share link' : 'Save & share'}</button>
                <Help label="About sharing">Saves this package and gives you a link to send to family. Anyone with the link can open it.</Help>
              </div>
            </div>
            {!events.length && <p className="small" style={{ marginTop: 10, opacity: .8 }}>Choose at least one event to send.</p>}
            {notice && <p className="small" style={{ marginTop: 12, wordBreak: 'break-all' }}>{notice}</p>}
            {shareUrl && <p className="small" style={{ marginTop: 8, wordBreak: 'break-all' }}>{shareUrl}</p>}
          </aside>
        </div>
      </section>

      {showForm && (
        <section className="section bg-alt" ref={formRef}>
          <div className="wrap" style={{ maxWidth: 760 }}>
            <div className="eyebrow">Almost done</div>
            <h2>Your details</h2>
            <p className="muted">We'll save your package with a reference and open WhatsApp with the summary ready to send.</p>
            <EnquiryForm
              type={onlyMasterclass ? 'masterclass' : 'package'} source="builder" pkg={pkgSummary} savedToken={shareToken}
              initialLooks={looksFromEvents} peopleDefault={peopleTotal || undefined}
              submitLabel={switches.online_booking_confirmation ? 'Send enquiry' : 'Send this package on WhatsApp'}
            />
          </div>
        </section>
      )}
    </>
  );
}
