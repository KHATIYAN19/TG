/* The admin area, loaded only when someone opens it. */
import { Route, Routes } from "react-router-dom";

import { RequirePermission } from "../auth/guards.jsx";
import NotFoundPage from "../pages/NotFoundPage.jsx";
import AdminLayout from "./layout/AdminLayout.jsx";
import GuideRecordPage from "./pages/GuideRecordPage.jsx";
import HostProfilePage from "../host/HostProfilePage.jsx";
import BookingDetailPage from "./pages/BookingDetailPage.jsx";
import BookingSettingsPage from "./pages/BookingSettingsPage.jsx";
import BookingsPage from "./pages/BookingsPage.jsx";
import ActivityPage from "./pages/ActivityPage.jsx";
import OverviewPage from "./pages/OverviewPage.jsx";
import SessionDetailPage from "./pages/SessionDetailPage.jsx";
import SessionFormPage from "./pages/SessionFormPage.jsx";
import SessionsPage from "./pages/SessionsPage.jsx";
import SettingsPage from "./pages/SettingsPage.jsx";
import UserDetailPage from "./pages/UserDetailPage.jsx";
import UserSessionsPage from "./pages/UserSessionsPage.jsx";
import UsersPage from "./pages/UsersPage.jsx";

export default function AdminRoutes() {
  return (
    <Routes>
      <Route element={<AdminLayout />}>
        <Route index element={<OverviewPage />} />
        <Route element={<RequirePermission any={["users:read"]} />}>
          <Route path="users" element={<UsersPage />} />
          <Route path="users/:id" element={<UserDetailPage />} />
        </Route>
        <Route element={<RequirePermission any={["sessions:manage-any"]} />}>
          <Route path="users/:id/sessions" element={<UserSessionsPage />} />
          <Route path="users/:id/guide-record" element={<GuideRecordPage />} />
          <Route path="guide-record" element={<HostProfilePage back={{ to: "/admin", label: "Overview" }} />} />
          <Route path="sessions" element={<SessionsPage />} />
          <Route path="sessions/new" element={<SessionFormPage />} />
          <Route path="sessions/:id" element={<SessionDetailPage />} />
          <Route path="sessions/:id/edit" element={<SessionFormPage />} />
          <Route path="settings" element={<SettingsPage />} />
        </Route>
        <Route element={<RequirePermission any={["bookings:manage"]} />}>
          <Route path="bookings" element={<BookingsPage />} />
          <Route path="bookings/:id" element={<BookingDetailPage />} />
          <Route path="booking-settings" element={<BookingSettingsPage />} />
        </Route>
        <Route element={<RequirePermission any={["audit:read"]} />}>
          <Route path="activity" element={<ActivityPage />} />
        </Route>
      </Route>
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}
