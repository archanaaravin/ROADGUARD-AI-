"""Grounded multilingual safety assistant (English, Tamil, Hindi).

How it stays grounded
  1. Detect the language (Tamil / Devanagari script, otherwise the UI language).
  2. Route the question to an intent with keyword matching in all three languages.
  3. Fetch the relevant rows (events, tracks, simulation runs) from the database.
  4. Build the answer from templates filled with those rows (core/explain.py, core/i18n.py),
     or from a small set of vetted educational texts for general road-safety concepts.
  5. Optionally let an LLM rephrase it, with a guard that rejects any new number.
If the data needed is missing, the assistant says so instead of guessing.
"""
from __future__ import annotations

import re
from collections import Counter
from datetime import datetime, timedelta, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..core.explain import explain_event, explain_state
from ..core.i18n import t
from ..models import AnalysisSession, Event, SimulationRun, Track
from ..serializers import event_as_engine_dict
from .llm import rephrase

TAMIL = re.compile(r"[஀-௿]")
DEVANAGARI = re.compile(r"[ऀ-ॿ]")

KEYWORDS = {
    "translate": ["translate", "translation", "மொழிபெயர்", "अनुवाद"],
    "simulator": ["simulat", "what-if", "what if", "whatif", "scenario", "உருவக", "என்ன ஆகும்", "சூழ்நிலை", "सिमुलेशन",
                  "सिम्युलेशन", "क्या होगा", "परिदृश्य"],
    "summary": ["summar", "today", "overview", "how many", "list", "all events", "சுருக்க", "இன்று", "எத்தனை", "அனைத்து",
                "सारांश", "आज", "कितने", "कितनी", "सभी घटना"],
    "why": ["why", "warning", "alert", "reason", "explain this", "this event", "ஏன்", "எச்சரிக்கை", "காரணம்", "क्यों",
            "चेतावनी", "कारण", "अलर्ट"],
    "pedestrian": ["pedestrian", "movement", "intent", "walking", "movement state", "பாதசாரி", "நடை", "இயக்க", "पैदल",
                   "गतिविधि", "चलने"],
}

CONCEPTS = {
    "pet": (["pet", "post-encroachment", "post encroachment", "பிந்தைய-ஊடுருவல்", "पोस्ट-एनक्रोचमेंट"], {
        "en": "Post-encroachment time (PET) is the time between one road user leaving a shared point and the next one "
              "arriving there. The smaller it is, the closer the two came to occupying the same spot. It is a surrogate "
              "safety measure: it describes how close an interaction was without needing a collision to happen. "
              "ROADGUARD AI measures it from video timestamps, so it does not need camera calibration.",
        "ta": "பிந்தைய-ஊடுருவல் நேரம் (PET) என்பது ஒரு சாலைப் பயனர் ஒரு பொதுப் புள்ளியை விட்டு வெளியேறியதற்கும் அடுத்தவர் அங்கு "
              "வருவதற்கும் இடையிலான நேரம். இது எவ்வளவு குறைவோ, அவ்வளவு அருகில் இருவரும் ஒரே இடத்தை அடைந்தனர். மோதல் நடக்காமலேயே "
              "ஆபத்தை அளக்கும் மாற்று பாதுகாப்பு அளவீடு இது. ROADGUARD AI இதை வீடியோ நேரக்குறிகளில் இருந்து கணக்கிடுகிறது; "
              "கேமரா அளவீடு தேவையில்லை.",
        "hi": "पोस्ट-एनक्रोचमेंट टाइम (PET) वह समय है जो एक सड़क उपयोगकर्ता के किसी साझा बिंदु को छोड़ने और अगले के वहाँ पहुँचने "
              "के बीच होता है। यह जितना कम हो, दोनों उतने ही करीब एक ही जगह पर पहुँचे। यह एक सरोगेट सुरक्षा माप है, जो बिना टक्कर "
              "हुए बताता है कि स्थिति कितनी करीबी थी। ROADGUARD AI इसे वीडियो के समय-चिह्नों से मापता है, इसलिए कैमरा कैलिब्रेशन "
              "की ज़रूरत नहीं होती।"}),
    "ttc": (["ttc", "time to collision", "time-to-collision", "மோதல் நேரம்", "टक्कर का समय"], {
        "en": "Time-to-collision (TTC) is how long it would take two road users to collide if both kept their current speed "
              "and direction. ROADGUARD AI uses a related idea, the time until the first user reaches the projected crossing "
              "point, and labels it as a constant-velocity estimate because people slow down, stop and turn.",
        "ta": "மோதலுக்கான நேரம் (TTC) என்பது இரண்டு பயனர்களும் தற்போதைய வேகம், திசையில் தொடர்ந்தால் மோத எவ்வளவு நேரம் ஆகும் என்பது. "
              "ROADGUARD AI அதற்கு ஒத்த அளவான, முதல் பயனர் கணிக்கப்பட்ட குறுக்குப் புள்ளியை அடையும் நேரத்தைப் பயன்படுத்துகிறது; "
              "மனிதர்கள் வேகம் குறைக்கலாம், நிற்கலாம், திரும்பலாம் என்பதால் இதை நிலையான-வேக மதிப்பீடு எனக் குறிக்கிறது.",
        "hi": "टाइम-टू-कोलिज़न (TTC) वह समय है जिसमें दो सड़क उपयोगकर्ता टकरा जाएँगे अगर दोनों अपनी मौजूदा गति और दिशा बनाए रखें। "
              "ROADGUARD AI इससे मिलता-जुलता माप, यानी पहले उपयोगकर्ता के अनुमानित क्रॉसिंग बिंदु तक पहुँचने का समय, उपयोग करता है "
              "और इसे स्थिर-वेग अनुमान बताता है क्योंकि लोग धीमे होते, रुकते और मुड़ते हैं।"}),
    "near_miss": (["near miss", "near-miss", "நூலிழை", "बाल-बाल"], {
        "en": "A near miss is an interaction where two road users came very close to colliding but did not. ROADGUARD AI "
              "only labels 'algorithmically detected potential near misses' from video measurements such as a small "
              "post-encroachment time. It cannot confirm that a real near miss happened; a person can review each event "
              "and mark it confirmed or dismissed.",
        "ta": "நூலிழை தப்பல் (near miss) என்பது இரண்டு சாலைப் பயனர்கள் மோதுவதற்கு மிக அருகில் வந்து மோதாமல் தப்பிய நிகழ்வு. "
              "ROADGUARD AI வீடியோ அளவீடுகளை (எ.கா. குறைந்த PET) வைத்து 'கணினி கண்டறிந்த சாத்தியமான நூலிழை தப்பல்' என மட்டுமே "
              "குறிக்கிறது. உண்மையில் நடந்ததா என அது உறுதிப்படுத்த முடியாது; ஒவ்வொரு நிகழ்வையும் ஒருவர் சரிபார்த்து "
              "உறுதிப்படுத்தலாம் அல்லது நிராகரிக்கலாம்.",
        "hi": "बाल-बाल बचाव (near miss) वह स्थिति है जिसमें दो सड़क उपयोगकर्ता टकराने के बहुत करीब आए पर टकराए नहीं। ROADGUARD AI "
              "केवल वीडियो माप (जैसे कम PET) के आधार पर 'एल्गोरिदम द्वारा पहचाने गए संभावित बाल-बाल बचाव' बताता है। यह पुष्टि नहीं कर "
              "सकता कि वास्तव में ऐसा हुआ; कोई व्यक्ति हर घटना की समीक्षा करके उसे पुष्ट या खारिज कर सकता है।"}),
    "confidence": (["confidence", "reliability", "how sure", "நம்பகத்", "நம்பிக்கை", "विश्वास", "विश्वसनीयता"], {
        "en": "ROADGUARD AI keeps three numbers separate. Severity says how dangerous the situation looks if the measurements "
              "are right. Confidence says how much the measurements can be trusted (detector score, tracking, persistence, "
              "visibility). Tracking reliability is the share of frames in which the users were actually detected. A high "
              "severity with low confidence is shown as 'uncertain', never as a certain prediction.",
        "ta": "ROADGUARD AI மூன்று எண்களைத் தனித்தனியாக வைத்திருக்கிறது. தீவிரம்: அளவீடுகள் சரியெனில் நிலைமை எவ்வளவு ஆபத்தானது. "
              "நம்பகத்தன்மை: அளவீடுகளை எவ்வளவு நம்பலாம் (கண்டறிதல் மதிப்பு, கண்காணிப்பு, நீடிப்பு, காட்சித் தெளிவு). கண்காணிப்பு "
              "நம்பகத்தன்மை: பயனர்கள் உண்மையில் கண்டறியப்பட்ட சட்டகங்களின் விகிதம். தீவிரம் அதிகம், நம்பகத்தன்மை குறைவு என்றால் "
              "அது 'உறுதியற்றது' எனக் காட்டப்படும்.",
        "hi": "ROADGUARD AI तीन संख्याएँ अलग रखता है। गंभीरता: माप सही हों तो स्थिति कितनी खतरनाक है। विश्वास: मापों पर कितना भरोसा "
              "किया जा सकता है (डिटेक्टर स्कोर, ट्रैकिंग, निरंतरता, दृश्यता)। ट्रैकिंग विश्वसनीयता: जिन फ्रेमों में उपयोगकर्ता वास्तव में "
              "पहचाने गए उनका अनुपात। अधिक गंभीरता पर कम विश्वास को 'अनिश्चित' दिखाया जाता है, पक्की भविष्यवाणी नहीं।"}),
    "occlusion": (["blind spot", "occlusion", "occluded", "parked", "hidden", "மறை", "நிறுத்தப்பட்ட", "छिप", "पार्क", "ओट"], {
        "en": "Parked vehicles and large stopped vehicles can hide a pedestrian, especially a child, until the last moment. "
              "Riders should slow down near parked vehicles at crossings and school gates, and pickup points work better "
              "when they leave the crossing visible. Try the What-If Simulator's 'parked van' switch to compare.",
        "ta": "நிறுத்தப்பட்ட வாகனங்கள் பாதசாரியை, குறிப்பாகக் குழந்தையை, கடைசி நொடி வரை மறைக்கலாம். கடக்கும் இடங்கள், பள்ளி "
              "வாயில்கள் அருகே நிறுத்தப்பட்ட வாகனங்களைக் கடக்கும்போது வேகத்தைக் குறைக்கவும்; கடக்கும் இடம் தெரியும்படி பிக்அப் "
              "இடங்களை அமைப்பது நல்லது. உருவக சிமுலேட்டரில் 'parked van' விருப்பத்தை மாற்றிப் பாருங்கள்.",
        "hi": "खड़े वाहन किसी पैदल यात्री, खासकर बच्चे, को आखिरी पल तक छिपा सकते हैं। क्रॉसिंग और स्कूल गेट के पास खड़े वाहनों के "
              "पास गति कम करें, और पिक-अप स्थान ऐसे रखें कि क्रॉसिंग दिखती रहे। तुलना के लिए What-If सिम्युलेटर में 'parked van' "
              "स्विच आज़माएँ।"}),
    "crossing": (["zebra", "crossing", "கடக்கும் இட", "வரிக்குதிரை", "ज़ेबरा", "जेब्रा", "क्रॉसिंग"], {
        "en": "At a marked pedestrian crossing, approach slowly, look for people waiting at the kerb, and be ready to stop. "
              "Pedestrians should cross at marked crossings where possible, look both ways, and make eye contact with "
              "drivers before stepping out.",
        "ta": "குறிக்கப்பட்ட பாதசாரி கடக்கும் இடத்தை மெதுவாக அணுகவும், ஓரத்தில் காத்திருப்பவர்களைக் கவனிக்கவும், நிறுத்தத் "
              "தயாராக இருக்கவும். பாதசாரிகள் இயன்றவரை குறிக்கப்பட்ட இடங்களில் கடக்கவும், இருபுறமும் பார்க்கவும், இறங்கும் முன் "
              "ஓட்டுநருடன் கண் தொடர்பு கொள்ளவும்.",
        "hi": "चिह्नित पैदल क्रॉसिंग के पास धीरे आएँ, किनारे पर इंतज़ार कर रहे लोगों को देखें और रुकने के लिए तैयार रहें। पैदल यात्री "
              "जहाँ संभव हो चिह्नित क्रॉसिंग से पार करें, दोनों ओर देखें और सड़क पर उतरने से पहले चालक से नज़र मिलाएँ।"}),
    "helmet": (["helmet", "தலைக்கவசம்", "ஹெல்மெட்", "हेलमेट"], {
        "en": "Two-wheeler riders and pillion passengers should wear a properly fastened helmet that fits. ROADGUARD AI does "
              "not detect helmets; this is general safety information.",
        "ta": "இருசக்கர வாகன ஓட்டுநரும் பின்னால் அமர்பவரும் சரியான அளவிலான, இறுக்கமாகப் பூட்டிய தலைக்கவசம் அணிய வேண்டும். "
              "ROADGUARD AI தலைக்கவசத்தைக் கண்டறியாது; இது பொதுவான பாதுகாப்புத் தகவல்.",
        "hi": "दोपहिया चालक और पीछे बैठने वाले दोनों को सही नाप का, ठीक से बंधा हेलमेट पहनना चाहिए। ROADGUARD AI हेलमेट नहीं "
              "पहचानता; यह सामान्य सुरक्षा जानकारी है।"}),
    "speed": (["speed", "slow down", "stopping distance", "brake", "வேகம்", "நிறுத்தும் தூரம்", "गति", "रफ्तार", "रुकने की दूरी"], {
        "en": "Stopping distance grows with speed: the distance covered during the reaction time grows in proportion to "
              "speed, and the braking distance grows with the square of speed. Slowing down near schools and crossings "
              "leaves room to stop. The What-If Simulator shows this with its documented assumptions.",
        "ta": "வேகம் கூடும்போது நிறுத்தும் தூரம் கூடுகிறது: எதிர்வினை நேரத்தில் கடக்கும் தூரம் வேகத்திற்கு விகிதமாகவும், பிரேக் "
              "தூரம் வேகத்தின் வர்க்கத்திற்கு ஏற்பவும் அதிகரிக்கிறது. பள்ளிகள், கடக்கும் இடங்கள் அருகே மெதுவாகச் சென்றால் நிறுத்த "
              "இடம் கிடைக்கும். உருவக சிமுலேட்டர் இதை அதன் அனுமானங்களுடன் காட்டுகிறது.",
        "hi": "गति के साथ रुकने की दूरी बढ़ती है: प्रतिक्रिया समय में तय दूरी गति के अनुपात में और ब्रेकिंग दूरी गति के वर्ग के अनुसार "
              "बढ़ती है। स्कूलों और क्रॉसिंग के पास धीमे चलने से रुकने की जगह मिलती है। What-If सिम्युलेटर इसे अपनी लिखित मान्यताओं "
              "के साथ दिखाता है।"}),
    "limitations": (["limitation", "accurate", "accuracy", "trust", "reliable", "வரம்பு", "துல்லிய", "सीमा", "सटीक"], {
        "en": "Limitations: a single camera cannot measure metres without calibration, so distances are image-plane "
              "approximations; occluded users may be missed; movement states are estimates of observable movement, not "
              "intentions; future paths assume constant velocity; near-miss labels are algorithmic, not confirmed; "
              "what-if results are hypothetical. Warnings never replace human judgement.",
        "ta": "வரம்புகள்: அளவீடு இல்லாமல் ஒரு கேமரா மீட்டரை அளக்க முடியாது, எனவே தூரங்கள் தோராயங்கள்; மறைக்கப்பட்டவர்கள் "
              "தவறவிடப்படலாம்; இயக்க நிலைகள் கவனிக்கக்கூடிய இயக்கத்தின் மதிப்பீடுகள், நோக்கங்கள் அல்ல; எதிர்கால பாதைகள் நிலையான வேகத்தை "
              "அனுமானிக்கின்றன; நூலிழை தப்பல் குறிகள் கணினி மதிப்பீடுகள்; உருவக முடிவுகள் கற்பனையானவை. எச்சரிக்கைகள் மனித முடிவுக்கு "
              "மாற்றாகாது.",
        "hi": "सीमाएँ: कैलिब्रेशन के बिना एक कैमरा मीटर नहीं माप सकता, इसलिए दूरियाँ अनुमान हैं; ओट में छिपे लोग छूट सकते हैं; गतिविधि "
              "अवस्थाएँ दिखाई देने वाली गति के अनुमान हैं, इरादे नहीं; भविष्य के रास्ते स्थिर वेग मानते हैं; बाल-बाल बचाव के लेबल "
              "एल्गोरिदमिक हैं; सिम्युलेशन परिणाम काल्पनिक हैं। चेतावनियाँ मानवीय निर्णय की जगह नहीं लेतीं।"}),
}

MSG = {
    "no_events": {"en": "No analysed events are stored yet. Run an analysis on the Road Vision screen first; I will not guess.",
                  "ta": "இதுவரை பகுப்பாய்வு செய்யப்பட்ட நிகழ்வுகள் எதுவும் சேமிக்கப்படவில்லை. முதலில் Road Vision திரையில் பகுப்பாய்வு "
                        "செய்யுங்கள்; நான் ஊகிக்க மாட்டேன்.",
                  "hi": "अभी तक कोई विश्लेषित घटना सहेजी नहीं गई है। पहले Road Vision स्क्रीन पर विश्लेषण चलाएँ; मैं अनुमान नहीं लगाऊँगा।"},
    "no_sessions": {"en": "There is no completed analysis session yet, so I have no pedestrian tracks to describe.",
                    "ta": "இன்னும் முடிந்த பகுப்பாய்வு அமர்வு இல்லை; விவரிக்க பாதசாரி தடங்கள் இல்லை.",
                    "hi": "अभी तक कोई पूर्ण विश्लेषण सत्र नहीं है, इसलिए बताने के लिए पैदल यात्री ट्रैक नहीं हैं।"},
    "no_peds": {"en": "The selected analysis contains no pedestrian tracks.", "ta": "தேர்ந்தெடுத்த பகுப்பாய்வில் பாதசாரி தடங்கள் இல்லை.",
                "hi": "चुने गए विश्लेषण में कोई पैदल यात्री ट्रैक नहीं है।"},
    "no_sim": {"en": "No What-If simulation has been run yet. Open the What-If Simulator, change a parameter and press Run.",
               "ta": "இன்னும் உருவக சோதனை இயக்கப்படவில்லை. What-If சிமுலேட்டரைத் திறந்து ஒரு அளவுருவை மாற்றி Run அழுத்தவும்.",
               "hi": "अभी तक कोई What-If सिम्युलेशन नहीं चलाया गया। What-If सिम्युलेटर खोलें, कोई पैरामीटर बदलें और Run दबाएँ।"},
    "summary_head": {"en": "Summary of {n} stored events ({scope}):", "ta": "சேமிக்கப்பட்ட {n} நிகழ்வுகளின் சுருக்கம் ({scope}):",
                     "hi": "{n} सहेजी गई घटनाओं का सारांश ({scope}):"},
    "scope_today": {"en": "analysed today", "ta": "இன்று பகுப்பாய்வு செய்யப்பட்டவை", "hi": "आज विश्लेषित"},
    "scope_session": {"en": "selected analysis", "ta": "தேர்ந்தெடுத்த பகுப்பாய்வு", "hi": "चुना गया विश्लेषण"},
    "scope_all": {"en": "all analyses", "ta": "அனைத்து பகுப்பாய்வுகள்", "hi": "सभी विश्लेषण"},
    "summary_counts": {"en": "{nm} potential near misses and {pc} potential conflicts. Risk levels: {levels}. Reviewed by a person: {rev}.",
                       "ta": "{nm} சாத்தியமான நூலிழை தப்பல்கள், {pc} சாத்தியமான மோதல் சூழல்கள். அபாய நிலைகள்: {levels}. மனிதர் சரிபார்த்தவை: {rev}.",
                       "hi": "{nm} संभावित बाल-बाल बचाव और {pc} संभावित टकराव स्थितियाँ। जोखिम स्तर: {levels}। व्यक्ति द्वारा समीक्षित: {rev}।"},
    "summary_top": {"en": "Highest severity:", "ta": "அதிக தீவிரம் கொண்டவை:", "hi": "सबसे अधिक गंभीरता:"},
    "ped_head": {"en": "{n} pedestrian tracks in this analysis. Most common estimated movement states: {states}.",
                 "ta": "இந்தப் பகுப்பாய்வில் {n} பாதசாரி தடங்கள். அதிகம் காணப்பட்ட மதிப்பிடப்பட்ட இயக்க நிலைகள்: {states}.",
                 "hi": "इस विश्लेषण में {n} पैदल यात्री ट्रैक। सबसे आम अनुमानित गतिविधि अवस्थाएँ: {states}।"},
    "ped_note": {"en": "These are estimates of observable movement, not intentions.", "ta": "இவை கவனிக்கக்கூடிய இயக்கத்தின் மதிப்பீடுகள், நோக்கங்கள் அல்ல.",
                 "hi": "ये दिखाई देने वाली गति के अनुमान हैं, इरादे नहीं।"},
    "sim_head": {"en": "Latest What-If run ({scenario}). Simulated, not observed:", "ta": "சமீபத்திய உருவக சோதனை ({scenario}). இது உருவகம், கவனிப்பு அல்ல:",
                 "hi": "नवीनतम What-If रन ({scenario})। यह सिम्युलेशन है, अवलोकन नहीं:"},
    "help": {"en": "I can explain why a warning was generated, summarise stored events, describe pedestrian movement estimates, "
                   "explain What-If results, translate explanations into English, Tamil or Hindi, and answer general questions "
                   "about PET, near misses, crossings, blind spots, speed and helmets. I only use data stored by ROADGUARD AI.",
             "ta": "எச்சரிக்கை ஏன் வந்தது என விளக்க, சேமித்த நிகழ்வுகளைச் சுருக்க, பாதசாரி இயக்க மதிப்பீடுகளை விவரிக்க, உருவக முடிவுகளை "
                   "விளக்க, விளக்கங்களை ஆங்கிலம், தமிழ், இந்தியில் மொழிபெயர்க்க, PET, நூலிழை தப்பல், கடக்கும் இடம், மறைவுப் பகுதி, வேகம், "
                   "தலைக்கவசம் பற்றிய பொதுக் கேள்விகளுக்குப் பதிலளிக்க என்னால் முடியும். ROADGUARD AI சேமித்த தரவை மட்டுமே பயன்படுத்துகிறேன்.",
             "hi": "मैं बता सकता हूँ कि चेतावनी क्यों आई, सहेजी गई घटनाओं का सारांश दे सकता हूँ, पैदल यात्री गतिविधि के अनुमान समझा सकता हूँ, "
                   "What-If परिणाम समझा सकता हूँ, स्पष्टीकरण को अंग्रेज़ी, तमिल या हिंदी में अनुवाद कर सकता हूँ, और PET, बाल-बाल बचाव, क्रॉसिंग, "
                   "ब्लाइंड स्पॉट, गति व हेलमेट से जुड़े सामान्य सवालों का जवाब दे सकता हूँ। मैं केवल ROADGUARD AI द्वारा सहेजा डेटा उपयोग करता हूँ।"},
}

SUGGESTIONS = {
    "en": ["Why did ROADGUARD AI generate this warning?", "Summarise today's potential near-miss events.",
           "Explain the pedestrian movement states.", "What changed in my last what-if simulation?",
           "What is post-encroachment time?", "Translate this explanation to Tamil."],
    "ta": ["இந்த எச்சரிக்கை ஏன் வந்தது?", "இன்றைய நிகழ்வுகளைச் சுருக்கவும்.", "பாதசாரி இயக்க நிலைகளை விளக்கவும்.",
           "கடைசி உருவக சோதனையில் என்ன மாறியது?", "PET என்றால் என்ன?"],
    "hi": ["यह चेतावनी क्यों आई?", "आज की घटनाओं का सारांश दें।", "पैदल यात्री गतिविधि अवस्थाएँ समझाएँ।",
           "मेरे पिछले सिम्युलेशन में क्या बदला?", "PET क्या है?"],
}


def detect_language(text: str, ui_lang: str) -> str:
    if TAMIL.search(text):
        return "ta"
    if DEVANAGARI.search(text):
        return "hi"
    return ui_lang if ui_lang in ("en", "ta", "hi") else "en"


def classify(text: str) -> str:
    low = text.lower()
    if any(k in low for k in KEYWORDS["translate"]):
        return "translate"
    scores = {name: sum(1 for k in kws if k in low) for name, kws in KEYWORDS.items() if name != "translate"}
    concept = next((c for c, (kws, _) in CONCEPTS.items() if any(re.search(rf"(?<![a-z]){re.escape(k)}(?![a-z])", low) for k in kws)), None)
    best = max(scores, key=lambda k: scores[k])
    if concept and scores["why"] <= 1 and scores["summary"] == 0 and scores["simulator"] == 0:
        return "concept:" + concept
    if scores[best] == 0:
        return "help"
    if scores["pedestrian"] and scores["why"] and not any(k in low for k in ("warning", "alert", "எச்சரிக்கை", "चेतावनी")):
        return "pedestrian"
    return best


def _target_language(text: str) -> str | None:
    low = text.lower()
    if any(k in low for k in ("tamil", "தமிழ்", "तमिल")):
        return "ta"
    if any(k in low for k in ("hindi", "இந்தி", "हिंदी", "हिन्दी")):
        return "hi"
    if any(k in low for k in ("english", "ஆங்கில", "अंग्रेज़ी", "अंग्रेजी")):
        return "en"
    return None


def _pick_event(db: Session, event_id: int | None, session_id: str | None) -> Event | None:
    if event_id:
        return db.get(Event, event_id)
    q = select(Event).order_by(Event.created_at.desc(), Event.severity.desc())
    if session_id:
        q = select(Event).where(Event.session_id == session_id).order_by(Event.severity.desc())
    return db.scalars(q.limit(1)).first()


def _event_answer(ev: Event, lang: str) -> tuple[str, dict]:
    ex = explain_event(event_as_engine_dict(ev), lang)
    lines = [f"{ev.code}: {ex['headline']}", ex["summary"], ""]
    lines += [f"• {f['text']}" for f in ex["factors"]]
    lines += [""] + [f"– {e}" for e in ex["evidence"]]
    lines += ["", ex["warning"], ex["review"], ex["uncertainty"][0]]
    return "\n".join(lines), ex["grounding"]


def answer(db: Session, message: str, ui_lang: str = "en", event_id: int | None = None,
           session_id: str | None = None) -> dict:
    lang = detect_language(message, ui_lang)
    intent = classify(message)
    grounding: list[dict] = []
    facts: dict = {}

    if intent == "translate":
        target = _target_language(message) or lang
        ev = _pick_event(db, event_id, session_id)
        lang = target
        if ev is None:
            text = MSG["no_events"][lang]
        else:
            text, facts = _event_answer(ev, lang)
            grounding.append({"type": "event", "id": ev.id, "code": ev.code})
    elif intent == "why":
        ev = _pick_event(db, event_id, session_id)
        if ev is None:
            text = MSG["no_events"][lang]
        else:
            text, facts = _event_answer(ev, lang)
            grounding.append({"type": "event", "id": ev.id, "code": ev.code})
    elif intent == "summary":
        q = select(Event)
        scope = "scope_all"
        if session_id:
            q = q.where(Event.session_id == session_id)
            scope = "scope_session"
        elif any(k in message.lower() for k in ("today", "இன்று", "आज")):
            start = datetime.now(timezone.utc) - timedelta(hours=24)
            q = q.where(Event.created_at >= start)
            scope = "scope_today"
        events = list(db.scalars(q))
        if not events:
            text = MSG["no_events"][lang]
        else:
            kinds = Counter(e.kind for e in events)
            levels = Counter(e.risk_level for e in events)
            rev = sum(1 for e in events if e.review_status != "unreviewed")
            lvl = ", ".join(f"{t('level_' + k, lang)} {levels[k]}" for k in ("high", "medium", "low", "uncertain") if levels.get(k))
            lines = [MSG["summary_head"][lang].format(n=len(events), scope=MSG[scope][lang]),
                     MSG["summary_counts"][lang].format(nm=kinds.get("potential_near_miss", 0), pc=kinds.get("potential_conflict", 0),
                                                        levels=lvl, rev=rev), "", MSG["summary_top"][lang]]
            for e in sorted(events, key=lambda e: -e.severity)[:3]:
                pet = (e.metrics or {}).get("observed_pet_s")
                pet_s = f", PET {pet:.2f} s" if pet is not None else ""
                lines.append(f"• {e.code} · {t('kind_' + e.kind, lang)} · {t('int_' + e.interaction, lang)} · "
                             f"{t('level_' + e.risk_level, lang)} · t={e.t_start:.1f}s{pet_s}")
                grounding.append({"type": "event", "id": e.id, "code": e.code})
            lines += ["", t("lim_algorithmic", lang)]
            text = "\n".join(lines)
            facts = {"events": len(events), "kinds": dict(kinds), "levels": dict(levels)}
    elif intent == "pedestrian":
        sess = db.get(AnalysisSession, session_id) if session_id else db.scalars(
            select(AnalysisSession).where(AnalysisSession.status == "completed").order_by(AnalysisSession.finished_at.desc())).first()
        if sess is None:
            text = MSG["no_sessions"][lang]
        else:
            peds = list(db.scalars(select(Track).where(Track.session_id == sess.id, Track.category == "pedestrian")))
            if not peds:
                text = MSG["no_peds"][lang]
            else:
                dom = Counter(p.dominant_state or "uncertain" for p in peds)
                states = ", ".join(f"{t('st_' + s, lang)} ({n})" for s, n in dom.most_common())
                lines = [MSG["ped_head"][lang].format(n=len(peds), states=states)]
                for p in peds[:6]:
                    last = p.states[-1] if p.states else None
                    if last:
                        st = {"state": last[1], "confidence": last[2], "heading_deg": last[3], "reason": last[6],
                              "in_crossing": bool(last[7])}
                        lines.append(f"• #{p.track_id}: {explain_state(st, lang)}")
                lines.append(MSG["ped_note"][lang])
                text = "\n".join(lines)
                grounding.append({"type": "session", "id": sess.id})
                facts = {"pedestrians": len(peds), "dominant_states": dict(dom)}
    elif intent == "simulator":
        run = db.scalars(select(SimulationRun).order_by(SimulationRun.created_at.desc())).first()
        if run is None:
            text = MSG["no_sim"][lang]
        else:
            lines = [MSG["sim_head"][lang].format(scenario=run.scenario_key)]
            lines += [f"• {line}" for line in run.comparison.get(lang, run.comparison.get("en", []))]
            text = "\n".join(lines)
            grounding.append({"type": "simulation", "id": run.id})
            facts = {"comparison": run.comparison.get("en")}
    elif intent.startswith("concept:"):
        key = intent.split(":", 1)[1]
        text = CONCEPTS[key][1][lang]
        intent = "concept"
        grounding.append({"type": "concept", "id": key})
    else:
        text = MSG["help"][lang]

    used_llm = False
    fallback = None
    if facts:
        better, fallback = rephrase(text, facts, lang)
        if better:
            text, used_llm = better, True
    return {"reply": text, "language": lang, "intent": intent, "grounding": grounding, "used_llm": used_llm,
            "llm_fallback_reason": fallback}
