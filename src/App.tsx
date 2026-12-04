import { useEffect, useState, useCallback } from "react";
import { ThemeProvider } from "./theme/ThemeProvider";
import { AuthProvider, useAuth } from "./auth/AuthProvider";
import { SignInScreen } from "./auth/SignInScreen";
import { AppHeader } from "./navigation/AppHeader";
import { BottomNav, type RouteKey } from "./navigation/BottomNav";
import { HomeScreen } from "./screens/HomeScreen";
import { PlaceholderScreen } from "./screens/PlaceholderScreen";
import { CharacterProfileScreen } from "./screens/CharacterProfileScreen";
import { ConversationScreen } from "./screens/ConversationScreen";
import { CreateCharacterScreen } from "./screens/CreateCharacterScreen";
import { listDiscoverCharacters, listOwnCharacters, getCharacter } from "./characters/character.service";
import type { CharacterPreview } from "./data/characters";
import { SYNTHIA_ID } from "./characters/synthia";
import { ServiceCenter } from "./components/ServiceCenter";
import { AppBackground } from "./components/BackgroundPicker";
import { displayFirstName, isProfileComplete } from "./lib/userProfile";
import { ProfileScreen } from "./screens/ProfileScreen";
import { ProfileSetupScreen } from "./auth/ProfileSetupScreen";

interface CharacterView {
  characterId: string;
  chat: boolean;
}

/** Matches "/characters/:id" and "/characters/:id/chat". No router
 *  dependency, this app only has these two dynamic routes, so the
 *  browser's own History API is enough. */
function parseCharacterPath(pathname: string): CharacterView | null {
  const chatMatch = pathname.match(/^\/characters\/([^/]+)\/chat\/?$/);
  if (chatMatch) return { characterId: decodeURIComponent(chatMatch[1]), chat: true };

  const profileMatch = pathname.match(/^\/characters\/([^/]+)\/?$/);
  if (profileMatch) return { characterId: decodeURIComponent(profileMatch[1]), chat: false };

  return null;
}

function CenteredMessage({ label }: { label: string }) {
  return (
    <div className="flex min-h-dvh items-center justify-center px-6 text-center">
      <p className="text-body text-text-secondary">{label}</p>
    </div>
  );
}

function AppShell() {
  const { user, loading: authLoading, linkError, clearLinkError } = useAuth();

  const [route, setRoute] = useState<RouteKey>("home");
  const [showProfile, setShowProfile] = useState(false);
  const [characterView, setCharacterView] = useState<CharacterView | null>(() =>
    typeof window !== "undefined" ? parseCharacterPath(window.location.pathname) : null
  );

  // Home/Discover data source, real Supabase public characters, or the
  // isolated fallback set (see character.service.ts) when there aren't any yet.
  const [characters, setCharacters] = useState<CharacterPreview[]>([]);
  // The signed-in user's own characters (private + public), shown in a
  // dedicated "Your characters" section so created characters aren't only
  // reachable via the URL they were redirected to right after creation.
  const [ownCharacters, setOwnCharacters] = useState<CharacterPreview[]>([]);
  const [charactersLoading, setCharactersLoading] = useState(true);

  // The single character behind whichever profile/chat route is active,
  // loaded by id so a just-created private character (not in the public
  // list above) still opens correctly.
  // Text waiting in the message box when a chat opens (used by "Report to Synthia").
  const [chatDraft, setChatDraft] = useState("");

  const [activeCharacter, setActiveCharacter] = useState<CharacterPreview | null>(null);
  const [activeCharacterLoading, setActiveCharacterLoading] = useState(false);

  const loadCharacters = useCallback(() => {
    setCharactersLoading(true);
    Promise.all([listDiscoverCharacters(), user ? listOwnCharacters(user.id) : Promise.resolve([])])
      .then(([discover, own]) => {
        setCharacters(discover);
        setOwnCharacters(own);
      })
      .finally(() => setCharactersLoading(false));
    // Re-runs on sign-in/sign-out (user.id changes) so "Your characters"
    // appears/disappears without needing a full reload.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  useEffect(() => {
    loadCharacters();
  }, [loadCharacters]);

  useEffect(() => {
    function handlePopState() {
      setCharacterView(parseCharacterPath(window.location.pathname));
    }
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  useEffect(() => {
    if (!characterView) {
      setActiveCharacter(null);
      return;
    }
    setActiveCharacterLoading(true);
    getCharacter(characterView.characterId)
      .then(setActiveCharacter)
      .finally(() => setActiveCharacterLoading(false));
  }, [characterView]);

  function openCharacterProfile(characterId: string) {
    window.history.pushState({}, "", `/characters/${characterId}`);
    setCharacterView({ characterId, chat: false });
  }

  function openConversation(characterId: string, draft = "") {
    setChatDraft(draft);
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

  function handleCharacterCreated(characterId: string) {
    loadCharacters();
    openCharacterProfile(characterId);
  }

  // Second step of making an account: ask for name, date of birth and gender.
  if (!authLoading && user && !isProfileComplete(user)) return <ProfileSetupScreen />;

  if (showProfile && !characterView) {
    if (!user) {
      return <SignInScreen onBack={() => setShowProfile(false)} />;
    }
    return (
      <ProfileScreen
        onBack={() => setShowProfile(false)}
        onReportProblem={() => {
          setShowProfile(false);
          openConversation(SYNTHIA_ID, "I want to report a problem: ");
        }}
      />
    );
  }

  if (characterView) {
    if (activeCharacterLoading || !activeCharacter) {
      return <CenteredMessage label={activeCharacterLoading ? "Loading..." : "That character couldn't be found."} />;
    }

    if (characterView.chat) {
      if (authLoading) return <CenteredMessage label="Loading..." />;
      if (!user) return <SignInScreen onBack={() => backToProfile(activeCharacter.id)} />;
      return (
        <ConversationScreen
          key={activeCharacter.id}
          character={activeCharacter}
          initialDraft={chatDraft}
          onBack={() => backToProfile(activeCharacter.id)}
          onReport={(reported) => openConversation(SYNTHIA_ID, `I want to report ${reported.name}: `)}
        />
      );
    }

    return (
      <div className="isolate">
        <AppBackground />
        <CharacterProfileScreen
          character={activeCharacter}
          onBack={closeCharacterView}
          onStartTalking={(characterId) => openConversation(characterId)}
        />
        <ServiceCenter onAsk={(draft) => openConversation(SYNTHIA_ID, draft)} />
      </div>
    );
  }

  return (
    <div className="atmosphere isolate min-h-screen">
      {user && <AppBackground />}
      {linkError && (
        <div role="alert" className="flex items-start gap-3 bg-[#fdecea] px-4 py-3 text-[0.9rem] text-[#7a271a] dark:bg-[#3a1d19] dark:text-[#ffb4a8]">
          <p className="flex-1">{linkError}</p>
          <button type="button" onClick={clearLinkError} className="shrink-0 font-semibold underline underline-offset-2">
            Dismiss
          </button>
        </div>
      )}
      <AppHeader onOpenProfile={() => setShowProfile(true)} />
      <main className="pb-32">
        {route === "home" &&
          (charactersLoading ? (
            <CenteredMessage label="Loading characters..." />
          ) : (
            <HomeScreen
              characters={characters}
              ownCharacters={ownCharacters}
              userName={displayFirstName(user)}
              onNavigate={setRoute}
              onOpenCharacter={openCharacterProfile}
            />
          ))}
        {route === "discover" && <PlaceholderScreen title="Discover" />}
        {route === "conversations" && <PlaceholderScreen title="Conversations" />}
        {route === "create" &&
          (authLoading ? (
            <CenteredMessage label="Loading..." />
          ) : user ? (
            <CreateCharacterScreen onCreated={handleCharacterCreated} onCancel={() => setRoute("home")} />
          ) : (
            <SignInScreen onBack={() => setRoute("home")} />
          ))}
      </main>
      {!(route === "create" && !user) && <ServiceCenter onAsk={(draft) => openConversation(SYNTHIA_ID, draft)} />}
      <BottomNav active={route} onNavigate={setRoute} />
    </div>
  );
}

function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <AppShell />
      </AuthProvider>
    </ThemeProvider>
  );
}

export default App;
