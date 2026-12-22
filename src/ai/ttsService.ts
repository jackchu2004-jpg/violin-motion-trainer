export function isTtsSupported(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

export function stopSpeaking(): void {
  if (isTtsSupported()) {
    window.speechSynthesis.cancel();
  }
}

export function speakFeedback(text: string, onEnd?: () => void): void {
  if (!isTtsSupported()) return;
  window.speechSynthesis.cancel();

  // Strip markdown/emojis for smoother Chinese speech synthesis
  const clean = text
    .replace(/[*#_`~]/g, '')
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '')
    .trim();

  if (!clean) return;

  const utterance = new SpeechSynthesisUtterance(clean);
  utterance.lang = 'zh-TW';
  utterance.rate = 1.04;
  utterance.pitch = 1.0;

  const voices = window.speechSynthesis.getVoices();
  const zhTwVoice =
    voices.find((v) => v.lang.toLowerCase().includes('zh-tw')) ??
    voices.find((v) => v.lang.toLowerCase().startsWith('zh'));
  if (zhTwVoice) {
    utterance.voice = zhTwVoice;
  }

  utterance.onend = () => onEnd?.();
  utterance.onerror = () => onEnd?.();
  window.speechSynthesis.speak(utterance);
}
