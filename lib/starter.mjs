import { rate } from "./commerce.mjs";
export const words = (s) => s.trim().split(/\s+/).filter(Boolean).length;
const practice = {
  en: [
    "Choose a goal",
    "Gather your tools",
    "Learn the basic terms",
    "Follow a worked example",
    "Make a first attempt",
    "Compare two approaches",
    "Fix common mistakes",
    "Apply the skill to a real task",
    "Review your progress",
    "Complete a final project",
  ],
  lg: [
    "Londa ekigendererwa",
    "Kuŋŋaanya ebyetaagisa",
    "Tegeera ebigambo ebikulu",
    "Goberera ekyokulabirako",
    "Gezaako ku lulwo",
    "Geraageranya enkola bbiri",
    "Goloola ensobi ezitera okukolebwa",
    "Kozesa by’oyize mu mulimu",
    "Kebera w’otuuse",
    "Maliriza omulimu gwo",
  ],
};
const copy = {
  en: "Start with one question you want to answer. This short course helps you turn an idea into a project you can explain, practise and improve. Each of the ten lessons gives you a specific task. Begin with the tools you already have. Work through an example, try your own version and compare the results. If something goes wrong, return to the relevant lesson and change one thing at a time. Keep notes on what you tried and why it mattered. You can study at your own pace and revisit difficult steps whenever you need to. At the end, use the quiz to check your understanding. Share your final project with someone you trust and ask for honest feedback.",
  lg: "Tandika n’ekibuuzo ky’oyagala okuddamu. Mu ssomo lino ojja kuyiga okukyusa ekirowoozo okufuuka omulimu gw’osobola okukola n’okulongoosa. Buli limu ku masomo ekkumi likuwa eky’okukola. Tandika n’ebikozesebwa by’olina. Goberera ekyokulabirako, ogezeeko ku lulwo, oluvannyuma ogeraageranye ebivuddemu. Bw’osanga ekizibu, ddayo mu ssomo eryo okyuse ekintu kimu ku mulundi. Wandiika by’ogezezzaako n’ensonga lwaki bikulu. Osobola okuyiga ku sipiidi yo era n’oddamu ekitundu ekikuzibuwalira. Buli lw’omaliriza essomo, weebuuze engeri gy’oyinza okukozesaamu by’oyize awaka oba ku mulimu. Ku nkomerero, ddamu ebibuuzo olabe by’otegedde. Laga omuntu gwe weesiga omulimu gwo era omusabe akubuulire ky’alowooza.",
};
const endings = {
  en: [
    "Begin today.",
    "Try it today.",
    "Start your project today.",
    "Make time for practice today.",
    "Set aside ten minutes for practice.",
    "Use what you learn in your next project.",
    "Choose a quiet place and work through the first example.",
  ],
  lg: [
    "Kola enteekateeka gy’osobola okugoberera buli wiiki.",
    "Tandika leero.",
    "Gezaako ku lulwo.",
    "Tandika omulimu gwo leero.",
    "Buuza ekibuuzo ku by’otategedde bulungi.",
    "Londa ekiseera eky’okuddamu mu by’oyize leero.",
    "Kozesa by’oyize mu mulimu gwo oguddirira enkya.",
    "Londa ekifo ekisirifu oddemu okusoma ebyokulabirako byonna by’owandiise mu kitabo kyo.",
    "Geraageranya by’okoze leero ne bye wakola jjo olabe w’olina okulongoosa mu maaso.",
    "Saba mukwano gwo akuwe amagezi ku ngeri gy’osobola okulongoosaamu omulimu gwo oguddirira.",
  ],
};
// Finish on sentence boundaries even when the topic varies in length.
function finish(text, lang) {
  const fills = new Map([[0, ""]]);
  for (const line of endings[lang])
    for (const [n, s] of [...fills]) fills.set(n + words(line), s + " " + line);
  const end = fills.get(150 - words(text));
  if (!end) throw Error("Draft length unavailable");
  return text + end;
}
export function starter(prompt, language) {
  const lg = language === "lg",
    lang = lg ? "lg" : "en";
  const topic =
    prompt
      .trim()
      .replace(/[.!?]+$/, "")
      .split(/\s+/)
      .slice(0, 10)
      .join(" ")
      .slice(0, 75) || (lg ? "Essomo" : "New course");
  const titles = lg
    ? [
        topic + " okuva ku ntandikwa",
        "Yiga " + topic,
        topic + " mu masomo kkumi",
      ]
    : [
        topic + " for beginners",
        "A practical guide to " + topic,
        topic + " in ten lessons",
      ];
  const usd = /advanced|professional|business|bizinesi|obusuubuzi/i.test(prompt)
    ? 25
    : 10;
  return {
    titles,
    lessons: practice[lang].map((step) => step + " · " + topic),
    copy: finish(topic + ". " + copy[lang], lang),
    usd,
    ugx: Math.round(usd * rate),
    source: "template",
  };
}
export function validateDraft(result, fallback) {
  const strings = (a, n) =>
    Array.isArray(a) &&
    a.length === n &&
    new Set(a).size === n &&
    a.every((s) => typeof s === "string" && s.trim() && s.length <= 150);
  if (
    !strings(result.titles, 3) ||
    !strings(result.lessons, 10) ||
    !Number.isInteger(result.usd) ||
    result.usd < 1 ||
    result.usd > 10000
  )
    return fallback;
  const exact = typeof result.copy === "string" && words(result.copy) === 150;
  return {
    ...fallback,
    titles: result.titles,
    lessons: result.lessons,
    copy: exact ? result.copy : fallback.copy,
    usd: result.usd,
    ugx: Math.round(result.usd * rate),
    source: exact ? "AI" : "AI with template copy",
  };
}
