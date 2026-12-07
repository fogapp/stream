import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { AuthProvider } from "@/hooks/useAuth";
import { ProtectedRoutes } from "./App";

function Where() {
  const { pathname, search } = useLocation();
  return <p data-testid="where">{pathname + search}</p>;
}

function renderAt(entry: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <AuthProvider>
        <MemoryRouter initialEntries={[entry]}>
          <Routes>
            <Route path="/login" element={<Where />} />
            <Route path="/tv/pair" element={<Where />} />
            <Route path="/*" element={<ProtectedRoutes />} />
          </Routes>
        </MemoryRouter>
      </AuthProvider>
    </QueryClientProvider>,
  );
}

describe("ProtectedRoutes", () => {
  // The address rides in the URL, so it survives a reload of /login and the
  // round trip through fog's sign-in.
  it("sends a signed-out deep link to /login carrying where it pointed", () => {
    renderAt("/show/42?season=2#e5");
    expect(screen.getByTestId("where")).toHaveTextContent("/login?return_to=%2Fshow%2F42%3Fseason%3D2%23e5");
  });

  it("sends a signed-out visit to the home page to a bare /login", () => {
    renderAt("/");
    expect(screen.getByTestId("where")).toHaveTextContent(/^\/login$/);
  });

  it("still sends a signed-out TV to pairing", () => {
    renderAt("/tv/movie/7");
    expect(screen.getByTestId("where")).toHaveTextContent(/^\/tv\/pair$/);
  });
});
