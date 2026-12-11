// Read the generator's data fields only. No nodes from the supplied HTML enter the site.
export function wordKey(text) {
  return text.normalize("NFC").replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}\p{M}]+$/gu, "");
}

export function slugFrom(filename) {
  const slug = filename.replace(/\.html?$/i, "").normalize("NFKC").toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "");
  if (!slug) throw new Error("Give the HTML file a name with letters or numbers.");
  return slug;
}

export function readExport(root, filename) {
  const pages = Array.from(root.querySelectorAll("section"), (section, page) => {
    const img = section.querySelector("img");
    const image = img?.getAttribute("src") || "";
    if (image && !/^data:image\/(?:jpeg|png|webp|gif);base64,[A-Za-z0-9+/=\s]+$/i.test(image)) {
      throw new Error(`Page ${page + 1} needs an embedded JPEG, PNG, WebP, or GIF illustration.`);
    }
    const sentences = Array.from(section.querySelectorAll(".pair"), pair => {
      const text = lang => pair.querySelector(`p[lang="${lang}"]`)?.textContent.trim().replace(/\s+/gu, " ");
      const he = text("he"), en = text("en");
      if (!he || !en) throw new Error(`Page ${page + 1} has an incomplete Hebrew/English pair.`);
      const overrides = {};
      const tokens = he.split(" ");
      for (const node of pair.querySelectorAll('p[lang="he"] [data-word-index]')) {
        const raw = node.getAttribute("data-word-index");
        const at = Number(raw), reading = node.getAttribute("data-reading")?.trim(), meaning = node.getAttribute("data-en")?.trim();
        if (!/^\d+$/.test(raw) || !tokens[at] || !wordKey(tokens[at]) || wordKey(node.textContent) !== wordKey(tokens[at]) || overrides[at] || !reading || !meaning) {
          throw new Error(`Page ${page + 1} has a word lookup that does not match the text.`);
        }
        overrides[at] = { reading, en: meaning };
      }
      return Object.keys(overrides).length ? { he, en, overrides } : { he, en };
    });
    if (!sentences.length && !image) throw new Error(`Page ${page + 1} is empty.`);
    return { image, alt: img?.getAttribute("alt") || "", sentences };
  });
  const title = pages[0]?.sentences[0];
  if (!title) throw new Error("The first section needs a title pair with Hebrew and English paragraphs.");
  return { slug: slugFrom(filename), he: title.he, en: title.en, pages };
}

export function vocabulary(book) {
  const words = new Map();
  for (const page of book.pages) for (const sentence of page.sentences) {
    for (const text of sentence.he.split(" ")) {
      const key = wordKey(text);
      if (key && !words.has(key)) words.set(key, sentence);
    }
  }
  return words;
}

export function compilePage(page, glossary) {
  const sentences = page.sentences.map(({ he, en, overrides }) => {
    const words = he.split(" ").map((text, at) => {
      const key = wordKey(text);
      if (!key) return { text };
      const entry = overrides?.[at] || glossary.get(key);
      if (!entry?.en?.trim() || !entry?.reading?.trim()) throw new Error("Missing word lookup: " + key);
      return { text, en: entry.en.trim(), reading: entry.reading.trim(), ...(overrides?.[at] && {contextual: true}) };
    });
    const reading = words.map(word => word.reading
      ? word.text.normalize("NFC").replace(wordKey(word.text), () => word.reading).replaceAll("״", '"')
      : word.text).join(" ");
    return { he, en, reading, words };
  });
  return { image: page.image, alt: page.alt, sentences };
}

export function readGlossary(root) {
  const script = root.querySelector('script[type="application/json"][id="story-glossary"]');
  if (!script) return new Map();
  let values;
  try { values = JSON.parse(script.textContent); } catch { throw new Error("The embedded story glossary has invalid JSON."); }
  if (!Array.isArray(values)) throw new Error("The embedded glossary must be a list of words.");
  const result = new Map();
  for (const entry of values) {
    if (![entry?.word, entry?.en, entry?.reading].every(value => typeof value === "string" && value.trim())) {
      throw new Error("Each embedded glossary entry needs word, en, and reading.");
    }
    result.set(wordKey(entry.word), {en: entry.en, reading: entry.reading});
  }
  return result;
}
