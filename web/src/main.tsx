import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";
import { TodayScreen } from "./TodayScreen";

// Holds the saved copies of everything loaded from the API. The Provider makes
// it available to every component inside, which is how useQuery finds it.
const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1 } },
});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <TodayScreen />
    </QueryClientProvider>
  </StrictMode>,
);
