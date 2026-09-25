import { useEffect, useState } from "react";
import { ThemeProvider } from "./theme/ThemeProvider";
import { AppHeader } from "./navigation/AppHeader";
import { BottomNav, type RouteKey } from "./navigation/BottomNav";
import { HomeScreen } from "./screens/HomeScreen";
import { PlaceholderScreen } from "./screens/PlaceholderScreen";
import { CharacterProfileScreen } from "./screens/CharacterProfileScreen";
import { ConversationScreen } from "./screens/ConversationScreen";
import { DISCOVER_CHARACTERS } from "./data/characters";

interface CharacterView {
  characterId: string;
  chat: boolean;
}

/** Matches "/characters/:id" and "/characters/:id/chat". No router
 *  dependency — this app only has these two dynamic routes, so the
 *  browser's own History API is enough. */
function parseCharacterPath(pathname: string): CharacterView | null {
  const chatMatch = pathname.match(/^\/characters\/([^/]+)\/chat\/?$/);
  if (chatMatch) return { characterId: decodeURIComponent(chatMatch[1]), chat: true };

  const profileMatch = pathname.match(/^\/characters\/([^/]+)\/?$/);
  if (profileMatch) return { characterId: decodeURIComponent(profileMatch[1]), chat: false };

  return null;
}

function AppShell() {
  const [route, setRoute] = useState<RouteKey>("home");
  const [characterView, setCharacterView] = useState<CharacterView | null>(() =>
    typeof window !== "undefined" ? parseCharacterPath(window.location.pathname) : null
  );

  useEffect(() => {
    function handlePopState() {
      setCharacterView(parseCharacterPath(window.location.pathname));
    }
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  function openCharacterProfile(characterId: string) {
    window.history.pushState({}, "", `/characters/${characterId}`);
    setCharacterView({ characterId, chat: false });
  }

  function openConversation(characterId: string) {
    window.history.pushState({}, "", `/characters/${characterId}/chat`);
    setCharacterView({ characterId, chat: true });
  }

  function backToProfile(characterId: string) {
    window.history.pushState({}, "", `/characters/${characterId}`);
    setCharacterView({ characterId, chat: false });
  }

  function closeCharacterView() {
    window.history.pushState({}, "", "/");
    setCharacterView(null);
  }

  const activeCharacter = characterView
    ? DISCOVER_CHARACTERS.find((c) => c.id === characterView.characterId) ?? null
    : null;

  if (activeCharacter && characterView?.chat) {
    return (
      <ConversationScreen character={activeCharacter} onBack={() => backToProfile(activeCharacter.id)} />
    );
  }

  if (activeCharacter) {
    return (
      <CharacterProfileScreen
        character={activeCharacter}
        onBack={closeCharacterView}
        onStartTalking={openConversation}
      />
    );
  }

  return (
    <div className="atmosphere min-h-screen">
      <AppHeader />
      <main className="pb-24">
        {route === "home" && (
          <HomeScreen onNavigate={setRoute} onOpenCharacter={openCharacterProfile} />
        )}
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
