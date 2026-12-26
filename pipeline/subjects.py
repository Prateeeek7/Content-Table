"""What a creator talks about: subjects and languages, counted in post titles.

The website offers these subjects to the goal reader, so a goal can only be
turned into kinds of creators we can really recognise. The first ten are the
model's own topics (count_creators.py) and are used unchanged.
"""
from count_creators import TOPICS

# name shown in sentences: (label on a slip, words to look for in lower-case titles)
SUBJECTS = {
    "beauty and skin": ("Beauty", TOPICS["beauty and skin"]),
    "study and college": ("College", TOPICS["study and college"]),
    "travel and outdoors": ("Travel", TOPICS["travel and outdoors"]),
    "sport": ("Sport", TOPICS["sport"]),
    "fitness and health": ("Fitness", TOPICS["fitness and health"]),
    "tech": ("Tech", TOPICS["tech"]),
    "food": ("Food", TOPICS["food"]),
    "gaming": ("Gaming", TOPICS["gaming"]),
    "comedy": ("Comedy", TOPICS["comedy"]),
    "music and dance": ("Music", TOPICS["music and dance"]),
    "fashion": ("Fashion", r"\b(fashion|sarees?|dress|dresses|outfits?|lehenga|kurtis?|jewell?ery|blouse|necklace|earrings|stitching|lookbook)\b|साड़ी"),
    "weddings and mehndi": ("Wedding", r"\b(mehndi|mehandi|henna|bridal|bride|wedding|shaadi|shadi|dulhan|rangoli|nail art)\b|मेहंदी|शादी"),
    "parents and children": ("Family", r"\b(baby|babies|kids?|child|children|pregnan\w+|parenting|mother|mom|toddler|newborn|nursery)\b|बच्च|गर्भ"),
    "home and craft": ("Home", r"\b(diy|craft|crafts|decor|decoration|home tour|cleaning|organi[sz]\w+|crochet|knitting|embroidery|best out of waste)\b"),
    "cars and bikes": ("Motor", r"\b(cars?|bikes?|scooter|scooty|activa|royal enfield|bullet|pulsar|ktm|maruti|hyundai|mileage|motorcycle|auto expo)\b"),
    "money and business": ("Money", r"\b(money|business|earn|earning|share market|stock market|stocks?|trading|mutual funds?|loan|gst|invest\w*|insurance|income tax|startup|paisa)\b|बिजनेस|पैसे|पैसा"),
    "jobs and motivation": ("Career", r"\b(jobs?|career|interview|vacancy|recruitment|motivation\w*|success|inspirational)\b|नौकरी|सफलता"),
    "farming and gardens": ("Farm", r"\b(farming|farm|kheti|garden\w*|plants?|goat|dairy|tractor|kisan|terrace)\b|खेती|किसान"),
    "faith and festivals": ("Faith", r"\b(puja|pooja|mantra|bhakti|katha|mandir|temple|vrat|aarti|diwali|holi|navratri|shivratri|vastu|jyotish|rashifal|astrology)\b|मंत्र|पूजा|व्रत|राशि"),
    "pets and animals": ("Pets", r"\b(dogs?|puppy|puppies|cats?|kitten|pets?|aquarium|pigeons?|parrots?|birds?|labrador|german shepherd)\b"),
    "science and making": ("Science", r"\b(experiments?|science|physics|chemistry|biology|inventions?|electronics|arduino|circuit|robot|space)\b"),
    "stories and poetry": ("Stories", r"\b(story|stories|kahani|shayari|poetry|poem|moral)\b|कहानी|कहानियां|शायरी"),
}

# only ever used to keep creators out
ROUGH = {
    "pranks and roasts": r"\b(pranks?|roast|roasted|roasting|gone wrong|exposed)\b",
    "horror and crime": r"\b(ghosts?|horror|bhoot|bhootiya|haunted|murder|crime|killer|paranormal)\b|भूत",
    "adult content": r"\b(sexy|sex|xxx|bhabhi|kissing|bikini|item girl|suhagrat|suhagraat|condom)\b|सेक्स|भाभी",
    "politics": r"\b(modi|bjp|congress|election|elections|rahul gandhi|kejriwal|politics|parliament|yogi adityanath|lok sabha)\b|मोदी|चुनाव",
    "betting": r"\b(teen patti|satta|matka|betting|rummy|casino|lottery|dream11)\b|सट्टा",
    "alcohol and smoking": r"\b(alcohol|whisky|whiskey|beer|vodka|rum|daru|sharab|hookah|vape|cigarettes?|weed|smoking)\b|शराब|दारू",
}

LANGUAGES = {
    "Hindi": r"\bhindi\b|हिंदी|हिन्दी",                   # plus Devanagari titles that do not say Marathi or Nepali
    "Marathi": r"\bmarathi\b|मराठी|आहे",
    "Tamil": r"\btamil\b|[\x{0b80}-\x{0bff}]",
    "Telugu": r"\btelugu\b|[\x{0c00}-\x{0c7f}]",
    "Malayalam": r"\bmalayalam\b|[\x{0d00}-\x{0d7f}]",
    "Kannada": r"\bkannada\b|[\x{0c80}-\x{0cff}]",
    "Bengali": r"\b(bengali|bangla)\b|[\x{0980}-\x{09ff}]",
    "Gujarati": r"\bgujarati\b|[\x{0a80}-\x{0aff}]",
    "Punjabi": r"\bpunjabi\b|[\x{0a00}-\x{0a7f}]",
}
DEVANAGARI = r"[\x{0900}-\x{097f}]"

# Names that mean a company, label or cartoon maker rather than a person (added to the rule in count_creators.py after reading the list)
MORE_COMPANIES = r"entertain|nursery|rhyme|cartoon|toons|\bkids|kids\b|kidsone|discovery|shemaroo|hungama|movieclips|songs|institute|store\b|company|cartoq|iqlik|digital gurukul|official channel"
