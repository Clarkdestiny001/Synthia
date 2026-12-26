import { useEffect, useRef, useState, useCallback, type ReactElement } from "react";
import { ThemeProvider } from "./theme/ThemeProvider";
import { AuthProvider, useAuth } from "./auth/AuthProvider";
import { I18nProvider, useT } from "./i18n";
import { SignInScreen } from "./auth/SignInScreen";
import { AppHeader } from "./navigation/AppHeader";
import { BottomNav, type RouteKey } from "./navigation/BottomNav";
import { HomeScreen } from "./screens/HomeScreen";
import { CharacterProfileScreen } from "./screens/CharacterProfileScreen";
import { DiscoverScreen } from "./screens/DiscoverScreen";
import { ChatsScreen } from "./screens/ChatsScreen";
import { ConversationScreen } from "./screens/ConversationScreen";
import { CreateCharacterScreen } from "./screens/CreateCharacterScreen";
import { listDiscoverCharacters, listOwnCharacters, getCharacter } from "./characters/character.service";
import type { CharacterPreview } from "./data/characters";
import { SYNTHIA_ID } from "./characters/synthia";
import { ServiceCenter } from "./components/ServiceCenter";
import { ReportFlow } from "./components/ReportFlow";
import { ProactiveBanner } from "./components/ProactiveBanner";
import { displayFirstName } from "./lib/userProfile";
import { ProfileScreen } from "./screens/ProfileScreen";
import { WelcomeScreen } from "./auth/WelcomeScreen";
import { AgeGateScreen } from "./auth/AgeGateScreen";
import { policyKind } from "./lib/agePolicy";
import { canGoBack, closeOverlayEntry, currentState, goBack, handleOverlayPop, inAuth, initHistory, leaveAuth, openOverlayEntry, parsePath, pushAuthEntry, pushScreen } from "./navigation/appHistory";
import { LegalDocScreen } from "./legal/LegalDocScreen";
import { LEGAL_EVENT } from "./legal/legalViewer";
import type { LegalDocId } from "./legal/documents";

interface CharacterView {
  characterId: string;
  chat: boolean;
}

/** The character screen an address stands for, or null for any other address. No router
 *  dependency: the browser's own History API is enough, see navigation/appHistory.ts. */
function parseCharacterPath(pathname: string): CharacterView | null {
  const parsed = parsePath(pathname);
  return parsed.kind === "character" ? { characterId: parsed.characterId, chat: parsed.chat } : null;
}

function CenteredMessage({ label }: { label: string }) {
  return (
    <div className="flex min-h-dvh items-center justify-center px-6 text-center">
      <div className="flex flex-col items-center gap-3">
        <span className="breathing-dot h-3 w-3 rounded-full bg-accent" aria-hidden="true" />
        <p className="text-body text-text-secondary">{label}</p>
      </div>
    </div>
  );
}

function AppShell() {
  const { t } = useT();
  const { user, loading: authLoading, linkError, clearLinkError, welcomePending, dismissWelcome, policy, policyStatus } = useAuth();

  const [route, setRoute] = useState<RouteKey>("home");
  const [showProfile, setShowProfile] = useState(() =>
    typeof window !== "undefined" ? parsePath(window.location.pathname).kind === "profile-page" : false
  );
  const [characterView, setCharacterView] = useState<CharacterView | null>(() =>
    typeof window !== "undefined" ? parseCharacterPath(window.location.pathname) : null
  );

  // The Terms or the Privacy Policy, shown on top of whatever is open (no account needed). The screen underneath stays
  // mounted, so a half filled sign-up form is still there afterwards. Opened with its own history entry, so the phone's
  // back action closes it; opened straight from /terms or /privacy there is no entry to remove.
  const [legalDoc, setLegalDoc] = useState<LegalDocId | null>(() => {
    if (typeof window === "undefined") return null;
    const parsed = parsePath(window.location.pathname);
    return parsed.kind === "legal" ? parsed.doc : null;
  });
  const legalEntry = useRef(false);
  const legalOpen = useRef(legalDoc !== null);
  legalOpen.current = legalDoc !== null;
  useEffect(() => {
    function onOpen(event: Event) {
      if (legalOpen.current) return;
      const doc = (event as CustomEvent<LegalDocId>).detail;
      if (doc !== "terms" && doc !== "privacy") return;
      legalEntry.current = true;
      openOverlayEntry(() => {
        legalEntry.current = false;
        setLegalDoc(null);
      });
      setLegalDoc(doc);
    }
    window.addEventListener(LEGAL_EVENT, onOpen);
    return () => window.removeEventListener(LEGAL_EVENT, onOpen);
  }, []);
  function closeLegal() {
    if (legalEntry.current) {
      closeOverlayEntry();
      return;
    }
    // Opened from an address: there is no entry of ours to remove, so the address goes back to the start.
    window.history.replaceState({ synthia: true, idx: 0 }, "", "/");
    setLegalDoc(null);
  }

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
  const [chatSessionId, setChatSessionId] = useState<string | undefined>(undefined);

  // The report screen, opened from a chat, the service center or Profile.
  const [reportFlow, setReportFlow] = useState<{ sessionId?: string; characterName?: string } | null>(null);

  const [activeCharacter, setActiveCharacter] = useState<CharacterPreview | null>(null);
  const [activeCharacterLoading, setActiveCharacterLoading] = useState(false);

  // Each load gets a number. Only the newest load may write results, so a slow
  // older answer can never wipe out a newer one.
  const loadCounter = useRef(0);
  const [loadFailed, setLoadFailed] = useState(false);
  const userId = user?.id;

  // Chats and Create show the sign-in page when nobody is signed in. That page gets its own history entry, so the
  // phone's back action and the edge swipe leave it one step at a time, and a finished sign-in removes it again.
  const gated = !authLoading && !user && (route === "conversations" || route === "create");
  const gatedRef = useRef(false);
  gatedRef.current = gated;
  useEffect(() => {
    if (gated && !inAuth()) pushAuthEntry();
  }, [gated]);
  const hadUser = useRef(false);
  useEffect(() => {
    if (user && !hadUser.current && inAuth()) leaveAuth();
    hadUser.current = Boolean(user);
  }, [user]);

  const lastCharactersLoad = useRef(0);
  const charsRef = useRef<CharacterPreview[]>([]);
  const ownRef = useRef<CharacterPreview[]>([]);
  charsRef.current = characters;
  ownRef.current = ownCharacters;

  const loadCharacters = useCallback(() => {
    const ticket = (loadCounter.current += 1);
    setCharactersLoading(true);

    async function attempt<T>(job: () => Promise<T>): Promise<T> {
      let lastError: unknown;
      for (let round = 0; round < 3; round += 1) {
        try {
          return await job();
        } catch (error) {
          lastError = error;
          await new Promise((resolve) => window.setTimeout(resolve, 600 * (round + 1)));
        }
      }
      throw lastError;
    }

    // The two lists are independent, so one failing never hides the other.
    Promise.allSettled([
      attempt(() => listDiscoverCharacters()),
      userId ? attempt(() => listOwnCharacters(userId)) : Promise.resolve([] as CharacterPreview[]),
    ]).then(([discover, own]) => {
      if (ticket !== loadCounter.current) return;
      if (discover.status === "fulfilled") setCharacters(discover.value);
      if (own.status === "fulfilled") setOwnCharacters(own.value);
      if (!userId) setOwnCharacters([]);
      setLoadFailed(discover.status === "rejected" || own.status === "rejected");
      setCharactersLoading(false);
    });
  }, [userId]);

  // Wait for sign-in to settle first, so the lists are fetched once instead of once signed out and again signed in.
  useEffect(() => {
    if (authLoading) return;
    lastCharactersLoad.current = Date.now();
    loadCharacters();
  }, [loadCharacters, authLoading]);

  // Coming back to the app (phone unlocked, tab reopened) refreshes the lists.
  useEffect(() => {
    function onVisible() {
      if (document.visibilityState !== "visible" || authLoading) return;
      if (Date.now() - lastCharactersLoad.current < 30000) return;
      lastCharactersLoad.current = Date.now();
      loadCharacters();
    }
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [loadCharacters, authLoading]);

  // The address bar and the screen always agree: whichever way the person goes back (the back icon, the
  // phone's back action, the swipe from the left edge), this reads the address and shows that screen.
  useEffect(() => {
    initHistory();
    function handlePopState() {
      // A file viewer open over the chat takes this back step itself, and the chat stays as it is.
      if (handleOverlayPop()) return;
      const path = window.location.pathname;
      setCharacterView(parseCharacterPath(path));
      setShowProfile(parsePath(path).kind === "profile-page");
      // Backing out of the sign-in page that stands in for Chats or Create returns to the screen underneath.
      if (!inAuth() && gatedRef.current) setRoute("home");
    }
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  useEffect(() => {
    if (!characterView) {
      setActiveCharacter(null);
      return;
    }
    let cancelled = false;
    // A character the lists already hold opens at once; the fresh copy replaces it quietly.
    const already = [...(ownRef.current ?? []), ...(charsRef.current ?? [])].find((c) => c.id === characterView.characterId) ?? null;
    if (already) {
      setActiveCharacter(already);
      setActiveCharacterLoading(false);
    } else {
      setActiveCharacterLoading(true);
    }
    (async () => {
      let found: CharacterPreview | null = null;
      for (let round = 0; round < 3 && !found && !cancelled; round += 1) {
        try {
          found = await getCharacter(characterView.characterId);
        } catch {
          await new Promise((resolve) => window.setTimeout(resolve, 600 * (round + 1)));
        }
      }
      if (cancelled) return;
      if (found || !already) setActiveCharacter(found);
      setActiveCharacterLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [characterView, userId]);

  // Forward moves push one entry. Back icons go back one entry (see appHistory.ts), they never push.
  function openCharacterProfile(characterId: string, fromChat = false) {
    pushScreen(`/characters/${characterId}`, fromChat ? { fromChat: true } : {}, window.history, window.location.pathname);
    setCharacterView({ characterId, chat: false });
  }

  function openConversation(characterId: string, draft = "", sessionId?: string) {
    setChatDraft(draft);
    setChatSessionId(sessionId);
    pushScreen(`/characters/${characterId}/chat`, {}, window.history, window.location.pathname);
    setCharacterView({ characterId, chat: true });
  }

  /** "Start talking" on a profile that was opened from this character's chat just goes back to that chat. */
  function startTalking(characterId: string) {
    if (currentState()?.fromChat && canGoBack()) {
      goBack(`/characters/${characterId}/chat`);
      return;
    }
    openConversation(characterId);
  }

  /** Back out of a chat: to wherever the person came from, or to the profile when opened from a link. */
  function closeChat(characterId: string) {
    if (goBack(`/characters/${characterId}`) === "fallback") setCharacterView({ characterId, chat: false });
  }

  function closeCharacterView() {
    if (goBack("/") === "fallback") setCharacterView(null);
  }

  function openProfilePage() {
    pushScreen("/profile", {}, window.history, window.location.pathname);
    setShowProfile(true);
  }

  function closeProfilePage() {
    if (goBack("/") === "fallback") setShowProfile(false);
  }

  function handleCharacterCreated(characterId: string) {
    loadCharacters();
    openCharacterProfile(characterId);
  }

  function renderScreen(): ReactElement {
    // Right after an email is verified: one welcome page, no questions. Profile details are added later, inside the app.
    if (!authLoading && user && welcomePending) return <WelcomeScreen onEnter={dismissWelcome} />;
    // Signed in, but the server has not cleared this person yet: missing age or country, not eligible, not available
    // where they live, or waiting for a review. Nothing from the app shows until the server says yes.
    if (!authLoading && user && !welcomePending) {
      if (policyStatus === "idle" || policyStatus === "loading") {
        if (!policy) return <CenteredMessage label={t("common.loading")} />;
      } else if (policyStatus === "error" && !policy) {
        // While developing without the API running there is nothing to ask. A production build never skips this.
        if (!import.meta.env.DEV) return <AgeGateScreen kind="unavailable" />;
      }
      const kind = policyKind(policy);
      if (policyStatus !== "error" && kind !== "ready") return <AgeGateScreen kind={kind} />;
    }
    // A sign-up link that expired or was already used, opened with nobody signed in: ask for a new one.
    if (!authLoading && !user && linkError) return <SignInScreen onBack={clearLinkError} />;

    if (showProfile && !characterView) {
      // While the saved sign-in is still being read, do not flash the sign-in screen (it uses the phone's appearance).
      if (authLoading) return <CenteredMessage label={t("common.loading")} />;
      if (!user) {
        return <SignInScreen onBack={closeProfilePage} />;
      }
      return (
        <ProfileScreen
          onBack={closeProfilePage}
          onReportProblem={() => openConversation(SYNTHIA_ID, "I want to report a problem: ")}
          onReportAvatar={() => setReportFlow({})}
        />
      );
    }

    if (characterView) {
      if (activeCharacterLoading || !activeCharacter) {
        return <CenteredMessage label={activeCharacterLoading ? t("common.loading") : t("app.characterNotFound")} />;
      }

      if (characterView.chat) {
        if (authLoading) return <CenteredMessage label={t("common.loading")} />;
        if (!user) return <SignInScreen onBack={() => closeChat(activeCharacter.id)} />;
        return (
          <ConversationScreen
            key={activeCharacter.id}
            character={activeCharacter}
            initialDraft={chatDraft}
            initialSessionId={chatSessionId}
            onSessionChange={setChatSessionId}
            onDraftUsed={() => setChatDraft("")}
            onOpenProfile={() => openCharacterProfile(activeCharacter.id, true)}
            onBack={() => closeChat(activeCharacter.id)}
            onReport={(reported, sessionId) => setReportFlow({ sessionId, characterName: reported.name })}
            onPickReport={() => setReportFlow({})}
          />
        );
      }

      return (
        <div className="isolate">
          <CharacterProfileScreen
            character={activeCharacter}
            userId={user?.id}
            onBack={closeCharacterView}
            onStartTalking={startTalking}
            onAvatarChanged={(updated) => {
              // Show the new picture here right away, then refresh the lists behind it (Home, Discover).
              setActiveCharacter(updated);
              loadCharacters();
            }}
            onReportProblem={() => (user ? setReportFlow({}) : openProfilePage())}
          />
          <ServiceCenter onAsk={(draft) => openConversation(SYNTHIA_ID, draft)} onReportAvatar={() => setReportFlow({})} />
        </div>
      );
    }

    // Chats and Create need an account. Once the saved sign-in has been read: no account means the full sign-in page,
    // an account means the screen itself. While it is still being read, nothing about sign-in is shown.
    if (route === "conversations" || route === "create") {
      if (authLoading) return <CenteredMessage label={t("common.loading")} />;
      if (!user) return <SignInScreen onBack={() => { if (goBack("/") === "fallback") setRoute("home"); }} />;
    }

    return (
      <div className="atmosphere isolate min-h-screen">
        {linkError && (
          <div role="alert" className="flex items-start gap-3 bg-[#fdecea] px-4 py-3 text-[0.9rem] text-[#7a271a] dark:bg-[#3a1d19] dark:text-[#ffb4a8]">
            <p className="flex-1">{linkError}</p>
            <button type="button" onClick={clearLinkError} className="shrink-0 font-semibold underline underline-offset-2">
              Dismiss
            </button>
          </div>
        )}
        <AppHeader onOpenProfile={openProfilePage}overlay={route === "home" || route === "conversations" || route === "discover" || route === "create"} />
        {user && route === "home" && <ProactiveBanner onOpenChat={(characterId, sessionId) => openConversation(characterId, "", sessionId)} />}
        <main className="pb-32">
          {route === "home" &&
            (charactersLoading && characters.length === 0 && ownCharacters.length === 0 ? (
              <CenteredMessage label={t("discover.loading")} />
            ) : (
              <>
                {loadFailed && !charactersLoading && (
                  <div className="mx-4 mt-3 flex items-center gap-3 rounded-2xl border border-[var(--glass-1-border)] bg-[var(--bg-elevated)] px-4 py-3 text-caption text-text-secondary">
                    <p className="flex-1">{t("discover.someFailed")}</p>
                    <button type="button" onClick={loadCharacters} className="shrink-0 font-semibold text-accent active:scale-95">
                      {t("common.retry")}
                    </button>
                  </div>
                )}
                <HomeScreen
                  characters={characters}
                  ownCharacters={ownCharacters}
                  userName={displayFirstName(user)}
                  userId={user?.id}
                  onNavigate={setRoute}
                  onOpenCharacter={(characterId) => openConversation(characterId)}
                  onOpenConversation={(characterId, sessionId) => openConversation(characterId, "", sessionId)}
                />
              </>
            ))}
          {route === "discover" && (
            <DiscoverScreen
              characters={characters}
              loading={charactersLoading}
              failed={loadFailed}
              onRetry={loadCharacters}
              onNavigate={setRoute}
              onOpenCharacter={openCharacterProfile}
              onStartChat={(characterId) => openConversation(characterId)}
            />
          )}
          {route === "conversations" && (
            <ChatsScreen
              userId={user?.id}
              known={[...ownCharacters, ...characters]}
              onNavigate={setRoute}
              onOpenConversation={(characterId, sessionId) => openConversation(characterId, "", sessionId)}
            />
          )}
          {route === "create" && <CreateCharacterScreen onCreated={handleCharacterCreated} onCancel={() => setRoute("home")} />}
        </main>
        <ServiceCenter onAsk={(draft) => openConversation(SYNTHIA_ID, draft)} onReportAvatar={() => (user ? setReportFlow({}) : openProfilePage())} />
        <BottomNav active={route} onNavigate={setRoute} />
      </div>
    );
  }

  return (
    <>
      {renderScreen()}
      {legalDoc && <LegalDocScreen doc={legalDoc} onClose={closeLegal} />}
      {reportFlow && user && (
        <ReportFlow
          userId={user.id}
          sessionId={reportFlow.sessionId}
          characterName={reportFlow.characterName}
          onClose={() => setReportFlow(null)}
        />
      )}
    </>
  );
}

function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <I18nProvider>
          <AppShell />
        </I18nProvider>
      </AuthProvider>
    </ThemeProvider>
  );
}

export default App;
