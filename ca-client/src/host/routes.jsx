/* The guide's area, loaded only when opened. */
import { Route, Routes } from "react-router-dom";
import { CalendarCheck, IdentificationCard, ListChecks, Plus } from "@phosphor-icons/react";

import NotFoundPage from "../pages/NotFoundPage.jsx";
import AdminLayout from "../admin/layout/AdminLayout.jsx";
import HostSlotsPage from "./HostSlotsPage.jsx";
import { HostEditPage, HostNewPage } from "./HostFormPages.jsx";
import HostProfilePage from "./HostProfilePage.jsx";

const NAV = [
  { to: "/host", label: "My slots", Icon: ListChecks, end: true },
  { to: "/host/new", label: "Add slots", Icon: Plus },
  { to: "/host/profile", label: "My CA record", Icon: IdentificationCard },
  { to: "/sessions", label: "Public page", Icon: CalendarCheck },
];

export default function HostRoutes() {
  return (
    <Routes>
      <Route element={<AdminLayout nav={NAV} home="/host" title="Guide area" />}>
        <Route index element={<HostSlotsPage />} />
        <Route path="new" element={<HostNewPage />} />
        <Route path="slots/:id" element={<HostEditPage />} />
        <Route path="profile" element={<HostProfilePage />} />
      </Route>
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}
