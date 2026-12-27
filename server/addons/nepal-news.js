// Publisher filters for the shared server-side Tavily search account.
const publishers = [
  ["onlinekhabar.com", "Online Khabar", "अनलाइनखबर"],
  ["ekantipur.com", "Kantipur", "कान्तिपुर"],
  ["setopati.com", "Setopati", "सेतोपाटी"],
  ["ratopati.com", "Ratopati", "रातोपाटी"],
  ["nepalkhabar.com", "Nepal Khabar", "नेपालखबर"],
  ["annapurnapost.com", "Annapurna Post", "अन्नपूर्ण पोस्ट"],
  ["nagariknews.nagariknetwork.com", "Nagarik News", "नागरिक न्युज"],
  ["nepalnews.com", "NepalNews", "nepalnews.com"],
  ["kathmandupost.com", "Kathmandu Post"],
  ["thehimalayantimes.com", "Himalayan Times"],
  ["myrepublica.nagariknetwork.com", "Republica"],
  ["khabarhub.com", "Khabarhub", "खबरहब"],
  ["bbc.com", "BBC Nepali", "बीबीसी नेपाली"],
  ["gorkhapatraonline.com", "Gorkhapatra", "गोरखापत्र"],
  ["kantipurtv.com", "Kantipur TV", "कान्तिपुर टिभी"],
  ["ntv.org.np", "Nepal Television", "नेपाल टेलिभिजन"],
  ["himalayatv.com", "Himalaya TV"],
  ["news24nepal.tv", "News24 Nepal"],
  ["techpana.com", "TechPana", "टेकपाना"],
  ["gadgetbytenepal.com", "GadgetByte"],
  ["edusanjal.com", "Edusanjal"],
  ["hamrocsit.com", "Hamro CSIT"],
  ["sharesansar.com", "ShareSansar"],
  ["merolagani.com", "Mero Lagani", "मेरोलगानी"],
  ["bizmandu.com", "Bizmandu", "बिजमाण्डू"],
  ["hamrokhelkud.com", "Hamro Khelkud", "हाम्रो खेलकुद"],
  ["app.hamropatro.com", "Hamro Patro"],
  ["news.google.com", "Google News Nepal"],
  ["english.onlinekhabar.com", "Online Khabar English", "English Online Khabar"],
];

export function nepalNewsOptions(question) {
  const text = question.toLowerCase().replace(/\s+/g, " ");
  const named = publishers.filter(([domain, ...names]) =>
    [domain, ...names].some(name => text.includes(name.toLowerCase())));
  const local = /nepal|नेपाल|नेपाली/.test(text);
  if (!named.length && !local && /\b(world|global|international|india|indian|china|chinese|usa|united states|uk|britain|pakistan|bangladesh)\b/.test(text)) return null;
  const news = /\b(news|headlines|latest updates|samachar|khabar)\b|समाचार|ताजा खबर/.test(text);
  const recent = /\b(today|latest|current|recent|updates|breaking|aaja)\b|आज|ताजा|पछिल्लो/.test(text);
  if (!news && !named.length && !(local && recent && /cricket|nepse|business|technology|exam|खेल|शेयर|प्रविधि/.test(text))) return null;
  const selected = named.length ? named.filter(([, name]) =>
    !named.some(([, other]) => other !== name && other.includes(name))) : publishers;
  return {
    include_domains: selected.map(([domain]) => domain),
    ...(recent && !/\b(19|20)\d{2}\b/.test(text) ? { time_range: /today|aaja|आज/.test(text) ? "day" : "week" } : {}),
  };
}
