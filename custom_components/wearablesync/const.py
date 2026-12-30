"""Costanti per WearableSync (Unofficial)."""

DOMAIN = "wearablesync"
DB_FILENAME = "wearablesync_archive.db"
DEFAULT_SCAN_INTERVAL = 10  # minuti
DEFAULT_BACKFILL_DAYS = 365

CONF_PROVIDER = "provider"
CONF_ALIAS = "alias"
PROVIDER_ZEPP = "zepp"
CONF_AUTH_METHOD = "auth_method"
CONF_EMAIL = "email"
CONF_PASSWORD = "password"
CONF_USER_ID = "user_id"
CONF_APP_TOKEN = "app_token"
CONF_HOST = "host"
CONF_SCAN_INTERVAL = "scan_interval"
CONF_BACKFILL_DAYS = "backfill_days"

AUTH_EMAIL = "email"
AUTH_TOKEN = "token"

CANDIDATE_HOSTS: tuple[str, ...] = (
    "api-mifit-de2.huami.com",
    "api-mifit-de.huami.com",
    "api-mifit-us3.zepp.com",
    "api-mifit.huami.com",
    "api-mifit-eu2.zepp.com",
    "api-mifit-cn2.huami.com",
)

HEADERS_BASE = {
    "appname": "com.huami.midong",
    "appPlatform": "web",
    "User-Agent": "Zepp/8.5.3-play (Android)",
}

PRODUCT_MODELS: dict[int | str, str] = {
    68: "Smart Scale",
    100: "Amazfit T-Rex Ultra",
    120: "Amazfit GTR 4",
    121: "Amazfit GTR 4",
    122: "Amazfit GTS 4",
    124: "Amazfit Cheetah Pro",
    125: "Amazfit Cheetah (Round)",
    126: "Amazfit Cheetah (Square)",
    127: "Amazfit Active",
    128: "Amazfit Active Edge",
    129: "Amazfit Bip 5",
    130: "Amazfit Balance",
    133: "Amazfit T-Rex 3",
    134: "Amazfit Bip 5 Unity",
    136: "Amazfit Active 2 (Round)",
    146: "Amazfit Balance 2",
    149: "Amazfit Bip 6",
    155: "Amazfit Bip 6",
    156: "Amazfit Active 2 (Square)",
    161: "Amazfit T-Rex 3 Pro (48mm)",
    163: "Amazfit T-Rex 3 Pro (44mm)",
    165: "Amazfit Active Max",
    166: "Amazfit T-Rex Ultra 2",
    167: "Amazfit Active 3 Premium",
    168: "Amazfit Cheetah 2 Pro",
    # Mappatura codici hardware
    "W2321": "Amazfit Helio Ring",
    "A2003": "Amazfit Smart Scale",
}

PROVIDER_XIAOMI = "xiaomi"
CONF_XIAOMI_SECURITY = "ssecurity"
CONF_XIAOMI_REGION = "region"
CONF_XIAOMI_PASS_TOKEN = "pass_token"

XIAOMI_HOSTS: dict[str, str] = {
    "de": "de.hlth.io.mi.com",
    "us": "us.hlth.io.mi.com",
    "sg": "sg.hlth.io.mi.com",
    "ru": "ru.hlth.io.mi.com",
    "in": "in.hlth.io.mi.com",
    "cn": "hlth.io.mi.com",
}

XIAOMI_MODELS: dict[str, str] = {
    # Xiaomi Watch S series
    "xiaomi.watch.s3": "Xiaomi Watch S3",
    "xiaomi.watch.s4": "Xiaomi Watch S4",
    "xiaomi.watch.s4.41mm": "Xiaomi Watch S4 41mm",
    "xiaomi.watch.s4.sport": "Xiaomi Watch S4 Sport",
    "xiaomi.watch.s5": "Xiaomi Watch S5",
    "xiaomi.watch.s5.41mm": "Xiaomi Watch S5 41mm",
    # Xiaomi Watch numbered series
    "xiaomi.watch.2": "Xiaomi Watch 2",
    "xiaomi.watch.2.pro": "Xiaomi Watch 2 Pro",
    "xiaomi.watch.5": "Xiaomi Watch 5",
    # Xiaomi Smart Band series (incl. Active & Pro)
    "xiaomi.band.8": "Xiaomi Smart Band 8",
    "xiaomi.band.8.pro": "Xiaomi Smart Band 8 Pro",
    "xiaomi.band.9": "Xiaomi Smart Band 9",
    "xiaomi.band.9.pro": "Xiaomi Smart Band 9 Pro",
    "xiaomi.band.9.active": "Xiaomi Smart Band 9 Active",
    "xiaomi.band.10": "Xiaomi Smart Band 10",
    "xiaomi.band.10.pro": "Xiaomi Smart Band 10 Pro",
    "xiaomi.band.11": "Xiaomi Smart Band 11",
    "xiaomi.band.11.active": "Xiaomi Smart Band 11 Active",
    # Redmi Watch series (incl. Active & Lite)
    "redmi.watch.3.active": "Redmi Watch 3 Active",
    "redmi.watch.4": "Redmi Watch 4",
    "redmi.watch.5": "Redmi Watch 5",
    "redmi.watch.5.active": "Redmi Watch 5 Active",
    "redmi.watch.5.lite": "Redmi Watch 5 Lite",
    "redmi.watch.6": "Redmi Watch 6",
    "redmi.watch.6.active": "Redmi Watch 6 Active",
    "redmi.watch.6.lite": "Redmi Watch 6 Lite",
}

PROVIDER_GARMIN = "garmin"
CONF_GARMIN_IS_CN = "is_cn"

SPORT_TYPE_OTHER = 999

GARMIN_SPORT_MAP: dict[str, int] = {
    "badminton": 92,
    "running": 1,
    "street_running": 1,
    "track_running": 29,
    "trail_running": 7,
    "treadmill_running": 3,
    "walking": 6,
    "casual_walking": 6,
    "hiking": 22,
    "mountaineering": 20,
    "cycling": 9,
    "road_biking": 211,
    "gravel_cycling": 208,
    "indoor_cycling": 10,
    "virtual_ride": 10,
    "mountain_biking": 47,
    "e_bike_fitness": 206,
    "lap_swimming": 14,
    "open_water_swimming": 15,
    "strength_training": 40,
    "indoor_cardio": 24,
    "hiit": 49,
    "elliptical": 12,
    "stair_climbing": 108,
    "yoga": 60,
    "pilates": 61,
    "rowing": 141,
    "indoor_rowing": 23,
    "tennis": 17,
    "padel": 216,
    "skiing": 11,
    "resort_skiing": 43,
    "snowboarding": 42,
    "cross_country_skiing": 46,
}


SPORT_TYPES: dict[int, str] = {
    SPORT_TYPE_OTHER: "Other",
    1: "Outdoor Running",
    2: "Walking",
    3: "Treadmill",
    4: "Outdoor Cycling",
    5: "Pool Swimming",
    6: "Walking",
    7: "Trail Running",
    8: "Indoor walking",
    9: "Outdoor Cycling",
    10: "Indoor Cycling",
    11: "Skiing",
    12: "Elliptical",
    13: "Rock Climbing",
    14: "Pool Swimming",
    15: "Open Water Swimming",
    16: "Free Training",
    17: "Tennis",
    18: "Soccer",
    19: "American Football",
    20: "Mountaineering",
    21: "Jump Rope",
    22: "Outdoor Hiking",
    23: "Rowing machine",
    24: "Indoor Fitness",
    25: "Sailing / Surfing",
    26: "Boxing",
    28: "Basketball",
    29: "Track Running",
    30: "Table Tennis",
    33: "Stair Stepper",
    35: "Aerobics",
    38: "Core Training",
    40: "Strength Training",
    41: "Curling",
    42: "Snowboarding",
    43: "Downhill Skiing",
    44: "Outdoor Skating",
    45: "Indoor Skating",
    46: "Cross-Country Skiing",
    47: "Mountain Biking",
    48: "BMX",
    49: "HIIT",
    50: "Core Training",
    51: "Mixed Aerobics",
    52: "Strength Training",
    53: "Stretching",
    54: "Floor Climber",
    55: "Flexibility",
    57: "Step Training",
    58: "Stepping",
    59: "Gymnastics",
    60: "Yoga",
    61: "Pilates",
    62: "Surfing",
    63: "Hunting",
    64: "Fishing",
    65: "Sailing",
    66: "Outdoor Boating",
    67: "Skateboarding",
    68: "Stand Up Paddleboarding (SUP)",
    69: "Roller Skating",
    70: "Rock Climbing",
    71: "Ballet",
    72: "Belly Dance",
    73: "Square Dance",
    78: "Cricket",
    79: "Baseball",
    80: "Bowling",
    81: "Squash",
    82: "Rugby",
    83: "Golf",
    84: "Golf Swing",
    85: "Basketball",
    86: "Softball",
    87: "Gateball",
    88: "Volleyball",
    89: "Table Tennis",
    90: "Hockey",
    91: "Handball",
    92: "Badminton",
    93: "Archery",
    94: "Equestrian",
    95: "Fencing",
    96: "Karate",
    97: "Boxing",
    98: "Judo",
    105: "Skiing",
    106: "Kitesurfing",
    108: "Stair Climbing",
    109: "Aerobics",
    110: "Orienteering",
    111: "Group Calisthenics",
    114: "Kickboxing",
    115: "Hula Hoop",
    116: "Frisbee",
    117: "Darts",
    118: "Kite Flying",
    119: "Tug of War",
    120: "Shuttlecock",
    121: "Beach Soccer",
    122: "Beach Volleyball",
    123: "Drifting",
    124: "Motorboating",
    125: "Snowmobiling",
    126: "Sledding",
    127: "Ski Orienteering",
    128: "Biathlon",
    129: "Parkour",
    130: "Cross Training",
    131: "Race Walking",
    137: "Off-Road Motorcycling",
    138: "Dragon Boat",
    139: "Water Skiing",
    140: "Kayaking",
    141: "Rowing",
    142: "Polo",
    143: "Spinning",
    144: "Air Walker",
    145: "Racquetball",
    149: "Horizontal Bar",
    150: "Parallel Bars",
    151: "Billiards",
    152: "Sepak Takraw",
    153: "Dodgeball",
    154: "Water Polo",
    155: "Finswimming",
    156: "Synchronized Swimming",
    157: "Snorkeling",
    158: "Ice Hockey",
    159: "Swing",
    160: "Shuffleboard",
    161: "Foosball",
    162: "Shuttlecock",
    163: "Motion Sensing Game",
    164: "Indoor Soccer",
    167: "Battle Rope",
    169: "Footbag",
    170: "Lawn Bowls",
    171: "Pelota",
    172: "Flowriding",
    178: "Snowshoeing",
    184: "Bouldering",
    188: "Floorball",
    189: "Esports",
    190: "ATV",
    192: "Park Running",
    194: "Indoor Rock Climbing",
    195: "Ski Mountaineering",
    200: "Wakesurfing",
    203: "Ultramarathon",
    204: "Pickleball",
    206: "E-Bike",
    207: "E-MTB",
    208: "Gravel Cycling",
    209: "Bike Commuting",
    210: "Bike Touring",
    211: "Road Cycling",
    212: "Cyclocross",
    214: "HYROX Race",
    215: "Dog Walking",
    216: "Padel",
    219: "SkiErg",
    222: "HYROX Training",
    225: "Rucking",
    226: "Hybrid Training",
}

CAP_WORKOUTS = "workouts"
CAP_GEARS = "gears"
CAP_SCALE = "scale"
CAP_STEPS = "steps"
CAP_SLEEP = "sleep"
CAP_HRV_RMSSD = "hrv_rmssd"
CAP_HRV_SDNN = "hrv_sdnn"
CAP_BIOCHARGE = "biocharge"
CAP_STRESS = "stress"
CAP_PAI = "pai"
CAP_SPO2 = "spo2"
CAP_READINESS = "readiness"
CAP_SKIN_TEMP = "skin_temp"
CAP_EMOTION = "emotion"
CAP_LACTATE = "lactate"

STRENGTH_EXERCISES = {
    0: {"name": "Free Set", "primary": [], "secondary": []},
}