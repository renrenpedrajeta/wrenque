import {
  endActiveSession,
  getActiveSession,
  getSnapshot,
  setVoiceMatchAnnouncerEnabled,
  setVoiceMatchAnnouncerVoice,
  startSession,
} from "@/app/wrenque/lib/store";
import {
  cancelVoiceAnnouncement,
  formatMatchAnnouncement,
  normalizeVoiceAnnouncerVoice,
  selectVoice2Voice,
  shouldShowAnnounceButton,
  speakMatchAnnouncement,
} from "@/app/wrenque/lib/voice-announcer";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

const values = new Map<string, string>();
const spoken: FakeUtterance[] = [];
let cancelCount = 0;
let failSpeak = false;
let availableVoices: SpeechSynthesisVoice[] = [];
const voiceListeners = new Set<() => void>();
class FakeUtterance {
  onend: (() => void) | null = null;
  onerror: (() => void) | null = null;
  voice: SpeechSynthesisVoice | null = null;
  rate = 1;
  pitch = 1;
  volume = 1;
  constructor(readonly text: string) {}
}
Object.defineProperty(globalThis, "SpeechSynthesisUtterance", { configurable: true, value: FakeUtterance });
const speechSynthesis = {
  speak(utterance: SpeechSynthesisUtterance) {
    if (failSpeak) throw new Error("speech failed");
    spoken.push(utterance as unknown as FakeUtterance);
  },
  getVoices: () => availableVoices,
  addEventListener: (_type: string, listener: EventListenerOrEventListenerObject) => {
    if (typeof listener === "function") voiceListeners.add(listener as () => void);
  },
  removeEventListener: (_type: string, listener: EventListenerOrEventListenerObject) => {
    if (typeof listener === "function") voiceListeners.delete(listener as () => void);
  },
  cancel() { cancelCount += 1; },
} as unknown as SpeechSynthesis;
Object.defineProperty(globalThis, "window", {
  configurable: true,
  value: {
    localStorage: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
      removeItem: (key: string) => values.delete(key),
    },
    speechSynthesis,
    addEventListener: () => undefined,
  },
});
Object.defineProperty(globalThis, "BroadcastChannel", { configurable: true, value: undefined });

values.set("wq.sessions", JSON.stringify([{
  id: "legacy-session",
  name: "Older saved session",
  courtCount: 1,
  playerIds: [],
  waitingQueue: [],
  status: "ended",
  matches: [],
}]));
assert(getSnapshot().sessions.find((session) => session.id === "legacy-session")?.voiceMatchAnnouncerEnabled === false, "older sessions without a saved announcer value default to Off");
assert(getSnapshot().sessions.find((session) => session.id === "legacy-session")?.voiceMatchAnnouncerVoice === "voice1", "older sessions without a voice selection default to Voice 1");

const first = startSession({ name: "Voice announcer test", courtCount: 2 });
assert(first, "test session starts");
assert(first.voiceMatchAnnouncerEnabled === false, "new sessions default Voice Match Announcer to Off");
assert(shouldShowAnnounceButton(false, true) === false, "Announce is hidden when disabled");
assert(shouldShowAnnounceButton(true, false) === false, "Announce is hidden on an available court");
assert(shouldShowAnnounceButton(true, true) === true, "Announce is shown only when enabled on a live court");
assert(setVoiceMatchAnnouncerEnabled(true), "setting can be enabled for the active session");
assert(getActiveSession(getSnapshot())?.voiceMatchAnnouncerEnabled === true, "setting updates active session");
assert(getActiveSession(getSnapshot())?.voiceMatchAnnouncerVoice === "voice1", "Voice 1 is the default selection");
assert(JSON.parse(values.get("wq.sessions") ?? "[]").find((session: { id: string }) => session.id === first.id)?.voiceMatchAnnouncerEnabled === true, "setting persists in session storage");

const expected = "Court One, Donald and Emi, versus Franz and Gilth. Court One! Donald and Emi, versus Franz and Gilth.";
assert(formatMatchAnnouncement("Court 1", ["Donald", "Emi"], ["Franz", "Gilth"]) === expected, "announcement uses natural court number, player names, teams, and two repetitions");
assert(speakMatchAnnouncement("session:match-a", expected) === "started", "browser speech begins on explicit request");
assert(spoken.length === 1, "one click submits exactly one utterance");
assert((spoken[0]?.text.match(/Court One/g) ?? []).length === 2, "utterance contains exactly two complete announcements");
assert(spoken[0]?.text === expected, "spoken text contains no extra match data");
assert(spoken[0]?.voice === null && spoken[0]?.rate === 1 && spoken[0]?.pitch === 1 && spoken[0]?.volume === 1, "Voice 1 retains the original browser-default voice and playback settings");
const previousCancelCount = cancelCount;
assert(speakMatchAnnouncement("session:match-b", "Court Two, Ada and Bo, versus Cy and Di. Court Two! Ada and Bo, versus Cy and Di.") === "started", "another court can announce");
assert(cancelCount === previousCancelCount + 1 && Number(spoken.length) === 2, "a new court interrupts the previous announcement");
cancelVoiceAnnouncement("session:match-a");
assert(cancelCount === previousCancelCount + 1, "stale owner cleanup does not cancel the newer court announcement");

const femaleNatural = {
  name: "Microsoft Jenny Online (Natural) - English (United States)",
  lang: "en-US", voiceURI: "jenny-natural", default: false, localService: false,
} as SpeechSynthesisVoice;
const namedFemale = {
  name: "Samantha", lang: "en-US", voiceURI: "samantha", default: false, localService: true,
} as SpeechSynthesisVoice;
const englishMale = {
  name: "Microsoft David", lang: "en-US", voiceURI: "david", default: true, localService: true,
} as SpeechSynthesisVoice;
assert(selectVoice2Voice([englishMale]) === undefined, "English locale alone is not treated as a female voice");
assert(selectVoice2Voice([namedFemale, femaleNatural, englishMale]) === femaleNatural, "Voice 2 deterministically prefers a named natural English female-style voice");
assert(setVoiceMatchAnnouncerVoice("voice2"), "Voice 2 selection saves for the active session");
assert(getActiveSession(getSnapshot())?.voiceMatchAnnouncerVoice === "voice2", "Voice 2 selection updates session state");
assert(JSON.parse(values.get("wq.sessions") ?? "[]").find((session: { id: string }) => session.id === first.id)?.voiceMatchAnnouncerVoice === "voice2", "Voice 2 selection persists per session");
const persistedVoice = JSON.parse(values.get("wq.sessions") ?? "[]").find((session: { id: string }) => session.id === first.id)?.voiceMatchAnnouncerVoice;
assert(normalizeVoiceAnnouncerVoice(persistedVoice) === "voice2", "saved Voice 2 selection restores after session reload");
assert(speakMatchAnnouncement("session:match-c", expected, "voice2") === "started", "Voice 2 announcement waits for asynchronously loaded voices");
assert(Number(spoken.length) === 2, "Voice 2 waits for voiceschanged before speaking when voice list is empty");
availableVoices = [englishMale, namedFemale, femaleNatural];
for (const listener of [...voiceListeners]) listener();
assert(Number(spoken.length) === 3, "voiceschanged starts the pending Voice 2 announcement");
assert(spoken[2]?.voice === femaleNatural, "Voice 2 applies the preferred female-style voice");
assert(spoken[2]?.rate === 0.98 && spoken[2]?.pitch === 1.02, "Voice 2 uses subtle pacing and pitch adjustments");
assert((spoken[2]?.text.match(/Court One/g) ?? []).length === 2, "Voice 2 also speaks exactly two repetitions");

availableVoices = [];
assert(speakMatchAnnouncement("session:pending", expected, "voice2") === "started", "Voice 2 can wait for a late voice list");
const beforePendingCancel = Number(spoken.length);
cancelVoiceAnnouncement("session:pending");
availableVoices = [femaleNatural];
for (const listener of [...voiceListeners]) listener();
assert(Number(spoken.length) === beforePendingCancel, "canceling a pending announcement prevents stale speech after session or match changes");
assert(speakMatchAnnouncement("session:off-check", expected, "voice2") === "started", "Voice 2 plays with an already-loaded preferred voice");
const beforeDisable = cancelCount;
assert(setVoiceMatchAnnouncerEnabled(false), "setting can be disabled");
assert(cancelCount === beforeDisable + 1, "turning Off cancels ongoing speech immediately");
assert(getActiveSession(getSnapshot())?.voiceMatchAnnouncerEnabled === false, "Off state is saved");
assert(endActiveSession().ok, "test session ends cleanly");
const second = startSession({ name: "Voice announcer next session", courtCount: 1 });
assert(second?.voiceMatchAnnouncerEnabled === false, "setting does not carry into the next session");
assert(second?.voiceMatchAnnouncerVoice === "voice1", "new sessions default to Voice 1");
assert(endActiveSession().ok, "second test session ends cleanly");

delete (window as unknown as { speechSynthesis?: SpeechSynthesis }).speechSynthesis;
assert(speakMatchAnnouncement("unsupported", "text") === "unsupported", "unsupported browser speech is reported without throwing");
(window as unknown as { speechSynthesis: SpeechSynthesis }).speechSynthesis = {
  speak() { throw new Error("speech failed"); },
  cancel() {},
} as unknown as SpeechSynthesis;
failSpeak = true;
assert(speakMatchAnnouncement("error", "text") === "error", "speech errors are reported without throwing");

failSpeak = false;
(window as unknown as { speechSynthesis: SpeechSynthesis }).speechSynthesis = speechSynthesis;
availableVoices = [englishMale];
const beforeFallback = spoken.length;
assert(speakMatchAnnouncement("fallback", expected, "voice2") === "started", "Voice 2 falls back when no preferred female-style English voice is available");
setTimeout(() => {
  assert(Number(spoken.length) === beforeFallback + 1, "safe fallback speaks after waiting for asynchronously loaded voices");
  assert(spoken[beforeFallback]?.voice === null, "safe fallback uses the browser's default voice");
  assert((spoken[beforeFallback]?.text.match(/Court One/g) ?? []).length === 2, "safe fallback preserves the two-repeat announcement");
  console.log("PASS Voice Match Announcer defaults, persistence, visibility, wording, repetition, voice selection, async voices, interruption, cancellation, fallback, unsupported API, and error handling");
}, 1250);
