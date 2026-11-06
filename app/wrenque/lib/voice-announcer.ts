"use client";

export type VoiceAnnouncerVoice = "voice1" | "voice2";
type AnnouncementResult = "started" | "unsupported" | "error";

export function normalizeVoiceAnnouncerVoice(value: unknown): VoiceAnnouncerVoice {
  return value === "voice2" ? "voice2" : "voice1";
}

type ActiveAnnouncement = {
  owner: string;
  utterance?: SpeechSynthesisUtterance;
  cancelPending?: () => void;
};

let activeAnnouncement: ActiveAnnouncement | undefined;

const smallNumbers = [
  "Zero", "One", "Two", "Three", "Four", "Five", "Six", "Seven",
  "Eight", "Nine", "Ten", "Eleven", "Twelve",
];

export function courtNumberInWords(courtName: string): string {
  const match = courtName.match(/\d+/);
  if (!match) return courtName;
  const number = Number(match[0]);
  return Number.isSafeInteger(number) && number >= 0 && number < smallNumbers.length
    ? smallNumbers[number] ?? String(number)
    : String(number);
}

export function formatMatchAnnouncement(
  courtName: string,
  teamA: string[],
  teamB: string[],
): string {
  const court = `Court ${courtNumberInWords(courtName)}`;
  const teams = `${teamA.join(" and ")}, versus ${teamB.join(" and ")}`;
  return `${court}, ${teams}. ${court}! ${teams}.`;
}

export function shouldShowAnnounceButton(enabled: boolean, hasLiveMatch: boolean): boolean {
  return enabled && hasLiveMatch;
}

const explicitFemaleVoice = /\b(female|woman|women)\b/i;
const knownFemaleVoiceName = /\b(samantha|ava|jenny|aria|zira|hazel|karen|susan|victoria|serena|tessa|moira|fiona|allison)\b/i;
const naturalVoice = /\b(natural|neural|online)\b/i;

/**
 * English locale is used as a language filter only. Voice gender is chosen
 * from explicit voice labels or known female-associated voice names.
 */
export function selectVoice2Voice(voices: SpeechSynthesisVoice[]): SpeechSynthesisVoice | undefined {
  const candidates = voices.flatMap((voice) => {
    if (!/^en(?:-|$)/i.test(voice.lang)) return [];
    const explicit = explicitFemaleVoice.test(voice.name);
    const named = knownFemaleVoiceName.test(voice.name);
    if (!explicit && !named) return [];
    const natural = naturalVoice.test(voice.name);
    const usEnglish = /^en-US$/i.test(voice.lang);
    return [{ voice, score: (explicit ? 0 : 10) - (natural ? 2 : 0) - (usEnglish ? 1 : 0) }];
  });
  candidates.sort((a, b) => a.score - b.score
    || a.voice.name.localeCompare(b.voice.name)
    || a.voice.voiceURI.localeCompare(b.voice.voiceURI));
  return candidates[0]?.voice;
}

export function cancelVoiceAnnouncement(owner?: string): void {
  if (owner && activeAnnouncement?.owner !== owner) return;
  activeAnnouncement?.cancelPending?.();
  activeAnnouncement = undefined;
  try {
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
  } catch {
    // Browser speech APIs can fail; cancellation must never disrupt the app.
  }
}

export function speakMatchAnnouncement(
  owner: string,
  text: string,
  selectedVoice: VoiceAnnouncerVoice = "voice1",
): AnnouncementResult {
  if (
    typeof window === "undefined" ||
    !("speechSynthesis" in window) ||
    typeof SpeechSynthesisUtterance === "undefined"
  ) return "unsupported";

  const speech = window.speechSynthesis;
  cancelVoiceAnnouncement();

  const play = (voice?: SpeechSynthesisVoice): boolean => {
    if (activeAnnouncement?.owner !== owner) return false;
    try {
      const utterance = new SpeechSynthesisUtterance(text);
      if (selectedVoice === "voice2") {
        if (voice) utterance.voice = voice;
        utterance.rate = 0.98;
        utterance.pitch = 1.02;
      }
      activeAnnouncement = { owner, utterance };
      const clear = () => {
        if (activeAnnouncement?.utterance === utterance) activeAnnouncement = undefined;
      };
      utterance.onend = clear;
      utterance.onerror = clear;
      speech.speak(utterance);
      return true;
    } catch {
      if (activeAnnouncement?.owner === owner) activeAnnouncement = undefined;
      return false;
    }
  };

  activeAnnouncement = { owner };
  if (selectedVoice === "voice1") {
    return play() ? "started" : "error";
  }

  let voices: SpeechSynthesisVoice[] = [];
  try {
    voices = speech.getVoices();
  } catch {
    return play() ? "started" : "error";
  }
  const preferred = selectVoice2Voice(voices);
  if (preferred) return play(preferred) ? "started" : "error";

  /* Browser speech voices can arrive asynchronously. Wait briefly for a
     suitable option, then use the system default voice as a safe fallback. */
  let settled = false;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  const cleanup = () => {
    if (timeout !== undefined) clearTimeout(timeout);
    speech.removeEventListener("voiceschanged", onVoicesChanged);
  };
  const finish = (voice?: SpeechSynthesisVoice) => {
    if (settled) return;
    settled = true;
    cleanup();
    play(voice);
  };
  const onVoicesChanged = () => {
    let currentVoices: SpeechSynthesisVoice[] = [];
    try {
      currentVoices = speech.getVoices();
    } catch {
      return;
    }
    const available = selectVoice2Voice(currentVoices);
    if (available) finish(available);
  };

  activeAnnouncement.cancelPending = () => {
    settled = true;
    cleanup();
  };
  try {
    speech.addEventListener("voiceschanged", onVoicesChanged);
    timeout = setTimeout(() => finish(), 1200);
  } catch {
    return play() ? "started" : "error";
  }
  return "started";
}
