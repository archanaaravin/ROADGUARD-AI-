"""User-facing strings in English, Tamil and Hindi.

Only templates live here; every number inserted into them comes from the risk engine or the
database. The Tamil and Hindi wording was written for this prototype and should be reviewed
by a native speaker before public use (see docs/TESTING.md, "Translation checks").
"""
from __future__ import annotations

LANGS = ("en", "ta", "hi")

T: dict[str, dict[str, str]] = {
    # ---- levels / kinds / review --------------------------------------------------------
    "level_high": {"en": "High risk", "ta": "அதிக அபாயம்", "hi": "उच्च जोखिम"},
    "level_medium": {"en": "Medium risk", "ta": "நடுத்தர அபாயம்", "hi": "मध्यम जोखिम"},
    "level_low": {"en": "Low risk", "ta": "குறைந்த அபாயம்", "hi": "कम जोखिम"},
    "level_uncertain": {"en": "Uncertain: insufficient evidence", "ta": "உறுதியற்றது: போதிய ஆதாரம் இல்லை",
                        "hi": "अनिश्चित: पर्याप्त प्रमाण नहीं"},
    "kind_potential_near_miss": {"en": "Algorithmically detected potential near miss",
                                 "ta": "கணினி கண்டறிந்த சாத்தியமான நூலிழை தப்பல் (near miss)",
                                 "hi": "एल्गोरिदम द्वारा पहचाना गया संभावित बाल-बाल बचाव (near miss)"},
    "kind_potential_conflict": {"en": "Potential conflict", "ta": "சாத்தியமான மோதல் சூழல்", "hi": "संभावित टकराव की स्थिति"},
    "review_unreviewed": {"en": "Not reviewed by a person", "ta": "மனிதர் இன்னும் சரிபார்க்கவில்லை", "hi": "किसी व्यक्ति ने अभी समीक्षा नहीं की"},
    "review_confirmed": {"en": "Confirmed by a human reviewer", "ta": "மனித சரிபார்ப்பாளர் உறுதிப்படுத்தினார்", "hi": "मानव समीक्षक द्वारा पुष्टि की गई"},
    "review_dismissed": {"en": "Dismissed by a human reviewer", "ta": "மனித சரிபார்ப்பாளர் நிராகரித்தார்", "hi": "मानव समीक्षक द्वारा खारिज"},
    # ---- categories / interactions --------------------------------------------------------
    "cat_pedestrian": {"en": "pedestrian", "ta": "பாதசாரி", "hi": "पैदल यात्री"},
    "cat_two_wheeler": {"en": "two-wheeler", "ta": "இருசக்கர வாகனம்", "hi": "दोपहिया वाहन"},
    "cat_bicycle": {"en": "bicycle", "ta": "மிதிவண்டி", "hi": "साइकिल"},
    "cat_car": {"en": "car", "ta": "கார்", "hi": "कार"},
    "cat_bus": {"en": "bus", "ta": "பேருந்து", "hi": "बस"},
    "cat_truck": {"en": "truck", "ta": "லாரி", "hi": "ट्रक"},
    "int_pedestrian_two_wheeler": {"en": "pedestrian and two-wheeler", "ta": "பாதசாரி மற்றும் இருசக்கர வாகனம்", "hi": "पैदल यात्री और दोपहिया वाहन"},
    "int_pedestrian_vehicle": {"en": "pedestrian and vehicle", "ta": "பாதசாரி மற்றும் வாகனம்", "hi": "पैदल यात्री और वाहन"},
    "int_two_wheeler_vehicle": {"en": "two-wheeler and vehicle", "ta": "இருசக்கர வாகனம் மற்றும் மற்றொரு வாகனம்", "hi": "दोपहिया वाहन और अन्य वाहन"},
    "mech_path_crossing": {"en": "paths crossing", "ta": "பாதைகள் குறுக்கிடுதல்", "hi": "रास्तों का एक-दूसरे को काटना"},
    "mech_close_pass": {"en": "close pass", "ta": "மிக அருகில் கடந்து செல்லுதல்", "hi": "बहुत पास से गुज़रना"},
    # ---- pedestrian movement states -------------------------------------------------------
    "st_walking_straight": {"en": "walking straight", "ta": "நேராக நடக்கிறார்", "hi": "सीधे चल रहा है"},
    "st_approaching_crossing": {"en": "approaching the crossing zone", "ta": "கடக்கும் பகுதியை நோக்கி வருகிறார்", "hi": "क्रॉसिंग क्षेत्र की ओर आ रहा है"},
    "st_moving_towards_road": {"en": "moving towards the road", "ta": "சாலையை நோக்கி நகர்கிறார்", "hi": "सड़क की ओर बढ़ रहा है"},
    "st_stationary": {"en": "remaining relatively stationary", "ta": "ஏறக்குறைய ஒரே இடத்தில் நிற்கிறார்", "hi": "लगभग एक ही जगह खड़ा है"},
    "st_changing_direction": {"en": "changing direction", "ta": "திசை மாறுகிறார்", "hi": "दिशा बदल रहा है"},
    "st_moving_away": {"en": "moving away from the road / crossing", "ta": "சாலை / கடக்கும் பகுதியிலிருந்து விலகிச் செல்கிறார்", "hi": "सड़क / क्रॉसिंग से दूर जा रहा है"},
    "st_uncertain": {"en": "uncertain movement", "ta": "உறுதியற்ற இயக்கம்", "hi": "अनिश्चित गतिविधि"},
    "st_in_crossing": {"en": "inside the crossing zone", "ta": "கடக்கும் பகுதிக்குள் இருக்கிறார்", "hi": "क्रॉसिंग क्षेत्र के अंदर है"},
    "reason_insufficient_history": {"en": "too little tracking history", "ta": "கண்காணிப்பு வரலாறு போதவில்லை", "hi": "ट्रैकिंग इतिहास बहुत कम है"},
    "reason_tracking_lost": {"en": "tracking lost (occlusion or missed detections)", "ta": "கண்காணிப்பு இழந்தது (மறைப்பு அல்லது தவறிய கண்டறிதல்)",
                             "hi": "ट्रैकिंग छूट गई (ओट या छूटी पहचान)"},
    "reason_unstable_tracking": {"en": "tracking was unstable", "ta": "கண்காணிப்பு நிலையற்றதாக இருந்தது", "hi": "ट्रैकिंग अस्थिर थी"},
    "reason_low_confidence": {"en": "confidence below the reporting threshold", "ta": "நம்பகத்தன்மை குறைந்தபட்ச அளவுக்குக் கீழே", "hi": "विश्वास स्तर रिपोर्टिंग सीमा से कम"},
    "reason_irregular_movement": {"en": "irregular movement", "ta": "ஒழுங்கற்ற இயக்கம்", "hi": "अनियमित गति"},
    # ---- directions (image plane) ---------------------------------------------------------
    "dir_0": {"en": "moving right", "ta": "வலப்புறம் நகர்கிறது", "hi": "दाईं ओर जा रहा है"},
    "dir_1": {"en": "moving right, towards the camera", "ta": "வலப்புறமாக கேமராவை நோக்கி", "hi": "दाईं ओर, कैमरे की तरफ"},
    "dir_2": {"en": "moving towards the camera", "ta": "கேமராவை நோக்கி நகர்கிறது", "hi": "कैमरे की ओर आ रहा है"},
    "dir_3": {"en": "moving left, towards the camera", "ta": "இடப்புறமாக கேமராவை நோக்கி", "hi": "बाईं ओर, कैमरे की तरफ"},
    "dir_4": {"en": "moving left", "ta": "இடப்புறம் நகர்கிறது", "hi": "बाईं ओर जा रहा है"},
    "dir_5": {"en": "moving left, away from the camera", "ta": "இடப்புறமாக கேமராவிலிருந்து விலகி", "hi": "बाईं ओर, कैमरे से दूर"},
    "dir_6": {"en": "moving away from the camera", "ta": "கேமராவிலிருந்து விலகிச் செல்கிறது", "hi": "कैमरे से दूर जा रहा है"},
    "dir_7": {"en": "moving right, away from the camera", "ta": "வலப்புறமாக கேமராவிலிருந்து விலகி", "hi": "दाईं ओर, कैमरे से दूर"},
    # ---- explanation sentences ----------------------------------------------------------------
    "headline": {"en": "{kind}: {a} and {b}, {level}",
                 "ta": "{kind}: {a} மற்றும் {b}, {level}",
                 "hi": "{kind}: {a} और {b}, {level}"},
    "summary": {"en": "Between {t0:.1f} s and {t1:.1f} s, track #{ida} ({a}, {dira}) and track #{idb} ({b}, {dirb}) showed {mech}.",
                "ta": "{t0:.1f} வினாடி முதல் {t1:.1f} வினாடி வரை, தடம் #{ida} ({a}, {dira}) மற்றும் தடம் #{idb} ({b}, {dirb}) இடையே {mech} காணப்பட்டது.",
                "hi": "{t0:.1f} से {t1:.1f} सेकंड के बीच, ट्रैक #{ida} ({a}, {dira}) और ट्रैक #{idb} ({b}, {dirb}) में {mech} देखा गया।"},
    "f_time_gap_observed_pet": {"en": "Observed post-encroachment time {v:.2f} s: the {first} passed the shared point only {v:.2f} s before the {second} reached it.",
                                "ta": "கவனிக்கப்பட்ட பிந்தைய-ஊடுருவல் நேரம் (PET) {v:.2f} வினாடி: {first} பொதுப் புள்ளியைக் கடந்த {v:.2f} வினாடியில் {second} அங்கு வந்தது.",
                                "hi": "देखा गया पोस्ट-एनक्रोचमेंट टाइम (PET) {v:.2f} सेकंड: {first} साझा बिंदु से गुज़रा और केवल {v:.2f} सेकंड बाद {second} वहाँ पहुँचा।"},
    "f_time_gap_predicted_gap": {"en": "Projected arrival times at the crossing point differed by only {v:.2f} s.",
                                 "ta": "குறுக்குப் புள்ளியை அடையும் கணிக்கப்பட்ட நேரங்களுக்கு இடையே {v:.2f} வினாடி மட்டுமே வேறுபாடு.",
                                 "hi": "क्रॉसिंग बिंदु पर पहुँचने के अनुमानित समय में केवल {v:.2f} सेकंड का अंतर था।"},
    "f_time_gap_simulated_pet": {"en": "Simulated post-encroachment time {v:.2f} s at the shared point.",
                                 "ta": "உருவகப்படுத்திய பிந்தைய-ஊடுருவல் நேரம் {v:.2f} வினாடி.",
                                 "hi": "सिम्युलेटेड पोस्ट-एनक्रोचमेंट टाइम {v:.2f} सेकंड।"},
    "f_time_gap_no_crossing": {"en": "The simulated paths never crossed during the scenario.",
                               "ta": "உருவகக் காலத்தில் பாதைகள் குறுக்கிடவே இல்லை.",
                               "hi": "सिम्युलेशन के दौरान रास्ते कभी नहीं कटे।"},
    "f_urgency": {"en": "The first road user was {v:.2f} s from the conflict point.",
                  "ta": "முதல் பயனர் மோதல் புள்ளியிலிருந்து {v:.2f} வினாடி தொலைவில் இருந்தார்.",
                  "hi": "पहला सड़क उपयोगकर्ता टकराव बिंदु से {v:.2f} सेकंड दूर था।"},
    "f_proximity_bh": {"en": "Closest separation about {v:.2f} body-heights (image-plane approximation, not metres).",
                       "ta": "குறைந்தபட்ச இடைவெளி சுமார் {v:.2f} உடல்-உயர அலகுகள் (படத் தள தோராயம், மீட்டர் அல்ல).",
                       "hi": "न्यूनतम दूरी लगभग {v:.2f} शरीर-ऊँचाई (इमेज-प्लेन अनुमान, मीटर नहीं)।"},
    "f_proximity_m": {"en": "Closest simulated separation {v:.2f} m.",
                      "ta": "உருவகப்படுத்திய குறைந்தபட்ச இடைவெளி {v:.2f} மீ.",
                      "hi": "सिम्युलेटेड न्यूनतम दूरी {v:.2f} मीटर।"},
    "f_proximity_px": {"en": "Closest separation {v:.0f} px in the image (not a physical distance).",
                       "ta": "படத்தில் குறைந்தபட்ச இடைவெளி {v:.0f} px (உண்மை தூரம் அல்ல).",
                       "hi": "छवि में न्यूनतम दूरी {v:.0f} px (वास्तविक दूरी नहीं)।"},
    "f_context": {"en": "Pedestrian context: {state}.", "ta": "பாதசாரி சூழல்: {state}.", "hi": "पैदल यात्री संदर्भ: {state}।"},
    "e_persist": {"en": "The condition persisted for {p:.1f} s across {n} analysed frames.",
                  "ta": "இந்த நிலை {n} பகுப்பாய்வு செய்யப்பட்ட சட்டகங்களில் {p:.1f} வினாடி நீடித்தது.",
                  "hi": "यह स्थिति {n} विश्लेषित फ्रेमों में {p:.1f} सेकंड तक बनी रही।"},
    "e_det": {"en": "Detector confidence {d:.0%} (raw model score, not a calibrated probability).",
              "ta": "கண்டறிதல் நம்பகத்தன்மை {d:.0%} (மாதிரியின் மூல மதிப்பு, அளவீடு செய்யப்பட்ட நிகழ்தகவு அல்ல).",
              "hi": "डिटेक्टर विश्वास {d:.0%} (मॉडल का कच्चा स्कोर, कैलिब्रेटेड प्रायिकता नहीं)।"},
    "e_rel": {"en": "Tracking reliability {r:.0%} (share of frames in which both users were actually detected).",
              "ta": "கண்காணிப்பு நம்பகத்தன்மை {r:.0%} (இருவரும் உண்மையில் கண்டறியப்பட்ட சட்டகங்களின் விகிதம்).",
              "hi": "ट्रैकिंग विश्वसनीयता {r:.0%} (जिन फ्रेमों में दोनों वास्तव में पहचाने गए उनका अनुपात)।"},
    "e_sev": {"en": "Severity score {s:.2f} / 1 and evidence confidence {c:.2f} / 1 are reported separately.",
              "ta": "தீவிர மதிப்பெண் {s:.2f} / 1, ஆதார நம்பகத்தன்மை {c:.2f} / 1 தனித்தனியாக காட்டப்படுகின்றன.",
              "hi": "गंभीरता स्कोर {s:.2f} / 1 और प्रमाण विश्वास {c:.2f} / 1 अलग-अलग बताए गए हैं।"},
    # ---- limitations ---------------------------------------------------------------------------------
    "lim_algorithmic": {"en": "This is an algorithmic classification of video, not a confirmed real-world near miss.",
                        "ta": "இது வீடியோவின் கணினி வகைப்பாடு மட்டுமே; உண்மையில் நடந்த நூலிழை தப்பல் என உறுதிப்படுத்தப்படவில்லை.",
                        "hi": "यह वीडियो का एल्गोरिदमिक वर्गीकरण है, वास्तविक बाल-बाल बचाव की पुष्टि नहीं।"},
    "lim_image_plane_distance": {"en": "Distances are image-plane approximations; a single camera cannot measure metres without calibration.",
                                 "ta": "தூரங்கள் படத் தள தோராயங்கள்; அளவீடு இல்லாமல் ஒரு கேமரா மீட்டரை அளக்க முடியாது.",
                                 "hi": "दूरियाँ इमेज-प्लेन अनुमान हैं; कैलिब्रेशन के बिना एक कैमरा मीटर नहीं माप सकता।"},
    "lim_constant_velocity_projection": {"en": "Future paths assume constant velocity over a few seconds; real users can slow down or turn.",
                                         "ta": "எதிர்கால பாதைகள் சில வினாடிகளுக்கு நிலையான வேகத்தை அனுமானிக்கின்றன; உண்மையில் வேகம் அல்லது திசை மாறலாம்.",
                                         "hi": "भविष्य के रास्ते कुछ सेकंड तक स्थिर वेग मानते हैं; असल में लोग धीमे हो सकते हैं या मुड़ सकते हैं।"},
    "lim_no_scene_zones": {"en": "No road or crossing zones were drawn, so scene context was not used.",
                           "ta": "சாலை அல்லது கடக்கும் பகுதி வரையப்படவில்லை; காட்சிச் சூழல் பயன்படுத்தப்படவில்லை.",
                           "hi": "सड़क या क्रॉसिंग क्षेत्र नहीं बनाए गए, इसलिए दृश्य संदर्भ उपयोग नहीं हुआ।"},
    "lim_reduced_visibility": {"en": "Reduced visibility lowers detection confidence.",
                               "ta": "குறைந்த காட்சித் தெளிவு கண்டறிதல் நம்பகத்தன்மையைக் குறைக்கிறது.",
                               "hi": "कम दृश्यता से पहचान का विश्वास घटता है।"},
    "lim_unstable_tracking": {"en": "Tracking was interrupted for part of the event (occlusion or missed detections).",
                              "ta": "நிகழ்வின் ஒரு பகுதியில் கண்காணிப்பு தடைபட்டது (மறைப்பு அல்லது தவறிய கண்டறிதல்).",
                              "hi": "घटना के कुछ हिस्से में ट्रैकिंग बाधित हुई (ओट या छूटी पहचान)।"},
    "lim_few_measurements": {"en": "Too few independent measurements to classify reliably.",
                             "ta": "நம்பகமாக வகைப்படுத்த போதுமான அளவீடுகள் இல்லை.",
                             "hi": "विश्वसनीय वर्गीकरण के लिए पर्याप्त माप नहीं।"},
    # ---- warnings ------------------------------------------------------------------------------------
    "warning_high": {"en": "Informational warning: slow down and expect a road user to cross ahead.",
                     "ta": "தகவல் எச்சரிக்கை: வேகத்தைக் குறைக்கவும்; முன்னால் ஒருவர் கடக்கக்கூடும்.",
                     "hi": "सूचनात्मक चेतावनी: गति कम करें, आगे कोई सड़क पार कर सकता है।"},
    "warning_medium": {"en": "Informational warning: caution, paths may cross.",
                       "ta": "தகவல் எச்சரிக்கை: கவனம், பாதைகள் குறுக்கிடலாம்.",
                       "hi": "सूचनात्मक चेतावनी: सावधान, रास्ते आपस में कट सकते हैं।"},
    "warning_low": {"en": "No action suggested; keep monitoring.", "ta": "நடவடிக்கை தேவையில்லை; தொடர்ந்து கவனிக்கவும்.",
                    "hi": "कोई कार्रवाई सुझाई नहीं गई; निगरानी जारी रखें।"},
    "warning_uncertain": {"en": "Evidence is insufficient for a reliable estimate; stay attentive.",
                          "ta": "நம்பகமான மதிப்பீட்டிற்கு ஆதாரம் போதவில்லை; கவனமாக இருக்கவும்.",
                          "hi": "विश्वसनीय अनुमान के लिए प्रमाण अपर्याप्त है; सतर्क रहें।"},
    "advisory": {"en": "ROADGUARD AI is a driver-assistance research prototype. It does not replace human judgement.",
                 "ta": "ROADGUARD AI ஒரு ஆராய்ச்சி முன்மாதிரி மட்டுமே; மனித முடிவுக்கு மாற்றாகாது.",
                 "hi": "ROADGUARD AI एक शोध प्रोटोटाइप है; यह मानवीय निर्णय की जगह नहीं लेता।"},
}


def t(key: str, lang: str = "en", **kw) -> str:
    entry = T.get(key)
    if entry is None:
        return key
    text = entry.get(lang) or entry["en"]
    return text.format(**kw) if kw else text


def direction_key(heading: float | None) -> str | None:
    if heading is None:
        return None
    return f"dir_{int(((heading % 360) + 22.5) // 45) % 8}"
