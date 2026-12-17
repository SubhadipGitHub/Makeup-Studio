import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useSite } from '../lib/site';
import { Icon } from './ui';

/** Pages (e.g. the package builder) can replace the default sticky bar. */
const Ctx = createContext<{ custom: ReactNode | null; setCustom: (n: ReactNode | null) => void }>({ custom: null, setCustom: () => {} });

export function MobileBarProvider({ children }: { children: ReactNode }) {
  const [custom, setCustom] = useState<ReactNode | null>(null);
  return <Ctx.Provider value={{ custom, setCustom }}>{children}</Ctx.Provider>;
}

export function useMobileBar(node: ReactNode | null, deps: unknown[]) {
  const { setCustom } = useContext(Ctx);
  useEffect(() => {
    setCustom(node);
    return () => setCustom(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}

export function MobileBarSlot() {
  const { custom } = useContext(Ctx);
  const { whatsapp, tel, settings } = useSite();
  useEffect(() => {
    document.body.classList.add('has-mobile-bar');
    return () => document.body.classList.remove('has-mobile-bar');
  }, []);
  if (custom) return <>{custom}</>;
  return (
    <nav className="mobile-bar" aria-label="Quick contact">
      <a href={whatsapp('Hi! I would like to enquire about a booking.')} target="_blank" rel="noopener noreferrer"><Icon name="chat" /> WhatsApp</a>
      <a href={tel || '#'}><Icon name="phone" /> Call</a>
      <Link className="cta" to="/book">{settings?.booking_cta_label ?? 'Book your date'}</Link>
    </nav>
  );
}
