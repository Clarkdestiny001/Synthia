import { useState } from "react";
import { ThemeProvider } from "./theme/ThemeProvider";
import { AppHeader } from "./navigation/AppHeader";
import { BottomNav, type RouteKey } from "./navigation/BottomNav";
import { HomeScreen } from "./screens/HomeScreen";
import { PlaceholderScreen } from "./screens/PlaceholderScreen";

function AppShell() {
  const [route, setRoute] = useState<RouteKey>("home");

  return (
    <div className="atmosphere min-h-screen">
      <AppHeader />
      <main className="pb-24">
        {route === "home" && <HomeScreen onNavigate={setRoute} />}
        {route === "discover" && <PlaceholderScreen title="Discover" />}
        {route === "conversations" && <PlaceholderScreen title="Conversations" />}
        {route === "create" && <PlaceholderScreen title="Create a character" />}
      </main>
      <BottomNav active={route} onNavigate={setRoute} />
    </div>
  );
}

function App() {
  return (
    <ThemeProvider>
      <AppShell />
    </ThemeProvider>
  );
}

export default App;
