import { Navigate, Route, Routes, useNavigate, useSearchParams } from "react-router-dom";
import { AppShell } from "./components/AppShell";
import { CollectionPage } from "./pages/CollectionPage";
import { CatalogPage } from "./pages/CatalogPage";
import { OverviewPage } from "./pages/OverviewPage";
import { PaintingPage } from "./pages/PaintingPage";
import { SessionsPage } from "./pages/SessionsPage";
import { SettingsPage } from "./pages/SettingsPage";
import { PaintChartsPage } from "./pages/PaintChartsPage";
import { CostTrackingPage } from "./pages/CostTrackingPage";

function RecipeRoute() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const recipeId = params.get("recipe") ?? undefined;
  return <PaintingPage recipeId={recipeId} modelId={params.get("model") ?? undefined}
    onSelectRecipe={id => {
      if (id !== recipeId) setParams(id ? { recipe: id } : {}, { replace: true });
    }}
    onSessionSaved={() => navigate("/sessions")} />;
}

export default function App() {
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route index element={<OverviewPage />} />
        <Route path="collection" element={<Navigate to="/miniatures" replace />} />
        <Route path="miniatures" element={<CollectionPage key="miniatures" ownership="owned" section="miniatures" />} />
        <Route path="books" element={<CollectionPage key="books" ownership="owned" section="books" />} />
        <Route path="supplies" element={<CollectionPage key="supplies" ownership="owned" section="supplies" />} />
        <Route path="supplies/paints" element={<PaintingPage key="supplies-paints" paintLibrary />} />
        <Route path="supplies/charts" element={<PaintChartsPage />} />
        <Route path="wishlist" element={<CollectionPage key="wishlist" ownership="wishlist" />} />
        <Route path="catalog" element={<CatalogPage />} />
        <Route path="painting" element={<RecipeRoute />} />
        <Route path="sessions" element={<SessionsPage />} />
        <Route path="cost-tracking" element={<CostTrackingPage />} />
        <Route path="data" element={<SettingsPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
