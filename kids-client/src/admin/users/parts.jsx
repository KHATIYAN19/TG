import { Badge } from "../ui/index.jsx";

export const UserBadges = ({ user }) => (
  <>
    <Badge tone={user.status === "active" ? "green" : "red"}>{user.status === "active" ? "Active" : "Blocked"}</Badge>
    {user.role === "admin" && <Badge tone="purple">Admin</Badge>}
    {!user.emailVerifiedAt && <Badge tone="amber">Email not verified</Badge>}
  </>
);
