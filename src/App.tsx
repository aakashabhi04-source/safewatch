import { useEffect, useState } from "react";
import { StoreProvider, useStore } from "@/lib/store";
import { loadModel } from "@/lib/engine";
import { useRoute } from "@/lib/router";
import { Layout } from "@/components/Layout";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import Login from "@/pages/Login";
import Dashboard from "@/pages/Dashboard";
import Check from "@/pages/Check";
import AlertDetail from "@/pages/AlertDetail";
import Guidance from "@/pages/Guidance";
import Audit from "@/pages/Audit";
import Settings from "@/pages/Settings";
import ModelInfo from "@/pages/ModelInfo";
import ChildPhones from "@/pages/ChildPhones";

function Shell() {
  const { user, authChecked, error } = useStore();
  const route = useRoute();
  const [engine, setEngine] = useState<"loading" | "model" | "lexicon">("loading");
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    loadModel(`${import.meta.env.BASE_URL}model.json`, setProgress).then(setEngine);
  }, []);

  if (!user) return <Login waiting={!authChecked} />;

  const page = (() => {
    switch (route.name) {
      case "check": return <Check />;
      case "alert": return <AlertDetail id={route.param!} />;
      case "guidance": return <Guidance />;
      case "audit": return <Audit />;
      case "parent-settings": return <Settings />;
      case "model-info": return <ModelInfo />;
      case "child-phones": return <ChildPhones />;
      default: return <Dashboard />;
    }
  })();

  return (
    <Layout route={route.name} engine={engine}>
      {engine === "loading" && (
        <div className="mb-4 rounded-lg border bg-white p-3 text-sm">
          Loading the AI model{progress > 0 ? ` (${Math.round(progress * 100)}%)` : progress < 0 ? ` (${(-progress / 1e6).toFixed(1)} MB)` : ""}… Until it is ready, checks use the keyword fallback.
        </div>
      )}
      {error && <div className="mb-4 rounded-lg bg-high-soft p-3 text-sm text-red-800">Could not load your data: {error}</div>}
      {page}
    </Layout>
  );
}

export default function App() {
  return <ErrorBoundary><StoreProvider><Shell /></StoreProvider></ErrorBoundary>;
}
