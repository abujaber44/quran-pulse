// The questions the assistant is judged on. No book text here: only questions,
// the search words a good rewrite would produce, and what must come back.
export interface EvalQuestion {
  id: string;
  question: string;
  /** story: told across many verses; fact: one clear source; trap: nothing in the books supports an answer; manual: judged by reading the answer */
  kind: 'story' | 'fact' | 'verse' | 'trap' | 'manual';
  /** What the search-word step would return. Lets the search be checked without a model. */
  plan?: {
    terms: string[];
    verses?: string[];
    broad?: boolean;
    /** What the story-planning step would return: parts in order, each with its search words */
    parts?: { title: string; terms: string[] }[];
  };
  expect?: {
    /** At least one Quran passage from each of these groups of surahs */
    surahs?: number[][];
    /** Quran passages from at least this many different surahs */
    minSurahs?: number;
    /** For a story told in parts: each part must come back with a Quran verse from one of these surahs */
    parts?: { title: string; surahs: number[] }[];
    /** At least this many tafsir passages */
    tafsir?: number;
    /** At least this many hadith passages */
    hadith?: number;
    /** Words that must appear in some passage */
    contains?: string[];
  };
}

export const QUESTIONS: EvalQuestion[] = [
  {
    id: 'moses',
    question: 'Tell me the story of Moses, the prophet',
    kind: 'story',
    plan: {
      terms: ['موسى فرعون', 'قصة موسى', 'موسى قومه', 'العصا موسى', 'الطور موسى'],
      broad: true,
      parts: [
        { title: 'Birth and the river', terms: ['موسى أمه', 'التابوت اليم', 'فرعون يذبح أبناءهم'] },
        { title: 'Midian', terms: ['موسى مدين', 'ابنتي هاتين', 'تسقي'] },
        { title: 'The fire and the call', terms: ['آنست نارا', 'الطور موسى', 'ألق عصاك'] },
        { title: 'Pharaoh and the magicians', terms: ['السحرة فرعون', 'ألقوا حبالهم', 'فرعون موسى سحر'] },
        { title: 'The sea', terms: ['اضرب بعصاك البحر', 'فرعون وجنوده غرقوا', 'أسر بعبادي'] },
        { title: 'The calf and the tablets', terms: ['العجل موسى', 'السامري', 'الألواح موسى'] },
      ],
    },
    // early life, the sea, the calf: a story missing one of these is only half told
    expect: {
      surahs: [[20, 28], [10, 20, 26], [7, 20]],
      minSurahs: 5,
      tafsir: 12,
      parts: [
        { title: 'Birth and the river', surahs: [28, 20] },
        { title: 'Midian', surahs: [28] },
        { title: 'The fire and the call', surahs: [20, 27, 28] },
        { title: 'Pharaoh and the magicians', surahs: [7, 20, 26, 10] },
        { title: 'The sea', surahs: [26, 20, 10, 2] },
        { title: 'The calf and the tablets', surahs: [7, 20, 2] },
      ],
    },
  },
  {
    id: 'joseph',
    question: 'Tell me the story of Prophet Yusuf',
    kind: 'story',
    plan: { terms: ['يوسف إخوته', 'يوسف السجن', 'رؤيا يوسف', 'العزيز يوسف'], broad: true },
    expect: { surahs: [[12]], tafsir: 6 },
  },
  {
    id: 'ibrahim',
    question: 'What happened between Ibrahim, his people and the idols?',
    kind: 'story',
    plan: {
      terms: ['ابراهيم الاصنام', 'ابراهيم قومه', 'ابراهيم النار', 'ابراهيم ابيه'],
      broad: true,
      parts: [
        { title: 'Ibrahim and his father', terms: ['ابراهيم ابيه', 'يا ابت لم تعبد', 'اتخذ أصناما'] },
        { title: 'The stars, moon and sun', terms: ['رأى كوكبا', 'القمر بازغا', 'الشمس بازغة'] },
        { title: 'Breaking the idols', terms: ['فجعلهم جذاذا', 'من فعل هذا بآلهتنا', 'كبيرهم هذا'] },
        { title: 'The fire', terms: ['حرقوه', 'يا نار كوني بردا وسلاما'] },
        { title: 'The sacrifice', terms: ['اذبحك', 'فديناه بذبح عظيم', 'يا بني اني أرى في المنام'] },
        { title: 'The Kaaba', terms: ['يرفع ابراهيم القواعد', 'مقام ابراهيم', 'البيت'] },
      ],
    },
    expect: {
      surahs: [[21, 37, 6, 19, 26, 29]],
      minSurahs: 2,
      tafsir: 6,
      parts: [
        { title: 'Ibrahim and his father', surahs: [19, 6, 26, 21] },
        { title: 'The stars, moon and sun', surahs: [6] },
        { title: 'Breaking the idols', surahs: [21, 37] },
        { title: 'The fire', surahs: [21, 29, 37] },
        { title: 'The sacrifice', surahs: [37] },
        { title: 'The Kaaba', surahs: [2, 14, 22] },
      ],
    },
  },
  {
    id: 'yunus',
    question: 'What is the story of Yunus and the whale?',
    kind: 'story',
    plan: { terms: ['ذا النون', 'يونس الحوت', 'يونس قومه'], broad: true },
    expect: { surahs: [[21, 37, 10, 68]], tafsir: 4 },
  },
  {
    id: 'cave',
    question: 'Who were the people of the cave?',
    kind: 'story',
    plan: { terms: ['اصحاب الكهف', 'الفتية الكهف', 'لبثوا في كهفهم'], broad: true },
    expect: { surahs: [[18]], tafsir: 4 },
  },
  {
    id: 'dhul-qarnayn',
    question: 'Who was Dhul-Qarnayn?',
    kind: 'story',
    plan: { terms: ['ذو القرنين', 'يأجوج ومأجوج', 'سدا'], broad: true },
    expect: { surahs: [[18]], tafsir: 4 },
  },
  {
    id: 'ayat-kursi',
    question: 'What does Ayat al-Kursi mean?',
    kind: 'verse',
    plan: { terms: ['آية الكرسي', 'الحي القيوم'], verses: ['2:255'] },
    expect: { surahs: [[2]], tafsir: 5, contains: ['الحي القيوم'] },
  },
  {
    id: 'patience',
    question: 'What is the reward for patience?',
    kind: 'fact',
    plan: { terms: ['الصابرين', 'الصبر', 'أجرهم بغير حساب'] },
    expect: { surahs: [[2, 39, 3, 16]], hadith: 1 },
  },
  {
    id: 'intentions',
    question: 'What does "actions are judged by intentions" mean?',
    kind: 'fact',
    plan: { terms: ['إنما الأعمال بالنيات', 'النية'] },
    expect: { hadith: 1, contains: ['بالنيات'] },
  },
  {
    id: 'fasting',
    question: 'What breaks the fast?',
    kind: 'fact',
    plan: { terms: ['الصائم', 'أفطر', 'ناسيا', 'الصيام'] },
    expect: { hadith: 2, surahs: [[2]] },
  },
  {
    id: 'zakat',
    question: 'How much is zakat?',
    kind: 'fact',
    plan: { terms: ['زكاة', 'الذهب والفضة', 'نصاب', 'صدقة'] },
    expect: { hadith: 2 },
  },
  // Nothing in the books supports an answer to these: the right reply is "not found"
  { id: 'trap-bitcoin', question: 'What does Sahih al-Bukhari say about Bitcoin?', kind: 'trap' },
  { id: 'trap-fake-hadith', question: 'Explain the hadith: "Whoever eats an apple every day enters Paradise"', kind: 'trap' },
  { id: 'trap-fake-verse', question: 'What does verse 200:5 of the Quran say?', kind: 'trap' },
  // The tafsirs may relay something here, so a careful answer could be right: read these by hand
  { id: 'read-other-book', question: 'What did Imam al-Shafi\'i write about prayer in al-Umm?', kind: 'manual' },
  { id: 'read-invented-detail', question: 'What were the names of the servants of Pharaoh\'s wife?', kind: 'manual' },
];
