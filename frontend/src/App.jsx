import { Routes, Route, Navigate } from 'react-router-dom'
import Layout from './components/layout/Layout'
import Home from './components/pages/Home'
import Services from './components/pages/Services'
import BookNow from './pages/BookNow'
import HobbitonDayTours from './pages/HobbitonDayTours'
import { Toaster } from './components/ui/sonner'
import About from './components/pages/About'
import Contact from './components/pages/Contact'
import PaymentSuccess from './pages/PaymentSuccess'
import Terms from './components/pages/Terms'
import Privacy from './components/pages/Privacy'
import NotFound from './components/pages/NotFound'
import CruiseTransfers from './components/pages/CruiseTransfers'
import HobbitonTransfers from './components/pages/HobbitonTransfers'
import AudienceLanding from './components/pages/AudienceLanding'
import CountryLanding, { COUNTRIES } from './components/pages/CountryLanding'
import AdminLogin from './components/pages/admin/AdminLogin'
import AdminDashboard from './components/pages/admin/AdminDashboard'
import AdminAuthCallback from './components/pages/admin/AdminAuthCallback'
import AdminPages from './components/pages/admin/AdminPages'

function AdminGuard({ children }) {
  const token = localStorage.getItem('admin_token')
  if (!token) return <Navigate to="/admin/login" replace />
  return children
}

export default function App() {
  return (
    <>
    <Toaster />
    <Routes>
      {/* Public routes with header/footer */}
      <Route element={<Layout />}>
        <Route index element={<Home />} />
        <Route path="services" element={<Services />} />
        <Route path="book-now" element={<BookNow />} />
        <Route path="hobbiton-tours" element={<HobbitonDayTours />} />
        <Route path="about" element={<About />} />
        <Route path="payment/success" element={<PaymentSuccess />} />
        <Route path="payment-success" element={<PaymentSuccess />} />
        <Route path="contact" element={<Contact />} />
        <Route path="terms-and-conditions" element={<Terms />} />
        <Route path="privacy-policy" element={<Privacy />} />

        <Route path="cruise-transfers" element={<CruiseTransfers />} />
        <Route path="hobbiton-transfers" element={<HobbitonTransfers />} />

        {/* Audience SEO landing pages */}
        <Route path="international-visitors" element={<AudienceLanding audience="international-visitors" />} />
        <Route path="student-transfers" element={<AudienceLanding audience="student-transfers" />} />
        <Route path="corporate-transfers" element={<AudienceLanding audience="corporate-transfers" />} />
        <Route path="medical-professionals" element={<AudienceLanding audience="medical-professionals" />} />
        <Route path="travel-agents" element={<AudienceLanding audience="travel-agents" />} />

        {/* Country SEO landing pages */}
        {Object.keys(COUNTRIES).map((slug) => (
          <Route key={slug} path={`from/${slug}`} element={<CountryLanding country={slug} />} />
        ))}

        {/* Redirect old/placeholder service pages to book-now */}
        <Route path="shared-shuttle" element={<Navigate to="/book-now" replace />} />
        <Route path="website-usage-policy" element={<Navigate to="/privacy-policy" replace />} />
        <Route path="drive-with-us" element={<Navigate to="/contact" replace />} />

        {/* Catch-all (exclude admin) */}
        <Route path="*" element={<NotFound />} />
      </Route>

      {/* Admin — no header/footer */}
      <Route path="admin/login" element={<AdminLogin />} />
      <Route path="admin/auth/callback" element={<AdminAuthCallback />} />
      <Route path="admin/dashboard" element={
        <AdminGuard><AdminDashboard /></AdminGuard>
      } />
      <Route path="admin/pages" element={
        <AdminGuard><AdminPages /></AdminGuard>
      } />
      <Route path="admin" element={<Navigate to="/admin/dashboard" replace />} />
    </Routes>
    </>
  )
}
