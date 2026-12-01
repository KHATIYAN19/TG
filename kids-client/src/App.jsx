import { Toaster } from "react-hot-toast";
import { createBrowserRouter, createRoutesFromElements, Navigate, Outlet, Route, RouterProvider } from "react-router-dom";

import { AuthProvider } from "./auth/AuthContext.jsx";
import { GuestOnly, RequireAdmin, RequireAuth } from "./auth/guards.jsx";
import { useScrollMemory } from "./hooks/useScrollMemory.js";
import SiteLayout from "./components/layout/SiteLayout.jsx";
import Spinner from "./components/ui/Spinner.jsx";
import ForgotPasswordPage from "./pages/auth/ForgotPasswordPage.jsx";
import LoginPage from "./pages/auth/LoginPage.jsx";
import SignupPage from "./pages/auth/SignupPage.jsx";
import BookDetailPage from "./pages/books/BookDetailPage.jsx";
import StorePage from "./pages/books/StorePage.jsx";
import BundlePage from "./pages/bundles/BundlePage.jsx";
import CartCheckoutPage from "./pages/cart/CartCheckoutPage.jsx";
import CartPage from "./pages/cart/CartPage.jsx";
import ProductPage from "./pages/shop/ProductPage.jsx";
import ShopPage from "./pages/shop/ShopPage.jsx";
import CheckoutPage from "./pages/checkout/CheckoutPage.jsx";
import HomePage from "./pages/home/HomePage.jsx";
import FaqPage from "./pages/FaqPage.jsx";
import NotFoundPage from "./pages/NotFoundPage.jsx";
import PolicyPage from "./pages/legal/PolicyPage.jsx";
import ProfilePage from "./pages/ProfilePage.jsx";
import SearchPage from "./pages/SearchPage.jsx";
import LibraryPage from "./pages/LibraryPage.jsx";
import OrderDetailPage from "./pages/OrderDetailPage.jsx";
import PaymentResultPage from "./pages/PaymentResultPage.jsx";
import DownloadsPage from "./pages/DownloadsPage.jsx";

/* Wraps every page, so scrolling behaves the same on all of them. */
function Root() {
  useScrollMemory();
  return <Outlet />;
}

/* Admin code is downloaded only when an admin opens it. */
const page = (load) => async () => ({ Component: (await load()).default });

const router = createBrowserRouter(
  createRoutesFromElements(
    <Route element={<Root />} HydrateFallback={() => <Spinner full />}>
      <Route element={<SiteLayout />}>
        <Route index element={<HomePage />} />
        <Route path="books" element={<StorePage />} />
        <Route path="books/:slug" element={<BookDetailPage />} />
        <Route path="bundles" element={<Navigate to="/books?format=bundles" replace />} />
        <Route path="bundles/:slug" element={<BundlePage />} />
        <Route path="checkout" element={<CheckoutPage />} />
        <Route path="search" element={<SearchPage />} />
        <Route path="faq" element={<FaqPage />} />
        <Route path="shop" element={<ShopPage />} />
        <Route path="shop/:slug" element={<ProductPage />} />
        <Route path="cart" element={<CartPage />} />
        <Route path="cart/checkout" element={<CartCheckoutPage />} />
        <Route path="payment/result" element={<PaymentResultPage />} />
        <Route path="downloads" element={<DownloadsPage />} />
        {["terms", "refund-policy", "returns", "shipping", "privacy", "contact"].map((slug) => (
          <Route key={slug} path={slug} element={<PolicyPage key={slug} slug={slug} />} />
        ))}
        <Route element={<RequireAuth />}>
          <Route path="profile" element={<ProfilePage />} />
          <Route path="library" element={<LibraryPage />} />
          <Route path="library/:orderId" element={<OrderDetailPage />} />
        </Route>
        <Route path="*" element={<NotFoundPage />} />
      </Route>

      <Route path="admin" element={<RequireAdmin />}>
        <Route lazy={page(() => import("./admin/AdminLayout.jsx"))}>
          <Route index element={<Navigate to="dashboard" replace />} />
          <Route path="dashboard" lazy={page(() => import("./admin/pages/DashboardPage.jsx"))} />
          <Route path="books" lazy={page(() => import("./admin/pages/BooksPage.jsx"))} />
          <Route path="books/new" lazy={page(() => import("./admin/pages/BookEditorPage.jsx"))} />
          <Route path="books/:id" lazy={page(() => import("./admin/pages/BookEditorPage.jsx"))} />
          <Route path="products" lazy={page(() => import("./admin/pages/ProductsPage.jsx"))} />
          <Route path="products/new" lazy={page(() => import("./admin/pages/ProductEditorPage.jsx"))} />
          <Route path="products/:id" lazy={page(() => import("./admin/pages/ProductEditorPage.jsx"))} />
          <Route path="orders" lazy={page(() => import("./admin/pages/OrdersPage.jsx"))} />
          <Route path="orders/:orderId" lazy={page(() => import("./admin/pages/OrderPage.jsx"))} />
          <Route path="fulfilment" lazy={page(() => import("./admin/pages/FulfilmentPage.jsx"))} />
          <Route path="returns" lazy={page(() => import("./admin/pages/ReturnsPage.jsx"))} />
          <Route path="payments" lazy={page(() => import("./admin/pages/PaymentsPage.jsx"))} />
          <Route path="finance" lazy={page(() => import("./admin/pages/FinancePage.jsx"))} />
          <Route path="finance/entries" lazy={page(() => import("./admin/pages/FinanceEntriesPage.jsx"))} />
          <Route path="finance/orders" lazy={page(() => import("./admin/pages/OrderProfitPage.jsx"))} />
          <Route path="users" lazy={page(() => import("./admin/pages/UsersPage.jsx"))} />
          <Route path="users/:id" lazy={page(() => import("./admin/pages/UserPage.jsx"))} />
          <Route path="bundles" lazy={page(() => import("./admin/pages/BundlesPage.jsx"))} />
          <Route path="bundles/new" lazy={page(() => import("./admin/pages/BundleEditorPage.jsx"))} />
          <Route path="bundles/:id" lazy={page(() => import("./admin/pages/BundleEditorPage.jsx"))} />
          <Route path="coupons" lazy={page(() => import("./admin/pages/CouponsPage.jsx"))} />
          <Route path="reviews" lazy={page(() => import("./admin/pages/ReviewsPage.jsx"))} />
          <Route path="emails" lazy={page(() => import("./admin/pages/EmailsPage.jsx"))} />
          <Route path="emails/:id" lazy={page(() => import("./admin/pages/EmailPage.jsx"))} />
          <Route path="settings" lazy={page(() => import("./admin/pages/SettingsPage.jsx"))} />
        </Route>
      </Route>

      <Route element={<GuestOnly />}>
        <Route path="login" element={<LoginPage />} />
        <Route path="signup" element={<SignupPage />} />
      </Route>
      <Route path="forgot-password" element={<ForgotPasswordPage />} />
    </Route>
  )
);

export default function App() {
  return (
    <AuthProvider>
      <RouterProvider router={router} />
      {/* At the top, clear of the bottom navigation and the sticky pay and save bars. */}
      <Toaster position="top-center" toastOptions={{ duration: 3500, error: { duration: 5500 }, className: "!rounded-2xl !bg-surface !text-ink !font-bold !shadow-soft" }} />
    </AuthProvider>
  );
}
