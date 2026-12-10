import { useState, useEffect, useRef, useCallback } from "react";

// Set VITE_API_BASE_URL in the environment for hosted deployments.
// Local development uses the FastAPI server started on port 7860.
const API_BASE = (
  import.meta.env.VITE_API_BASE_URL || "http://127.0.0.1:7860"
).replace(/\/+$/, "");

// Read the response body once and normalize API errors for the chat UI.
async function readApiResponse(response) {
  const body = await response.text();
  let payload = null;

  if (body) {
    try {
      payload = JSON.parse(body);
    } catch {
      // Keep malformed or non-JSON server responses out of the user-facing message.
    }
  }

  if (!response.ok) {
    const detail = payload && typeof payload.detail === "string"
      ? payload.detail
      : `Request failed (HTTP ${response.status}).`;
    throw new Error(detail);
  }

  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new Error("The server returned an invalid response. Please try again.");
  }

  return payload;
}

// ── Language data ──────────────────────────────────────────────────────────
const LANGUAGES = [
  {
    code: "en", name: "English", native: "English", flag: "🇮🇳",
    ui: { tagline: "Legal Intelligence Search", placeholder: "Ask a legal question in any Indian language…", analyze: "Analyze Case", clear: "Clear", recent: "RECENT", histTitle: "Search History", emptyMsg: "No searches yet.\nYour query history will appear here.", clearHist: "CLEAR ALL HISTORY", loader: "Analyzing legal corpus…", kbdLabel: "English Keyboard" },
    keys: [["q", "w", "e", "r", "t", "y", "u", "i", "o", "p"], ["a", "s", "d", "f", "g", "h", "j", "k", "l"], ["z", "x", "c", "v", "b", "n", "m"], ["SPACE", "⌫"]]
  },
  {
    code: "hi", name: "Hindi", native: "हिन्दी", flag: "🇮🇳",
    ui: { tagline: "कानूनी बुद्धि खोज", placeholder: "किसी भी भाषा में कानूनी प्रश्न पूछें…", analyze: "मामला विश्लेषण", clear: "साफ", recent: "हाल का", histTitle: "खोज इतिहास", emptyMsg: "अभी तक कोई खोज नहीं।", clearHist: "इतिहास साफ करें", loader: "कानूनी कोष विश्लेषण…", kbdLabel: "हिन्दी कीबोर्ड" },
    keys: [["अ", "आ", "इ", "ई", "उ", "ऊ", "ए", "ऐ", "ओ", "औ"], ["क", "ख", "ग", "घ", "च", "छ", "ज", "झ", "ट", "ठ"], ["ड", "ढ", "त", "थ", "द", "ध", "न", "प", "फ", "ब"], ["भ", "म", "य", "र", "ल", "व", "श", "ष", "स", "ह"], ["ा", "ि", "ी", "ु", "ू", "े", "ै", "ो", "ौ", "ं"], ["SPACE", "⌫"]]
  },
  {
    code: "bn", name: "Bengali", native: "বাংলা", flag: "🇮🇳",
    ui: { tagline: "আইনি বুদ্ধিমত্তা অনুসন্ধান", placeholder: "যেকোনো ভাষায় আইনি প্রশ্ন করুন…", analyze: "মামলা বিশ্লেষণ", clear: "মুছুন", recent: "সাম্প্রতিক", histTitle: "অনুসন্ধান ইতিহাস", emptyMsg: "এখনও কোনো অনুসন্ধান নেই।", clearHist: "ইতিহাস মুছুন", loader: "আইনি কর্পাস বিশ্লেষণ…", kbdLabel: "বাংলা কীবোর্ড" },
    keys: [["অ", "আ", "ই", "ঈ", "উ", "ঊ", "এ", "ঐ", "ও", "ঔ"], ["ক", "খ", "গ", "ঘ", "চ", "ছ", "জ", "ঝ", "ট", "ঠ"], ["ড", "ঢ", "ত", "থ", "দ", "ধ", "ন", "প", "ফ", "ব"], ["ভ", "ম", "য", "র", "ল", "ব", "শ", "ষ", "স", "হ"], ["া", "ি", "ী", "ু", "ূ", "ে", "ৈ", "ো", "ৌ", "ং"], ["SPACE", "⌫"]]
  },
  {
    code: "te", name: "Telugu", native: "తెలుగు", flag: "🇮🇳",
    ui: { tagline: "న్యాయ మేధావి శోధన", placeholder: "ఏ భాషలోనైనా న్యాయ ప్రశ్న అడగండి…", analyze: "కేసు విశ్లేషించండి", clear: "క్లియర్", recent: "ఇటీవలి", histTitle: "శోధన చరిత్ర", emptyMsg: "ఇంకా శోధనలు లేవు.", clearHist: "చరిత్ర తొలగించండి", loader: "న్యాయ కార్పస్ విశ్లేషణ…", kbdLabel: "తెలుగు కీబోర్డ్" },
    keys: [["అ", "ఆ", "ఇ", "ఈ", "ఉ", "ఊ", "ఎ", "ఏ", "ఒ", "ఓ"], ["క", "ఖ", "గ", "ఘ", "చ", "ఛ", "జ", "ఝ", "ట", "ఠ"], ["డ", "ఢ", "త", "థ", "ద", "ధ", "న", "ప", "ఫ", "బ"], ["భ", "మ", "య", "ర", "ల", "వ", "శ", "ష", "స", "హ"], ["ా", "ి", "ీ", "ు", "ూ", "ె", "ే", "ొ", "ో", "ం"], ["SPACE", "⌫"]]
  },
  {
    code: "mr", name: "Marathi", native: "मराठी", flag: "🇮🇳",
    ui: { tagline: "कायदेशीर बुद्धिमत्ता शोध", placeholder: "कोणत्याही भाषेत कायदेशीर प्रश्न विचारा…", analyze: "प्रकरण विश्लेषण", clear: "साफ करा", recent: "अलीकडील", histTitle: "शोध इतिहास", emptyMsg: "अजून कोणते शोध नाहीत.", clearHist: "इतिहास साफ करा", loader: "कायदेशीर कोर्पस विश्लेषण…", kbdLabel: "मराठी कीबोर्ड" },
    keys: [["अ", "आ", "इ", "ई", "उ", "ऊ", "ए", "ऐ", "ओ", "औ"], ["क", "ख", "ग", "घ", "च", "छ", "ज", "झ", "ट", "ठ"], ["ड", "ढ", "त", "थ", "द", "ध", "न", "प", "फ", "ब"], ["भ", "म", "य", "र", "ल", "व", "श", "ष", "स", "ह"], ["ा", "ि", "ी", "ु", "ू", "े", "ै", "ो", "ौ", "ं"], ["SPACE", "⌫"]]
  },
  {
    code: "ta", name: "Tamil", native: "தமிழ்", flag: "🇮🇳",
    ui: { tagline: "சட்ட நுண்ணறிவு தேடல்", placeholder: "எந்த மொழியிலும் சட்டக் கேள்வி கேளுங்கள்…", analyze: "வழக்கை பகுப்பாய்வு", clear: "அழி", recent: "சமீபத்திய", histTitle: "தேடல் வரலாறு", emptyMsg: "இன்னும் தேடல்கள் இல்லை.", clearHist: "வரலாற்றை அழி", loader: "சட்ட கார்பஸ் பகுப்பாய்வு…", kbdLabel: "தமிழ் விசைப்பலகை" },
    keys: [["அ", "ஆ", "இ", "ஈ", "உ", "ஊ", "எ", "ஏ", "ஒ", "ஓ"], ["க", "ங", "ச", "ஞ", "ட", "ண", "த", "ந", "ப", "ம"], ["ய", "ர", "ல", "வ", "ழ", "ள", "ற", "ன", "ஷ", "ஸ"], ["ா", "ி", "ீ", "ு", "ூ", "ெ", "ே", "ொ", "ோ", "ை"], ["SPACE", "⌫"]]
  },
  {
    code: "gu", name: "Gujarati", native: "ગુજરાતી", flag: "🇮🇳",
    ui: { tagline: "કાનૂની બુદ્ધિ શોધ", placeholder: "કોઈ પણ ભાષામાં કાનૂની પ્રશ્ન પૂછો…", analyze: "કેસ વિશ્લેષણ", clear: "સાફ", recent: "તાજેતરનું", histTitle: "શોધ ઇતિહાસ", emptyMsg: "હજુ સુધી કોઈ શોધ નથી.", clearHist: "ઇતિહાસ સાફ કરો", loader: "કાનૂની કોર્પસ વિશ્લેષણ…", kbdLabel: "ગુજરાતી કીબોર્ડ" },
    keys: [["અ", "આ", "ઇ", "ઈ", "ઉ", "ઊ", "એ", "ઐ", "ઓ", "ઔ"], ["ક", "ખ", "ગ", "ઘ", "ચ", "છ", "જ", "ઝ", "ટ", "ઠ"], ["ડ", "ઢ", "ત", "થ", "દ", "ધ", "ન", "પ", "ફ", "બ"], ["ભ", "મ", "ય", "ર", "લ", "વ", "શ", "ષ", "સ", "હ"], ["ા", "િ", "ી", "ુ", "ૂ", "ે", "ૈ", "ો", "ૌ", "ં"], ["SPACE", "⌫"]]
  },
  {
    code: "ur", name: "Urdu", native: "اردو", flag: "🇮🇳",
    ui: { tagline: "قانونی ذہانت تلاش", placeholder: "کسی بھی زبان میں قانونی سوال پوچھیں…", analyze: "مقدمہ تجزیہ", clear: "صاف", recent: "حالیہ", histTitle: "تلاش تاریخ", emptyMsg: "ابھی تک کوئی تلاش نہیں۔", clearHist: "تاریخ صاف کریں", loader: "قانونی کور پس تجزیہ…", kbdLabel: "اردو کیبورڈ" },
    keys: [["ا", "ب", "پ", "ت", "ٹ", "ث", "ج", "چ", "ح", "خ"], ["د", "ڈ", "ذ", "ر", "ڑ", "ز", "ژ", "س", "ش", "ص"], ["ض", "ط", "ظ", "ع", "غ", "ف", "ق", "ک", "گ", "ل"], ["م", "ن", "ں", "و", "ہ", "ھ", "ء", "ی", "ے", "ۓ"], ["SPACE", "⌫"]]
  },
  {
    code: "kn", name: "Kannada", native: "ಕನ್ನಡ", flag: "🇮🇳",
    ui: { tagline: "ಕಾನೂನು ಬುದ್ಧಿಮತ್ತೆ ಹುಡುಕಾಟ", placeholder: "ಯಾವುದೇ ಭಾಷೆಯಲ್ಲಿ ಕಾನೂನು ಪ್ರಶ್ನೆ ಕೇಳಿ…", analyze: "ಪ್ರಕರಣ ವಿಶ್ಲೇಷಣೆ", clear: "ತೆರವು", recent: "ಇತ್ತೀಚಿನ", histTitle: "ಹುಡುಕಾಟ ಇತಿಹಾಸ", emptyMsg: "ಇನ್ನೂ ಯಾವುದೇ ಹುಡುಕಾಟ ಇಲ್ಲ.", clearHist: "ಇತಿಹಾಸ ತೆರವುಗೊಳಿಸಿ", loader: "ಕಾನೂನು ಕಾರ್ಪಸ್ ವಿಶ್ಲೇಷಣೆ…", kbdLabel: "ಕನ್ನಡ ಕೀಬೋರ್ಡ್" },
    keys: [["ಅ", "ಆ", "ಇ", "ಈ", "ಉ", "ಊ", "ಎ", "ಏ", "ಒ", "ಓ"], ["ಕ", "ಖ", "ಗ", "ಘ", "ಚ", "ಛ", "ಜ", "ಝ", "ಟ", "ಠ"], ["ಡ", "ಢ", "ತ", "ಥ", "ದ", "ಧ", "ನ", "ಪ", "ಫ", "ಬ"], ["ಭ", "ಮ", "ಯ", "ರ", "ಲ", "ವ", "ಶ", "ಷ", "ಸ", "ಹ"], ["ಾ", "ಿ", "ೀ", "ು", "ೂ", "ೆ", "ೇ", "ೊ", "ೋ", "ಂ"], ["SPACE", "⌫"]]
  },
  {
    code: "ml", name: "Malayalam", native: "മലയാളം", flag: "🇮🇳",
    ui: { tagline: "നിയമ ബുദ്ധി തിരയൽ", placeholder: "ഏത് ഭാഷയിലും നിയമ ചോദ്യം ചോദിക്കൂ…", analyze: "കേസ് വിശകലനം", clear: "മായ്ക്കുക", recent: "സമീപകാല", histTitle: "തിരയൽ ചരിത്രം", emptyMsg: "ഇനിയും തിരയലുകൾ ഇല്ല.", clearHist: "ചരിത്രം മായ്ക്കുക", loader: "നിയമ കോർപ്പസ് വിശകലനം…", kbdLabel: "മലയാളം കീബോർഡ്" },
    keys: [["അ", "ആ", "ഇ", "ഈ", "ഉ", "ഊ", "എ", "ഏ", "ഒ", "ഓ"], ["ക", "ഖ", "ഗ", "ഘ", "ച", "ഛ", "ജ", "ഝ", "ട", "ഠ"], ["ഡ", "ഢ", "ത", "ഥ", "ദ", "ധ", "ന", "പ", "ഫ", "ബ"], ["ഭ", "മ", "യ", "ര", "ല", "വ", "ശ", "ഷ", "സ", "ഹ"], ["ാ", "ി", "ീ", "ു", "ൂ", "െ", "േ", "ൊ", "ോ", "ം"], ["SPACE", "⌫"]]
  },
  {
    code: "as", name: "Assamese", native: "অসমীয়া", flag: "🇮🇳",
    ui: { tagline: "আইনী বুদ্ধিমত্তা সন্ধান", placeholder: "যিকোনো ভাষাত আইনী প্ৰশ্ন সোধক…", analyze: "গোচৰ বিশ্লেষণ", clear: "পৰিষ্কাৰ", recent: "শেহতীয়া", histTitle: "সন্ধান ইতিহাস", emptyMsg: "এতিয়ালৈকে কোনো সন্ধান নাই।", clearHist: "ইতিহাস পৰিষ্কাৰ কৰক", loader: "আইনী কৰ্পাছ বিশ্লেষণ…", kbdLabel: "অসমীয়া কিবৰ্ড" },
    keys: [["অ", "আ", "ই", "ঈ", "উ", "ঊ", "এ", "ঐ", "ও", "ঔ"], ["ক", "খ", "গ", "ঘ", "চ", "ছ", "জ", "ঝ", "ট", "ঠ"], ["ড", "ঢ", "ত", "থ", "দ", "ধ", "ন", "প", "ফ", "ব"], ["ভ", "ম", "য", "ৰ", "ল", "ৱ", "শ", "ষ", "স", "হ"], ["া", "ি", "ী", "ু", "ূ", "ে", "ৈ", "ো", "ৌ", "ং"], ["SPACE", "⌫"]]
  },
  {
    code: "or", name: "Odia", native: "ଓଡ଼ିଆ", flag: "🇮🇳",
    ui: { tagline: "ଆଇନ ବୁଦ୍ଧି ଖୋଜ", placeholder: "ଯେକୌଣସି ଭାଷାରେ ଆଇନ ପ୍ରଶ୍ନ ପଚାରନ୍ତୁ…", analyze: "ମକଦ୍ଦମା ବିଶ୍ଲେଷଣ", clear: "ସଫା", recent: "ସାମ୍ପ୍ରତିକ", histTitle: "ଖୋଜ ଇତିହାସ", emptyMsg: "ଏପର୍ଯ୍ୟନ୍ତ କୌଣସି ଖୋଜ ନାହିଁ।", clearHist: "ଇତିହାସ ସଫା କରନ୍ତୁ", loader: "ଆଇନ କର୍ପସ ବିଶ୍ଲେଷଣ…", kbdLabel: "ଓଡ଼ିଆ କୀବୋର୍ଡ" },
    keys: [["ଅ", "ଆ", "ଇ", "ଈ", "ଉ", "ଊ", "ଏ", "ଐ", "ଓ", "ଔ"], ["କ", "ଖ", "ଗ", "ଘ", "ଚ", "ଛ", "ଜ", "ଝ", "ଟ", "ଠ"], ["ଡ", "ଢ", "ତ", "ଥ", "ଦ", "ଧ", "ନ", "ପ", "ଫ", "ବ"], ["ଭ", "ମ", "ଯ", "ର", "ଲ", "ଵ", "ଶ", "ଷ", "ସ", "ହ"], ["ା", "ି", "ୀ", "ୁ", "ୂ", "େ", "ୈ", "ୋ", "ୌ", "ଂ"], ["SPACE", "⌫"]]
  },
  {
    code: "pa", name: "Punjabi", native: "ਪੰਜਾਬੀ", flag: "🇮🇳",
    ui: { tagline: "ਕਾਨੂੰਨੀ ਬੁੱਧੀ ਖੋਜ", placeholder: "ਕਿਸੇ ਵੀ ਭਾਸ਼ਾ ਵਿੱਚ ਕਾਨੂੰਨੀ ਸਵਾਲ ਪੁੱਛੋ…", analyze: "ਕੇਸ ਵਿਸ਼ਲੇਸ਼ਣ", clear: "ਸਾਫ਼", recent: "ਹਾਲੀਆ", histTitle: "ਖੋਜ ਇਤਿਹਾਸ", emptyMsg: "ਹੁਣ ਤੱਕ ਕੋਈ ਖੋਜ ਨਹੀਂ।", clearHist: "ਇਤਿਹਾਸ ਸਾਫ਼ ਕਰੋ", loader: "ਕਾਨੂੰਨੀ ਕੋਰਪਸ ਵਿਸ਼ਲੇਸ਼ਣ…", kbdLabel: "ਪੰਜਾਬੀ ਕੀਬੋਰਡ" },
    keys: [["ਅ", "ਆ", "ਇ", "ਈ", "ਉ", "ਊ", "ਏ", "ਐ", "ਓ", "ਔ"], ["ਕ", "ਖ", "ਗ", "ਘ", "ਚ", "ਛ", "ਜ", "ਝ", "ਟ", "ਠ"], ["ਡ", "ਢ", "ਤ", "ਥ", "ਦ", "ਧ", "ਨ", "ਪ", "ਫ", "ਬ"], ["ਭ", "ਮ", "ਯ", "ਰ", "ਲ", "ਵ", "ਸ਼", "ਸ", "ਹ", "ਙ"], ["ਾ", "ਿ", "ੀ", "ੁ", "ੂ", "ੇ", "ੈ", "ੋ", "ੌ", "ਂ"], ["SPACE", "⌫"]]
  },
  {
    code: "ne", name: "Nepali", native: "नेपाली", flag: "🇮🇳",
    ui: { tagline: "कानूनी बुद्धि खोज", placeholder: "जुनसुकै भाषामा कानूनी प्रश्न सोध्नुहोस्…", analyze: "मुद्दा विश्लेषण", clear: "सफा", recent: "हालको", histTitle: "खोज इतिहास", emptyMsg: "अहिलेसम्म कुनै खोज छैन।", clearHist: "इतिहास सफा गर्नुहोस्", loader: "कानूनी कर्पस विश्लेषण…", kbdLabel: "नेपाली किबोर्ड" },
    keys: [["अ", "आ", "इ", "ई", "उ", "ऊ", "ए", "ऐ", "ओ", "औ"], ["क", "ख", "ग", "घ", "च", "छ", "ज", "झ", "ट", "ठ"], ["ड", "ढ", "त", "थ", "द", "ध", "न", "प", "फ", "ब"], ["भ", "म", "य", "र", "ल", "व", "श", "ष", "स", "ह"], ["ा", "ि", "ी", "ु", "ू", "े", "ै", "ो", "ौ", "ं"], ["SPACE", "⌫"]]
  },
  {
    code: "sa", name: "Sanskrit", native: "संस्कृतम्", flag: "🇮🇳",
    ui: { tagline: "विधिज्ञान अन्वेषण", placeholder: "कस्यामपि भाषायां विधिप्रश्नं पृच्छतु…", analyze: "प्रकरण विश्लेषणम्", clear: "शुद्धम्", recent: "अधुनातन", histTitle: "अन्वेषण इतिहासः", emptyMsg: "एतावत् कोऽपि अन्वेषणं नास्ति।", clearHist: "इतिहासं शुद्धयतु", loader: "विधिकोश विश्लेषणम्…", kbdLabel: "संस्कृत कीबोर्ड" },
    keys: [["अ", "आ", "इ", "ई", "उ", "ऊ", "ए", "ऐ", "ओ", "औ"], ["क", "ख", "ग", "घ", "च", "छ", "ज", "झ", "ट", "ठ"], ["ड", "ढ", "त", "थ", "द", "ध", "न", "प", "फ", "ब"], ["भ", "म", "य", "र", "ल", "व", "श", "ष", "स", "ह"], ["ा", "ि", "ी", "ु", "ू", "े", "ै", "ो", "ौ", "ं"], ["SPACE", "⌫"]]
  },
  {
    code: "kok", name: "Konkani", native: "कोंकणी", flag: "🇮🇳",
    ui: { tagline: "कायदेशीर बुद्धिमत्ता सोद", placeholder: "कसल्याय भाशेंत कायदेशीर प्रस्न विचारा…", analyze: "खटलो विश्लेषण", clear: "साफ", recent: "अलीकडच", histTitle: "सोद इतिहास", emptyMsg: "अजून कसलोच सोद ना.", clearHist: "इतिहास साफ करा", loader: "कायदेशीर कोर्पस विश्लेषण…", kbdLabel: "कोंकणी कीबोर्ड" },
    keys: [["अ", "आ", "इ", "ई", "उ", "ऊ", "ए", "ऐ", "ओ", "औ"], ["क", "ख", "ग", "घ", "च", "छ", "ज", "झ", "ट", "ठ"], ["ड", "ढ", "त", "थ", "द", "ध", "न", "प", "फ", "ब"], ["भ", "म", "य", "र", "ल", "व", "श", "ष", "स", "ह"], ["ा", "ि", "ी", "ु", "ू", "े", "ै", "ो", "ौ", "ं"], ["SPACE", "⌫"]]
  },
  {
    code: "mai", name: "Maithili", native: "मैथिली", flag: "🇮🇳",
    ui: { tagline: "कानूनी बुद्धि खोज", placeholder: "कोनो भाषामे कानूनी प्रश्न पुछू…", analyze: "मोकदमा विश्लेषण", clear: "साफ", recent: "हालक", histTitle: "खोज इतिहास", emptyMsg: "अहाँक अखन धरि कोनो खोज नहि।", clearHist: "इतिहास साफ करू", loader: "कानूनी कोष विश्लेषण…", kbdLabel: "मैथिली कीबोर्ड" },
    keys: [["अ", "आ", "इ", "ई", "उ", "ऊ", "ए", "ऐ", "ओ", "औ"], ["क", "ख", "ग", "घ", "च", "छ", "ज", "झ", "ट", "ठ"], ["ड", "ढ", "त", "थ", "द", "ध", "न", "प", "फ", "ब"], ["भ", "म", "य", "र", "ल", "व", "श", "ष", "स", "ह"], ["ा", "ि", "ी", "ु", "ू", "े", "ै", "ो", "ौ", "ं"], ["SPACE", "⌫"]]
  },
  {
    code: "doi", name: "Dogri", native: "डोगरी", flag: "🇮🇳",
    ui: { tagline: "कानूनी बुद्धि खोज", placeholder: "किसे भी जबान च कानूनी सवाल पुच्छो…", analyze: "मामला विश्लेषण", clear: "साफ", recent: "हालिया", histTitle: "खोज इतिहास", emptyMsg: "हून तकर कोई खोज नहीं।", clearHist: "इतिहास साफ करो", loader: "कानूनी कोर्पस विश्लेषण…", kbdLabel: "डोगरी कीबोर्ड" },
    keys: [["अ", "आ", "इ", "ई", "उ", "ऊ", "ए", "ऐ", "ओ", "औ"], ["क", "ख", "ग", "घ", "च", "छ", "ज", "झ", "ट", "ठ"], ["ड", "ढ", "त", "थ", "द", "ध", "न", "प", "फ", "ब"], ["भ", "म", "य", "र", "ल", "व", "श", "ष", "स", "ह"], ["ा", "ि", "ी", "ु", "ू", "े", "ै", "ो", "ौ", "ं"], ["SPACE", "⌫"]]
  },
  {
    code: "ks", name: "Kashmiri", native: "کٲشُر", flag: "🇮🇳",
    ui: { tagline: "قانونی ذہانت تلاش", placeholder: "کسی بھی زبان میں قانونی سوال پوچھیں…", analyze: "مقدمہ تجزیہ", clear: "صاف", recent: "حالیہ", histTitle: "تلاش تاریخ", emptyMsg: "ابھی تک کوئی تلاش نہیں۔", clearHist: "تاریخ صاف کریں", loader: "قانونی کور پس تجزیہ…", kbdLabel: "کشمیری کیبورڈ" },
    keys: [["ا", "ب", "پ", "ت", "ٹ", "ث", "ج", "چ", "ح", "خ"], ["د", "ڈ", "ذ", "ر", "ڑ", "ز", "ژ", "س", "ش", "ص"], ["ض", "ط", "ظ", "ع", "غ", "ف", "ق", "ک", "گ", "ل"], ["م", "ن", "ں", "و", "ہ", "ھ", "ء", "ی", "ے", "ۓ"], ["SPACE", "⌫"]]
  },
  {
    code: "sd", name: "Sindhi", native: "سنڌي", flag: "🇮🇳",
    ui: { tagline: "قانوني ذهانت ڳولا", placeholder: "ڪنهن به ٻولي ۾ قانوني سوال پڇو…", analyze: "ڪيس تجزيو", clear: "صاف", recent: "تازو", histTitle: "ڳولا تاريخ", emptyMsg: "اڃا تائين ڪا ڳولا ناهي۔", clearHist: "تاريخ صاف ڪريو", loader: "قانوني ڪارپس تجزيو…", kbdLabel: "سنڌي ڪيبورڊ" },
    keys: [["ا", "ب", "ٻ", "پ", "ت", "ٿ", "ج", "ڄ", "چ", "ڇ"], ["د", "ڌ", "ڊ", "ڏ", "ر", "ڙ", "ز", "س", "ش", "ص"], ["ط", "ع", "غ", "ف", "ق", "ڪ", "ک", "گ", "ڳ", "ل"], ["م", "ن", "ڻ", "و", "ه", "ھ", "ء", "ي", "ے", "ڻ"], ["SPACE", "⌫"]]
  },
  {
    code: "mni", name: "Manipuri", native: "মেইতেই", flag: "🇮🇳",
    ui: { tagline: "আইনী পাওথোক থাজবা", placeholder: "অমত্তা লোনদা আইনী চাওখিবা লাক্লু…", analyze: "খুদম ফজনা চাওখিবা", clear: "হাল্লক্কপা", recent: "মথৌ", histTitle: "থাজবা হিস্ট্রি", emptyMsg: "মথৌ চাওখিবা অমদা নাইবা।", clearHist: "হিস্ট্রি হাল্লক্কপা", loader: "আইনী কর্পাস চাওখিবা…", kbdLabel: "মেইতেই কিবোর্ড" },
    keys: [["অ", "আ", "ই", "ঈ", "উ", "ঊ", "এ", "ঐ", "ও", "ঔ"], ["ক", "খ", "গ", "ঘ", "চ", "ছ", "জ", "ঝ", "ট", "ঠ"], ["ড", "ঢ", "ত", "থ", "দ", "ধ", "ন", "প", "ফ", "ব"], ["ভ", "ম", "য", "র", "ল", "ব", "শ", "স", "হ", "ং"], ["া", "ি", "ী", "ু", "ূ", "ে", "ৈ", "ো", "ৌ", "ঃ"], ["SPACE", "⌫"]]
  },
  {
    code: "sat", name: "Santali", native: "ᱥᱟᱱᱛᱟᱲᱤ", flag: "🇮🇳",
    ui: { tagline: "ᱟᱭᱤᱱ ᱵᱩᱫᱷᱤ ᱦᱩᱰᱤᱧ", placeholder: "ᱵᱟᱦᱨᱮ ᱟᱭᱤᱱ ᱵᱮᱱᱟᱣ ᱩᱭ…", analyze: "ᱢᱚᱠᱫᱚᱢᱟ ᱵᱤᱥᱞᱮᱥᱚᱱ", clear: "ᱥᱟᱯ", recent: "ᱦᱟᱞᱚᱠ", histTitle: "ᱦᱩᱰᱤᱧ ᱥᱟᱠᱟᱢ", emptyMsg: "ᱦᱟᱹᱴᱤᱧ ᱦᱩᱰᱤᱧ ᱵᱟᱝ ᱠᱟᱱᱟ।", clearHist: "ᱥᱟᱠᱟᱢ ᱥᱟᱯ", loader: "ᱟᱭᱤᱱ ᱠᱚᱨᱯᱟᱥ ᱵᱤᱥᱞᱮᱥᱚᱱ…", kbdLabel: "ᱥᱟᱱᱛᱟᱲᱤ ᱠᱤᱵᱚᱨᱰ" },
    keys: [["ᱚ", "ᱛ", "ᱜ", "ᱝ", "ᱞ", "ᱟ", "ᱠ", "ᱡ", "ᱢ", "ᱣ"], ["ᱤ", "ᱥ", "ᱦ", "ᱧ", "ᱨ", "ᱩ", "ᱪ", "ᱫ", "ᱬ", "ᱭ"], ["ᱮ", "ᱯ", "ᱰ", "ᱱ", "ᱲ", "ᱳ", "ᱴ", "ᱵ", "ᱶ", "ᱷ"], ["SPACE", "⌫"]]
  },
  {
    code: "bo", name: "Bodo", native: "बड़ो", flag: "🇮🇳",
    ui: { tagline: "आइन बुद्धि थांखि", placeholder: "जेबो भाषायाव आइन सुबुं थांखिनो…", analyze: "मोकदमा बिश्लेषण", clear: "साफ", recent: "अरायगोनो", histTitle: "थांखि इतिहास", emptyMsg: "बांसिन आयसे थांखि नङा।", clearHist: "इतिहास साफ करो", loader: "आइन कोर्पस बिश्लेषण…", kbdLabel: "बड़ो कीबोर्ड" },
    keys: [["अ", "आ", "इ", "ई", "उ", "ऊ", "ए", "ऐ", "ओ", "औ"], ["क", "ख", "ग", "घ", "च", "छ", "ज", "झ", "ट", "ठ"], ["ड", "ढ", "त", "थ", "द", "ध", "न", "प", "फ", "ब"], ["भ", "म", "य", "र", "ल", "व", "श", "ष", "स", "ह"], ["ा", "ि", "ी", "ु", "ू", "े", "ै", "ो", "ौ", "ं"], ["SPACE", "⌫"]]
  },
];

const RTL_LANGS = ["ur", "sd", "ks"];
const SUGGEST_CARDS = [
  { title: "IPC Section 302", sub: "Punishment for murder under Indian Penal Code" },
  { title: "Bail in NDPS cases", sub: "Conditions and precedents for bail under NDPS Act" },
  { title: "Dowry Prohibition", sub: "Case laws under Section 498A IPC" },
  { title: "Cybercrime defense", sub: "IT Act 2000 — relevant sections & judgments" },
];

// ── Helper ─────────────────────────────────────────────────────────────────
function fmtTime(iso) {
  const d = new Date(iso), diff = Date.now() - d;
  if (diff < 60000) return "Just now";
  if (diff < 3600000) return Math.floor(diff / 60000) + "m ago";
  if (diff < 86400000) return Math.floor(diff / 3600000) + "h ago";
  if (diff < 604800000) return Math.floor(diff / 86400000) + "d ago";
  return d.toLocaleDateString("en-IN", { day: "2-digit", month: "short" });
}

function groupByDate(items) {
  const g = {}, now = new Date(), y = new Date();
  y.setDate(now.getDate() - 1);
  items.forEach(item => {
    const d = new Date(item.ts);
    const lbl =
      d.toDateString() === now.toDateString() ? "Today" :
        d.toDateString() === y.toDateString() ? "Yesterday" :
          d.toLocaleDateString("en-IN", { weekday: "long", day: "2-digit", month: "short" });
    if (!g[lbl]) g[lbl] = [];
    g[lbl].push(item);
  });
  return g;
}

// ── Global styles injected once ────────────────────────────────────────────
const STYLE = `
@import url('https://fonts.googleapis.com/css2?family=Playfair+Display:wght@400;600&family=DM+Sans:wght@300;400;500&family=DM+Mono:wght@400;500&family=Noto+Sans+Devanagari:wght@400;500&family=Noto+Sans+Bengali:wght@400;500&family=Noto+Sans+Tamil:wght@400;500&display=swap');

:root{--bg:#0d1b2a;--surface:#162030;--surface2:#1a2e45;--surface3:#243b55;--border:rgba(201,168,76,0.18);--text:#e8edf2;--muted:#7a90a8;--gold:#c9a84c;--gold-light:#e0c06b;--accent:#1a2e45;--btn-bg:#1f3a55;--btn-text:#e8edf2;--result-border:rgba(201,168,76,0.18);--shadow:rgba(0,0,0,0.5);--kbd-key:#243b55;--kbd-key-border:rgba(255,255,255,0.07)}
[data-theme="light"]{--bg:#eae8e0;--surface:#f0ede4;--surface2:#e2ddd3;--surface3:#d8d2c6;--border:rgba(160,130,80,0.25);--text:#1c1a16;--muted:#8a7e6a;--gold:#a07840;--gold-light:#b89050;--accent:#1c1a16;--btn-bg:#1c1a16;--btn-text:#eae8e0;--result-border:rgba(160,130,80,0.2);--shadow:rgba(0,0,0,0.12);--kbd-key:#e2ddd3;--kbd-key-border:rgba(0,0,0,0.08)}
*,*::before,*::after{box-sizing:border-box;margin:0;padding:0}
html,body,#root{height:100%;font-family:'DM Sans',sans-serif;background:var(--bg);color:var(--text);overflow-x:hidden;transition:background .35s,color .35s}
.lex-topbar{position:fixed;top:0;left:0;right:0;z-index:200;display:flex;align-items:center;justify-content:space-between;padding:13px 24px;pointer-events:none;background:var(--bg);backdrop-filter:blur(4px)}
.lex-topbar>*{pointer-events:all}
.topbar-right{display:flex;align-items:center;gap:8px;pointer-events:all}
/* ── Unified icon-button token ── */
.icon-btn{width:38px;height:38px;border-radius:50%;border:1px solid var(--border);background:var(--surface);cursor:pointer;display:flex;align-items:center;justify-content:center;transition:all .2s;user-select:none;flex-shrink:0;position:relative}
.icon-btn:hover{border-color:var(--gold);background:var(--surface2)}
.icon-btn.active{border-color:var(--gold);background:var(--gold)}
/* ── Timeline trigger ── */
.timeline-trigger{composes:icon-btn;width:38px;height:38px;border-radius:50%;border:1px solid var(--border);background:var(--surface);cursor:pointer;display:flex;align-items:center;justify-content:center;transition:all .2s;user-select:none;flex-shrink:0;position:relative}
.timeline-trigger:hover{border-color:var(--gold);background:var(--surface2)}
.timeline-trigger svg{width:16px;height:16px;color:var(--gold)}
.tl-label{display:none}
.tl-badge{position:absolute;top:-4px;right:-4px;background:var(--gold);color:var(--bg);font-size:.52rem;font-weight:700;border-radius:10px;padding:1px 5px;min-width:16px;text-align:center;font-family:'DM Mono',monospace;line-height:1.4}
/* ── Theme toggle ── */
.theme-toggle{width:38px;height:38px;border-radius:50%;border:1px solid var(--border);background:var(--surface);cursor:pointer;display:flex;align-items:center;justify-content:center;transition:all .2s;user-select:none;flex-shrink:0}
.theme-toggle:hover{border-color:var(--gold);background:var(--surface2)}
.tt-label{display:none}
/* ── Language ── */
.lang-switcher{position:relative}
.lang-btn{width:38px;height:38px;border-radius:50%;border:1px solid var(--border);background:var(--surface);cursor:pointer;display:flex;align-items:center;justify-content:center;transition:all .2s;user-select:none;flex-shrink:0}
.lang-btn:hover{border-color:var(--gold);background:var(--surface2)}
.lang-flag{font-size:1.1rem}
.lang-name{display:none}
.lang-native{display:none}
.lang-chevron{display:none}
.lang-chevron.open{transform:rotate(180deg)}
.lang-dropdown{position:absolute;top:calc(100% + 8px);right:0;background:var(--surface);border:1px solid var(--border);border-radius:14px;width:256px;box-shadow:0 20px 50px var(--shadow);z-index:500;overflow:hidden;animation:dropIn .18s ease}
@keyframes dropIn{from{opacity:0;transform:translateY(-8px) scale(.97)}to{opacity:1;transform:none}}
.lang-dropdown-header{padding:10px 14px 6px;font-size:.62rem;letter-spacing:2px;text-transform:uppercase;color:var(--gold);border-bottom:1px solid var(--border);font-family:'DM Mono',monospace}
.lang-list{max-height:310px;overflow-y:auto}
.lang-list::-webkit-scrollbar{width:3px}
.lang-list::-webkit-scrollbar-thumb{background:var(--border);border-radius:2px}
.lang-option{display:flex;align-items:center;gap:10px;padding:8px 14px;cursor:pointer;transition:background .15s;border-bottom:1px solid rgba(128,128,128,.06)}
.lang-option:hover,.lang-option.active{background:var(--surface2)}
.lang-option-flag{font-size:1rem;width:22px;text-align:center}
.lang-option-text{flex:1;display:flex;flex-direction:column}
.lang-option-english{font-size:.8rem;color:var(--text);font-weight:500}
.lang-option-native{font-size:.72rem;color:var(--gold);margin-top:1px}
.lang-check{width:13px;height:13px;color:var(--gold);flex-shrink:0}
.overlay{position:fixed;inset:0;background:rgba(0,0,0,.35);z-index:250;transition:opacity .3s}
.timeline-panel{position:fixed;top:0;left:0;height:100vh;width:300px;background:var(--surface);border-right:1px solid var(--border);z-index:300;display:flex;flex-direction:column;transition:transform .3s cubic-bezier(.4,0,.2,1);box-shadow:8px 0 40px var(--shadow)}
.tl-panel-header{display:flex;align-items:center;justify-content:space-between;padding:20px 18px 14px;border-bottom:1px solid var(--border);flex-shrink:0}
.tl-panel-title{display:flex;align-items:center;gap:8px;font-size:.68rem;font-weight:500;letter-spacing:2px;text-transform:uppercase;color:var(--gold);font-family:'DM Mono',monospace}
.tl-panel-title svg{width:14px;height:14px}
.tl-close{width:27px;height:27px;border-radius:50%;border:1px solid var(--border);background:transparent;cursor:pointer;color:var(--muted);display:flex;align-items:center;justify-content:center;font-size:.9rem;transition:all .2s}
.tl-close:hover{border-color:var(--gold);color:var(--gold);background:var(--surface2)}
.tl-scroll{flex:1;overflow-y:auto;padding:8px 0 20px}
.tl-scroll::-webkit-scrollbar{width:3px}
.tl-scroll::-webkit-scrollbar-thumb{background:var(--border);border-radius:2px}
.tl-empty{padding:40px 20px;text-align:center;color:var(--muted);font-size:.8rem;line-height:1.7;font-family:'DM Mono',monospace}
.tl-empty svg{width:32px;height:32px;margin:0 auto 12px;opacity:.3;display:block}
.tl-group-label{padding:10px 18px 4px;font-size:.6rem;letter-spacing:2px;text-transform:uppercase;color:var(--gold);opacity:.65;font-family:'DM Mono',monospace}
.tl-item{position:relative;padding:10px 18px 10px 42px;cursor:pointer;transition:background .15s;border-left:2px solid transparent}
.tl-item:hover{background:var(--surface2);border-left-color:var(--gold)}
.tl-dot{position:absolute;left:18px;top:50%;transform:translateY(-50%);width:7px;height:7px;border-radius:50%;background:var(--muted);border:1.5px solid var(--surface);z-index:1}
.tl-item:first-child .tl-dot{background:var(--gold)}
.tl-query{font-size:.82rem;color:var(--text);line-height:1.4;margin-bottom:3px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:218px}
.tl-meta{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.tl-time{font-size:.65rem;color:var(--muted);font-family:'DM Mono',monospace}
.tl-tag{font-size:.6rem;color:var(--gold-light);background:rgba(160,130,80,.1);border:1px solid var(--border);border-radius:10px;padding:0 6px;font-family:'DM Mono',monospace}
.tl-footer{padding:12px 18px;border-top:1px solid var(--border);flex-shrink:0}
.tl-clear-btn{width:100%;background:transparent;border:1px solid var(--border);color:var(--muted);border-radius:8px;padding:8px;font-size:.74rem;cursor:pointer;font-family:'DM Mono',monospace;letter-spacing:.5px;transition:all .2s}
.tl-clear-btn:hover{border-color:rgba(200,80,80,.4);color:#e05555}
.page{width:100%;min-height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:80px 20px 60px;transition:justify-content .4s}
.page.results-mode{justify-content:flex-start;padding-top:90px;padding-bottom:80px}
.logo{display:flex;align-items:center;justify-content:center;margin-bottom:8px;transition:all .4s}
.logo h1{font-size:clamp(2.5rem,7vw,4.5rem);font-weight:700;margin:0;background:linear-gradient(135deg,var(--gold),var(--text));-webkit-background-clip:text;-webkit-text-fill-color:transparent;letter-spacing:-1px;transition:font-size .4s;filter:drop-shadow(0 2px 8px rgba(0,0,0,.18))}
.results-mode .logo h1{font-size:2rem}
.tagline{font-size:.76rem;color:var(--muted);letter-spacing:2.5px;text-transform:uppercase;margin-bottom:38px;font-family:'DM Mono',monospace;transition:all .4s}
.results-mode .tagline{font-size:.65rem;margin-bottom:14px}
.search-wrap{width:100%;max-width:720px;position:relative}
.search-box{display:flex;align-items:flex-end;background:var(--surface);border:1.5px solid var(--border);border-radius:20px;padding:10px 14px 10px 24px;min-height:62px;transition:border-color .25s,box-shadow .25s,background .35s;gap:8px}
.search-box:focus-within{border-color:var(--gold);box-shadow:0 0 0 4px rgba(160,130,80,.1)}
[data-theme="light"] .search-box{border-color:rgba(160,130,80,.4)}
.search-input{flex:1;background:transparent;border:none;outline:none;font-family:'DM Sans',sans-serif;font-size:1rem;color:var(--text);caret-color:var(--gold);min-width:0;transition:color .35s;resize:none;overflow:hidden;line-height:1.5;padding:0;min-height:24px;max-height:200px}
.search-input::placeholder{color:var(--muted);font-size:.92rem}
.search-icons{display:flex;align-items:center;gap:8px;flex-shrink:0}
.upload-btn{width:34px;height:34px;border-radius:50%;border:1px solid var(--border);background:var(--surface);cursor:pointer;color:var(--gold);display:flex;align-items:center;justify-content:center;transition:all .2s;flex-shrink:0;font-size:1.1rem;font-weight:600;line-height:1}
.upload-btn:hover{background:var(--gold);color:var(--bg);border-color:var(--gold)}
.kbd-btn{width:34px;height:34px;border-radius:50%;border:1px solid var(--border);background:var(--surface);cursor:pointer;color:var(--gold);display:flex;align-items:center;justify-content:center;transition:all .2s;flex-shrink:0;font-size:1rem}
.kbd-btn:hover,.kbd-btn.active{background:var(--gold);color:var(--bg);border-color:var(--gold)}
.kbd-btn svg{width:17px;height:17px}
.plus-btn{width:34px;height:34px;border-radius:50%;border:1px solid var(--border);background:var(--surface);cursor:pointer;color:var(--gold);display:flex;align-items:center;justify-content:center;transition:all .2s;flex-shrink:0;font-size:1.2rem;font-weight:300;line-height:1}
.plus-btn:hover{background:var(--gold);color:var(--bg);border-color:var(--gold)}
[data-theme="light"] .plus-btn{border-color:var(--border)}
[data-theme="light"] .plus-btn:hover{background:var(--gold);border-color:var(--gold);color:var(--bg)}
.plus-btn svg{width:17px;height:17px}
.vkb-panel{position:absolute;top:calc(100% + 12px);left:0;right:0;background:var(--surface);border:1px solid var(--border);border-radius:14px;padding:14px 14px 10px;box-shadow:0 20px 50px var(--shadow);z-index:150;animation:dropIn .22s ease}
.vkb-header{display:flex;align-items:center;justify-content:space-between;margin-bottom:10px}
.vkb-lang-label{font-size:.62rem;letter-spacing:2px;text-transform:uppercase;color:var(--gold);font-family:'DM Mono',monospace}
.vkb-close{background:none;border:none;color:var(--muted);cursor:pointer;font-size:.95rem;padding:2px 6px;transition:color .2s}
.vkb-close:hover{color:var(--text)}
.vkb-rows{display:flex;flex-direction:column;gap:5px}
.vkb-row{display:flex;flex-wrap:wrap;gap:4px;justify-content:center}
.vkb-key{background:var(--kbd-key);border:1px solid var(--kbd-key-border);border-radius:6px;color:var(--text);cursor:pointer;font-size:.9rem;line-height:1;padding:7px 10px;min-width:33px;text-align:center;transition:all .15s;font-family:inherit;user-select:none}
.vkb-key:hover{background:var(--gold);color:var(--bg);border-color:var(--gold)}
.vkb-key:active{transform:scale(.92)}
.vkb-key.wide{padding:7px 18px;font-size:.68rem;color:var(--muted);font-family:'DM Mono',monospace;letter-spacing:.5px}
.vkb-key.space-key{flex:1;max-width:200px;font-size:.68rem;color:var(--muted);font-family:'DM Mono',monospace}
.attach-dropdown{position:absolute;top:calc(100% + 10px);right:0;background:var(--surface);border:1px solid var(--border);border-radius:14px;width:240px;overflow:hidden;box-shadow:0 20px 50px var(--shadow);z-index:100;animation:dropIn .2s ease}
.attach-dropdown-header{padding:10px 15px 6px;font-size:.6rem;letter-spacing:2px;text-transform:uppercase;color:var(--gold);font-family:'DM Mono',monospace;border-bottom:1px solid var(--border)}
.attach-item{display:flex;align-items:center;gap:11px;padding:11px 15px;cursor:pointer;transition:background .15s;border-top:1px solid var(--border)}
.attach-item:first-of-type{border-top:none}
.attach-item:hover{background:var(--surface2)}
.attach-item svg{width:16px;height:16px;color:var(--gold);flex-shrink:0}
.attach-item-label{font-size:.84rem;font-weight:500;color:var(--text)}
.attach-item-sub{font-size:.68rem;color:var(--muted);margin-top:1px;font-family:'DM Mono',monospace}
.sub-popup{position:absolute;top:calc(100% + 10px);left:0;right:0;background:var(--surface);border:1px solid var(--border);border-radius:14px;padding:12px;box-shadow:0 20px 50px var(--shadow);z-index:99;display:flex;gap:8px;animation:dropIn .2s ease}
.sub-popup input{flex:1;background:var(--surface2);border:1px solid var(--border);border-radius:8px;padding:8px 12px;color:var(--text);font-family:inherit;font-size:.83rem;outline:none;transition:border-color .2s}
.sub-popup input:focus{border-color:var(--gold)}
.sub-popup button{background:var(--accent);color:var(--btn-text);border:none;border-radius:8px;padding:8px 14px;font-weight:600;font-size:.8rem;cursor:pointer;white-space:nowrap;font-family:'DM Mono',monospace;letter-spacing:.5px;transition:opacity .2s}
.sub-popup button:hover{opacity:.85}
.attachments{margin-top:12px;display:flex;flex-wrap:wrap;gap:8px;justify-content:center}
.badge{display:flex;align-items:center;gap:6px;background:rgba(160,130,80,.08);border:1px solid var(--border);border-radius:22px;padding:5px 12px 5px 10px;font-size:.74rem;color:var(--gold-light);max-width:240px}
.badge-name{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.badge-remove{cursor:pointer;opacity:.55;font-size:.95rem;line-height:1;flex-shrink:0}
.badge-remove:hover{opacity:1}
.search-actions{margin-top:20px;display:flex;gap:12px;justify-content:center;align-items:center;flex-wrap:wrap}
.btn-primary{background:var(--gold);color:var(--bg);border:1.5px solid var(--gold);border-radius:50px;padding:13px 36px;font-size:.88rem;font-weight:600;cursor:pointer;font-family:'DM Mono',monospace;letter-spacing:.5px;transition:all .2s;white-space:nowrap}
.btn-primary:hover{background:var(--gold-light);border-color:var(--gold-light);box-shadow:0 8px 24px rgba(160,130,80,.25)}
[data-theme="light"] .btn-primary{background:var(--accent);color:#fff;border-color:var(--accent)}
[data-theme="light"] .btn-primary:hover{background:#3a3630;border-color:#3a3630}
.btn-ghost{background:transparent;color:var(--text);border:1.5px solid var(--border);border-radius:50px;padding:13px 30px;font-size:.88rem;font-weight:500;cursor:pointer;font-family:'DM Mono',monospace;letter-spacing:.5px;transition:all .2s}
.btn-ghost:hover{border-color:var(--gold);color:var(--gold);background:var(--surface2)}
.search-hint{margin-top:16px;font-size:.75rem;color:var(--muted);font-family:'DM Mono',monospace;letter-spacing:.5px;text-align:center;line-height:1.6}
.search-hint span{display:inline-flex;align-items:center;justify-content:center;background:var(--surface2);border:1px solid var(--border);border-radius:5px;padding:3px 7px;font-size:.75rem;color:var(--gold);margin:0 3px;font-weight:500}
.loader{margin-top:30px;display:flex;align-items:center;gap:12px;color:var(--muted);font-size:.8rem;font-family:'DM Mono',monospace;letter-spacing:.5px}
.spinner{width:18px;height:18px;border:2px solid var(--border);border-top-color:var(--gold);border-radius:50%;animation:spin .7s linear infinite;flex-shrink:0}
@keyframes spin{to{transform:rotate(360deg)}}
.suggestions{display:flex;flex-wrap:wrap;gap:12px;justify-content:center;margin-top:32px;max-width:720px}
.suggest-card{flex:1 1 calc(50% - 12px);min-width:280px;max-width:360px;background:var(--surface);border:1.2px solid var(--border);border-radius:14px;padding:14px 18px;cursor:pointer;transition:all .2s;font-size:.8rem;color:var(--muted);line-height:1.6}
.suggest-card:hover{border-color:var(--gold);background:var(--surface2);color:var(--text);box-shadow:0 8px 20px rgba(160,130,80,.15)}
.suggest-card strong{display:block;font-size:.88rem;color:var(--text);font-weight:600;margin-bottom:4px}
.results-area{width:100%;max-width:720px;margin-top:20px}
.result-card{background:var(--surface);border:1px solid var(--result-border);border-radius:14px;padding:20px 22px;margin-bottom:12px;animation:fadeUp .3s ease both;transition:background .35s,border-color .35s,box-shadow .35s}
.result-card:hover{border-color:var(--gold);box-shadow:0 8px 24px rgba(160,130,80,.12)}
.result-card:nth-child(2){animation-delay:.06s}
.result-card:nth-child(3){animation-delay:.12s}
@keyframes fadeUp{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:none}}
.result-source{font-size:.65rem;color:var(--gold);text-transform:uppercase;letter-spacing:1.5px;margin-bottom:5px;font-family:'DM Mono',monospace;font-weight:500}
.result-title{font-family:'Playfair Display',serif;font-size:1.05rem;color:var(--text);margin-bottom:7px;font-weight:600}
.result-snippet{font-size:.84rem;color:var(--muted);line-height:1.8;white-space:pre-wrap;word-break:break-word}
.result-snippet strong{color:var(--text);font-weight:600}
.result-snippet .snippet-toggle{display:inline-block;margin-top:8px;font-size:.7rem;color:var(--gold);cursor:pointer;font-family:'DM Mono',monospace;letter-spacing:.5px;border-bottom:1px dashed var(--gold)}
.result-meta{display:flex;gap:8px;margin-top:10px;flex-wrap:wrap;align-items:center}
.tag{font-size:.64rem;padding:2px 8px;border-radius:20px;background:rgba(160,130,80,.1);color:var(--gold-light);border:1px solid var(--border);font-family:'DM Mono',monospace}
.error-card{background:rgba(200,80,80,.08);border:1px solid rgba(200,80,80,.3);border-radius:14px;padding:18px 20px;color:#e05555;font-size:.85rem;font-family:'DM Mono',monospace}
footer{position:fixed;bottom:0;left:0;right:0;text-align:right;padding:10px 20px;font-size:.64rem;color:var(--muted);background:var(--bg);border-top:1px solid var(--border);font-family:'DM Mono',monospace;letter-spacing:.8px;transition:background .35s,color .35s}
.chat-mode-footer{display:none}
.mobile-section-title{display:none}
/* ── Result card action buttons ── */
.result-actions{display:flex;gap:6px;margin-top:12px;flex-wrap:wrap}
.action-btn{display:inline-flex;align-items:center;gap:5px;padding:5px 12px;border-radius:20px;border:1px solid var(--border);background:transparent;color:var(--muted);font-size:.68rem;font-family:'DM Mono',monospace;cursor:pointer;transition:all .2s;letter-spacing:.4px}
.action-btn:hover{border-color:var(--gold);color:var(--gold);background:rgba(160,130,80,.08)}
.action-btn.copied{border-color:#4caf50;color:#4caf50;background:rgba(76,175,80,.08)}
.action-btn svg{width:12px;height:12px;flex-shrink:0}
/* ── Chat conversation area ── */
.chat-area{width:100%;max-width:720px;display:flex;flex-direction:column;gap:28px;padding-bottom:160px}
.chat-turn{display:flex;flex-direction:column;gap:12px}
.chat-query-bubble{align-self:flex-end;max-width:80%;background:var(--surface2);border:1px solid var(--border);border-radius:18px 18px 4px 18px;padding:10px 16px;font-size:.88rem;color:var(--text);line-height:1.5;word-break:break-word}
.chat-turn-loader{display:flex;align-items:center;gap:10px;color:var(--muted);font-size:.78rem;font-family:'DM Mono',monospace;padding:4px 0}
/* ── Sticky bottom search bar in chat mode ── */
.chat-input-bar{position:fixed;bottom:0;left:0;right:0;z-index:180;background:var(--bg);border-top:1px solid var(--border);padding:14px 20px 18px;backdrop-filter:blur(8px)}
.chat-input-inner{max-width:720px;margin:0 auto;display:flex;flex-direction:column;gap:10px}
.chat-input-new-btn{align-self:flex-end;display:inline-flex;align-items:center;gap:6px;padding:5px 14px;border-radius:20px;border:1px solid var(--border);background:transparent;color:var(--muted);font-size:.7rem;font-family:'DM Mono',monospace;cursor:pointer;transition:all .2s;letter-spacing:.5px}
.chat-input-new-btn:hover{border-color:var(--gold);color:var(--gold)}
.chat-input-new-btn svg{width:11px;height:11px}

/* ═══════════════════════════════════════════════
   TABLET  (481px – 768px)
   ─────────────────────────────────────────────── */
@media (max-width: 768px) and (min-width: 481px) {
  .lex-topbar {
    padding: 12px 16px;
  }
  .lang-name { max-width: 60px; }
  .page {
    padding: 76px 16px 56px;
  }
  .logo {
    font-size: 2.4rem;
  }
  .search-wrap {
    max-width: 100%;
  }
  .search-box {
    height: 52px;
    border-radius: 14px;
    padding: 0 12px 0 18px;
  }
  .search-actions {
    margin-top: 14px;
    gap: 10px;
  }
  .btn-primary {
    padding: 11px 28px;
    font-size: .84rem;
  }
  .btn-ghost {
    padding: 11px 22px;
    font-size: .84rem;
  }
  .suggest-card {
    flex: 1 1 calc(50% - 12px);
    min-width: 200px;
    padding: 12px 14px;
  }
  .timeline-panel { width: 270px; }
}

/* ════════════════════════════════════════════════
   MOBILE  (≤ 480px — iPhone 14 and similar)
   ─────────────────────────────────────────────── */
@media (max-width: 480px) {
  /* ── Top bar: compact padding ── */
  .lex-topbar {
    padding: 8px 14px;
  }
  .timeline-trigger,
  .theme-toggle,
  .lang-btn {
    width: 34px;
    height: 34px;
  }
  .tl-badge {
    font-size: .5rem;
    padding: 1px 4px;
    min-width: 14px;
    top: -3px;
    right: -3px;
  }

  /* ── Logo: centered, smaller ── */
  .page {
    padding: 62px 16px 60px;
    align-items: center;
  }
  .logo {
    font-size: 1.9rem;
    margin-bottom: 4px;
    text-align: center;
  }
  .results-mode .logo {
    font-size: 1.3rem;
  }
  .tagline {
    font-size: .68rem;
    letter-spacing: 2px;
    margin-bottom: 22px;
    text-align: center;
  }
  .results-mode .tagline {
    margin-bottom: 10px;
  }

  /* ── Search bar: full width, min 48px, rounded 12px, grows with content ── */
  .search-wrap {
    max-width: 100%;
    width: 100%;
  }
  .search-box {
    min-height: 48px;
    height: auto;
    border-radius: 12px;
    padding: 8px 10px 8px 16px;
    border-width: 1px;
    box-shadow: none;
    gap: 6px;
    align-items: flex-end;
  }
  .search-box:focus-within {
    box-shadow: 0 0 0 2px rgba(160,130,80,.12);
  }
  .search-input {
    font-size: .9rem;
    min-height: 28px;
  }
  .search-input::placeholder {
    font-size: .82rem;
  }

  /* virtual-keyboard & attach buttons inside search bar — compact */
  .kbd-btn, .upload-btn, .plus-btn {
    width: 30px;
    height: 30px;
    font-size: .88rem;
  }
  .kbd-btn svg, .plus-btn svg { width: 14px; height: 14px; }

  /* ── Actions: centered, Analyze is compact auto-width ── */
  .search-actions {
    margin-top: 12px;
    flex-direction: column;
    gap: 0;
    align-items: center;
    width: 100%;
  }
  .btn-primary {
    width: auto;
    min-width: 140px;
    height: 44px;
    padding: 0 28px;
    font-size: .82rem;
    border-radius: 30px;
    border-width: 1px;
    box-shadow: none;
  }
  .btn-primary:hover {
    box-shadow: none;
  }
  /* Clear: small text link below the button */
  .btn-ghost {
    background: transparent;
    border: none;
    color: var(--muted);
    font-size: .73rem;
    padding: 6px 0 0;
    text-align: center;
    border-radius: 0;
    cursor: pointer;
    letter-spacing: .3px;
  }
  .btn-ghost:hover {
    background: transparent;
    color: var(--gold);
    border: none;
    box-shadow: none;
  }

  /* ── Hints: hidden on mobile ── */
  .search-hint,
  .search-hint--desktop {
    display: none;
  }

  /* ── Loader ── */
  .loader {
    margin-top: 18px;
    font-size: .74rem;
    justify-content: center;
  }

  /* ── Suggestions: compact list style ── */
  .mobile-section-title {
    display: block;
    width: 100%;
    font-size: .62rem;
    letter-spacing: 2px;
    text-transform: uppercase;
    color: var(--muted);
    font-family: 'DM Mono', monospace;
    margin: 20px 0 8px 2px;
  }
  .suggestions {
    flex-direction: column;
    gap: 0;
    margin-top: 0;
    width: 100%;
    max-width: 100%;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 12px;
    overflow: hidden;
  }
  .suggest-card {
    flex: none;
    min-width: unset;
    max-width: unset;
    width: 100%;
    border-radius: 0;
    border: none;
    border-bottom: 1px solid rgba(201,168,76,0.08);
    padding: 11px 14px;
    background: transparent;
    box-shadow: none;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .suggest-card:last-child {
    border-bottom: none;
  }
  .suggest-card:hover {
    background: var(--surface2);
    border-color: transparent;
    box-shadow: none;
  }
  .suggest-card strong {
    font-size: .84rem;
    margin-bottom: 1px;
  }
  .suggest-card {
    font-size: .75rem;
    line-height: 1.5;
  }

  /* ── Result cards ── */
  .result-card {
    padding: 14px 14px;
    border-radius: 10px;
    margin-bottom: 8px;
  }
  .result-title {
    font-size: .95rem;
  }
  .result-snippet {
    font-size: .8rem;
    line-height: 1.7;
  }

  /* ── Timeline panel full-width ── */
  .timeline-panel {
    width: 88vw;
    max-width: 320px;
  }

  /* ── Attachment badges ── */
  .attachments {
    margin-top: 8px;
    gap: 6px;
  }
  .badge {
    font-size: .7rem;
    padding: 4px 10px 4px 8px;
  }

  /* ── Footer ── */
  footer {
    font-size: .6rem;
    padding: 9px;
    letter-spacing: .3px;
  }

  /* ── Virtual keyboard ── */
  .vkb-panel {
    border-radius: 10px;
    padding: 10px 10px 8px;
  }
  .vkb-key {
    font-size: .82rem;
    padding: 6px 8px;
    min-width: 28px;
    border-radius: 5px;
  }

  /* ── Lang dropdown ── */
  .lang-dropdown {
    width: 220px;
    right: -8px;
  }
}
`;

// ── Main Component ─────────────────────────────────────────────────────────
export default function LexAI() {
  const [isDark, setIsDark] = useState(true);
  const [langIdx, setLangIdx] = useState(0);
  const [showLangDD, setShowLangDD] = useState(false);
  const [showTimeline, setShowTimeline] = useState(false);
  const [showKeyboard, setShowKeyboard] = useState(false);
  const [showAttach, setShowAttach] = useState(false);
  const [showUrlPop, setShowUrlPop] = useState(false);
  const [showFolderPop, setShowFolderPop] = useState(false);
  const [query, setQuery] = useState("");
  const [urlInput, setUrlInput] = useState("");
  const [folderInput, setFolderInput] = useState("");
  const [attachments, setAttachments] = useState([]);
  const [history, setHistory] = useState(() => {
    try { return JSON.parse(localStorage.getItem("lexai_history") || "[]"); } catch { return []; }
  });
  const [resultsMode, setResultsMode] = useState(false);
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState(null); // null | array | {error}
  // ── Chat conversation messages ──
  const [chatMessages, setChatMessages] = useState([]); // [{id, query, results, loading}]
  const [chatMode, setChatMode] = useState(false);
  const inputRef = useRef(null);
  const fileInputRef = useRef(null);
  const chatBottomRef = useRef(null);

  const lang = LANGUAGES[langIdx];
  const ui = lang.ui;
  const isRtl = RTL_LANGS.includes(lang.code);

  // Inject style once
  useEffect(() => {
    if (!document.getElementById("lexai-style")) {
      const s = document.createElement("style");
      s.id = "lexai-style";
      s.textContent = STYLE;
      document.head.appendChild(s);
    }
  }, []);

  // Theme
  useEffect(() => {
    document.documentElement.setAttribute("data-theme", isDark ? "dark" : "light");
  }, [isDark]);

  // RTL
  useEffect(() => {
    document.documentElement.dir = isRtl ? "rtl" : "ltr";
  }, [isRtl]);

  // Auto-scroll to bottom of chat when new messages are added
  useEffect(() => {
    if (chatMode && chatBottomRef.current) {
      chatBottomRef.current.scrollIntoView({ behavior: "smooth" });
    }
  }, [chatMessages, chatMode]);

  // Close all dropdowns
  const closeAll = useCallback(() => {
    setShowLangDD(false);
    setShowKeyboard(false);
    setShowAttach(false);
    setShowUrlPop(false);
    setShowFolderPop(false);
  }, []);

  // History helpers
  const saveHistory = useCallback((q, ac, ln) => {
    const entry = { id: Date.now(), query: q, attachCount: ac, langName: ln, ts: new Date().toISOString() };
    setHistory(prev => {
      const next = [entry, ...prev].slice(0, 50);
      localStorage.setItem("lexai_history", JSON.stringify(next));
      return next;
    });
  }, []);

  const clearHistory = () => {
    if (!window.confirm("Clear all search history?")) return;
    setHistory([]);
    localStorage.removeItem("lexai_history");
  };

  // ── FastAPI Search ────────────────────────────────────────────────────────
  const doSearch = useCallback(async () => {
    const q = query.trim();
    if (!q) { inputRef.current?.focus(); return; }

    saveHistory(q, attachments.length, lang.name);

    if (!chatMode) {
      // First query — enter chat mode
      setChatMode(true);
      setResultsMode(true);
    }

    const msgId = Date.now();
    setChatMessages(prev => [...prev, { id: msgId, query: q, results: null, loading: true }]);
    setQuery("");
    // Reset textarea height
    if (inputRef.current) { inputRef.current.style.height = "auto"; }

    try {
      const formData = new FormData();
      formData.append("query", q);
      formData.append("language", lang.code);
      attachments.forEach(a => {
        if (a.type === "file" && a.file) formData.append("files", a.file, a.name);
        else if (a.type === "url") formData.append("urls", a.name);
        else if (a.type === "folder") formData.append("folders", a.name);
      });

      const res = await fetch(`${API_BASE}/search`, {
        method: "POST",
        body: formData,
      });

      const data = await readApiResponse(res);
      const resultData = data.results || data;
      setChatMessages(prev => prev.map(m => m.id === msgId ? { ...m, results: resultData, loading: false } : m));
    } catch (err) {
      const message = err instanceof TypeError
        ? `Could not connect to the Legiscope API at ${API_BASE}. Check that the backend is running and the URL is correct.`
        : err instanceof Error
          ? err.message
          : "An unexpected error occurred. Please try again.";
      setChatMessages(prev => prev.map(m => m.id === msgId ? { ...m, results: { error: message }, loading: false } : m));
    }

    // Also keep legacy single-result state for backward compat
    setLoading(false);
  }, [query, attachments, lang, saveHistory, chatMode]);

  const clearSearch = () => {
    setQuery("");
    setAttachments([]);
    setResultsMode(false);
    setResults(null);
    setLoading(false);
    setChatMode(false);
    setChatMessages([]);
  };

  // Keyboard handler
  const kbdType = (c) => {
    const el = inputRef.current;
    if (!el) return;
    const s = el.selectionStart, e = el.selectionEnd;
    const next = query.slice(0, s) + c + query.slice(e);
    setQuery(next);
    setTimeout(() => el.setSelectionRange(s + c.length, s + c.length), 0);
    el.focus();
  };

  const kbdBackspace = () => {
    const el = inputRef.current;
    if (!el) return;
    const s = el.selectionStart, e = el.selectionEnd;
    if (s !== e) { kbdType(""); return; }
    if (s > 0) {
      const next = query.slice(0, s - 1) + query.slice(s);
      setQuery(next);
      setTimeout(() => el.setSelectionRange(s - 1, s - 1), 0);
    }
    el.focus();
  };

  // Attachments
  const addAttachment = (type, name, file = null) =>
    setAttachments(prev => [...prev, { id: Date.now() + Math.random(), type, name, file }]);

  const removeAttachment = (id) => setAttachments(prev => prev.filter(a => a.id !== id));

  const handleFiles = (e) => {
    Array.from(e.target.files).forEach(f => addAttachment("file", f.name, f));
    e.target.value = "";
    closeAll();
  };

  const addUrl = () => {
    if (urlInput.trim()) { addAttachment("url", urlInput.trim()); setUrlInput(""); }
    closeAll();
  };
  const addFolder = () => {
    if (folderInput.trim()) { addAttachment("folder", folderInput.trim()); setFolderInput(""); }
    closeAll();
  };

  const ICONS = { file: "📄", url: "🌐", folder: "📁" };

  // ── Render ─────────────────────────────────────────────────────────────
  const grouped = groupByDate(history);

  return (
    <div onClick={closeAll}>
      {/* TOP BAR */}
      <div className="lex-topbar">
        <div className="timeline-trigger" onClick={e => { e.stopPropagation(); setShowTimeline(true); }}>
          <ClockIcon />
          <span className="tl-label">{ui.recent}</span>
          {history.length > 0 && (
            <span className="tl-badge">{history.length > 99 ? "99+" : history.length}</span>
          )}
        </div>
        <div className="topbar-right">
          <div className="theme-toggle" onClick={e => { e.stopPropagation(); setIsDark(d => !d); }}>
            {isDark ? <SunIcon /> : <MoonIcon />}
            <span className="tt-label">{isDark ? "LIGHT" : "DARK"}</span>
          </div>
          <div className="lang-switcher" onClick={e => e.stopPropagation()}>
            <div className="lang-btn" onClick={() => setShowLangDD(v => !v)}>
              <span className="lang-flag">{lang.flag}</span>
              <span className="lang-name">{lang.name}</span>
              <span className="lang-native">{lang.native}</span>
              <ChevronIcon className={`lang-chevron${showLangDD ? " open" : ""}`} />
            </div>
            {showLangDD && (
              <div className="lang-dropdown">
                <div className="lang-dropdown-header">Select Language · भाषा चुनें</div>
                <div className="lang-list">
                  {LANGUAGES.map((l, i) => (
                    <div key={l.code} className={`lang-option${i === langIdx ? " active" : ""}`}
                      onClick={() => { setLangIdx(i); closeAll(); }}>
                      <span className="lang-option-flag">{l.flag}</span>
                      <div className="lang-option-text">
                        <span className="lang-option-english">{l.name}</span>
                        <span className="lang-option-native">{l.native}</span>
                      </div>
                      {i === langIdx && <CheckIcon className="lang-check" />}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* OVERLAY + TIMELINE */}
      {showTimeline && (
        <div className="overlay" style={{ opacity: 1, pointerEvents: "all" }}
          onClick={() => setShowTimeline(false)} />
      )}
      <div className="timeline-panel" style={{ transform: showTimeline ? "translateX(0)" : "translateX(-100%)" }}>
        <div className="tl-panel-header">
          <div className="tl-panel-title"><ClockIcon /><span>{ui.histTitle}</span></div>
          <button className="tl-close" onClick={() => setShowTimeline(false)}>✕</button>
        </div>
        <div className="tl-scroll">
          {history.length === 0 ? (
            <div className="tl-empty">
              <ClockIcon /><span style={{ whiteSpace: "pre-line" }}>{ui.emptyMsg}</span>
            </div>
          ) : (
            Object.entries(grouped).map(([label, entries]) => (
              <div key={label}>
                <div className="tl-group-label">{label}</div>
                {entries.map((e, i) => (
                  <div key={e.id} className="tl-item"
                    onClick={() => { setQuery(e.query); setShowTimeline(false); }}>
                    <div className="tl-dot" style={i === 0 ? { background: "var(--gold)" } : {}} />
                    <div className="tl-query" title={e.query}>{e.query}</div>
                    <div className="tl-meta">
                      <span className="tl-time">{fmtTime(e.ts)}</span>
                      {e.langName && <span className="tl-tag">{e.langName}</span>}
                      {e.attachCount > 0 && <span className="tl-tag">+{e.attachCount} file{e.attachCount > 1 ? "s" : ""}</span>}
                    </div>
                  </div>
                ))}
              </div>
            ))
          )}
        </div>
        <div className="tl-footer">
          <button className="tl-clear-btn" onClick={clearHistory}>{ui.clearHist}</button>
        </div>
      </div>

      {/* MAIN PAGE */}
      <div className={`page${resultsMode ? " results-mode" : ""}`} onClick={e => e.stopPropagation()}>
        {!chatMode && (
          <>
            <div className="logo">
              <h1>LegiScope</h1>
            </div>
            <div className="tagline">{ui.tagline}</div>
          </>
        )}

        {/* ── HOME mode: static search bar ── */}
        {!chatMode && (
          <>
            <div className="search-wrap" onClick={e => e.stopPropagation()}>
              <div className="search-box">
                <textarea
                  ref={inputRef}
                  className="search-input"
                  rows={2}
                  autoComplete="off"
                  placeholder={ui.placeholder}
                  value={query}
                  style={{ direction: isRtl ? "rtl" : "ltr" }}
                  onChange={e => {
                    setQuery(e.target.value);
                    e.target.style.height = "auto";
                    e.target.style.height = e.target.scrollHeight + "px";
                  }}
                  onKeyDown={e => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      doSearch();
                    }
                  }}
                />
                <div className="search-icons">
                  <button className={`kbd-btn${showKeyboard ? " active" : ""}`} title="Virtual Keyboard"
                    onClick={e => { e.stopPropagation(); closeAll(); setShowKeyboard(v => !v); }}>
                    ⌨️
                  </button>
                  <button className="plus-btn" title="Attach source"
                    onClick={e => { e.stopPropagation(); closeAll(); setShowAttach(v => !v); }}>
                    +
                  </button>
                </div>
              </div>

              {showKeyboard && (
                <div className="vkb-panel" onClick={e => e.stopPropagation()}>
                  <div className="vkb-header">
                    <span className="vkb-lang-label">{ui.kbdLabel}</span>
                    <button className="vkb-close" onClick={() => setShowKeyboard(false)}>✕</button>
                  </div>
                  <div className="vkb-rows">
                    {lang.keys.map((row, ri) => (
                      <div className="vkb-row" key={ri}>
                        {row.map(k => k === "SPACE"
                          ? <button key="space" className="vkb-key space-key" onClick={() => kbdType(" ")}>SPACE</button>
                          : k === "⌫"
                            ? <button key="bs" className="vkb-key wide" onClick={kbdBackspace}>⌫</button>
                            : <button key={k} className="vkb-key" onClick={() => kbdType(k)}>{k}</button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {showAttach && (
                <div className="attach-dropdown" onClick={e => e.stopPropagation()}>
                  <div className="attach-dropdown-header">Attach Source</div>
                  <div className="attach-item" onClick={() => fileInputRef.current?.click()}>
                    <FileIcon />
                    <div><div className="attach-item-label">Upload File</div><div className="attach-item-sub">PDF, DOCX, TXT, MD</div></div>
                  </div>
                  <div className="attach-item" onClick={() => { closeAll(); setShowUrlPop(true); }}>
                    <GlobeIcon />
                    <div><div className="attach-item-label">Web URL</div><div className="attach-item-sub">Paste a case / article URL</div></div>
                  </div>
                  <div className="attach-item" onClick={() => { closeAll(); setShowFolderPop(true); }}>
                    <FolderIcon />
                    <div><div className="attach-item-label">Local Folder</div><div className="attach-item-sub">Enter folder path</div></div>
                  </div>
                </div>
              )}
              {showUrlPop && (
                <div className="sub-popup" onClick={e => e.stopPropagation()}>
                  <input type="url" placeholder="https://indiankanoon.org/doc/…" value={urlInput}
                    onChange={e => setUrlInput(e.target.value)}
                    onKeyDown={e => e.key === "Enter" && addUrl()} autoFocus />
                  <button onClick={addUrl}>ADD</button>
                </div>
              )}
              {showFolderPop && (
                <div className="sub-popup" onClick={e => e.stopPropagation()}>
                  <input type="text" placeholder="/home/user/legal-docs/" value={folderInput}
                    onChange={e => setFolderInput(e.target.value)}
                    onKeyDown={e => e.key === "Enter" && addFolder()} autoFocus />
                  <button onClick={addFolder}>ADD</button>
                </div>
              )}
              {attachments.length > 0 && (
                <div className="attachments">
                  {attachments.map(a => (
                    <div className="badge" key={a.id}>
                      {ICONS[a.type]}
                      <span className="badge-name" title={a.name}>{a.name}</span>
                      <span className="badge-remove" onClick={() => removeAttachment(a.id)}>×</span>
                    </div>
                  ))}
                </div>
              )}
              <input ref={fileInputRef} type="file" style={{ display: "none" }} multiple
                accept=".pdf,.docx,.txt,.md" onChange={handleFiles} />
            </div>

            <div className="search-actions">
              <button className="btn-primary" onClick={doSearch}>{ui.analyze}</button>
              <button className="btn-ghost" onClick={clearSearch}>{ui.clear}</button>
            </div>
            <div className="search-hint search-hint--desktop">
              Press <span>↵</span> to analyze &nbsp;·&nbsp; <span>→</span> to upload &nbsp;·&nbsp; <span>⌨️</span> for keyboard
            </div>

            {/* Suggestions (home page) */}
            <span className="mobile-section-title">Popular Searches</span>
            <div className="suggestions">
              {SUGGEST_CARDS.map(c => (
                <div className="suggest-card" key={c.title}
                  onClick={() => setQuery(c.title)}>
                  <strong>{c.title}</strong>{c.sub}
                </div>
              ))}
            </div>
          </>
        )}

        {/* ── CHAT mode: conversation thread ── */}
        {chatMode && (
          <div className="chat-area">
            {chatMessages.map((msg) => (
              <div className="chat-turn" key={msg.id}>
                {/* User bubble */}
                <div className="chat-query-bubble">{msg.query}</div>
                {/* Loading */}
                {msg.loading && (
                  <div className="chat-turn-loader">
                    <div className="spinner" />
                    <span>{ui.loader}</span>
                  </div>
                )}
                {/* Results */}
                {!msg.loading && msg.results && (
                  <div className="results-area" style={{ marginTop: 0 }}>
                    {msg.results.error ? (
                      <div className="error-card">
                        ⚠ {msg.results.error}<br />
                        <small style={{ opacity: .7 }}>Check that your FastAPI server is running at <code>{API_BASE}</code></small>
                      </div>
                    ) : Array.isArray(msg.results) ? msg.results.map((r, i) => (
                      <ResultCard key={i} r={r} />
                    )) : (
                      <div className="error-card">Unexpected response format from server.</div>
                    )}
                  </div>
                )}
              </div>
            ))}
            <div ref={chatBottomRef} />
          </div>
        )}
      </div>

      {/* ── CHAT MODE: Fixed bottom input bar ── */}
      {chatMode && (
        <div className="chat-input-bar" onClick={e => e.stopPropagation()}>
          <div className="chat-input-inner">
            <button className="chat-input-new-btn" onClick={clearSearch}>
              <PlusIcon /> New Chat
            </button>
            <div className="search-wrap" style={{ maxWidth: "100%" }}>
              <div className="search-box">
                <textarea
                  ref={inputRef}
                  className="search-input"
                  rows={1}
                  autoComplete="off"
                  placeholder="Ask a follow-up question…"
                  value={query}
                  style={{ direction: isRtl ? "rtl" : "ltr" }}
                  onChange={e => {
                    setQuery(e.target.value);
                    e.target.style.height = "auto";
                    e.target.style.height = Math.min(e.target.scrollHeight, 120) + "px";
                  }}
                  onKeyDown={e => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      doSearch();
                    }
                  }}
                />
                <div className="search-icons">
                  <button className={`kbd-btn${showKeyboard ? " active" : ""}`} title="Virtual Keyboard"
                    onClick={e => { e.stopPropagation(); closeAll(); setShowKeyboard(v => !v); }}>
                    ⌨️
                  </button>
                  <button className="plus-btn" title="Attach source"
                    onClick={e => { e.stopPropagation(); closeAll(); setShowAttach(v => !v); }}>
                    +
                  </button>
                  <button className="btn-primary" style={{ borderRadius: "50px", padding: "6px 18px", fontSize: ".78rem", height: "34px" }} onClick={doSearch}>
                    {ui.analyze}
                  </button>
                </div>
              </div>

              {showKeyboard && (
                <div className="vkb-panel" onClick={e => e.stopPropagation()}>
                  <div className="vkb-header">
                    <span className="vkb-lang-label">{ui.kbdLabel}</span>
                    <button className="vkb-close" onClick={() => setShowKeyboard(false)}>✕</button>
                  </div>
                  <div className="vkb-rows">
                    {lang.keys.map((row, ri) => (
                      <div className="vkb-row" key={ri}>
                        {row.map(k => k === "SPACE"
                          ? <button key="space" className="vkb-key space-key" onClick={() => kbdType(" ")}>SPACE</button>
                          : k === "⌫"
                            ? <button key="bs" className="vkb-key wide" onClick={kbdBackspace}>⌫</button>
                            : <button key={k} className="vkb-key" onClick={() => kbdType(k)}>{k}</button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {showAttach && (
                <div className="attach-dropdown" onClick={e => e.stopPropagation()}>
                  <div className="attach-dropdown-header">Attach Source</div>
                  <div className="attach-item" onClick={() => fileInputRef.current?.click()}>
                    <FileIcon />
                    <div><div className="attach-item-label">Upload File</div><div className="attach-item-sub">PDF, DOCX, TXT, MD</div></div>
                  </div>
                  <div className="attach-item" onClick={() => { closeAll(); setShowUrlPop(true); }}>
                    <GlobeIcon />
                    <div><div className="attach-item-label">Web URL</div><div className="attach-item-sub">Paste a case / article URL</div></div>
                  </div>
                  <div className="attach-item" onClick={() => { closeAll(); setShowFolderPop(true); }}>
                    <FolderIcon />
                    <div><div className="attach-item-label">Local Folder</div><div className="attach-item-sub">Enter folder path</div></div>
                  </div>
                </div>
              )}
              {showUrlPop && (
                <div className="sub-popup" onClick={e => e.stopPropagation()}>
                  <input type="url" placeholder="https://indiankanoon.org/doc/…" value={urlInput}
                    onChange={e => setUrlInput(e.target.value)}
                    onKeyDown={e => e.key === "Enter" && addUrl()} autoFocus />
                  <button onClick={addUrl}>ADD</button>
                </div>
              )}
              {showFolderPop && (
                <div className="sub-popup" onClick={e => e.stopPropagation()}>
                  <input type="text" placeholder="/home/user/legal-docs/" value={folderInput}
                    onChange={e => setFolderInput(e.target.value)}
                    onKeyDown={e => e.key === "Enter" && addFolder()} autoFocus />
                  <button onClick={addFolder}>ADD</button>
                </div>
              )}
              {attachments.length > 0 && (
                <div className="attachments">
                  {attachments.map(a => (
                    <div className="badge" key={a.id}>
                      {ICONS[a.type]}
                      <span className="badge-name" title={a.name}>{a.name}</span>
                      <span className="badge-remove" onClick={() => removeAttachment(a.id)}>×</span>
                    </div>
                  ))}
                </div>
              )}
              <input ref={fileInputRef} type="file" style={{ display: "none" }} multiple
                accept=".pdf,.docx,.txt,.md" onChange={handleFiles} />
            </div>
          </div>
        </div>
      )}

      <footer style={{ display: chatMode ? "none" : undefined }}>Legal Intelligence</footer>
    </div>
  );
}

// ── ResultCard ─────────────────────────────────────────────────────────────
function ResultCard({ r }) {
  const [expanded, setExpanded] = useState(false);
  const [copied, setCopied] = useState(false);
  const LIMIT = 600;
  const isLong = r.snippet && r.snippet.length > LIMIT;
  const display = isLong && !expanded ? r.snippet.slice(0, LIMIT) + "…" : r.snippet;

  // Simple bold renderer: **text** → <strong>
  const renderSnippet = (text) => {
    if (!text) return null;
    const parts = text.split(/\*\*(.*?)\*\*/g);
    return parts.map((p, i) => i % 2 === 1 ? <strong key={i}>{p}</strong> : p);
  };

  // Build plain text representation of card
  const getPlainText = () => {
    const lines = [];
    if (r.source) lines.push(`Source: ${r.source}`);
    if (r.title) lines.push(`${r.title}`);
    lines.push("");
    if (r.snippet) lines.push(r.snippet.replace(/\*\*(.*?)\*\*/g, "$1"));
    if (r.tags?.length) lines.push("", `Tags: ${r.tags.join(" · ")}`);
    if (r.similarity) lines.push(`Similarity: ${r.similarity}`);
    return lines.join("\n");
  };

  // Copy to clipboard
  const handleCopy = () => {
    navigator.clipboard.writeText(getPlainText()).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }).catch(() => {
      // Fallback
      const ta = document.createElement("textarea");
      ta.value = getPlainText();
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  };

  // Download as PDF using browser print
  const handleDownloadPDF = () => {
    const text = getPlainText();
    const win = window.open("", "_blank");
    if (!win) return;
    win.document.write(`
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8">
        <title>${r.title || "LexAI Result"}</title>
        <style>
          @import url('https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;600&display=swap');
          body { font-family: 'DM Sans', Arial, sans-serif; padding: 40px 52px; color: #1c1a16; max-width: 760px; margin: 0 auto; }
          h1 { font-size: 1.4rem; margin-bottom: 6px; color: #1c1a16; }
          .source { font-size: .72rem; letter-spacing: 1.5px; text-transform: uppercase; color: #a07840; margin-bottom: 14px; font-weight: 600; }
          .snippet { font-size: .92rem; line-height: 1.9; color: #3a3630; white-space: pre-wrap; }
          .snippet strong { font-weight: 700; color: #1c1a16; }
          .meta { margin-top: 20px; font-size: .75rem; color: #8a7e6a; border-top: 1px solid #d8d2c6; padding-top: 12px; }
          .tag { display: inline-block; background: rgba(160,130,80,.12); border: 1px solid rgba(160,130,80,.3); border-radius: 20px; padding: 2px 10px; margin-right: 6px; color: #a07840; }
          .footer { margin-top: 40px; font-size: .68rem; color: #b0a898; border-top: 1px solid #d8d2c6; padding-top: 10px; }
        </style>
      </head>
      <body>
        <div class="source">${r.source || "LexAI Legal Intelligence"}</div>
        <h1>${r.title || "Legal Result"}</h1>
        <div class="snippet">${(r.snippet || "").replace(/\*\*(.*?)\*\*/g, "<strong>$1</strong>").replace(/\n/g, "<br>")}</div>
        <div class="meta">
          ${(r.tags || []).map(t => `<span class="tag">${t}</span>`).join("")}
          ${r.similarity ? `<span class="tag">Similarity: ${r.similarity}</span>` : ""}
        </div>
        <div class="footer">Generated by LexAI · LegiScope Legal Intelligence</div>
      </body>
      </html>
    `);
    win.document.close();
    win.focus();
    setTimeout(() => { win.print(); }, 400);
  };

  return (
    <div className="result-card">
      <div className="result-source">{r.source}</div>
      <div className="result-title">{r.title}</div>
      <div className="result-snippet">
        {renderSnippet(display)}
        {isLong && (
          <span className="snippet-toggle" onClick={() => setExpanded(v => !v)}>
            {expanded ? " ▲ Show less" : " ▼ Show more"}
          </span>
        )}
      </div>
      <div className="result-meta">
        {(r.tags || []).map(t => <span className="tag" key={t}>{t}</span>)}
        {r.similarity && <span className="tag">Similarity: {r.similarity}</span>}
      </div>
      {/* Action buttons */}
      <div className="result-actions">
        <button className={`action-btn${copied ? " copied" : ""}`} onClick={handleCopy} title="Copy to clipboard">
          {copied ? <CheckmarkIcon /> : <CopyIcon />}
          {copied ? "Copied!" : "Copy"}
        </button>
        <button className="action-btn" onClick={handleDownloadPDF} title="Download as PDF">
          <DownloadIcon />
          Download PDF
        </button>
      </div>
    </div>
  );
}

// ── Icons (inline SVGs) ────────────────────────────────────────────────────
const ClockIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="12" cy="12" r="10" /><polyline points="12 6 12 12 16 14" />
  </svg>
);
const SunIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" style={{ width: 15, height: 15, color: "var(--gold)" }}>
    <circle cx="12" cy="12" r="5" />
    <line x1="12" y1="1" x2="12" y2="3" /><line x1="12" y1="21" x2="12" y2="23" />
    <line x1="4.22" y1="4.22" x2="5.64" y2="5.64" /><line x1="18.36" y1="18.36" x2="19.78" y2="19.78" />
    <line x1="1" y1="12" x2="3" y2="12" /><line x1="21" y1="12" x2="23" y2="12" />
    <line x1="4.22" y1="19.78" x2="5.64" y2="18.36" /><line x1="18.36" y1="5.64" x2="19.78" y2="4.22" />
  </svg>
);
const MoonIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" style={{ width: 15, height: 15, color: "var(--gold)" }}>
    <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
  </svg>
);
const ChevronIcon = ({ className }) => (
  <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
    <polyline points="6 9 12 15 18 9" />
  </svg>
);
const CheckIcon = ({ className }) => (
  <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
    <polyline points="20 6 9 17 4 12" />
  </svg>
);
const KeyboardIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
    <rect x="2" y="6" width="20" height="13" rx="2" />
    <line x1="6" y1="10" x2="6.01" y2="10" strokeWidth="2.5" />
    <line x1="10" y1="10" x2="10.01" y2="10" strokeWidth="2.5" />
    <line x1="14" y1="10" x2="14.01" y2="10" strokeWidth="2.5" />
    <line x1="18" y1="10" x2="18.01" y2="10" strokeWidth="2.5" />
    <line x1="6" y1="14" x2="6.01" y2="14" strokeWidth="2.5" />
    <line x1="10" y1="14" x2="10.01" y2="14" strokeWidth="2.5" />
    <line x1="14" y1="14" x2="14.01" y2="14" strokeWidth="2.5" />
    <line x1="18" y1="14" x2="18.01" y2="14" strokeWidth="2.5" />
    <line x1="8" y1="17.5" x2="16" y2="17.5" strokeWidth="1.7" />
  </svg>
);
const PlusIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
    <line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" />
  </svg>
);
const FileIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
    <polyline points="14 2 14 8 20 8" />
    <line x1="12" y1="11" x2="12" y2="17" />
    <line x1="9" y1="14" x2="15" y2="14" />
  </svg>
);
const GlobeIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="12" cy="12" r="10" />
    <line x1="2" y1="12" x2="22" y2="12" />
    <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
  </svg>
);
const FolderIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
  </svg>
);
const CopyIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <rect x="9" y="9" width="13" height="13" rx="2" />
    <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
  </svg>
);
const CheckmarkIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
    <polyline points="20 6 9 17 4 12" />
  </svg>
);
const DownloadIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
    <polyline points="7 10 12 15 17 10" />
    <line x1="12" y1="15" x2="12" y2="3" />
  </svg>
);
