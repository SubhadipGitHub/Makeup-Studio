import { lazy, Suspense } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { SiteProvider, useSite } from './lib/site';
import { MobileBarProvider } from './components/MobileBar';
import Layout from './components/Layout';
import { Loading } from './components/ui';
import Home from './pages/Home';
import { LookDetail, Looks, Packages, ServiceDetail, Services } from './pages/Catalog';
import Builder, { SavedPackage } from './pages/Builder';
import { About, Artists, Book, InfoPage, LeaveReview, Masterclass, NotFound, Portfolio, Reviews, Sent, Shop, Track } from './pages/Pages';

const AdminApp = lazy(() => import('./admin/AdminApp'));

function BackendError() {
  const { error, settings } = useSite();
  if (!error || settings) return null;
  return <div className="error" role="alert" style={{ margin: 0 }}>{error}</div>;
}

export default function App() {
  return (
    <SiteProvider>
      <BrowserRouter>
        <BackendError />
        <Routes>
          <Route path="/admin/*" element={<Suspense fallback={<Loading />}><AdminApp /></Suspense>} />
          <Route element={<MobileBarProvider><Layout /></MobileBarProvider>}>
            <Route index element={<Home />} />
            <Route path="looks" element={<Looks />} />
            <Route path="looks/:slug" element={<LookDetail />} />
            <Route path="services" element={<Services />} />
            <Route path="services/:slug" element={<ServiceDetail />} />
            <Route path="packages" element={<Packages />} />
            <Route path="packages/builder" element={<Builder />} />
            <Route path="p/:token" element={<SavedPackage />} />
            <Route path="portfolio" element={<Portfolio />} />
            <Route path="behind-the-scenes" element={<Portfolio kind="behind_the_scenes" />} />
            <Route path="masterclass" element={<Masterclass />} />
            <Route path="about" element={<About />} />
            <Route path="artists" element={<Artists />} />
            <Route path="reviews" element={<Reviews />} />
            <Route path="review" element={<LeaveReview />} />
            <Route path="book" element={<Book />} />
            <Route path="book/sent" element={<Sent />} />
            <Route path="track" element={<Track />} />
            <Route path="info/:slug" element={<InfoPage />} />
            <Route path="shop/*" element={<Shop />} />
            <Route path="products/*" element={<Navigate to="/shop" replace />} />
            <Route path="contact" element={<Navigate to="/book" replace />} />
            <Route path="*" element={<NotFound />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </SiteProvider>
  );
}
