/* What this admin may do. It only hides buttons: the API enforces every rule again. */
import { useAuth } from "../auth/AuthProvider.jsx";

export const usePermissions = () => {
  const { user } = useAuth();
  const has = (p) => user.permissions.includes(p);
  return {
    me: user,
    read: has("users:read"),
    manage: has("users:manage"),
    assignRole: has("users:assign-role"),
    remove: has("users:delete"),
    exportData: has("users:export"),
    audit: has("audit:read"),
    sessions: has("sessions:manage-any"),
    bookings: has("bookings:manage"),
    refund: has("bookings:refund"),
  };
};
