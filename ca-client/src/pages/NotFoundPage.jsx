import { Link } from "react-router-dom";

import AuthLayout from "../components/auth/AuthLayout.jsx";
import Heading from "../components/auth/Heading.jsx";

export default function NotFoundPage() {
  return (
    <AuthLayout pageTitle="Page not found">
      <div className="grid gap-4">
        <Heading title="Page not found">The page you're looking for doesn't exist.</Heading>
        <Link to="/" className="link justify-self-start">Go to the home page</Link>
      </div>
    </AuthLayout>
  );
}
