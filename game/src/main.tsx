import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./theme.css";

const rootEl = document.querySelector<HTMLElement>("[data-generated-space-root]");
if (!rootEl) {
  throw new Error("missing generated space root element");
}

// Standalone replacement for the SDK's spaceQueryClient. The SDK client's
// gameplay-relevant query defaults were staleTime 30s,
// refetchOnWindowFocus: false, retry: false — mirrored here so save
// load/save behaviour matches the artifact version. (The SDK's
// mutation-cache auto-invalidation / failure notices were inert for this
// game: both mutations in App.tsx define their own onError, and resetSave
// invalidates the save query explicitly.)
const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 30_000, refetchOnWindowFocus: false, retry: false },
    mutations: { retry: false },
  },
});

// Hell Creek vertical slice (?slice=1): a separate scene built on the
// Claude engineering kit. The default game below is untouched and never
// loads the slice module.
if (new URLSearchParams(location.search).get("slice") === "1") {
  void import("./slice/sliceMain").then((m) => m.bootSlice(rootEl));
} else {
  // Keep BOTH the `hatch-space-root` class AND the `data-hatch-space-root`
  // attribute on the outer div: src/theme.css now styles that selector
  // locally (full-viewport sizing + safe-area insets) instead of the SDK.
  createRoot(rootEl).render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <div className="hatch-space-root" data-hatch-space-root>
          <App />
        </div>
      </QueryClientProvider>
    </StrictMode>,
  );
}
