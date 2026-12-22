// Shared, type-aware search vocabulary and provider mappings.
// The browser renders these lists and the server uses the same aliases to map
// selected filters to real catalogue queries.

export type SearchKind = "anime" | "manga" | "book" | "paper" | "movie" | "series";
export type SearchSort =
  | "relevance"
  | "score"
  | "popular"
  | "newest"
  | "oldest"
  | "title";
export type SearchOptions = {
  genre?: string;
  lang?: string;
  decade?: string;
  sort?: string;
  author?: string;
  avail?: string;
};

export type GenreConcept = {
  name: string;
  key: string;
  aliases?: string[];
  /** Kitsu category slug (anime and manga metadata). */
  kitsu?: string;
  /** MangaDex tag UUID. */
  mangaDexTag?: string;
  /** MangaDex publicationDemographic value. */
  mangaDexDemographic?: string;
  /** MangaDex originalLanguage value (ko / zh). */
  mangaDexLanguage?: string;
  /** Open Library / Gutendex subject or topic phrase. */
  subject?: string;
};

export const searchKindLabels: Record<SearchKind, string> = {
  anime: "Anime",
  manga: "Manga",
  book: "Books",
  paper: "Research",
  movie: "Movies",
  series: "Series",
};

export function normalizeSearchText(value: unknown) {
  return String(value ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

const concept = (
  name: string,
  key: string,
  extra: Omit<GenreConcept, "name" | "key"> = {},
): GenreConcept => ({ name, key, ...extra });

const GENRE_CONCEPTS: GenreConcept[] = [
  // Core genres shared by anime, manga and screen media.
  concept("Action", "action", {
    kitsu: "action",
    mangaDexTag: "391b0423-d847-456f-aff0-8b0cfc03066b",
    subject: "action",
  }),
  concept("Adventure", "adventure", {
    kitsu: "adventure",
    mangaDexTag: "87cc87cd-a395-47af-b27a-93258283bbc6",
    subject: "adventure",
  }),
  concept("Comedy", "comedy", {
    kitsu: "comedy",
    mangaDexTag: "4d32cc48-9f00-4cca-9b5a-a839f0764984",
    subject: "comedy",
  }),
  concept("Drama", "drama", {
    kitsu: "drama",
    mangaDexTag: "b9af3a63-f058-46de-a9a0-e0c13906197a",
    subject: "drama",
  }),
  concept("Fantasy", "fantasy", {
    kitsu: "fantasy",
    mangaDexTag: "cdc58593-87dd-415e-bbc0-2ec27bf404cc",
    subject: "fantasy",
  }),
  concept("Horror", "horror", {
    kitsu: "horror",
    mangaDexTag: "cdad7e68-1419-41dd-bdce-27753074a640",
    subject: "horror",
  }),
  concept("Mystery", "mystery", {
    kitsu: "mystery",
    mangaDexTag: "ee968100-4191-4968-93d3-f82d72be7e46",
    subject: "mystery",
  }),
  concept("Romance", "romance", {
    kitsu: "romance",
    mangaDexTag: "423e2eae-a7a2-4a8b-ac03-a8351462d71d",
    subject: "romance",
  }),
  concept("Sci-Fi", "sci-fi", {
    aliases: ["Science Fiction", "SciFi", "Sci Fi"],
    kitsu: "science-fiction",
    mangaDexTag: "256c8bd9-4904-4360-bf4f-508a76d67183",
    subject: "science fiction",
  }),
  concept("Slice of Life", "slice-of-life", {
    kitsu: "slice-of-life",
    mangaDexTag: "e5301a23-ebd9-49dd-a0cb-2add944c7fe9",
    subject: "slice of life",
  }),
  concept("Sports", "sports", {
    kitsu: "sports",
    mangaDexTag: "69964a64-2f90-4d33-beeb-f3ed2875eb4c",
    subject: "sports",
  }),
  concept("Supernatural", "supernatural", {
    kitsu: "supernatural",
    mangaDexTag: "eabc5b4c-6aff-42f3-b657-3e90cbd00b75",
    subject: "supernatural",
  }),
  concept("Thriller", "thriller", {
    kitsu: "thriller",
    mangaDexTag: "07251805-a27e-4d59-b488-f0bfbec15168",
    subject: "thriller",
  }),
  concept("Ecchi", "ecchi", { kitsu: "ecchi", subject: "ecchi" }),
  concept("Historical", "historical", {
    kitsu: "historical",
    mangaDexTag: "33771934-028e-4cb3-8744-691e866a923e",
    subject: "historical",
  }),
  concept("Psychological", "psychological", {
    kitsu: "psychological",
    mangaDexTag: "3b60b75c-a2d7-4860-ab56-05f391bb889c",
    subject: "psychological",
  }),
  concept("Isekai", "isekai", {
    kitsu: "isekai",
    mangaDexTag: "ace04997-f6bd-436e-b261-779182193d3d",
    subject: "isekai",
  }),
  concept("Reincarnation", "reincarnation", {
    mangaDexTag: "0bc90acb-ccc1-44ca-a34a-b9f3a73259d0",
    subject: "reincarnation",
  }),
  concept("Mecha", "mecha", {
    kitsu: "mecha",
    mangaDexTag: "50880a9d-5440-4732-9afb-8f457127e836",
    subject: "mecha",
  }),
  concept("Martial Arts", "martial-arts", {
    kitsu: "martial-arts",
    mangaDexTag: "799c202e-7daa-44eb-9cf7-8a3c0441531e",
    subject: "martial arts",
  }),
  concept("School Life", "school-life", {
    kitsu: "school-life",
    mangaDexTag: "caaa44eb-cd40-4177-b930-79d3ef2afe87",
    subject: "school life",
  }),
  concept("Music", "music", {
    kitsu: "music",
    mangaDexTag: "f42fbf9e-188a-447b-9fdc-f19dc1e4d685",
    subject: "music",
  }),
  concept("Military", "military", {
    kitsu: "military",
    mangaDexTag: "ac72833b-c4e9-4878-b9db-6c8a4a99444a",
    subject: "military",
  }),
  concept("Super Power", "super-power", {
    kitsu: "super-power",
    subject: "super power",
  }),
  concept("Space", "space", { kitsu: "space", subject: "space" }),
  concept("Vampire", "vampire", {
    aliases: ["Vampires"],
    kitsu: "vampire",
    mangaDexTag: "d7d1730f-6eb0-4ba6-9437-602cac38664c",
    subject: "vampires",
  }),
  concept("Harem", "harem", {
    kitsu: "harem",
    mangaDexTag: "aafb99c1-7f60-43fa-b75f-fc9502ce29c7",
    subject: "harem",
  }),
  concept("Reverse Harem", "reverse-harem", {
    kitsu: "reverse-harem",
    mangaDexTag: "65761a2a-415e-47f3-bef2-a9dababba7a6",
    subject: "reverse harem",
  }),
  concept("Detective", "detective", {
    kitsu: "detective",
    subject: "detective",
  }),
  concept("Parody", "parody", {
    kitsu: "parody",
    subject: "parody",
  }),
  concept("Samurai", "samurai", {
    kitsu: "samurai",
    mangaDexTag: "81183756-1453-4c81-aa9e-f6e1b63be016",
    subject: "samurai",
  }),
  concept("Demons", "demons", {
    aliases: ["Demon"],
    kitsu: "demon",
    mangaDexTag: "39730448-9a5f-48a2-85b0-a70db87b1233",
    subject: "demons",
  }),
  concept("Ghosts", "ghosts", {
    aliases: ["Ghost"],
    kitsu: "ghost",
    mangaDexTag: "3bb26d85-09d5-4d2e-880c-c34b974339e9",
    subject: "ghosts",
  }),
  concept("Ninja", "ninja", {
    kitsu: "ninja",
    mangaDexTag: "489dd859-9b61-4c37-af75-5b18e88daafc",
    subject: "ninja",
  }),
  concept("Time Travel", "time-travel", {
    kitsu: "time-travel",
    mangaDexTag: "292e862b-2d17-4062-90a2-0356caa4ae27",
    subject: "time travel",
  }),
  concept("Virtual Reality", "virtual-reality", {
    kitsu: "virtual-reality",
    mangaDexTag: "8c86611e-fab7-4986-9dec-d1a2f44acdd5",
    subject: "virtual reality",
  }),
  concept("Post-Apocalyptic", "post-apocalyptic", {
    aliases: ["Post Apocalyptic", "Post Apocalypse"],
    kitsu: "post-apocalypse",
    mangaDexTag: "9467335a-1b83-4497-9231-765337a00b96",
    subject: "post-apocalyptic",
  }),
  concept("Dystopia", "dystopia", {
    aliases: ["Dystopian"],
    kitsu: "dystopia",
    subject: "dystopia",
  }),
  concept("Crime", "crime", {
    kitsu: "crime",
    mangaDexTag: "5ca48985-9a9d-4bd8-be29-80dc0303db72",
    subject: "crime",
  }),
  concept("Survival", "survival", {
    mangaDexTag: "5fff9cde-849c-4d78-aab0-0d52b2ee1d25",
    subject: "survival",
  }),
  concept("Medical", "medical", {
    mangaDexTag: "c8cbe35b-1b2b-4a3f-9c37-db84c4514856",
    subject: "medical",
  }),
  concept("Gender Bender", "gender-bender", {
    aliases: ["Genderswap"],
    kitsu: "gender-bender",
    mangaDexTag: "2bd2e8d0-f146-434a-9b51-fc9ff2c5fe6a",
    subject: "gender bender",
  }),
  concept("Crossdressing", "crossdressing", {
    aliases: ["Cross Dressing"],
    kitsu: "cross-dressing",
    mangaDexTag: "9ab53f92-3eed-4e9b-903a-917c86035ee3",
    subject: "crossdressing",
  }),
  concept("Magical Girls", "magical-girls", {
    aliases: ["Magical Girl", "Mahou Shoujo"],
    kitsu: "magical-girl",
    mangaDexTag: "81c836c9-914a-4eca-981a-560dad663e73",
    subject: "magical girls",
  }),
  concept("Dark Fantasy", "dark-fantasy", {
    kitsu: "dark-fantasy",
    subject: "dark fantasy",
  }),
  concept("High Fantasy", "high-fantasy", {
    kitsu: "high-fantasy",
    subject: "high fantasy",
  }),
  concept("Coming of Age", "coming-of-age", {
    aliases: ["Coming-of-Age"],
    kitsu: "coming-of-age",
    subject: "coming of age",
  }),
  concept("Cooking", "cooking", {
    aliases: ["Gourmet", "Food"],
    kitsu: "cooking",
    mangaDexTag: "ea2bc92d-1c26-4930-9b7c-d5c0dc1b6869",
    subject: "cooking",
  }),
  concept("Superhero", "superhero", {
    kitsu: "superhero",
    mangaDexTag: "7064a261-a137-4d3a-8848-2d385de3a99c",
    subject: "superhero",
  }),
  concept("Police", "police", {
    aliases: ["Cops"],
    kitsu: "cops",
    mangaDexTag: "df33b754-73a3-4c54-80e6-1a74a8058539",
    subject: "police",
  }),
  concept("Mafia", "mafia", {
    kitsu: "mafia",
    mangaDexTag: "85daba54-a71c-4554-8a28-9901a8b0afad",
    subject: "mafia",
  }),
  concept("Zombies", "zombies", {
    aliases: ["Zombie"],
    kitsu: "zombie",
    mangaDexTag: "631ef465-9aba-4afb-b0fc-ea10efe274a8",
    subject: "zombies",
  }),
  concept("Aliens", "aliens", {
    aliases: ["Alien"],
    kitsu: "alien",
    mangaDexTag: "e64f6742-c834-471d-8d72-dd51fc02b835",
    subject: "aliens",
  }),
  concept("Monsters", "monsters", {
    mangaDexTag: "36fd93ea-e8b8-445e-b836-358f02b3d33d",
    subject: "monsters",
  }),
  concept("Office Workers", "office-workers", {
    kitsu: "working-life",
    mangaDexTag: "92d6d951-ca5e-429c-ac78-451071cbf064",
    subject: "office workers",
  }),
  concept("Video Games", "video-games", {
    mangaDexTag: "9438db5a-7e2a-4ac0-b39e-e0d95a34b8a8",
    subject: "video games",
  }),
  concept("Philosophical", "philosophical", {
    mangaDexTag: "b1e97889-25b4-4258-b28b-cd7f4d28ea9b",
    subject: "philosophy",
  }),
  concept("Tragedy", "tragedy", {
    mangaDexTag: "f8f62932-27da-4fe4-8ee1-6779a8c5edba",
    subject: "tragedy",
  }),
  concept("Wuxia", "wuxia", {
    mangaDexTag: "acc803a4-c95a-4c22-86fc-eb6b582d82a2",
    subject: "wuxia",
  }),
  concept("Villainess", "villainess", {
    mangaDexTag: "d14322ac-4d6f-4e9b-afd9-629d5f4d8a41",
    subject: "villainess",
  }),
  concept("Delinquents", "delinquents", {
    aliases: ["Delinquent"],
    kitsu: "delinquent",
    mangaDexTag: "da2d50ca-3018-4cc0-ac7a-6b7d472a29ea",
    subject: "delinquents",
  }),
  concept("Boys' Love", "boys-love", {
    aliases: ["Boys Love", "Yaoi", "Shounen Ai", "BL"],
    kitsu: "yaoi",
    mangaDexTag: "5920b825-4181-4a17-beeb-9918b0ff7a30",
    subject: "boys love",
  }),
  concept("Girls' Love", "girls-love", {
    aliases: ["Girls Love", "Yuri", "Shoujo Ai", "GL"],
    kitsu: "shoujo-ai",
    mangaDexTag: "a3c67850-4684-404e-9b7f-c69850ee5da6",
    subject: "girls love",
  }),
  // Manga demographics and formats.
  concept("Seinen", "seinen", {
    kitsu: "seinen",
    mangaDexDemographic: "seinen",
    subject: "seinen",
  }),
  concept("Shounen", "shounen", {
    aliases: ["Shonen"],
    kitsu: "shounen",
    mangaDexDemographic: "shounen",
    subject: "shounen",
  }),
  concept("Shoujo", "shoujo", {
    aliases: ["Shojo"],
    kitsu: "shoujo",
    mangaDexDemographic: "shoujo",
    subject: "shoujo",
  }),
  concept("Josei", "josei", {
    kitsu: "josei",
    mangaDexDemographic: "josei",
    subject: "josei",
  }),
  concept("Kids", "kids", { kitsu: "kids", subject: "juvenile" }),
  concept("Manhwa", "manhwa", {
    aliases: ["Korean Comics"],
    mangaDexLanguage: "ko",
    subject: "manhwa",
  }),
  concept("Manhua", "manhua", {
    aliases: ["Chinese Comics"],
    mangaDexLanguage: "zh",
    subject: "manhua",
  }),
  concept("Webtoon", "webtoon", {
    aliases: ["Web Comic", "Long Strip"],
    mangaDexTag: "3e2b8dae-350e-4ab8-a8ce-016e844b9f0d",
    subject: "webtoon",
  }),
  concept("4-Koma", "4-koma", {
    aliases: ["Yonkoma", "Four Koma"],
    mangaDexTag: "b11fda93-8f1d-4bef-b2ed-8803d3733170",
    subject: "4-koma",
  }),
  concept("Oneshot", "oneshot", {
    aliases: ["One-shot", "One Shot"],
    mangaDexTag: "0234a31e-a729-4e28-9d6a-3f87c4966b9e",
    subject: "short stories",
  }),
  concept("Award Winning", "award-winning", {
    mangaDexTag: "0a39b5a1-b235-4886-a747-1d05d216532d",
    subject: "award winning",
  }),

  // Book and non-fiction topics.
  concept("Fiction", "fiction", { subject: "fiction" }),
  concept("Classics", "classics", {
    aliases: ["Classic", "Classic Literature", "Classical Literature"],
    subject: "classic literature",
  }),
  concept("Historical Fiction", "historical-fiction", {
    subject: "historical fiction",
  }),
  concept("Poetry", "poetry", { subject: "poetry" }),
  concept("Short Stories", "short-stories", {
    aliases: ["Anthologies"],
    subject: "short stories",
  }),
  concept("Satire", "satire", { subject: "satire" }),
  concept("Magical Realism", "magical-realism", {
    subject: "magical realism",
  }),
  concept("Gothic", "gothic", { subject: "gothic fiction" }),
  concept("Western", "western", { aliases: ["Westerns"], subject: "western" }),
  concept("War", "war", { subject: "war" }),
  concept("Mythology", "mythology", { subject: "mythology" }),
  concept("Folklore", "folklore", { subject: "folklore" }),
  concept("Comics", "comics", {
    aliases: ["Comic Books"],
    subject: "comic books, strips",
  }),
  concept("Graphic Novel", "graphic-novel", {
    aliases: ["Graphic Novels"],
    subject: "graphic novels",
  }),
  concept("Biography", "biography", { subject: "biography" }),
  concept("Autobiography", "autobiography", { subject: "autobiography" }),
  concept("Memoir", "memoir", { aliases: ["Memoirs"], subject: "memoir" }),
  concept("Philosophy", "philosophy", { subject: "philosophy" }),
  concept("Self-Help", "self-help", {
    aliases: ["Self Help"],
    subject: "self-help",
  }),
  concept("Business", "business", { subject: "business" }),
  concept("Economics", "economics", { subject: "economics" }),
  concept("History", "history", { subject: "history" }),
  concept("Politics", "politics", {
    aliases: ["Political Science"],
    subject: "politics",
  }),
  concept("Science", "science", { subject: "science" }),
  concept("Mathematics", "mathematics", {
    aliases: ["Maths", "Math"],
    subject: "mathematics",
  }),
  concept("Technology", "technology", { subject: "technology" }),
  concept("Computer Science", "computer-science", {
    aliases: ["Computing", "Computer Science Books"],
    subject: "computer science",
  }),
  concept("Engineering", "engineering", { subject: "engineering" }),
  concept("Medicine", "medicine", { subject: "medicine" }),
  concept("Law", "law", { subject: "law" }),
  concept("Education", "education", { subject: "education" }),
  concept("Religion", "religion", { subject: "religion" }),
  concept("Spirituality", "spirituality", { subject: "spirituality" }),
  concept("Art", "art", { subject: "art" }),
  concept("Photography", "photography", { subject: "photography" }),
  concept("Travel", "travel", { subject: "travel" }),
  concept("Language", "language", {
    aliases: ["Linguistics", "Language Learning"],
    subject: "language",
  }),
  concept("Reference", "reference", { subject: "reference" }),
  concept("Essays", "essays", { subject: "essays" }),
  concept("Literary Criticism", "literary-criticism", {
    subject: "literary criticism",
  }),
  concept("Nature", "nature", { subject: "nature" }),
  concept("Environment", "environment", {
    aliases: ["Environmental Studies"],
    subject: "environment",
  }),
  concept("Sociology", "sociology", { subject: "sociology" }),
  concept("Anthropology", "anthropology", { subject: "anthropology" }),
  concept("Culture", "culture", { aliases: ["Cultural Studies"], subject: "culture" }),
  concept("LGBTQ+", "lgbtq", {
    aliases: ["LGBT", "LGBTQ", "Queer Studies"],
    subject: "lgbt",
  }),
  concept("Feminism", "feminism", { subject: "feminism" }),
  concept("True Crime", "true-crime", { subject: "true crime" }),
  concept("Young Adult", "young-adult", { subject: "young adult fiction" }),
  concept("Children's", "children", {
    aliases: ["Childrens", "Juvenile Fiction", "Kids Books"],
    subject: "juvenile fiction",
  }),

  // Research fields and cross-disciplinary topics.
  concept("Artificial Intelligence", "artificial-intelligence", {
    subject: "artificial intelligence",
  }),
  concept("Machine Learning", "machine-learning", {
    subject: "machine learning",
  }),
  concept("Deep Learning", "deep-learning", { subject: "deep learning" }),
  concept("Computer Vision", "computer-vision", { subject: "computer vision" }),
  concept("Natural Language Processing", "nlp", {
    aliases: ["NLP"],
    subject: "natural language processing",
  }),
  concept("Robotics", "robotics", { subject: "robotics" }),
  concept("Cybersecurity", "cybersecurity", {
    aliases: ["Cyber Security", "Computer Security"],
    subject: "cybersecurity",
  }),
  concept("Software Engineering", "software-engineering", {
    subject: "software engineering",
  }),
  concept("Data Science", "data-science", { subject: "data science" }),
  concept("Algorithms", "algorithms", { subject: "algorithms" }),
  concept("Distributed Systems", "distributed-systems", {
    subject: "distributed systems",
  }),
  concept("Physics", "physics", { subject: "physics" }),
  concept("Quantum Physics", "quantum-physics", {
    aliases: ["Quantum Mechanics"],
    subject: "quantum physics",
  }),
  concept("Astrophysics", "astrophysics", { subject: "astrophysics" }),
  concept("Chemistry", "chemistry", { subject: "chemistry" }),
  concept("Materials Science", "materials-science", {
    subject: "materials science",
  }),
  concept("Statistics", "statistics", { subject: "statistics" }),
  concept("Energy", "energy", { subject: "energy" }),
  concept("Climate Change", "climate-change", {
    aliases: ["Climate", "Global Warming"],
    subject: "climate change",
  }),
  concept("Earth Science", "earth-science", {
    aliases: ["Geology", "Geography"],
    subject: "earth science",
  }),
  concept("Astronomy", "astronomy", { subject: "astronomy" }),
  concept("Biology", "biology", { subject: "biology" }),
  concept("Genetics", "genetics", { subject: "genetics" }),
  concept("Neuroscience", "neuroscience", { subject: "neuroscience" }),
  concept("Public Health", "public-health", { subject: "public health" }),
  concept("Psychology", "psychology", { subject: "psychology" }),
  concept("Ecology", "ecology", { subject: "ecology" }),
  concept("Agriculture", "agriculture", { subject: "agriculture" }),
  concept("Finance", "finance", { subject: "finance" }),
  concept("Literature", "literature", {
    aliases: ["Literary Studies"],
    subject: "literature",
  }),
  concept("Geography", "geography", { subject: "geography" }),

  // Screen-specific genres.
  concept("Animation", "animation", {
    aliases: ["Animated"],
    kitsu: "animation",
    subject: "animation",
  }),
  concept("Documentary", "documentary", { subject: "documentary" }),
  concept("Family", "family", { subject: "family" }),
  concept("Film-Noir", "film-noir", {
    aliases: ["Film Noir"],
    subject: "film noir",
  }),
  concept("Reality-TV", "reality-tv", {
    aliases: ["Reality TV", "Reality"],
    subject: "reality tv",
  }),
  concept("Talk-Show", "talk-show", {
    aliases: ["Talk Show"],
    subject: "talk show",
  }),
  concept("Game-Show", "game-show", {
    aliases: ["Game Show"],
    subject: "game show",
  }),
  concept("Short", "short", { aliases: ["Shorts"], subject: "short film" }),
  concept("Musical", "musical", { aliases: ["Musicals"], subject: "musical" }),
  concept("Disaster", "disaster", { subject: "disaster" }),
  concept("Heist", "heist", { subject: "heist" }),
  concept("Spy", "spy", { aliases: ["Espionage"], subject: "spy" }),
  concept("Dark Comedy", "dark-comedy", {
    aliases: ["Black Comedy"],
    subject: "dark comedy",
  }),
];

export const GENRE_CONCEPT_LIST = GENRE_CONCEPTS;

export const KIND_GENRE_GROUPS: Record<
  SearchKind,
  { label: string; genres: string[] }[]
> = {
  anime: [
    {
      label: "Genres",
      genres: [
        "Action",
        "Adventure",
        "Comedy",
        "Drama",
        "Fantasy",
        "Horror",
        "Mystery",
        "Romance",
        "Sci-Fi",
        "Slice of Life",
        "Sports",
        "Supernatural",
        "Thriller",
        "Ecchi",
      ],
    },
    {
      label: "Themes & settings",
      genres: [
        "Historical",
        "Psychological",
        "Isekai",
        "Mecha",
        "Martial Arts",
        "School Life",
        "Music",
        "Military",
        "Super Power",
        "Space",
        "Vampire",
        "Harem",
        "Reverse Harem",
        "Detective",
        "Parody",
        "Samurai",
        "Demons",
        "Ghosts",
        "Ninja",
        "Time Travel",
        "Virtual Reality",
        "Post-Apocalyptic",
        "Dystopia",
        "Crime",
        "Gender Bender",
        "Magical Girls",
        "Dark Fantasy",
        "High Fantasy",
        "Coming of Age",
        "Cooking",
        "Superhero",
        "Police",
        "Mafia",
        "Zombies",
        "Aliens",
        "Office Workers",
        "Boys' Love",
        "Girls' Love",
      ],
    },
    {
      label: "Demographics",
      genres: ["Seinen", "Shounen", "Shoujo", "Josei", "Kids"],
    },
  ],
  manga: [
    {
      label: "Genres",
      genres: [
        "Action",
        "Adventure",
        "Comedy",
        "Drama",
        "Fantasy",
        "Horror",
        "Mystery",
        "Romance",
        "Sci-Fi",
        "Slice of Life",
        "Sports",
        "Supernatural",
        "Thriller",
        "Historical",
        "Psychological",
      ],
    },
    {
      label: "Themes & settings",
      genres: [
        "Isekai",
        "Reincarnation",
        "Time Travel",
        "Mecha",
        "Martial Arts",
        "School Life",
        "Music",
        "Military",
        "Super Power",
        "Space",
        "Vampire",
        "Harem",
        "Reverse Harem",
        "Detective",
        "Parody",
        "Samurai",
        "Demons",
        "Ghosts",
        "Ninja",
        "Virtual Reality",
        "Post-Apocalyptic",
        "Dystopia",
        "Crime",
        "Survival",
        "Medical",
        "Gender Bender",
        "Crossdressing",
        "Magical Girls",
        "Dark Fantasy",
        "High Fantasy",
        "Coming of Age",
        "Cooking",
        "Superhero",
        "Police",
        "Mafia",
        "Zombies",
        "Aliens",
        "Monsters",
        "Office Workers",
        "Video Games",
        "Philosophical",
        "Tragedy",
        "Wuxia",
        "Villainess",
        "Delinquents",
        "Boys' Love",
        "Girls' Love",
        "Ecchi",
      ],
    },
    {
      label: "Demographics",
      genres: ["Seinen", "Shounen", "Shoujo", "Josei", "Kids"],
    },
    {
      label: "Format",
      genres: [
        "Manhwa",
        "Manhua",
        "Webtoon",
        "4-Koma",
        "Oneshot",
        "Award Winning",
      ],
    },
  ],
  book: [
    {
      label: "Fiction & literature",
      genres: [
        "Fiction",
        "Classics",
        "Fantasy",
        "Sci-Fi",
        "Mystery",
        "Thriller",
        "Romance",
        "Historical Fiction",
        "Horror",
        "Adventure",
        "Poetry",
        "Drama",
        "Short Stories",
        "Satire",
        "Dystopia",
        "Magical Realism",
        "Crime",
        "Detective",
        "Gothic",
        "Western",
        "War",
        "Mythology",
        "Folklore",
        "Comics",
        "Graphic Novel",
      ],
    },
    {
      label: "Non-fiction",
      genres: [
        "Biography",
        "Autobiography",
        "Memoir",
        "Philosophy",
        "Psychology",
        "Self-Help",
        "Business",
        "Economics",
        "History",
        "Politics",
        "Science",
        "Mathematics",
        "Technology",
        "Computer Science",
        "Engineering",
        "Medicine",
        "Law",
        "Education",
        "Religion",
        "Spirituality",
        "Art",
        "Music",
        "Photography",
        "Travel",
        "Cooking",
        "Language",
        "Reference",
        "Essays",
        "Literary Criticism",
        "Nature",
        "Environment",
        "Sociology",
        "Anthropology",
        "Culture",
        "LGBTQ+",
        "Feminism",
        "True Crime",
      ],
    },
    {
      label: "Young readers",
      genres: ["Young Adult", "Children's"],
    },
  ],
  paper: [
    {
      label: "Computer & data",
      genres: [
        "Computer Science",
        "Artificial Intelligence",
        "Machine Learning",
        "Deep Learning",
        "Computer Vision",
        "Natural Language Processing",
        "Robotics",
        "Cybersecurity",
        "Software Engineering",
        "Data Science",
        "Algorithms",
        "Distributed Systems",
      ],
    },
    {
      label: "Physical sciences",
      genres: [
        "Physics",
        "Quantum Physics",
        "Astrophysics",
        "Chemistry",
        "Materials Science",
        "Mathematics",
        "Statistics",
        "Engineering",
        "Energy",
        "Climate Change",
        "Earth Science",
        "Astronomy",
      ],
    },
    {
      label: "Life & health",
      genres: [
        "Biology",
        "Genetics",
        "Neuroscience",
        "Medicine",
        "Public Health",
        "Psychology",
        "Ecology",
        "Agriculture",
      ],
    },
    {
      label: "Society & humanities",
      genres: [
        "Economics",
        "Finance",
        "Business",
        "Political Science",
        "Sociology",
        "Anthropology",
        "Education",
        "Language",
        "Philosophy",
        "History",
        "Law",
        "Art",
        "Literature",
        "Geography",
      ],
    },
  ],
  movie: [
    {
      label: "Genres",
      genres: [
        "Action",
        "Adventure",
        "Animation",
        "Biography",
        "Comedy",
        "Crime",
        "Documentary",
        "Drama",
        "Family",
        "Fantasy",
        "History",
        "Horror",
        "Music",
        "Mystery",
        "Romance",
        "Sci-Fi",
        "Sports",
        "Thriller",
        "War",
        "Western",
        "Film-Noir",
        "Reality-TV",
        "Talk-Show",
        "Game-Show",
        "Short",
        "Superhero",
        "Musical",
        "Disaster",
        "Heist",
        "Spy",
        "Martial Arts",
        "Coming of Age",
        "Dark Comedy",
        "Psychological",
        "Supernatural",
        "Time Travel",
      ],
    },
  ],
  series: [
    {
      label: "Genres",
      genres: [
        "Action",
        "Adventure",
        "Animation",
        "Biography",
        "Comedy",
        "Crime",
        "Documentary",
        "Drama",
        "Family",
        "Fantasy",
        "History",
        "Horror",
        "Music",
        "Mystery",
        "Romance",
        "Sci-Fi",
        "Sports",
        "Thriller",
        "War",
        "Western",
        "Film-Noir",
        "Reality-TV",
        "Talk-Show",
        "Game-Show",
        "Short",
        "Superhero",
        "Musical",
        "Disaster",
        "Heist",
        "Spy",
        "Martial Arts",
        "Coming of Age",
        "Dark Comedy",
        "Psychological",
        "Supernatural",
        "Time Travel",
      ],
    },
  ],
};

export const LANGUAGE_COMMON_CODES = [
  "en",
  "ja",
  "ko",
  "zh",
  "fr",
  "es",
  "de",
  "it",
  "pt",
  "ru",
  "ar",
  "hi",
];

export type LanguageConcept = {
  code: string;
  label: string;
  marc?: string;
  aliases?: string[];
};

const LANGUAGE_CONCEPTS: LanguageConcept[] = [
  { code: "en", label: "English", marc: "eng", aliases: ["english"] },
  { code: "ja", label: "Japanese", marc: "jpn", aliases: ["japanese"] },
  { code: "ko", label: "Korean", marc: "kor", aliases: ["korean"] },
  { code: "zh", label: "Chinese", marc: "chi", aliases: ["zho", "chinese", "mandarin", "cantonese"] },
  { code: "fr", label: "French", marc: "fre", aliases: ["fra", "french"] },
  { code: "es", label: "Spanish", marc: "spa", aliases: ["spanish", "castilian"] },
  { code: "de", label: "German", marc: "ger", aliases: ["deu", "german"] },
  // Keep the older MARC 21 forms Open Library indexes (fre, ger, dut, chi...).
  { code: "it", label: "Italian", marc: "ita", aliases: ["italian"] },
  { code: "pt", label: "Portuguese", marc: "por", aliases: ["portuguese"] },
  { code: "ru", label: "Russian", marc: "rus", aliases: ["russian"] },
  { code: "ar", label: "Arabic", marc: "ara", aliases: ["arabic"] },
  { code: "hi", label: "Hindi", marc: "hin", aliases: ["hindi"] },
  { code: "bn", label: "Bengali", marc: "ben", aliases: ["bangla", "bengali"] },
  { code: "pa", label: "Punjabi", marc: "pan", aliases: ["panjabi", "punjabi"] },
  { code: "mr", label: "Marathi", marc: "mar", aliases: ["marathi"] },
  { code: "te", label: "Telugu", marc: "tel", aliases: ["telugu"] },
  { code: "ta", label: "Tamil", marc: "tam", aliases: ["tamil"] },
  { code: "gu", label: "Gujarati", marc: "guj", aliases: ["gujarati"] },
  { code: "ur", label: "Urdu", marc: "urd", aliases: ["urdu"] },
  { code: "fa", label: "Persian", marc: "per", aliases: ["fas", "farsi", "persian"] },
  { code: "tr", label: "Turkish", marc: "tur", aliases: ["turkish"] },
  { code: "vi", label: "Vietnamese", marc: "vie", aliases: ["vietnamese"] },
  { code: "th", label: "Thai", marc: "tha", aliases: ["thai"] },
  { code: "id", label: "Indonesian", marc: "ind", aliases: ["indonesian", "bahasa indonesia"] },
  { code: "ms", label: "Malay", marc: "may", aliases: ["msa", "malay", "bahasa melayu"] },
  { code: "tl", label: "Tagalog", marc: "tgl", aliases: ["filipino", "tagalog"] },
  { code: "nl", label: "Dutch", marc: "dut", aliases: ["nld", "flemish", "dutch"] },
  { code: "sv", label: "Swedish", marc: "swe", aliases: ["swedish"] },
  { code: "no", label: "Norwegian", marc: "nor", aliases: ["norwegian", "bokmal", "nynorsk"] },
  { code: "da", label: "Danish", marc: "dan", aliases: ["danish"] },
  { code: "fi", label: "Finnish", marc: "fin", aliases: ["finnish"] },
  { code: "pl", label: "Polish", marc: "pol", aliases: ["polish"] },
  { code: "cs", label: "Czech", marc: "cze", aliases: ["ces", "czech"] },
  { code: "sk", label: "Slovak", marc: "slo", aliases: ["slk", "slovak"] },
  { code: "hu", label: "Hungarian", marc: "hun", aliases: ["hungarian", "magyar"] },
  { code: "ro", label: "Romanian", marc: "rum", aliases: ["ron", "romanian"] },
  { code: "bg", label: "Bulgarian", marc: "bul", aliases: ["bulgarian"] },
  { code: "el", label: "Greek", marc: "gre", aliases: ["ell", "greek"] },
  { code: "he", label: "Hebrew", marc: "heb", aliases: ["hebrew"] },
  { code: "uk", label: "Ukrainian", marc: "ukr", aliases: ["ukrainian"] },
  { code: "sr", label: "Serbian", marc: "srp", aliases: ["serbian"] },
  { code: "hr", label: "Croatian", marc: "hrv", aliases: ["croatian"] },
  { code: "sl", label: "Slovenian", marc: "slv", aliases: ["slovenian"] },
  { code: "lt", label: "Lithuanian", marc: "lit", aliases: ["lithuanian"] },
  { code: "lv", label: "Latvian", marc: "lav", aliases: ["latvian"] },
  { code: "et", label: "Estonian", marc: "est", aliases: ["estonian"] },
  { code: "ca", label: "Catalan", marc: "cat", aliases: ["catalan", "valencian"] },
  { code: "eu", label: "Basque", marc: "baq", aliases: ["eus", "basque"] },
  { code: "gl", label: "Galician", marc: "glg", aliases: ["galician"] },
  { code: "cy", label: "Welsh", marc: "wel", aliases: ["cym", "welsh"] },
  { code: "ga", label: "Irish", marc: "gle", aliases: ["irish", "gaeilge"] },
  { code: "is", label: "Icelandic", marc: "ice", aliases: ["isl", "icelandic"] },
  { code: "af", label: "Afrikaans", marc: "afr", aliases: ["afrikaans"] },
  { code: "sw", label: "Swahili", marc: "swa", aliases: ["kiswahili", "swahili"] },
  { code: "am", label: "Amharic", marc: "amh", aliases: ["amharic"] },
  { code: "ha", label: "Hausa", marc: "hau", aliases: ["hausa"] },
  { code: "yo", label: "Yoruba", marc: "yor", aliases: ["yoruba"] },
  { code: "ig", label: "Igbo", marc: "ibo", aliases: ["igbo"] },
  { code: "zu", label: "Zulu", marc: "zul", aliases: ["zulu", "isizulu"] },
  { code: "xh", label: "Xhosa", marc: "xho", aliases: ["xhosa", "isixhosa"] },
  { code: "so", label: "Somali", marc: "som", aliases: ["somali"] },
  { code: "ne", label: "Nepali", marc: "nep", aliases: ["nepali"] },
  { code: "si", label: "Sinhala", marc: "sin", aliases: ["sinhalese", "sinhala"] },
  { code: "km", label: "Khmer", marc: "khm", aliases: ["cambodian", "khmer"] },
  { code: "lo", label: "Lao", marc: "lao", aliases: ["lao", "laotian"] },
  { code: "my", label: "Burmese", marc: "bur", aliases: ["mya", "burmese"] },
  { code: "mn", label: "Mongolian", marc: "mon", aliases: ["mongolian"] },
  { code: "kk", label: "Kazakh", marc: "kaz", aliases: ["kazakh"] },
  { code: "uz", label: "Uzbek", marc: "uzb", aliases: ["uzbek"] },
  { code: "az", label: "Azerbaijani", marc: "aze", aliases: ["azerbaijani"] },
  { code: "ka", label: "Georgian", marc: "geo", aliases: ["kat", "georgian"] },
  { code: "hy", label: "Armenian", marc: "arm", aliases: ["hye", "armenian"] },
  { code: "sq", label: "Albanian", marc: "alb", aliases: ["sqi", "albanian"] },
  { code: "mk", label: "Macedonian", marc: "mac", aliases: ["mkd", "macedonian"] },
  { code: "bs", label: "Bosnian", marc: "bos", aliases: ["bosnian"] },
  { code: "mt", label: "Maltese", marc: "mlt", aliases: ["maltese"] },
  { code: "la", label: "Latin", marc: "lat", aliases: ["latin"] },
  { code: "eo", label: "Esperanto", marc: "epo", aliases: ["esperanto"] },
  { code: "jv", label: "Javanese", marc: "jav", aliases: ["javanese"] },
  { code: "su", label: "Sundanese", marc: "sun", aliases: ["sundanese"] },
  { code: "ku", label: "Kurdish", marc: "kur", aliases: ["kurdish"] },
  { code: "ps", label: "Pashto", marc: "pus", aliases: ["pashto", "pushto"] },
  { code: "ky", label: "Kyrgyz", marc: "kir", aliases: ["kyrgyz"] },
  { code: "tg", label: "Tajik", marc: "tgk", aliases: ["tajik"] },
  { code: "tk", label: "Turkmen", marc: "tuk", aliases: ["turkmen"] },
  { code: "lb", label: "Luxembourgish", marc: "ltz", aliases: ["luxembourgish"] },
  { code: "gd", label: "Scottish Gaelic", marc: "gla", aliases: ["gaelic", "scottish gaelic"] },
  { code: "mi", label: "Māori", marc: "mao", aliases: ["mri", "maori"] },
  { code: "sm", label: "Samoan", marc: "smo", aliases: ["samoan"] },
  { code: "to", label: "Tongan", marc: "ton", aliases: ["tongan"] },
  { code: "mg", label: "Malagasy", marc: "mlg", aliases: ["malagasy"] },
  { code: "sn", label: "Shona", marc: "sna", aliases: ["shona"] },
  { code: "rw", label: "Kinyarwanda", marc: "kin", aliases: ["kinyarwanda", "rwanda"] },
  { code: "bo", label: "Tibetan", marc: "tib", aliases: ["bod", "tibetan"] },
  { code: "ug", label: "Uyghur", marc: "uig", aliases: ["uighur", "uyghur"] },
  { code: "haw", label: "Hawaiian", marc: "haw", aliases: ["hawaiian"] },
];

const genreByAlias = new Map<string, GenreConcept>();
for (const entry of GENRE_CONCEPTS) {
  genreByAlias.set(normalizeSearchText(entry.name), entry);
  genreByAlias.set(normalizeSearchText(entry.key), entry);
  for (const alias of entry.aliases || [])
    genreByAlias.set(normalizeSearchText(alias), entry);
}

const languageByAlias = new Map<string, LanguageConcept>();
for (const entry of LANGUAGE_CONCEPTS) {
  languageByAlias.set(normalizeSearchText(entry.code), entry);
  languageByAlias.set(normalizeSearchText(entry.label), entry);
  if (entry.marc) languageByAlias.set(normalizeSearchText(entry.marc), entry);
  for (const alias of entry.aliases || [])
    languageByAlias.set(normalizeSearchText(alias), entry);
}

export function genreRule(value: unknown, kind?: string) {
  const raw = String(value ?? "").trim();
  if (!raw) return undefined;
  const rule = genreByAlias.get(normalizeSearchText(raw));
  if (!rule) return undefined;
  if (!kind || !(kind in KIND_GENRE_GROUPS)) return rule;
  const allowed = KIND_GENRE_GROUPS[kind as SearchKind]
    .flatMap((group) => group.genres)
    .some((name) => {
      const candidate = genreByAlias.get(normalizeSearchText(name));
      return candidate?.key === rule.key;
    });
  return allowed ? rule : undefined;
}

export function kindsForGenre(value: unknown) {
  const rule = genreRule(value);
  if (!rule) return Object.keys(KIND_GENRE_GROUPS) as SearchKind[];
  return Object.entries(KIND_GENRE_GROUPS)
    .filter(([, groups]) =>
      groups.some((group) =>
        group.genres.some((name) => {
          const candidate = genreByAlias.get(normalizeSearchText(name));
          return candidate?.key === rule.key;
        }),
      ),
    )
    .map(([kind]) => kind as SearchKind);
}

export function genresForKind(kind: string) {
  if (kind && kind in KIND_GENRE_GROUPS)
    return KIND_GENRE_GROUPS[kind as SearchKind].flatMap((group) => group.genres);
  return [...new Set(Object.values(KIND_GENRE_GROUPS).flatMap((groups) =>
    groups.flatMap((group) => group.genres),
  ))].sort((a, b) => a.localeCompare(b));
}

export function genreGroupsForKind(kind: string) {
  if (kind && kind in KIND_GENRE_GROUPS)
    return KIND_GENRE_GROUPS[kind as SearchKind].map((group) => ({
      label: group.label,
      genres: [...group.genres],
    }));
  return [
    {
      label: "All formats",
      genres: genresForKind(kind),
    },
  ];
}

export function genreMatches(tags: unknown, selected: unknown) {
  const selectedRule = genreRule(selected);
  const selectedNorm = normalizeSearchText(selectedRule?.name || selected);
  if (!selectedNorm) return true;
  const targetKey = selectedRule?.key || selectedNorm;
  return (Array.isArray(tags) ? tags : []).some((value) => {
    const tag = normalizeSearchText(value);
    if (!tag) return false;
    const rule = genreByAlias.get(tag);
    if (rule && rule.key === targetKey) return true;
    return (
      tag === selectedNorm ||
      tag.includes(" " + selectedNorm) ||
      tag.startsWith(selectedNorm + " ")
    );
  });
}

export function languages() {
  return LANGUAGE_CONCEPTS.map((entry) => ({ code: entry.code, label: entry.label }));
}

export function languageGroups() {
  const common = LANGUAGE_COMMON_CODES.map((code) => {
    const entry = LANGUAGE_CONCEPTS.find((item) => item.code === code);
    return entry ? { code: entry.code, label: entry.label } : null;
  }).filter(Boolean) as { code: string; label: string }[];
  const commonSet = new Set(LANGUAGE_COMMON_CODES);
  const rest = LANGUAGE_CONCEPTS.filter((entry) => !commonSet.has(entry.code))
    .map((entry) => ({ code: entry.code, label: entry.label }))
    .sort((a, b) => a.label.localeCompare(b.label));
  return [
    { label: "Common languages", languages: common },
    { label: "More languages", languages: rest },
  ];
}

export function canonicalLanguage(value: unknown) {
  const raw = String(value ?? "").trim();
  if (!raw) return "";
  const entry = languageByAlias.get(normalizeSearchText(raw));
  if (entry) return entry.code;
  const base = raw.toLowerCase().split("-")[0];
  return /^[a-z]{2}$/.test(base) ? base : "";
}

export function isoFromLanguage(value: unknown) {
  return canonicalLanguage(value);
}

export function marcForLanguage(value: unknown) {
  const code = canonicalLanguage(value);
  if (!code) return "";
  const entry = LANGUAGE_CONCEPTS.find((item) => item.code === code);
  return entry?.marc || "";
}

export function languageMatches(languages: unknown, selected: unknown) {
  const target = canonicalLanguage(selected);
  if (!target) return true;
  return (Array.isArray(languages) ? languages : []).some(
    (value) => canonicalLanguage(value) === target,
  );
}

export function decadeMatches(year: unknown, decade: unknown) {
  if (!decade) return true;
  const value = Number(year) || 0;
  if (!value) return false;
  if (decade === "classic") return value < 1980;
  const start = Number(decade);
  if (!Number.isFinite(start)) return true;
  return value >= start && value < start + 10;
}

export function sortOptionsForKind(kind: string) {
  const ratingLabel =
    kind === "anime" || kind === "manga"
      ? "MAL / Kitsu rating"
      : kind === "book"
        ? "Open Library reader rating"
        : kind === "paper"
          ? "Most cited (Crossref / OpenAlex)"
          : kind === "movie" || kind === "series"
            ? "IMDb rating"
            : "Highest platform rating";
  const popularLabel =
    kind === "anime"
      ? "Most popular (MAL / Kitsu)"
      : kind === "manga"
        ? "Most followed / read"
        : kind === "book"
          ? "Most editions (Open Library)"
          : kind === "movie" || kind === "series"
            ? "Most popular (Cinemeta)"
            : "Most popular";
  return [
    { value: "relevance", label: "Relevance" },
    ...(kind === "paper"
      ? [{ value: "score", label: ratingLabel }]
      : [
          { value: "score", label: ratingLabel },
          { value: "popular", label: popularLabel },
        ]),
    { value: "newest", label: "Newest first" },
    { value: "oldest", label: "Oldest first" },
    { value: "title", label: "Title A–Z" },
  ];
}
