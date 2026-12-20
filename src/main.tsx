import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Navigate, Route, Routes } from "react-router";
import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import { FormattingProvider } from "@wealthfolio/ui";
import "./index.css";
import { AuthProvider, LOCALE } from "./lib/api";
import { AdminLayout, PublicLayout, RequireRole } from "./components/layout";
import FundsPage from "./pages/Funds";
import FundDetailPage from "./pages/FundDetail";
import AuthPage from "./pages/Auth";
import PortfolioPage from "./pages/Portfolio";
import OrdersPage from "./pages/Orders";
import RiskProfilePage from "./pages/RiskProfile";
import KycPage from "./pages/Kyc";
import AdminKyc from "./pages/admin/Kyc";
import IposPage from "./pages/Ipos";
import IpoDetailPage from "./pages/IpoDetail";
import AdminIpos from "./pages/admin/Ipos";
import AdminOverview from "./pages/admin/Overview";
import AdminOrders from "./pages/admin/Orders";
import AdminFunds from "./pages/admin/Funds";
import AdminInvestors from "./pages/admin/Investors";
import AdminRiskScoring from "./pages/admin/RiskScoring";

i18n.use(initReactI18next).init({
  lng: "en",
  ns: ["common", "ui"],
  interpolation: { escapeValue: false },
  resources: {
    en: {
      common: { cancel: "Cancel", confirm: "Confirm", delete: "Delete", no_results_found: "No results found", search_placeholder: "Search…" },
      ui: {
        dialog: { cancel: "Cancel", close: "Close", continue: "Continue" },
        sheet: { close: "Close", back: "Back" },
        page: { back: "Back" },
        select: { placeholder: "Select…" },
        search: { clear: "Clear" },
        remove: "Remove",
      },
    },
  },
});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <FormattingProvider locale={LOCALE}>
      <AuthProvider>
        <BrowserRouter>
          <Routes>
            <Route element={<PublicLayout />}>
              <Route index element={<FundsPage />} />
              <Route path="funds/:id" element={<FundDetailPage />} />
              <Route path="ipos" element={<IposPage />} />
              <Route path="ipos/:id" element={<IpoDetailPage />} />
              <Route path="login" element={<AuthPage mode="login" />} />
              <Route path="register" element={<AuthPage mode="register" />} />
              <Route path="kyc" element={<KycPage />} />
              <Route path="portfolio" element={<RequireRole role="investor"><PortfolioPage /></RequireRole>} />
              <Route path="orders" element={<RequireRole role="investor"><OrdersPage /></RequireRole>} />
              <Route path="risk-profile" element={<RequireRole role="investor"><RiskProfilePage /></RequireRole>} />
            </Route>
            <Route path="admin" element={<RequireRole role="admin"><AdminLayout /></RequireRole>}>
              <Route index element={<AdminOverview />} />
              <Route path="orders" element={<AdminOrders />} />
              <Route path="kyc" element={<AdminKyc />} />
              <Route path="funds" element={<AdminFunds />} />
              <Route path="investors" element={<AdminInvestors />} />
              <Route path="ipos" element={<AdminIpos />} />
              <Route path="risk-scoring" element={<AdminRiskScoring />} />
            </Route>
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </BrowserRouter>
      </AuthProvider>
    </FormattingProvider>
  </StrictMode>,
);
