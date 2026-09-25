import { useEffect, useState } from "react";
import { ThemeProvider } from "./theme/ThemeProvider";
import { AppHeader } from "./navigation/AppHeader";
import { BottomNav, type RouteKey } from "./navigation/BottomNav";
import { HomeScreen } from "./screens/HomeScreen";
import { PlaceholderScreen } from "./screens/PlaceholderScreen";
import { CharacterProfileScreen } from "./screens/CharacterProfileScreen";
import { DISCOVER_CHARACTERS } from "./data/characters";

/** Matches "/characters/:characterId" against the current path. No router
 *  dependency — this app only has one dynamic route, so the browser's own
 *  History API is enough. */
function characterIdFromPath(pathname: string): string | null {
  const match = pathname.match(/^\/characters\/([^/]+)\/?$/);
  return match ? decodeURIComponent(match[1]) : null;
}

function AppShell() {
  const [route, setRoute] = useState<RouteKey>("home");
  const [activeCharacterId, setActiveCharacterId] = useState<string | null>(() =>
    typeof window !== "undefined" ? characterIdFromPath(window.location.pathname) : null
  );
  const [conversationCharacterId, setConversationCharacterId] = useState<string | null>(null);

  useEffect(() => {
    function handlePopState() {
      setActiveCharacterId(characterIdFromPath(window.location.pathname));
    }
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  function openCharacterProfile(characterId: string) {
    window.history.pushState({}, "", `/characters/${characterId}`);
    setActiveCharacterId(characterId);
  }

  function closeCharacterProfile() {
    window.history.pushState({}, "", "/");
    setActiveCharacterId(null);
  }

  function startTalking(characterId: string) {
    // Existing session architecture (Supabase `sessions`/`messages` tables)
    // isn't wired into the frontend yet — no client, no API calls added here.
    // For now this just routes into the existing Conversations tab; the LLM
    // call and real session creation land once that's connected.
    window.history.pushState({}, "", "/");
    setActiveCharacterId(null);
    setConversationCharacterId(characterId);
    setRoute("conversations");
  }

  const activeCharacter = activeCharacterId
    ? DISCOVER_CHARACTERS.find((c) => c.id === activeCharacterId) ?? null
    : null;

  if (activeCharacter) {
    return (
      <CharacterProfileScreen
        character={activeCharacter}
        onBack={closeCharacterProfile}
        onStartTalking={startTalking}
      />
    );
  }

  const conversationCharacter = conversationCharacterId
    ? DISCOVER_CHARACTERS.find((c) => c.id === conversationCharacterId)
    : undefined;

  return (
    <div className="atmosphere min-h-screen">
      <AppHeader />
      <main className="pb-24">
        {route === "home" && (
          <HomeScreen onNavigate={setRoute} onOpenCharacter={openCharacterProfile} />
        )}
        {route === "discover" && <PlaceholderScreen title="Discover" />}
        {route === "conversations" && (
          <PlaceholderScreen
            title={conversationCharacter ? `Chatting with ${conversationCharacter.name}` : "Conversations"}
          />
        )}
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
