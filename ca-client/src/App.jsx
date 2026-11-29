import { lazy, Suspense } from "react";
import { Route, Routes } from "react-router-dom";

import { ADMIN_PERMISSIONS, HOST_PERMISSION, GuestOnly, RequireAuth, RequirePermission } from "./auth/guards.jsx";
import Spinner from "./components/ui/Spinner.jsx";
import ForgotPasswordPage from "./pages/ForgotPasswordPage.jsx";
import GoogleProfilePage from "./pages/GoogleProfilePage.jsx";
import LoginPage from "./pages/LoginPage.jsx";
import NotFoundPage from "./pages/NotFoundPage.jsx";
import ProfilePage from "./pages/ProfilePage.jsx";
import SignupPage from "./pages/SignupPage.jsx";

const AdminRoutes = lazy(() => import("./admin/routes.jsx"));
// The student pages, loaded when first opened.
const PublicLayout = lazy(() => import("./public/PublicLayout.jsx"));
const HomePage = lazy(() => import("./public/HomePage.jsx"));
const HostRoutes = lazy(() => import("./host/routes.jsx"));
const SessionsPage = lazy(() => import("./public/SessionsPage.jsx"));
const SessionPage = lazy(() => import("./public/SessionPage.jsx"));
const BookPage = lazy(() => import("./public/BookPage.jsx"));
const BookingStatusPage = lazy(() => import("./public/BookingStatusPage.jsx"));
const MyBookingsPage = lazy(() => import("./public/MyBookingsPage.jsx"));

export default function App() {
  return (
    <Suspense fallback={<Spinner full />}>
    <Routes>
      {/* No login needed to browse and book. */}
      <Route element={<PublicLayout />}>
        <Route path="/" element={<HomePage />} />
        <Route path="/sessions" element={<SessionsPage />} />
        <Route path="/sessions/:slug" element={<SessionPage />} />
        <Route path="/sessions/:slug/book" element={<BookPage />} />
        <Route path="/booking/status" element={<BookingStatusPage />} />
        <Route element={<RequireAuth />}>
          <Route path="/my-bookings" element={<MyBookingsPage />} />
        </Route>
      </Route>
      <Route element={<GuestOnly />}>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/signup" element={<SignupPage />} />
        <Route path="/signup/google" element={<GoogleProfilePage />} />
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
      </Route>
      <Route element={<RequireAuth />}>
        <Route path="/profile" element={<ProfilePage />} />
        <Route element={<RequirePermission any={[HOST_PERMISSION]} />}>
          <Route path="/host/*" element={<Suspense fallback={<Spinner full />}><HostRoutes /></Suspense>} />
        </Route>
        <Route element={<RequirePermission any={ADMIN_PERMISSIONS} />}>
          <Route path="/admin/*" element={<Suspense fallback={<Spinner full />}><AdminRoutes /></Suspense>} />
        </Route>
      </Route>
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
    </Suspense>
  );
}
