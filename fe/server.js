const express = require("express");
const fs = require("fs");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: true }));

function loadJsonOrExit(filePath, label) {
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch (err) {
    console.error(`❌ Could not load ${label}:`, err.message);
    process.exit(1);
  }
}

const ADJ_PATH = path.join(__dirname, "adjectives.json");
const PROPER_NOUNS_PATH = path.join(__dirname, "proper.nouns.json");
const NOUNS_PATH = path.join(__dirname, "nouns.json");
const VERBS_PATH = path.join(__dirname, "verbs.json");
const PRONOUNS_PATH = path.join(__dirname, "pronouns.json");
const PREPOSITIONS_PATH = path.join(__dirname, "prepositions.json");

const ADJECTIVES = loadJsonOrExit(ADJ_PATH, "adjectives.json");
const PROPER_NOUNS = loadJsonOrExit(PROPER_NOUNS_PATH, "proper.nouns.json");
const NOUNS = loadJsonOrExit(NOUNS_PATH, "nouns.json");
const VERBS = loadJsonOrExit(VERBS_PATH, "verbs.json");
const PRONOUNS = loadJsonOrExit(PRONOUNS_PATH, "pronouns.json");
const PREPOSITIONS = loadJsonOrExit(PREPOSITIONS_PATH, "prepositions.json");

const PREP_KEYS = Object.keys(PREPOSITIONS)
  .map((k) => k.toLowerCase().trim())
  .sort((a, b) => b.split(" ").length - a.split(" ").length);

const ADJ_LEMMAS = new Set(Object.keys(ADJECTIVES).map((k) => k.toLowerCase()));
const PROPER_KEYS = new Set(
  Object.keys(PROPER_NOUNS).map((k) => k.toLowerCase())
);
const NOUN_LEMMAS = new Set(Object.keys(NOUNS).map((k) => k.toLowerCase()));
const LEMMAS = new Set(Object.keys(VERBS).map((k) => k.toLowerCase()));

const FORM_INDEX = new Map();

for (const [lemma, v] of Object.entries(VERBS)) {
  const forms = v?.en?.forms;
  if (!forms) continue;

  for (const [formTag, words] of Object.entries(forms)) {
    for (const w of words) {
      FORM_INDEX.set(w.toLowerCase(), { lemma, formTag });
    }
  }
}

function buildVerbFormIndex(verbs) {
  const index = new Map();

  for (const [lemmaRaw, entry] of Object.entries(verbs || {})) {
    const lemma = (lemmaRaw || "").toLowerCase().trim();
    if (!lemma) continue;

    // Always map lemma itself
    index.set(lemma, { lemma, formTag: "lemma" });

    const forms = entry?.en?.forms;
    if (!forms) continue;

    for (const [formTag, list] of Object.entries(forms)) {
      const arr = Array.isArray(list) ? list : [];
      for (const f of arr) {
        const key = (f || "").toLowerCase().trim();
        if (!key) continue;
        index.set(key, { lemma, formTag });
      }
    }
  }

  return index;
}

const VERB_FORM_INDEX = buildVerbFormIndex(VERBS);

function getVerbFormHit(tok) {
  const t = cleanAlpha(tok);
  if (!t) return null;
  return VERB_FORM_INDEX.get(t) || null;
}

const NOUN_IRREGULAR_PLURALS = {
  men: "man",
  women: "woman",
  children: "child",
  people: "person",
  mice: "mouse",
  geese: "goose",
  teeth: "tooth",
  feet: "foot",
};

const EN_DETERMINERS = new Set([
  "a",
  "an",
  "the",
  "this",
  "that",
  "these",
  "those",
  "some",
  "my",
  "your",
  "his",
  "her",
  "our",
  "their",
]);

const EN_AUX = new Set([
  "do",
  "does",
  "did",
  "am",
  "is",
  "are",
  "was",
  "were",
  "be",
  "been",
  "being",
  "have",
  "has",
  "had",
  "will",
  "shall",
  "can",
  "could",
  "should",
  "would",
  "may",
  "might",
  "must",
]);

const EN_MISC_STOP = new Set([
  "not",
  "never",
  "to",
  "for",
  "with",
  "at",
  "in",
  "on",
  "of",
  "and",
]);
const AUX_SKIP = new Set([...EN_AUX, ...EN_MISC_STOP]);

const WH_WORDS = new Set([
  "what",
  "who",
  "whom",
  "where",
  "when",
  "why",
  "how",
  "which",
]);

const PRONOUN_MAP = {
  subject: {
    i: "I",
    you: "you",
    he: "he",
    she: "she",
    it: "it",
    we: "we",
    they: "they",
  },
  object: {
    me: "I",
    you: "you",
    him: "he",
    her: "she",
    it: "it",
    us: "we",
    them: "they",
  },
  possessive: {
    my: "I",
    mine: "I",
    your: "you",
    yours: "you",
    his: "he",
    her: "she",
    hers: "she",
    its: "it",
    our: "we",
    ours: "we",
    their: "they",
    theirs: "they",
  },
  reflexive: {
    myself: "I",
    yourself: "you",
    yourselves: "you",
    himself: "he",
    herself: "she",
    itself: "it",
    ourselves: "we",
    themselves: "they",
  },
};

function normalizeText(s) {
  return (s || "")
    .toLowerCase()
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[^a-z0-9\s'?]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function tokenize(s) {
  const n = normalizeText(s);
  return n ? n.split(" ").filter(Boolean) : [];
}

function cleanAlpha(tok) {
  return (tok || "").toLowerCase().replace(/[^a-z]/g, "");
}

function normalizeAux(tok) {
  const t = cleanAlpha(tok);
  const map = {
    wont: "will",
    willnot: "will",
    shant: "shall",
    shallnot: "shall",
    hasnt: "has",
    havent: "have",
    hadnt: "had",
    isnt: "is",
    arent: "are",
    wasnt: "was",
    werent: "were",
    im: "am",
    hes: "is",
    shes: "is",
    its: "is",
    wereve: "were",
    dont: "do",
    doesnt: "does",
    didnt: "did",
    ive: "have",
    youve: "have",
    weve: "have",
    theyve: "have",
    cant: "can",
    cannot: "can",
    couldnt: "could",
    shouldnt: "should",
    wouldnt: "would",
    mightnt: "might",
    maynt: "may",
  };
  return map[t] || t;
}

function normTokens(sentence) {
  return tokenize(sentence).map(normalizeAux).filter(Boolean);
}

function isQuestion(sentence) {
  const raw = (sentence || "").trim();
  if (!raw) return false;
  if (raw.endsWith("?")) return true;
  const n = normalizeText(raw);
  return /^(do|does|did|am|is|are|was|were|have|has|had|will|can|could|should|would|may|might)\b/.test(
    n
  );
}

function isNegative(sentence) {
  const n = normalizeText(sentence);
  if (!n) return false;
  return (
    /\bnot\b/.test(n) ||
    /\b(don't|doesn't|didn't|won't|can't|cannot|couldn't|shouldn't|wouldn't|haven't|hasn't|hadn't|isn't|aren't|wasn't|weren't)\b/.test(
      n
    ) ||
    /\bnever\b/.test(n)
  );
}

function detectMood(sentence) {
  if (isQuestion(sentence)) return "question";
  if (isNegative(sentence)) return "negative";
  return "affirmative";
}

function indexOfTok(tokens, tok, start = 0) {
  for (let i = start; i < tokens.length; i++) if (tokens[i] === tok) return i;
  return -1;
}

function indexOfAny(tokens, set, start = 0) {
  for (let i = start; i < tokens.length; i++) if (set.has(tokens[i])) return i;
  return -1;
}

function hasAfter(tokens, start, pred) {
  for (let i = start; i < tokens.length; i++) if (pred(tokens[i])) return true;
  return false;
}

function isGerundToken(tok) {
  return tok.endsWith("ing");
}

function guessLemmaFromToken(token) {
  if (!token) return null;
  const w = token.toLowerCase().replace(/[^a-z]/g, "");
  if (!w) return null;

  // 1) exact match via verbs.json forms (handles drove->drive, driven->drive)
  const hit = VERB_FORM_INDEX.get(w);
  if (hit?.lemma) return hit.lemma;

  // 2) direct lemma match
  if (LEMMAS.has(w)) return w;

  // 3) light morphology fallback (regular verbs)
  if (w.endsWith("ies") && w.length > 3) {
    const c = w.slice(0, -3) + "y";
    if (LEMMAS.has(c)) return c;
  }
  if (w.endsWith("es") && w.length > 2) {
    const c = w.slice(0, -2);
    if (LEMMAS.has(c)) return c;
  }
  if (w.endsWith("s") && w.length > 1 && !w.endsWith("ss")) {
    const c = w.slice(0, -1);
    if (LEMMAS.has(c)) return c;
  }
  if (w.endsWith("ied") && w.length > 3) {
    const c = w.slice(0, -3) + "y";
    if (LEMMAS.has(c)) return c;
  }
  if (w.endsWith("ed") && w.length > 2) {
    const base = w.slice(0, -2);
    if (LEMMAS.has(base)) return base;
    const baseE = base + "e";
    if (LEMMAS.has(baseE)) return baseE;
  }
  if (w.endsWith("ing") && w.length > 3) {
    const base = w.slice(0, -3);
    if (LEMMAS.has(base)) return base;
    if (base.length > 2 && base[base.length - 1] === base[base.length - 2]) {
      const undouble = base.slice(0, -1);
      if (LEMMAS.has(undouble)) return undouble;
    }
    const maybeE = base + "e";
    if (LEMMAS.has(maybeE)) return maybeE;
  }

  return null;
}

function isParticipleToken(tok) {
  const t = cleanAlpha(tok);
  if (!t) return false;

  // avoid adjectives being misread as participles
  if (typeof ADJ_LEMMAS !== "undefined" && ADJ_LEMMAS.has(t)) return false;

  // verbs.json-driven participles (put/put, driven, eaten, seen etc.)
  const hit = VERB_FORM_INDEX.get(t);
  if (hit?.formTag === "past_participle") return true;

  // fallback for regular V3
  if (t.endsWith("ed") || t.endsWith("en")) {
    const lemma = guessLemmaFromToken(t);
    return Boolean(lemma && VERBS[lemma]);
  }

  return false;
}

function detectVoice(sentence) {
  const tokens = normTokens(sentence);
  if (!tokens.length) return "active";

  const iBeing = indexOfTok(tokens, "being", 0);
  if (iBeing !== -1 && hasAfter(tokens, iBeing + 1, isParticipleToken))
    return "passive";

  const iBeen = indexOfTok(tokens, "been", 0);
  if (iBeen !== -1 && hasAfter(tokens, iBeen + 1, isParticipleToken))
    return "passive";

  const beForms = new Set(["am", "is", "are", "was", "were", "be"]);
  for (let i = 0; i < tokens.length; i++) {
    if (beForms.has(tokens[i]) && hasAfter(tokens, i + 1, isParticipleToken))
      return "passive";
  }
  return "active";
}

function detectTense(sentence) {
  const tokens = normTokens(sentence);
  if (!tokens.length) return "present_simple";

  const iWill = indexOfAny(tokens, new Set(["will", "shall"]), 0);
  if (iWill !== -1) {
    const iHave = indexOfTok(tokens, "have", iWill + 1);
    if (iHave !== -1) {
      const iBeen = indexOfTok(tokens, "been", iHave + 1);
      if (iBeen !== -1 && hasAfter(tokens, iBeen + 1, isGerundToken))
        return "future_perfect_continuous";
      if (
        (iBeen !== -1 && hasAfter(tokens, iBeen + 1, isParticipleToken)) ||
        hasAfter(tokens, iHave + 1, isParticipleToken)
      )
        return "future_perfect";
    }
    const iBe = indexOfTok(tokens, "be", iWill + 1);
    if (iBe !== -1 && hasAfter(tokens, iBe + 1, isGerundToken))
      return "future_continuous";
    return "future_simple";
  }

  const iHad = indexOfTok(tokens, "had", 0);
  if (iHad !== -1) {
    const iBeen = indexOfTok(tokens, "been", iHad + 1);
    if (iBeen !== -1 && hasAfter(tokens, iBeen + 1, isGerundToken))
      return "past_perfect_continuous";
    if (
      (iBeen !== -1 && hasAfter(tokens, iBeen + 1, isParticipleToken)) ||
      hasAfter(tokens, iHad + 1, isParticipleToken)
    )
      return "past_perfect";
  }

  const iHasHave = indexOfAny(tokens, new Set(["has", "have"]), 0);
  if (iHasHave !== -1) {
    const iBeen = indexOfTok(tokens, "been", iHasHave + 1);
    if (iBeen !== -1 && hasAfter(tokens, iBeen + 1, isGerundToken))
      return "present_perfect_continuous";
    if (
      (iBeen !== -1 && hasAfter(tokens, iBeen + 1, isParticipleToken)) ||
      hasAfter(tokens, iHasHave + 1, isParticipleToken)
    )
      return "present_perfect";
  }

  const iAmIsAre = indexOfAny(tokens, new Set(["am", "is", "are"]), 0);
  if (iAmIsAre !== -1) {
    const iBeing = indexOfTok(tokens, "being", iAmIsAre + 1);
    if (iBeing !== -1 && hasAfter(tokens, iBeing + 1, isParticipleToken))
      return "present_continuous";
    if (hasAfter(tokens, iAmIsAre + 1, isGerundToken))
      return "present_continuous";
    if (hasAfter(tokens, iAmIsAre + 1, isParticipleToken))
      return "present_simple";
  }

  const iWasWere = indexOfAny(tokens, new Set(["was", "were"]), 0);
  if (iWasWere !== -1) {
    const iBeing = indexOfTok(tokens, "being", iWasWere + 1);
    if (iBeing !== -1 && hasAfter(tokens, iBeing + 1, isParticipleToken))
      return "past_continuous";
    if (hasAfter(tokens, iWasWere + 1, isGerundToken)) return "past_continuous";
    return "past_simple";
  }

  if (tokens.includes("did")) return "past_simple";
  if (tokens.includes("do") || tokens.includes("does")) return "present_simple";

  for (const t of tokens) {
    const hit = VERB_FORM_INDEX.get(t);
    if (hit?.formTag === "past") return "past_simple";
  }
  return "present_simple";
}

function inferQuantityFromToken(tok) {
  if (
    tok === "you" ||
    tok === "your" ||
    tok === "yours" ||
    tok === "yourself" ||
    tok === "yourselves"
  )
    return "plural";
  if (["we", "us", "our", "ours", "ourselves"].includes(tok)) return "plural";
  if (["they", "them", "their", "theirs", "themselves"].includes(tok))
    return "plural";
  return "singular";
}

function detectPronounToken(sentence, role) {
  const tokens = tokenize(sentence);
  const roleMap = PRONOUN_MAP[role];
  if (!roleMap) return null;
  return tokens.find((t) => roleMap[t]);
}

function getUrduPronoun(role, token) {
  if (!token) return null;
  const tok = token.toLowerCase();
  const key = PRONOUN_MAP?.[role]?.[tok];
  if (!key) return null;

  const quantity = inferQuantityFromToken(tok);
  const entry = PRONOUNS?.pronouns?.[role]?.[quantity]?.[key];
  if (entry?.urdu) return entry.urdu;

  const otherQty = quantity === "singular" ? "plural" : "singular";
  return PRONOUNS?.pronouns?.[role]?.[otherQty]?.[key]?.urdu || null;
}

function applyTemplate(tpl, vars) {
  return (tpl || "")
    .replace("{PRON}", vars?.PRON || "")
    .replace("{NP}", vars?.NP || "")
    .replace("{POST}", vars?.POST || "")
    .replace(/\s+/g, " ")
    .trim();
}

function getUrduPronounByKey(role, quantity, key) {
  if (!role || !quantity || !key) return null;
  const entry = PRONOUNS?.pronouns?.[role]?.[quantity]?.[key];
  if (entry?.urdu) return entry.urdu;

  const otherQty = quantity === "singular" ? "plural" : "singular";
  return PRONOUNS?.pronouns?.[role]?.[otherQty]?.[key]?.urdu || null;
}

function detectPronounTokenInSpan(tokens, role, start, end, occupied) {
  const roleMap = PRONOUN_MAP?.[role];
  if (!roleMap) return null;

  for (let i = start; i < end; i++) {
    if (occupied && occupied[i]) continue;
    const t = tokens[i];
    if (t && roleMap[t]) return t;
  }
  return null;
}

function matchPrepAt(tokens, i) {
  for (const key of PREP_KEYS) {
    const parts = key.split(" ");
    if (i + parts.length > tokens.length) continue;

    let ok = true;
    for (let j = 0; j < parts.length; j++) {
      if (tokens[i + j] !== parts[j]) {
        ok = false;
        break;
      }
    }
    if (ok)
      return { key, entry: PREPOSITIONS[key], start: i, end: i + parts.length };
  }
  return null;
}

// don't treat "to + VERB" as a PP ("to eat", "to go")
function isToInfinitiveAt(tokens, i) {
  if (tokens[i] !== "to") return false;
  const next = tokens[i + 1];
  const lemma = guessLemmaFromToken(next);
  return Boolean(lemma && VERBS[lemma]);
}

function translatePrepositionalPhrase(tokens, prepMatch, endLimit) {
  const entry = prepMatch.entry || {};
  const post = entry.post || "";
  const kase = entry.np_case === "direct" ? "direct" : "oblique";

  const objStart = prepMatch.end;
  let objEnd = endLimit;

  // stop object when another preposition starts
  for (let i = objStart; i < endLimit; i++) {
    const m = matchPrepAt(tokens, i);
    if (m && !(m.key === "to" && isToInfinitiveAt(tokens, m.start))) {
      objEnd = i;
      break;
    }
  }

  // 1) pronoun object (me/him/her/us/them/you/it)
  const objPronTok = detectPronounTokenInSpan(
    tokens,
    "object",
    objStart,
    objEnd
  );
  if (objPronTok) {
    const key = PRONOUN_MAP.object[objPronTok];
    const qty = inferQuantityFromToken(objPronTok);

    const pcfg = entry.pronoun || {
      role: "oblique",
      template: "{PRON} {POST}",
    };
    const pr = getUrduPronounByKey(pcfg.role, qty, key);
    return {
      phrase: applyTemplate(pcfg.template || "{PRON} {POST}", {
        PRON: pr || "",
        POST: post,
      }),
      consumedTo: objEnd,
      spanStart: prepMatch.start,
      spanEnd: objEnd,
    };
  }

  // 2) proper noun
  const proper = findProperNounInSpan(tokens, objStart, objEnd);
  if (proper?.entry?.urdu) {
    const npTpl = entry.np_template || "{NP} {POST}";
    return {
      phrase: applyTemplate(npTpl, { NP: proper.entry.urdu, POST: post }),
      consumedTo: objEnd,
      spanStart: prepMatch.start,
      spanEnd: objEnd,
    };
  }

  // 3) noun phrase
  const noun = findNounPhraseInSpan(tokens, objStart, objEnd);
  if (noun) {
    const built = buildUrduNounPhrase({
      lemma: noun.lemma,
      rawToken: noun.rawToken,
      determiner: noun.determiner,
      adjectives: noun.adjectives,
      grammaticalCase: kase,
    });
    const npTpl = entry.np_template || "{NP} {POST}";
    return {
      phrase: applyTemplate(npTpl, { NP: built.phrase, POST: post }),
      consumedTo: objEnd,
      spanStart: prepMatch.start,
      spanEnd: objEnd,
    };
  }

  // fallback
  return {
    phrase: post,
    consumedTo: objEnd,
    spanStart: prepMatch.start,
    spanEnd: objEnd,
  };
}

function collectPrepositionalPhrases(tokens, start, end) {
  const occupied = new Array(tokens.length).fill(false);
  const pps = [];

  let i = start;
  while (i < end) {
    const m = matchPrepAt(tokens, i);
    if (!m) {
      i++;
      continue;
    }

    if (m.key === "to" && isToInfinitiveAt(tokens, m.start)) {
      i++;
      continue;
    }

    const tr = translatePrepositionalPhrase(tokens, m, end);
    if (tr?.phrase)
      pps.push({
        key: m.key,
        phrase: tr.phrase,
        spanStart: tr.spanStart,
        spanEnd: tr.spanEnd,
      });

    for (let k = m.start; k < (tr?.consumedTo || m.end); k++)
      occupied[k] = true;
    i = tr?.consumedTo || m.end;
  }

  return { pps, occupied };
}

function guessNounLemmaFromToken(token) {
  if (!token) return null;
  const t = token.toLowerCase().replace(/[^a-z]/g, "");
  if (!t) return null;

  if (NOUN_IRREGULAR_PLURALS[t]) return NOUN_IRREGULAR_PLURALS[t];
  if (NOUN_LEMMAS.has(t)) return t;

  if (t.endsWith("ies") && t.length > 3) {
    const c = t.slice(0, -3) + "y";
    if (NOUN_LEMMAS.has(c)) return c;
  }
  if (t.endsWith("es") && t.length > 2) {
    const c = t.slice(0, -2);
    if (NOUN_LEMMAS.has(c)) return c;
  }
  if (t.endsWith("s") && t.length > 1 && !t.endsWith("ss")) {
    const c = t.slice(0, -1);
    if (NOUN_LEMMAS.has(c)) return c;
  }
  return null;
}
function findProperNounInSpan(tokens, start, end, maxLen = 4, occupied = null) {
  if (!tokens || !tokens.length) return null;

  for (let i = start; i < end; i++) {
    for (let len = Math.min(maxLen, end - i); len >= 1; len--) {
      if (occupied) {
        let bad = false;
        for (let k = i; k < i + len; k++) {
          if (occupied[k]) {
            bad = true;
            break;
          }
        }
        if (bad) continue;
      }

      const key = tokens
        .slice(i, i + len)
        .join(" ")
        .toLowerCase();
      if (PROPER_KEYS.has(key)) {
        const entry = PROPER_NOUNS[key];
        return { key, entry, startIndex: i, endIndex: i + len - 1 };
      }
    }
  }
  return null;
}

function properTraits(entry) {
  return {
    quantity: entry?.quantity === "plural" ? "plural" : "singular",
    gender: entry?.gender === "feminine" ? "feminine" : "masculine",
  };
}

function findVerbLemma(sentence) {
  const tokens = tokenize(sentence);
  for (const tok of tokens) if (LEMMAS.has(tok)) return tok;
  for (const tok of tokens) {
    const lemma = guessLemmaFromToken(tok);
    if (lemma && LEMMAS.has(lemma)) return lemma;
  }
  return null;
}

function nextContentToken(tokens, i) {
  for (let j = i + 1; j < tokens.length; j++) {
    const t = tokens[j];
    if (!t) continue;
    if (t === "not" || t === "never") continue;
    return t;
  }
  return null;
}

function applyAuxUseRules(tokens, i, verbEntry) {
  const rules = verbEntry?.en?.uses;
  if (!Array.isArray(rules) || rules.length === 0) return null;

  const nextTok = nextContentToken(tokens, i);
  const nextHit = nextTok ? VERB_FORM_INDEX.get(nextTok) : null;

  for (const r of rules) {
    const when = r?.when || {};
    if (when.default) return r?.treat_as || null;
    if (when.next_tok && nextTok === when.next_tok) return r?.treat_as || null;
    if (when.next_form && nextHit?.formTag === when.next_form)
      return r?.treat_as || null;
    if (when.next_is_gerund && nextTok && nextTok.endsWith("ing"))
      return r?.treat_as || null;
  }
  return null;
}

function shouldSkipVerbCandidate(tokens, i) {
  const tok = tokens[i];
  if (!tok) return true;
  if (EN_MISC_STOP.has(tok)) return true;

  const lemma = guessLemmaFromToken(tok);
  const verbEntry = lemma ? VERBS[lemma] : null;

  // If token is an auxiliary-form (has/have/had/is/are/etc)
  if (EN_AUX.has(tok)) {
    // If we don't even have it in verbs.json, treat as pure aux and skip
    if (!verbEntry) return true;

    // If verb declares it can be aux OR main, decide from rules
    if (verbEntry?.en?.is_aux_candidate === true) {
      const treatAs = applyAuxUseRules(tokens, i, verbEntry);
      return treatAs === "aux";
    }

    // Otherwise keep old behavior: skip aux tokens
    return true;
  }

  return false;
}
function tryTranslatePossessionHave({ sentence, tokens, meta }) {
  const verbEntry = VERBS?.have;
  const cfg = verbEntry?.possession;
  if (!cfg) return null;

  const haveForms = new Set(["have", "has", "had"]);
  const leadDo = new Set(["do", "does", "did"]);

  function isAuxHaveAt(i) {
    const t = tokens[i];
    if (!haveForms.has(t)) return false;
    const next = tokens[i + 1];
    if (!next) return false;

    // NOT possession:
    // - perfect: has eaten / have gone
    // - perfect-cont: has been eating
    // - modal-ish: have to go
    if (next === "been") return true;
    if (next === "to") return true;
    if (typeof isParticipleToken === "function" && isParticipleToken(next))
      return true;

    return false;
  }

  const iHaveLex = tokens.findIndex(
    (t, i) => haveForms.has(t) && !isAuxHaveAt(i)
  );
  if (iHaveLex === -1) return null;

  // ----- subject span -----
  let subjStart = 0;
  if (leadDo.has(tokens[0]) || haveForms.has(tokens[0])) subjStart = 1;

  let subjEnd = iHaveLex;
  if (iHaveLex === 0) {
    // inversion like "has he ..."
    subjEnd = Math.min(tokens.length, subjStart + 4);
  }

  const subjectPronounToken =
    typeof detectPronounTokenInSpan === "function"
      ? detectPronounTokenInSpan(tokens, "subject", subjStart, subjEnd)
      : null;

  const subjProper =
    typeof findProperNounInSpan === "function"
      ? findProperNounInSpan(tokens, subjStart, subjEnd)
      : null;

  const subjNoun =
    typeof findNounPhraseInSpan === "function"
      ? findNounPhraseInSpan(tokens, subjStart, subjEnd)
      : null;

  let translatedSubject = null;
  let possessorPhrase = null;

  if (subjectPronounToken) {
    const tok = subjectPronounToken.toLowerCase();
    const key = PRONOUN_MAP?.subject?.[tok];
    const qty =
      typeof inferQuantityFromToken === "function"
        ? inferQuantityFromToken(tok)
        : "singular";

    const pr = getUrduPronounByKey(cfg.pronoun_role, qty, key);
    if (pr) possessorPhrase = applyTemplate(cfg.pronoun_template, { PRON: pr });

    translatedSubject =
      typeof getUrduSubjectPronoun === "function"
        ? getUrduSubjectPronoun(subjectPronounToken, false)
        : null;
  } else if (subjProper) {
    translatedSubject = subjProper.entry?.urdu || null;
    if (translatedSubject)
      possessorPhrase = applyTemplate(cfg.np_template, {
        NP: translatedSubject,
      });
  } else if (subjNoun) {
    const builtSubj = buildUrduNounPhrase({
      lemma: subjNoun.lemma,
      rawToken: subjNoun.rawToken,
      determiner: subjNoun.determiner,
      adjectives: subjNoun.adjectives,
      grammaticalCase: "direct",
    });
    translatedSubject = builtSubj.phrase;
    if (translatedSubject)
      possessorPhrase = applyTemplate(cfg.np_template, {
        NP: translatedSubject,
      });
  }

  if (!possessorPhrase) return null;

  // ----- object span -----
  const objStart = Math.max(iHaveLex + 1, subjEnd);
  const objEnd = tokens.length;

  const urduWh = typeof whToUrdu === "function" ? whToUrdu(meta.wh) : null;

  let translatedObject = null;
  let objectTraits = { quantity: "singular", gender: "masculine" };

  if (urduWh) {
    translatedObject = urduWh;
  } else {
    const objProper =
      typeof findProperNounInSpan === "function"
        ? findProperNounInSpan(tokens, objStart, objEnd)
        : null;

    const objNoun =
      typeof findNounPhraseInSpan === "function"
        ? findNounPhraseInSpan(tokens, objStart, objEnd)
        : null;

    if (objProper) {
      translatedObject = objProper.entry?.urdu || null;
      objectTraits =
        typeof properTraits === "function"
          ? properTraits(objProper.entry)
          : objectTraits;
    } else if (objNoun) {
      const builtObj = buildUrduNounPhrase({
        lemma: objNoun.lemma,
        rawToken: objNoun.rawToken,
        determiner: objNoun.determiner,
        adjectives: objNoun.adjectives,
        grammaticalCase: "direct",
      });
      translatedObject = builtObj.phrase;
      objectTraits =
        typeof nounTraitsFromEntry === "function"
          ? nounTraitsFromEntry(builtObj.entry, builtObj.quantity)
          : objectTraits;
    }
  }

  if (!translatedObject) translatedObject = urduWh || null;
  if (!translatedObject) return null;

  // tense selection (simple, for possession)
  const isFuture = tokens.includes("will") || tokens.includes("shall");
  const isPast = tokens.includes("did") || tokens[iHaveLex] === "had";

  const objPlural = objectTraits.quantity === "plural";
  const objFem = objectTraits.gender === "feminine";

  let copula = "ہے";
  if (isFuture) {
    copula = objPlural
      ? objFem
        ? cfg.copula.future.fem_plural
        : cfg.copula.future.masc_plural
      : objFem
      ? cfg.copula.future.fem_singular
      : cfg.copula.future.masc_singular;
  } else if (isPast) {
    copula = objPlural
      ? cfg.copula.past.plural
      : objFem
      ? cfg.copula.past.fem_singular
      : cfg.copula.past.masc_singular;
  } else {
    copula = objPlural
      ? cfg.copula.present.plural
      : cfg.copula.present.singular;
  }

  const needsFrontKya = meta.isQuestion && !meta.wh;

  let urdu_sentence = [
    needsFrontKya ? "کیا" : null,
    possessorPhrase,
    translatedObject,
    meta.isNegative ? "نہیں" : null,
    copula,
  ]
    .filter(Boolean)
    .join(" ")
    .trim();

  if (meta.isQuestion) urdu_sentence += "؟";

  return {
    ok: true,
    detected: {
      lemma: "have",
      tense: isFuture
        ? "future_simple"
        : isPast
        ? "past_simple"
        : "present_simple",
      voice: "active",
      mood: meta.isQuestion
        ? "question"
        : meta.isNegative
        ? "negative"
        : "affirmative",
      meta,
    },
    result: {
      urdu_lemma: verbEntry?.urdu_lemma || "پاس ہونا",
      urdu_phrase: [
        possessorPhrase,
        translatedObject,
        meta.isNegative ? "نہیں" : null,
        copula,
      ]
        .filter(Boolean)
        .join(" ")
        .trim(),
      translatedSubject,
      translatedObject,
      urdu_sentence,
    },
  };
}

function findVerbLemmaAndIndex(sentence) {
  const tokens = normTokens(sentence);

  for (let i = 0; i < tokens.length; i++) {
    if (shouldSkipVerbCandidate(tokens, i)) continue;

    const lemma = guessLemmaFromToken(tokens[i]);
    if (lemma && VERBS[lemma]) return { lemma, index: i, tokens };
  }

  return { lemma: null, index: -1, tokens };
}

function isPossessiveDet(det) {
  return ["my", "your", "his", "her", "our", "their"].includes(det);
}

function possessiveToUrdu(det, nounTraits, grammaticalCase) {
  const g = nounTraits?.gender === "feminine" ? "feminine" : "masculine";
  const q = nounTraits?.quantity === "plural" ? "plural" : "singular";
  const oblique = grammaticalCase === "oblique";

  if (g === "feminine") {
    if (det === "my") return "میری";
    if (det === "your") return "تمہاری";
    if (det === "our") return "ہماری";
    if (det === "his" || det === "her") return "اس کی";
    if (det === "their") return "ان کی";
  }

  const pluralOrObl = q === "plural" || oblique;
  if (det === "my") return pluralOrObl ? "میرے" : "میرا";
  if (det === "your") return pluralOrObl ? "تمہارے" : "تمہارا";
  if (det === "our") return pluralOrObl ? "ہمارے" : "ہمارا";
  if (det === "his" || det === "her") return pluralOrObl ? "اس کے" : "اس کا";
  if (det === "their") return pluralOrObl ? "ان کے" : "ان کا";
  return null;
}

function findNounPhraseInSpan(tokens, start, end, occupied = null) {
  for (let i = start; i < end; i++) {
    const tok = tokens[i];
    if (!tok) continue;
    if (occupied && occupied[i]) continue;
    if (AUX_SKIP.has(tok)) continue;

    const lemma = guessNounLemmaFromToken(tok);
    if (!lemma || !NOUNS[lemma]) continue;

    let adjectives = [];
    let determiner = null;

    let j = i - 1;
    while (j >= start) {
      const t = tokens[j];
      if (!t) {
        j--;
        continue;
      }
      if (occupied && occupied[j]) break;

      if (EN_DETERMINERS.has(t)) {
        determiner = t;
        break;
      }
      if (ADJ_LEMMAS.has(t)) {
        adjectives.unshift(t);
        j--;
        continue;
      }
      break;
    }

    return { lemma, index: i, rawToken: tok, determiner, adjectives };
  }
  return null;
}

function inferNounQuantity({ rawToken, determiner }) {
  const t = (rawToken || "").toLowerCase().replace(/[^a-z]/g, "");
  if (!t) return "singular";
  if (determiner === "a" || determiner === "an") return "singular";
  if (NOUN_IRREGULAR_PLURALS[t]) return "plural";
  if (t.endsWith("s") && !t.endsWith("ss")) return "plural";
  return "singular";
}

function nounTraitsFromEntry(entry, quantity) {
  const gender = entry?.gender === "feminine" ? "feminine" : "masculine";
  return { quantity: quantity === "plural" ? "plural" : "singular", gender };
}

function traitsToSubjectFormKey({ quantity, gender }) {
  if (quantity === "plural") return "plural";
  if (gender === "feminine") return "female_singular";
  return "male_singular";
}

function traitsToObjectFormKey({ quantity, gender }) {
  if (quantity === "plural") return "plural_object";
  if (gender === "feminine") return "female_object";
  return "male_object";
}

function getUrduDemonstrative(det, quantity) {
  if (!det) return null;
  const qty = quantity === "plural" ? "plural" : "singular";
  const entry = PRONOUNS?.demonstrative?.[qty]?.[det];
  return entry?.urdu || null;
}

function determinerToUrdu(det, quantity) {
  if (!det) return null;
  if (det === "a" || det === "an") return "ایک";
  if (det === "the") return null;
  return getUrduDemonstrative(det, quantity);
}

function getUrduNounForm(lemma, quantity, grammaticalCase) {
  const entry = NOUNS?.[lemma];
  if (!entry) return null;
  const qty = quantity === "plural" ? "plural" : "singular";
  const kase = grammaticalCase === "oblique" ? "oblique" : "direct";
  return entry?.forms?.[qty]?.[kase] || entry?.forms?.[qty]?.direct || null;
}

function getUrduAdjective(adjLemma, nounTraits, grammaticalCase) {
  const entry = ADJECTIVES?.[adjLemma];
  if (!entry) return null;

  if (entry.agree === false && entry.urdu) return entry.urdu;

  const formKey = traitsToSubjectFormKey(nounTraits);
  const kase = grammaticalCase === "oblique" ? "oblique" : "direct";

  const v =
    entry?.forms?.[formKey]?.[kase] ||
    entry?.forms?.[formKey]?.direct ||
    entry?.urdu;
  return v || null;
}

function buildUrduNounPhrase({
  lemma,
  rawToken,
  determiner,
  adjectives = [],
  grammaticalCase,
}) {
  const entry = NOUNS[lemma];
  const quantity = inferNounQuantity({ rawToken, determiner });
  const nounTraits = nounTraitsFromEntry(entry, quantity);

  let detUrdu = null;
  if (determiner) {
    if (isPossessiveDet(determiner))
      detUrdu = possessiveToUrdu(determiner, nounTraits, grammaticalCase);
    else detUrdu = determinerToUrdu(determiner, quantity);
  }

  const adjUrduList = (adjectives || [])
    .map((a) => getUrduAdjective(a, nounTraits, grammaticalCase))
    .filter(Boolean);

  const nounUrdu = getUrduNounForm(lemma, quantity, grammaticalCase);

  const phrase = [detUrdu, ...adjUrduList, nounUrdu]
    .filter(Boolean)
    .join(" ")
    .trim();
  return { phrase, quantity, entry };
}

function detectSubjectTraits(sentence) {
  const tokens = tokenize(sentence);
  const n = " " + normalizeText(sentence) + " ";

  if (
    tokens.includes("they") ||
    tokens.includes("them") ||
    tokens.includes("their") ||
    tokens.includes("we") ||
    tokens.includes("us") ||
    tokens.includes("our")
  )
    return { quantity: "plural", gender: "neutral" };

  if (tokens.includes("you") || tokens.includes("your"))
    return { quantity: "plural", gender: "neutral" };

  if (
    tokens.includes("she") ||
    tokens.includes("her") ||
    /\b(woman|girl|mother|sister|aunt|wife|female)\b/.test(n)
  )
    return { quantity: "singular", gender: "feminine" };

  if (
    tokens.includes("he") ||
    tokens.includes("him") ||
    /\b(man|boy|father|brother|uncle|husband|male)\b/.test(n)
  )
    return { quantity: "singular", gender: "masculine" };

  return { quantity: "singular", gender: "masculine" };
}

function detectObjectTraits(sentence) {
  const tokens = tokenize(sentence);
  const n = " " + normalizeText(sentence) + " ";

  if (tokens.includes("them") || /\b(these|those|people)\b/.test(n))
    return { quantity: "plural", gender: "neutral" };
  if (tokens.includes("her") || tokens.includes("hers"))
    return { quantity: "singular", gender: "feminine" };
  if (tokens.includes("him") || tokens.includes("his"))
    return { quantity: "singular", gender: "masculine" };
  return { quantity: "singular", gender: "neutral" };
}

function detectVerbObjectFormKey(sentence) {
  const tokens = tokenize(sentence);
  const n = " " + normalizeText(sentence) + " ";

  if (tokens.includes("them") || /\b(these|those|people)\b/.test(n))
    return "plural_object";
  if (tokens.includes("her") || tokens.includes("hers")) return "female_object";
  if (tokens.includes("him") || tokens.includes("his")) return "male_object";
  return "male_object";
}

const ACTIVE_OBJECT_TENSES = new Set(["past_simple", "past_perfect"]);

function selectFormKey({
  verbEntry,
  voice,
  tense,
  subjectFormKey,
  objectFormKey,
}) {
  if (
    voice === "active" &&
    ACTIVE_OBJECT_TENSES.has(tense) &&
    verbEntry?.transitivity?.takes_object === true &&
    verbEntry?.ergativity?.applies === true
  ) {
    return objectFormKey || "male_object";
  }
  return subjectFormKey || "male_singular";
}

function isErgativeContext({ verbEntry, voice, tense }) {
  return (
    voice === "active" &&
    ACTIVE_OBJECT_TENSES.has(tense) &&
    verbEntry?.transitivity?.takes_object === true &&
    verbEntry?.ergativity?.applies === true
  );
}

function getErgativeSubjectFallback(key) {
  const map = {
    I: "میں نے",
    you: "تم نے",
    he: "اس نے",
    she: "اس نے",
    it: "اس نے",
    we: "ہم نے",
    they: "انہوں نے",
  };
  return map[key] || null;
}

function getUrduSubjectPronoun(token, ergative) {
  if (!token) return null;
  const tok = token.toLowerCase();
  const key = PRONOUN_MAP?.subject?.[tok];
  if (!key) return null;

  const qty = inferQuantityFromToken(tok);
  const entry = PRONOUNS?.pronouns?.subject?.[qty]?.[key];

  if (!ergative) return entry?.urdu || null;
  if (entry?.ergative) return entry.ergative;
  return getErgativeSubjectFallback(key) || entry?.urdu || null;
}

function getUrduPhraseBase({
  verbEntry,
  voice,
  tense,
  subjectFormKey,
  objectFormKey,
}) {
  const tenseBlock = verbEntry?.voice?.[voice]?.[tense];
  if (!tenseBlock)
    return {
      ok: false,
      error: `Missing dataset for voice=${voice}, tense=${tense}`,
    };

  const formKey = selectFormKey({
    verbEntry,
    voice,
    tense,
    subjectFormKey,
    objectFormKey,
  });
  const phrase = tenseBlock?.[formKey];

  if (!phrase)
    return {
      ok: false,
      error: `Missing phrase for formKey=${formKey} (voice=${voice}, tense=${tense})`,
    };
  return { ok: true, phrase, formKey };
}

function detectWhWord(sentence) {
  const tokens = tokenize(sentence).map((t) => t.replace(/\?+$/g, ""));
  return tokens.find((t) => WH_WORDS.has(t)) || null;
}

function detectMeta(sentence) {
  const wh = detectWhWord(sentence);
  return {
    wh,
    isQuestion: isQuestion(sentence) || Boolean(wh),
    isNegative: isNegative(sentence),
  };
}

function stripUrduEndPunct(s) {
  return (s || "").replace(/[؟?۔.!]+$/g, "").trim();
}

function applyNegation(phrase, tense) {
  let p = stripUrduEndPunct(phrase).replace(/\s+/g, " ").trim();
  if (!p) return "نہیں";
  if (/\bنہیں\b/.test(p)) return p;

  const toks = p.split(" ").filter(Boolean);
  const hasRaha = toks.some((t) => ["رہا", "رہی", "رہے"].includes(t));

  if (hasRaha && toks.length >= 2) toks.splice(1, 0, "نہیں");
  else toks.unshift("نہیں");

  if (tense === "present_simple") {
    const last = toks[toks.length - 1];
    if (["ہے", "ہیں", "ہوں"].includes(last)) toks.pop();
  }

  return toks.join(" ").replace(/\s+/g, " ").trim();
}

// Urdu punctuation equivalents (keep others unchanged)
function mapPunctToUrdu(p) {
  return String(p || "")
    .replace(/\?/g, "؟")
    .replace(/\./g, "۔")
    .replace(/,/g, "،")
    .replace(/;/g, "؛");
  // ':' usually stays ':', dashes stay as-is, quotes/brackets stay as-is
}

// Split a raw whitespace chunk into: leading punct, core, trailing punct
function splitTokenPunct(part) {
  const s = String(part || "");
  // leading = opening quotes/brackets etc
  // core = the "word-ish" middle
  // trailing = punctuation/closing quotes/brackets after the word
  const m = s.match(/^([(\["'“‘«]*)(.*?)([)\]"'”’».,;:!?…]*)$/);
  return {
    lead: m?.[1] || "",
    core: m?.[2] || "",
    trail: m?.[3] || "",
  };
}

/**
 * Align punctuation to your already-computed clean tokens.
 * Returns arrays lead[i], trail[i] where i is the token index in `tokens`.
 *
 * Works best when tokens were produced from the same raw order (normal sentences).
 */
function extractTokenPunctuation(sentence, tokens) {
  const parts = String(sentence || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const lead = new Array(tokens.length).fill("");
  const trail = new Array(tokens.length).fill("");

  let j = 0;
  for (const part of parts) {
    const { lead: lp, core, trail: tp } = splitTokenPunct(part);
    const clean = normalizeAux(cleanAlpha(core));
    if (!clean) continue;

    // advance until we find the matching token
    while (j < tokens.length && tokens[j] !== clean) j++;
    if (j >= tokens.length) break;

    lead[j] = lp;
    trail[j] = tp;
    j++;
  }

  // Prevent duplicating sentence-final punctuation (we handle .?! via ensureEndingPunct)
  if (tokens.length) {
    trail[tokens.length - 1] = trail[tokens.length - 1].replace(/[.?!؟]+/g, "");
  }

  return { lead, trail };
}

function attachTrail(phrase, punct) {
  if (!phrase) return phrase;
  if (!punct) return phrase;
  // attach with NO space before punctuation
  return `${phrase}${mapPunctToUrdu(punct)}`;
}

function whToUrdu(wh) {
  if (wh === "what") return "کیا";
  if (wh === "who") return "کون";
  if (wh === "where") return "کہاں";
  if (wh === "when") return "کب";
  if (wh === "why") return "کیوں";
  if (wh === "how") return "کیسے";
  return null;
}

function splitTextPreserveNewlines(text) {
  // returns array of { type: "text"|"break", value }
  const parts = String(text || "").split(/(\n+)/);
  return parts
    .filter((p) => p !== "")
    .map((p) =>
      /^\n+$/.test(p) ? { type: "break", value: p } : { type: "text", value: p }
    );
}

function splitIntoSentencesPreservePunct(textChunk) {
  const s = String(textChunk || "");
  const out = [];

  let start = 0;
  let i = 0;

  while (i < s.length) {
    const ch = s[i];
    const isEnd = ch === "." || ch === "!" || ch === "?" || ch === "؟";
    if (!isEnd) {
      i++;
      continue;
    }

    // include closing quotes/brackets immediately after punctuation
    let j = i + 1;
    while (j < s.length && /["')\]\}»]/.test(s[j])) j++;

    // spaces/tabs after sentence end (NOT newlines)
    let k = j;
    while (k < s.length && /[ \t]/.test(s[k])) k++;

    const full = s.slice(start, j).trim();
    const endPunct = s[i]; // the actual . ! ? ؟
    const endSuffix = s.slice(i + 1, j); // closing quotes/brackets after it
    const core = s.slice(start, i + 1).trim(); // sentence core incl. end punct, no suffix
    const sep = s.slice(j, k);

    if (full) {
      out.push({ raw: full, core, endPunct, endSuffix, sep });
    }

    start = k;
    i = k;
  }

  const tail = s.slice(start).trim();
  if (tail)
    out.push({ raw: tail, core: tail, endPunct: "", endSuffix: "", sep: "" });

  return out;
}

function mapEndPunctToUrdu(p) {
  if (p === "?") return "؟";
  if (p === "؟") return "؟";
  if (p === ".") return "۔";
  if (p === "!") return "!";
  return "";
}

function ensureEndingPunct(urduSentence, originalEndPunct, endSuffix = "") {
  const want = mapEndPunctToUrdu(originalEndPunct);
  const s = stripUrduEndPunct(urduSentence || "");

  if (!want) return (urduSentence || "").trim() + (endSuffix || "");

  // if already ended as question, keep it but still re-add suffix
  const already = (urduSentence || "").trim();
  if (/(؟|\?)$/.test(already)) return already + (endSuffix || "");

  return (s + want + (endSuffix || "")).trim();
}

/**
 * Wraps your existing /api/translate logic so we can reuse it for paragraphs.
 * Returns the same JSON object you currently send via res.json(...).
 */
function translateOneSentence(sentence, bodyOverrides = {}) {
  const s = (sentence || "").trim();
  if (!s) return { ok: false, error: "sentence is required" };

  const { lemma, index: verbIndex, tokens } = findVerbLemmaAndIndex(s);

  const punct = extractTokenPunctuation(s, tokens);
  const leadingPunct = punct.lead?.[0] || "";

  const tense = detectTense(s);
  const voice = detectVoice(s);
  const meta = detectMeta(s);

  const mood = meta.isQuestion
    ? "question"
    : meta.isNegative
    ? "negative"
    : "affirmative";

  const poss = tryTranslatePossessionHave({ sentence: s, tokens, meta });
  if (poss) return poss;

  const verbEntry = VERBS[lemma];
  const ergative = isErgativeContext({ verbEntry, voice, tense });

  const subjectPronounToken = detectPronounToken(s, "subject");
  let objectPronounToken = null;

  const ppBefore =
    verbIndex !== -1
      ? collectPrepositionalPhrases(tokens, 0, verbIndex)
      : { pps: [], occupied: [] };

  const ppAfter =
    verbIndex !== -1
      ? collectPrepositionalPhrases(tokens, verbIndex + 1, tokens.length)
      : { pps: [], occupied: [] };

  const ppPhrases = [...(ppBefore.pps || []), ...(ppAfter.pps || [])]
    .map((p) => {
      const endIdx = (p.spanEnd || 0) - 1;
      const tr = attachTrail(p.phrase, punct.trail[endIdx]);
      return tr;
    })
    .filter(Boolean);

  const occupiedAfterVerb = ppAfter.occupied;

  const subjProper =
    verbIndex !== -1 ? findProperNounInSpan(tokens, 0, verbIndex) : null;
  const objProper =
    verbIndex !== -1
      ? findProperNounInSpan(
          tokens,
          verbIndex + 1,
          tokens.length,
          4,
          occupiedAfterVerb
        )
      : null;

  const subjNoun =
    verbIndex !== -1 ? findNounPhraseInSpan(tokens, 0, verbIndex) : null;
  const objNoun =
    verbIndex !== -1
      ? findNounPhraseInSpan(
          tokens,
          verbIndex + 1,
          tokens.length,
          occupiedAfterVerb
        )
      : null;

  let subjectTraits = detectSubjectTraits(s);
  let objectTraits = detectObjectTraits(s);

  let translatedSubject = null;

  if (subjectPronounToken) {
    translatedSubject = getUrduSubjectPronoun(subjectPronounToken, ergative);
    subjectTraits = detectSubjectTraits(s);
  } else if (subjProper) {
    translatedSubject = subjProper.entry?.urdu || null;
    if (ergative && translatedSubject)
      translatedSubject = `${translatedSubject} نے`;
    subjectTraits = properTraits(subjProper.entry);
  } else if (subjNoun) {
    const subjCase = ergative ? "oblique" : "direct";
    const built = buildUrduNounPhrase({
      lemma: subjNoun.lemma,
      rawToken: subjNoun.rawToken,
      determiner: subjNoun.determiner,
      adjectives: subjNoun.adjectives,
      grammaticalCase: subjCase,
    });
    translatedSubject = built.phrase;
    if (ergative && translatedSubject)
      translatedSubject = `${translatedSubject} نے`;
    subjectTraits = nounTraitsFromEntry(built.entry, built.quantity);
  }

  // figure out where subject ends in token indices
  let subjEnd = null;

  if (subjectPronounToken) {
    const idx = indexOfTok(tokens, subjectPronounToken, 0);
    if (idx !== -1) subjEnd = idx + 1;
  } else if (subjProper) {
    subjEnd = subjProper.endIndex + 1;
  } else if (subjNoun) {
    subjEnd = subjNoun.index + 1;
  }

  if (translatedSubject && subjEnd != null) {
    translatedSubject = attachTrail(
      translatedSubject,
      punct.trail[subjEnd - 1]
    );
  }
  if (leadingPunct) {
    // put leading punctuation BEFORE the first real word (“ ( [ etc)
    translatedSubject = `${leadingPunct}${translatedSubject || ""}`.trim();
  }

  const urduWh = whToUrdu(meta.wh);
  let translatedObject = null;

  if (!urduWh) {
    objectPronounToken = detectPronounTokenInSpan(
      tokens,
      "object",
      verbIndex + 1,
      tokens.length,
      occupiedAfterVerb
    );

    if (objectPronounToken) {
      translatedObject = getUrduPronoun("object", objectPronounToken);
      objectTraits = detectObjectTraits(s);
    } else if (objProper) {
      translatedObject = objProper.entry?.urdu || null;
      objectTraits = properTraits(objProper.entry);
    } else if (objNoun) {
      const builtObj = buildUrduNounPhrase({
        lemma: objNoun.lemma,
        rawToken: objNoun.rawToken,
        determiner: objNoun.determiner,
        adjectives: objNoun.adjectives,
        grammaticalCase: "direct",
      });
      translatedObject = builtObj.phrase;
      objectTraits = nounTraitsFromEntry(builtObj.entry, builtObj.quantity);
    }
  }

  let objEnd = null;
  if (objectPronounToken) {
    const idx = indexOfTok(tokens, objectPronounToken, verbIndex + 1);
    if (idx !== -1) objEnd = idx + 1;
  } else if (objProper) {
    objEnd = objProper.endIndex + 1;
  } else if (objNoun) {
    objEnd = objNoun.index + 1;
  }

  if (translatedObject && objEnd != null) {
    translatedObject = attachTrail(translatedObject, punct.trail[objEnd - 1]);
  }

  const autoSubjectFormKey = traitsToSubjectFormKey(subjectTraits);
  const autoObjectFormKey =
    (objNoun || objProper) && !urduWh && !objectPronounToken
      ? traitsToObjectFormKey(objectTraits)
      : detectVerbObjectFormKey(s);

  const subjectFormKey =
    String(bodyOverrides?.subjectFormKey || "").trim() || autoSubjectFormKey;

  const objectFormKey =
    String(bodyOverrides?.objectFormKey || "").trim() || autoObjectFormKey;

  const pick = getUrduPhraseBase({
    verbEntry,
    voice,
    tense,
    subjectFormKey,
    objectFormKey,
  });

  if (!pick.ok) {
    return {
      ok: false,
      error: pick.error,
      detected: {
        lemma,
        tense,
        voice,
        mood,
        meta,
        subjectFormKey,
        objectFormKey,
        auto: {
          subjectTraits,
          objectTraits,
          subjectFormKey: autoSubjectFormKey,
          objectFormKey: autoObjectFormKey,
        },
      },
    };
  }

  let verbPhrase = stripUrduEndPunct(pick.phrase);
  if (meta.isNegative) verbPhrase = applyNegation(verbPhrase, tense);

  const needsFrontKya = meta.isQuestion && !urduWh;
  const objectSlot = urduWh ? urduWh : translatedObject;

  verbPhrase = attachTrail(verbPhrase, punct.trail[tokens.length - 1]);

  let urdu_sentence = [
    needsFrontKya ? "کیا" : null,
    translatedSubject,
    ...ppPhrases,
    objectSlot,
    verbPhrase,
  ]
    .filter(Boolean)
    .join(" ")
    .trim();

  if (meta.isQuestion) urdu_sentence += "؟";

  return {
    ok: true,
    detected: {
      lemma,
      tense,
      voice,
      mood,
      meta,
      used_form_key: pick.formKey,
      subjectFormKey,
      objectFormKey,
      pronouns: { subjectPronounToken, objectPronounToken },
      nouns: {
        subjectNoun: subjNoun?.lemma || null,
        objectNoun: objNoun?.lemma || null,
      },
      auto: {
        subjectTraits,
        objectTraits,
        subjectFormKey: autoSubjectFormKey,
        objectFormKey: autoObjectFormKey,
      },
    },
    result: {
      urdu_lemma: verbEntry?.urdu_lemma || null,
      urdu_phrase: verbPhrase,
      translatedSubject,
      translatedObject,
      urdu_sentence,
    },
  };
}

app.get("/", (_req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

app.post("/api/translate", (req, res) => {
  const input = String(req.body?.sentence || "").trim();
  if (!input)
    return res.status(400).json({ ok: false, error: "sentence is required" });

  // Split into newline blocks -> sentence segments
  const blocks = splitTextPreserveNewlines(input);

  const sentenceJobs = [];
  for (const b of blocks) {
    if (b.type === "break") {
      sentenceJobs.push({ type: "break", value: b.value });
      continue;
    }
    const segs = splitIntoSentencesPreservePunct(b.value);
    if (segs.length === 0) {
      // keep whitespace-only chunks as-is
      sentenceJobs.push({ type: "text", value: b.value });
      continue;
    }
    for (const seg of segs) sentenceJobs.push({ type: "sentence", ...seg });
  }

  const sentenceOnly = sentenceJobs.filter((x) => x.type === "sentence");
  const isParagraph = sentenceOnly.length > 1 || /\n/.test(input);

  // If it's a single sentence, keep EXACT old behavior/shape
  // If it's a single sentence, keep EXACT old behavior/shape
  if (!isParagraph) {
    // Use the same sentence splitter so punctuation like: ." or ?)" works
    const segs = splitIntoSentencesPreservePunct(input);
    const oneSeg = segs[0] || { core: input, endPunct: "", endSuffix: "" };

    const one = translateOneSentence(oneSeg.core ?? input, req.body);

    // Add Urdu punctuation mapping here too (so single-sentence mode matches paragraph mode)
    if (one?.ok && one?.result?.urdu_sentence) {
      one.result.urdu_sentence = ensureEndingPunct(
        one.result.urdu_sentence,
        oneSeg.endPunct,
        oneSeg.endSuffix
      );
    }

    return res.json(one);
  }

  // Paragraph mode: translate each sentence, preserve newlines
  const perSentence = [];
  const outPieces = [];
  for (const job of sentenceJobs) {
    if (job.type === "break") {
      outPieces.push(job.value); // preserve exact newlines
      continue;
    }
    if (job.type === "text") {
      outPieces.push(job.value);
      continue;
    }

    // IMPORTANT: translate only the "core" (no trailing quotes/brackets after .?!)
    const source = job.core ?? job.raw;
    const resp = translateOneSentence(source, req.body);

    // IMPORTANT: re-add Urdu punctuation + any trailing closing quotes/brackets
    const urdu = resp.ok
      ? ensureEndingPunct(
          resp.result.urdu_sentence,
          job.endPunct,
          job.endSuffix
        )
      : job.raw;

    perSentence.push({
      input: job.raw, // keep original for debugging
      ok: !!resp.ok,
      endPunct: job.endPunct || "",
      output: resp.ok ? urdu : null,
      error: resp.ok ? null : resp.error,
      full: resp,
    });

    outPieces.push(urdu);
    outPieces.push(job.sep || "");
  }

  // Clean up: remove trailing spaces before newlines, collapse repeated spaces
  let urdu_text = outPieces.join("");
  urdu_text = urdu_text.replace(/[ \t]+\n/g, "\n").trim();

  const allOk = perSentence.every((x) => x.ok);

  return res.json({
    ok: allOk,
    mode: "paragraph",
    input: {
      sentence_count: perSentence.length,
    },
    result: {
      urdu_text,
      sentences: perSentence,
    },
  });
});

app.get("/health", (_req, res) => res.json({ ok: true }));

app.listen(PORT, () => {
  console.log(`✅ Server running: http://localhost:${PORT}`);
});
