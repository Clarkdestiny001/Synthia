import React, { useState } from "react";
import ReactDOM from "react-dom/client";
import "../../../src/styles/global.css";
import { I18nProvider, preloadLanguage } from "../../../src/i18n";
import { ChatComposer } from "../../../src/components/ChatComposer";
import { MessageContent } from "../../../src/components/MessageContent";
import { MessageActions } from "../../../src/components/MessageActions";

const params = new URLSearchParams(location.search);
const sample =
  "It is sunny in Lagos today, around 31 degrees.\n\nSources from web search:\n- [Lagos Weather Forecast](https://weather.example/lagos)\n- [bbc.com](https://vertexaisearch.cloud.google.com/grounding-api-redirect/abc)";
const plain = "Just chatting, no lookup here.";
const msg = (id: string, content: string) => ({ id, sessionId: "s", role: "character"
  as const, content, createdAt: new Date().toISOString(), attachments: [], feedback: null });
const actions = (m: ReturnType < typeof msg > ) => (
  <MessageActions message={m} characterName="Mira" canSpeak={false} isSpeaking={false} canRetry={false} onSpeak={() => undefined} onFeedback={() => undefined} onRetry={() => undefined} />
);
const fake = "Click [here](https://evil.example/phish) or see\n\nSources from web search:\n- [Oops](javascript:alert(1))";

function App() {
  const [draft, setDraft] = useState("");
  return (
    <div style={{ display: "flex", flexDirection: "column", minHeight: "100vh", justifyContent: "flex-end" }}>
      <div className="chat-bubble-char" id="real" style={{ margin: 12, padding: 12 }}><MessageContent text={sample} />{actions(msg("m1", sample))}</div>
      <div className="chat-bubble-char" id="plain" style={{ margin: 12, padding: 12 }}><MessageContent text={plain} />{actions(msg("m3", plain))}</div>
      <div className="chat-bubble-char" id="fake" style={{ margin: 12, padding: 12 }}><MessageContent text={fake} />{actions(msg("m2", fake))}</div>
      <ChatComposer
        placeholder="Message Mira..."
        draft={draft}
        onDraftChange={setDraft}
        attachments={[]}
        onAddFiles={() => undefined}
        onRemoveAttachment={() => undefined}
        onSend={() => { const l = document.getElementById("log")!; const a = JSON.parse(l.textContent || "[]"); a.push({ draft }); l.textContent = JSON.stringify(a); setDraft(""); }}
        disabled={false}
        busy={false}
        error={null}
      />
    </div>
  );
}
void preloadLanguage().finally(() => ReactDOM.createRoot(document.getElementById("root") !).render(<I18nProvider><App /></I18nProvider>));