import { useEffect, useState } from "react";
import "./addons.css";

const STORAGE_KEY = "nepal-ai:preferred-voice:v1";

export function getPreferredVoiceSettings() {
  try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}"); }
  catch { return {}; }
}

export function speakWithPreferredVoice(content, language = "en") {
  if (!("speechSynthesis" in window)) throw new Error("Speech synthesis is not supported in this browser.");
  const settings = getPreferredVoiceSettings();
  const utterance = new SpeechSynthesisUtterance(content);
  const voices = window.speechSynthesis.getVoices();
  const locale = settings.language || (language === "ne" ? "ne-NP" : "en-US");
  const matchingLanguage = voices.filter((voice) => voice.lang.toLowerCase().startsWith(locale.slice(0, 2).toLowerCase()));
  const candidates = matchingLanguage.length ? matchingLanguage : voices;
  const genderPattern = settings.gender === "female" ? /female|woman|zira|samantha|karen|susan|aria|jenny|google.*female/i : /male|man|david|guy|daniel|alex|google.*male/i;
  const selected = candidates.find((voice) => genderPattern.test(voice.name)) || candidates.find((voice) => voice.default) || candidates[0];
  if (selected) utterance.voice = selected;
  utterance.lang = selected?.lang || locale;
  window.speechSynthesis.cancel();
  window.speechSynthesis.speak(utterance);
}

export default function VoicePicker({ language = "en" }) {
  const [voices, setVoices] = useState([]);
  const [gender, setGender] = useState(() => getPreferredVoiceSettings().gender || "female");
  const [locale, setLocale] = useState(() => getPreferredVoiceSettings().language || (language === "ne" ? "ne-NP" : "en-US"));
  const [message, setMessage] = useState("");

  useEffect(() => {
    if (!("speechSynthesis" in window)) return;
    const update = () => setVoices(window.speechSynthesis.getVoices());
    update();
    window.speechSynthesis.addEventListener?.("voiceschanged", update);
    return () => window.speechSynthesis.removeEventListener?.("voiceschanged", update);
  }, []);

  function save(nextGender = gender, nextLocale = locale) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ gender: nextGender, language: nextLocale }));
    setMessage(language === "ne" ? "आवाज सेटिङ सुरक्षित भयो।" : "Voice preference saved.");
  }

  const languageChoices = [...new Map(voices.map((voice) => [voice.lang, voice.lang])).keys()];
  return (
    <section className="nai-voice-picker">
      <div><strong>{language === "ne" ? "आवाज" : "Voice"}</strong><p>{language === "ne" ? "उपलब्ध आवाजबाट छान्नुहोस्" : "Choose a voice available on this device"}</p></div>
      <label>{language === "ne" ? "आवाजको प्रकार" : "Voice style"}
        <select value={gender} onChange={(event) => { setGender(event.target.value); save(event.target.value, locale); }}>
          <option value="female">{language === "ne" ? "महिला आवाज" : "Female voice"}</option>
          <option value="male">{language === "ne" ? "पुरुष आवाज" : "Male voice"}</option>
        </select>
      </label>
      <label>{language === "ne" ? "भाषा / उच्चारण" : "Language / accent"}
        <select value={locale} onChange={(event) => { setLocale(event.target.value); save(gender, event.target.value); }}>
          {[...new Set([language === "ne" ? "ne-NP" : "en-US", "en-GB", ...languageChoices])].map((value) => <option key={value} value={value}>{value}</option>)}
        </select>
      </label>
      <button type="button" className="nai-voice-test" onClick={() => { try { speakWithPreferredVoice(language === "ne" ? "नमस्ते, म नेपाल एआई हुँ।" : "Hello, this is NEPAL AI.", language); setMessage(""); } catch (error) { setMessage(error.message); } }}>{language === "ne" ? "आवाज परीक्षण" : "Test voice"}</button>
      {message && <small role="status">{message}</small>}
      <small>{language === "ne" ? "उपलब्ध आवाज ब्राउजर र उपकरणअनुसार फरक हुन सक्छ।" : "Available voices depend on the user's browser and operating system."}</small>
    </section>
  );
}
