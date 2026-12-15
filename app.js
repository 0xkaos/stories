"use strict";

let books = null;
const pageCache = new Map();
let catalogRequest;
let catalogFailed = false;
let navigation = 0;
let pageData = null;
const byId = id => document.getElementById(id);
const NS = "http://www.w3.org/2000/svg";
let currentBook = null;
let currentPage = 1;
let mode = "word";
let lookupAnchor = null;
let lastShelfLink = null;

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function icon(name) {
  const svg = document.createElementNS(NS, "svg");
  const use = document.createElementNS(NS, "use");
  svg.setAttribute("class", "icon");
  svg.setAttribute("aria-hidden", "true");
  use.setAttribute("href", "#glyph-" + name);
  svg.append(use);
  return svg;
}

function bookLink(book, page = 1) {
  return "#read/" + encodeURIComponent(book.slug) + "/" + page;
}

function hebrew(node) {
  node.lang = "he";
  node.dir = "rtl";
  return node;
}

function searchText(value) {
  return value.normalize("NFKD").toLowerCase().replace(/[\u0591-\u05c7’'\-]/g, "").trim();
}

function renderFeatured(book) {
  byId("featured-story").hidden = !book;
  if (!book) return;
  byId("featured-en").textContent = book.en;
  byId("featured-he").textContent = book.he;
  byId("featured-link").href = bookLink(book);
  const image = byId("featured-cover");
  image.parentElement.hidden = !book.cover;
  if (book.cover) image.src = book.cover;
  else image.removeAttribute("src");
}

function renderShelf() {
  if (!books) return;
  const query = searchText(byId("search").value);
  const matches = books.filter(book => [book.en, book.he].some(title => searchText(title).includes(query)));
  const shelf = byId("shelf");
  shelf.replaceChildren();
  byId("count").textContent = matches.length + (matches.length === 1 ? " story" : " stories");
  byId("empty").hidden = matches.length > 0;
  byId("empty").querySelector("p").textContent = books.length ? "No stories match your search." : "No stories have been published yet.";
  byId("clear-search").hidden = !books.length;

  for (const book of matches) {
    const link = element("a", "card");
    link.href = bookLink(book);
    const art = element("div", "card-art");
    const image = element("img");
    if (book.cover) {
      image.src = book.cover;
      image.alt = "";
      image.loading = "lazy";
      art.append(image);
    }
    const copy = element("div", "card-copy");
    const meta = element("span", "card-meta");
    meta.append(icon("page"), book.count + " pages");
    const bottom = element("div", "card-bottom");
    const arrow = element("span", "card-arrow");
    bottom.dir = "rtl";
    const forward = icon("arrow");
    forward.classList.add("reverse");
    arrow.append(forward);
    bottom.append(hebrew(element("span", "card-he", book.he)), arrow);
    copy.append(meta, element("h3", "", book.en), bottom);
    link.append(art, copy);
    shelf.append(link);
  }
}

function loadCatalog() {
  if (catalogRequest) return catalogRequest;
  byId("catalog-error").hidden = true;
  if (!books) byId("count").textContent = "Loading stories…";
  catalogRequest = Promise.resolve().then(() => window.StoryCloud.catalog()).then(rows => {
    books = rows;
    catalogFailed = false;
    renderFeatured(books.find(book => book.featured));
    renderShelf();
  }).catch(() => {
    catalogFailed = true;
    if (!books) byId("count").textContent = "";
    byId("catalog-error").hidden = false;
  }).finally(() => { catalogRequest = null; });
  return catalogRequest;
}

function notice(message, retry = false) {
  byId("page-notice").hidden = !message;
  byId("page-notice").querySelector("span").textContent = message;
  byId("retry-page").hidden = !retry;
}

async function route() {
  const turn = ++navigation;
  const match = location.hash.match(/^#read\/([^/]+)(?:\/(\d+))?$/u);
  const previousBook = currentBook;
  closeLookup();
  if (byId("info").open) byId("info").close();
  byId("library").hidden = Boolean(match);
  byId("reader").hidden = !match;
  if (!match) {
    currentBook = null;
    document.title = "Hebrew Story Library · Alephbetical";
    if (previousBook) {
      const link = lastShelfLink?.isConnected ? lastShelfLink : byId("library-title");
      link.focus({ preventScroll: true });
      link.scrollIntoView({ block: "nearest" });
    }
    return;
  }
  let slug;
  try { slug = decodeURIComponent(match[1]); } catch { slug = ""; }
  let book = books?.find(item => item.slug === slug);
  pageData = null;
  byId("story-text").replaceChildren();
  byId("page-art").hidden = true;
  if (!book) {
    currentBook = null;
    byId("story-en").textContent = "";
    byId("story-he").textContent = "";
    byId("workspace").querySelector(".pagination").hidden = true;
    notice("Loading story…");
    if (catalogRequest) await catalogRequest;
    if (turn !== navigation) return;
    book = books?.find(item => item.slug === slug);
    if (!book) {
      document.title = "Story unavailable · Alephbetical";
      notice(catalogFailed ? "Couldn’t load this story." : "This story is no longer in the library.", catalogFailed);
      return;
    }
  }
  currentBook = book;
  currentPage = Math.max(1, Math.min(Number(match[2]) || 1, book.count));
  const pageIndex = currentPage - 1;
  if (location.hash !== bookLink(book, currentPage)) history.replaceState(null, "", bookLink(book, currentPage));
  if (book !== previousBook) {
    byId("story-en").textContent = book.en;
    byId("story-he").textContent = book.he;
    byId("page-number").replaceChildren(...Array.from({length: book.count}, (_, i) =>
      new Option((i + 1) + " / " + book.count, i + 1)));
    byId("story-title").focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }
  byId("workspace").querySelector(".pagination").hidden = false;
  byId("page-number").value = String(currentPage);
  byId("prev").disabled = currentPage === 1;
  byId("next").disabled = currentPage === book.count;
  byId("translation-mode").hidden = true;
  const status = book.en + " · Page " + currentPage + " of " + book.count;
  document.title = status + " · Alephbetical";
  byId("page-status").textContent = status;
  const id = book.pageIds[pageIndex];
  let page = pageCache.get(id);
  if (!page) {
    notice("Loading page…");
    try {
      page = await window.StoryCloud.page(book, pageIndex);
      pageCache.set(id, page);
    } catch {
      if (turn === navigation) notice("Couldn’t load this page.", true);
      return;
    }
  }
  if (turn !== navigation) return;
  pageData = page;
  notice("");
  if (page.image) {
    byId("page-art").src = page.image;
    byId("page-art").alt = page.alt;
    byId("page-art").hidden = false;
  }
  renderText();
  if (previousBook === book && byId("workspace").getBoundingClientRect().top < -20) {
    byId("workspace").scrollIntoView({ block: "start" });
  }
}

function goToPage(number) {
  if (currentBook && number >= 1 && number <= currentBook.count) location.hash = bookLink(currentBook, number);
}

function renderText() {
  if (!pageData) return;
  const words = mode === "word";
  const text = byId("story-text");
  text.replaceChildren();
  text.classList.toggle("cover-title", currentPage === 1 && pageData.sentences.length === 1);
  byId("word-mode").setAttribute("aria-pressed", words);
  byId("line-mode").setAttribute("aria-pressed", !words);
  byId("translation-mode").hidden = !pageData.sentences.length;
  pageData.sentences.forEach((sentence, s) => {
    const line = element("p", "passage");
    if (words) {
      sentence.words.forEach((word, w) => {
        if (w) line.append(" ");
        if (!word.reading) { line.append(word.text); return; }
        const button = element("button", "lookup-word", word.text);
        button.type = "button";
        button.dataset.sentence = s;
        button.dataset.word = w;
        button.setAttribute("aria-haspopup", "dialog");
        line.append(button);
      });
    } else {
      const button = element("button", "lookup-line", sentence.he);
      button.type = "button";
      button.dataset.sentence = s;
      button.setAttribute("aria-haspopup", "dialog");
      line.append(button);
    }
    text.append(line);
  });
}

function setMode(newMode) {
  closeLookup();
  mode = newMode;
  renderText();
}

function positionLookup() {
  if (!lookupAnchor) return;
  const anchor = lookupAnchor.getBoundingClientRect();
  const popup = byId("lookup");
  if (anchor.bottom < 0 || anchor.top > window.innerHeight) {
    closeLookup();
    return;
  }
  const gap = 9;
  const width = popup.offsetWidth;
  const height = popup.offsetHeight;
  const left = Math.max(gap, Math.min(anchor.left + (anchor.width - width) / 2, window.innerWidth - width - gap));
  const fitsBelow = anchor.bottom + gap + height <= window.innerHeight - gap;
  const top = fitsBelow ? anchor.bottom + gap : anchor.top - gap - height;
  popup.style.left = left + "px";
  popup.style.top = Math.max(gap, Math.min(top, window.innerHeight - height - gap)) + "px";
}

function closeLookup(restoreFocus = false) {
  if (!lookupAnchor) return;
  const anchor = lookupAnchor;
  lookupAnchor = null;
  byId("lookup").hidden = true;
  document.querySelectorAll(".selected").forEach(node => node.classList.remove("selected"));
  if (restoreFocus && anchor.isConnected) anchor.focus({ preventScroll: true });
}

function showLookup(anchor) {
  closeLookup();
  const group = anchor.dataset.sentence;
  const index = anchor.dataset.word;
  const sentence = pageData.sentences[group];
  let text = sentence.he, reading = sentence.reading, meaning = sentence.en;
  if (index !== undefined) {
    const word = sentence.words[index];
    text = word.text.replace(/^[״"“]+|[.,!?…:״"”]+$/gu, "");
    reading = word.reading;
    meaning = word.en;
  }
  byId("lookup-kind").textContent = index === undefined ? "Sentence translation" : "Word lookup";
  byId("lookup-he").textContent = text;
  byId("lookup-reading").textContent = reading;
  byId("lookup-en").textContent = meaning;
  document.querySelectorAll('[data-sentence="' + group + '"]').forEach(node => {
    if (node.dataset.word === index) node.classList.add("selected");
  });
  lookupAnchor = anchor;
  byId("lookup").hidden = false;
  byId("lookup").scrollTop = 0;
  positionLookup();
  byId("dismiss-lookup").focus({ preventScroll: true });
}

function showInfo() {
  closeLookup();
  const body = byId("info-body");
  body.replaceChildren();
  byId("info-title").textContent = "Reading guide";
  const sections = [
    ["Read a page", "Choose a story from the library. Turn pages from right to left. Next and the left arrow key move forward. Previous and the right arrow key take you back. The page menu jumps to a specific page."],
    ["Look up a word", "Read the Hebrew from right to left. Select a word on the illustrated page to see its English meaning and transliteration. You can also use Tab to reach a word and Enter to open it."],
    ["Translate a sentence", "Choose Sentences beside the page selector, then select a line on the page. If a sentence wraps, either line opens the full translation."],
    ["Read the transliteration", "The letters kh sound like the end of Bach, ts like the end of cats, and sh like the start of ship. An apostrophe between vowels marks a break between syllables."]
  ];
  for (const [title, description] of sections) {
    body.append(element("h3", "", title), element("p", "", description));
  }
  byId("info").showModal();
  byId("info").scrollTop = 0;
}

document.querySelector(".skip").addEventListener("click", event => {
  event.preventDefault();
  byId("main").focus();
});
byId("search").addEventListener("input", renderShelf);
byId("clear-search").addEventListener("click", () => {
  byId("search").value = "";
  renderShelf();
  byId("search").focus();
});
document.addEventListener("click", event => {
  const help = event.target.closest("[data-info]");
  if (help) showInfo();
  const selected = event.target.closest("[data-sentence]");
  if (selected) showLookup(selected);
  const link = event.target.closest('#library a[href^="#read/"]');
  if (link) lastShelfLink = link;
});
document.addEventListener("pointerdown", event => {
  if (lookupAnchor && !event.target.closest("#lookup, [data-sentence]")) closeLookup();
});
byId("close-info").addEventListener("click", () => byId("info").close());
byId("info").addEventListener("click", event => {
  if (event.target !== byId("info")) return;
  const rect = byId("info").getBoundingClientRect();
  if (event.clientX < rect.left || event.clientX > rect.right ||
      event.clientY < rect.top || event.clientY > rect.bottom) byId("info").close();
});
byId("dismiss-lookup").addEventListener("click", () => closeLookup(true));
byId("word-mode").addEventListener("click", () => setMode("word"));
byId("line-mode").addEventListener("click", () => setMode("sentence"));
byId("prev").addEventListener("click", () => goToPage(currentPage - 1));
byId("next").addEventListener("click", () => goToPage(currentPage + 1));
byId("page-number").addEventListener("change", event => goToPage(Number(event.target.value)));
document.addEventListener("keydown", event => {
  if (event.key === "Tab" && event.target === byId("dismiss-lookup")) closeLookup(true);
  if (event.key === "Escape" && lookupAnchor) {
    event.preventDefault();
    closeLookup(true);
    return;
  }
  if (!currentBook || lookupAnchor || byId("info").open || event.defaultPrevented ||
      event.altKey || event.metaKey || event.ctrlKey || event.target.closest("select,input,textarea")) return;
  if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
    event.preventDefault();
    goToPage(currentPage + (event.key === "ArrowLeft" ? 1 : -1));
  }
});
window.addEventListener("resize", positionLookup);
window.addEventListener("scroll", positionLookup, { passive: true });
window.addEventListener("hashchange", route);
window.addEventListener("pageshow", async event => {
  if (!event.persisted) return;
  await loadCatalog();
  if (!catalogFailed && location.hash.startsWith("#read/")) route();
});
byId("retry-catalog").addEventListener("click", loadCatalog);
byId("retry-page").addEventListener("click", async () => {
  if (!currentBook) await loadCatalog();
  route();
});
loadCatalog();
route();
