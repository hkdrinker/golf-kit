// Says the numbers aloud with the iPhone's own voice. Works without internet.
let voice = null;
export const canSpeak = 'speechSynthesis' in window;
const pick = () => { const v = speechSynthesis.getVoices().filter(x => /^en/i.test(x.lang) && x.localService !== false); voice = v.find(x => x.default) || v.find(x => /en-GB/i.test(x.lang)) || v[0] || null; };
if (canSpeak) { pick(); speechSynthesis.addEventListener?.('voiceschanged', pick); }
/** Must first be called straight after a tap: iPhone only allows sound from then on. */
export function say(text) {
  if (!canSpeak || !text) return;
  // Lets the voice play even when the silent switch is on (newer iPhones only).
  try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch { /* older iOS */ }
  speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(text); u.lang = voice?.lang || 'en-GB'; if (voice) u.voice = voice; u.rate = 1.02; speechSynthesis.speak(u);
}
export function hush() { if (canSpeak) speechSynthesis.cancel(); try { if (navigator.audioSession) navigator.audioSession.type = 'auto'; } catch { /* older iOS */ } }
export const talking = () => canSpeak && speechSynthesis.speaking;
