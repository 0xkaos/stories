"use strict";

const { books, entries } = window.STORIES;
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
  return "#read/" + book.slug + "/" + page;
}

function hebrew(node) {
  node.lang = "he";
  node.dir = "rtl";
  return node;
}

function searchText(value) {
  return value.normalize("NFKD").toLowerCase().replace(/[\u0591-\u05c7’'\-]/g, "").trim();
}

function renderShelf() {
  const query = searchText(byId("search").value);
  const matches = books.filter(book => [book.en, book.he].some(title => searchText(title).includes(query)));
  const shelf = byId("shelf");
  shelf.replaceChildren();
  byId("count").textContent = matches.length + (matches.length === 1 ? " story" : " stories");
  byId("empty").hidden = matches.length > 0;

  for (const book of matches) {
    const link = element("a", "card");
    link.href = bookLink(book);
    const art = element("div", "card-art");
    const image = element("img");
    image.src = "./assets/" + book.slug + "/preview.webp";
    image.alt = "";
    image.loading = "lazy";
    // Keep the characters' faces in frame when portrait covers become thumbnails.
    if (book.slug === "tommy-and-tingu") image.style.objectPosition = "center 25%";
    if (book.slug === "josephs-coat") image.style.objectPosition = "65% center";
    if (book.slug === "hide-and-seek") image.style.objectPosition = "center 40%";
    if (book.slug === "foods-and-colors") image.style.objectPosition = "center 46%";
    art.append(image);
    const copy = element("div", "card-copy");
    const meta = element("span", "card-meta");
    meta.append(icon("page"), book.pages.length + " pages");
    const bottom = element("div", "card-bottom");
    const arrow = element("span", "card-arrow");
    arrow.append(icon("arrow"));
    bottom.append(hebrew(element("span", "card-he", book.he)), arrow);
    copy.append(meta, element("h3", "", book.en), bottom);
    link.append(art, copy);
    shelf.append(link);
  }
}

function route() {
  const [, slug, requested] = location.hash.match(/^#read\/([a-z-]+)(?:\/(\d+))?$/) || [];
  const book = books.find(item => item.slug === slug);
  const previousBook = currentBook;
  closeLookup();
  if (byId("info").open) byId("info").close();
  currentBook = book || null;
  byId("library").hidden = Boolean(book);
  byId("reader").hidden = !book;

  if (!book) {
    document.title = "Hebrew Story Library · Alephbetical";
    if (previousBook) {
      const link = lastShelfLink?.isConnected ? lastShelfLink : byId("library-title");
      link.focus({ preventScroll: true });
      link.scrollIntoView({ block: "nearest" });
    }
    return;
  }

  currentPage = Math.max(1, Math.min(Number(requested) || 1, book.pages.length));
  if (location.hash !== bookLink(book, currentPage)) history.replaceState(null, "", bookLink(book, currentPage));
  if (book !== previousBook) {
    byId("story-title").textContent = book.en;
    byId("story-he").textContent = book.he;
    byId("page-number").replaceChildren(...book.pages.map((_, index) =>
      new Option("Page " + (index + 1) + " of " + book.pages.length, index + 1)));
    const ratio = book.size[0] / book.size[1];
    byId("paper").style.setProperty("--page-ratio", ratio);
    byId("paper").style.setProperty("--paper-width", "max(" + 425 * ratio + "px, " + 64 * ratio + "vh)");
    byId("story-title").focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }

  const page = book.pages[currentPage - 1];
  byId("page-art").src = "./assets/" + book.slug + "/" + currentPage + ".webp";
  byId("page-art").alt = page.alt || "Text-only page";
  byId("page-number").value = String(currentPage);
  byId("prev").disabled = currentPage === 1;
  byId("next").disabled = currentPage === book.pages.length;
  const status = book.en + " · Page " + currentPage + " of " + book.pages.length;
  document.title = status + " · Alephbetical";
  byId("page-status").textContent = status;
  renderTools();
  if (previousBook === book && byId("workspace").getBoundingClientRect().top < -20) {
    byId("workspace").scrollIntoView({ block: "start" });
  }
}

function goToPage(number) {
  if (currentBook && number >= 1 && number <= currentBook.pages.length) {
    location.hash = bookLink(currentBook, number);
  }
}

function lookupButton(sentenceIndex, wordIndex, className, label) {
  const button = element("button", className);
  button.type = "button";
  button.dataset.sentence = sentenceIndex;
  if (wordIndex !== null) button.dataset.word = wordIndex;
  button.setAttribute("aria-haspopup", "dialog");
  if (className === "hotspot") {
    button.tabIndex = -1; // The larger transcript provides the same controls for keyboard users.
    button.setAttribute("aria-label", label);
  } else {
    button.textContent = label;
  }
  return button;
}

function addHotspot(box, sentenceIndex, wordIndex, label) {
  const button = lookupButton(sentenceIndex, wordIndex, "hotspot", label);
  const [x, y, width, height] = box;
  Object.assign(button.style, {
    left: x + "%", top: y + "%", width: width + "%", height: height + "%"
  });
  byId("hotspots").append(button);
}

function renderTools() {
  const { sentences } = currentBook.pages[currentPage - 1];
  const words = mode === "word";
  byId("hotspots").replaceChildren();
  byId("transcript").replaceChildren();
  byId("word-mode").setAttribute("aria-pressed", words);
  byId("line-mode").setAttribute("aria-pressed", !words);
  byId("word-mode").parentElement.hidden = !sentences.length;
  byId("prompt").textContent = sentences.length
    ? "Select a " + (words ? "word" : "sentence or line") + " on the page or in the text below."
    : "This page is an illustration.";

  sentences.forEach((sentence, s) => {
    const line = element("p", "passage");
    if (words) {
      sentence.words.forEach((word, w) => {
        if (w) line.append(" ");
        line.append(lookupButton(s, w, "token", word.text));
        addHotspot(word.box, s, w, word.text);
      });
    } else {
      line.append(lookupButton(s, null, "sentence", sentence.he));
      sentence.boxes.forEach(box => addHotspot(box, s, null, sentence.he));
    }
    byId("transcript").append(line);
  });
}

function setMode(newMode) {
  closeLookup();
  mode = newMode;
  renderTools();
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
  const sentence = currentBook.pages[currentPage - 1].sentences[group];
  let text = sentence.he, reading = sentence.reading, meaning = sentence.en;
  if (index !== undefined) {
    const word = sentence.words[index];
    text = word.text.replace(/^[״"“]+|[.,!?…:״"”]+$/gu, "");
    [reading, meaning] = entries[word.entry];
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

function creditLink(label, url) {
  const link = element("a", "", label);
  link.href = url;
  return link;
}

function showInfo(kind) {
  closeLookup();
  const body = byId("info-body");
  body.replaceChildren();
  if (kind === "guide") {
    byId("info-title").textContent = "Reading guide";
    const sections = [
      ["Read a page", "Choose a story from the library. Use Previous, Next, or the page menu to move through its original illustrated pages."],
      ["Look up a word", "Read the Hebrew from right to left. Select any Hebrew story word on the page or in Reading tools to see its pronunciation in Latin letters and its English meaning in that sentence."],
      ["Translate a sentence", "Choose Sentences in Reading tools, then select a line on the page or in the larger text. A sentence that wraps onto another line has one complete translation."],
      ["Read the transliteration", "The letters kh sound like the end of Bach, ts like the end of cats, and sh like the start of ship. An apostrophe between vowels marks a break between syllables."]
    ];
    for (const [title, description] of sections) {
      body.append(element("h3", "", title), element("p", "", description));
    }
  } else {
    const selected = kind === "credits" && currentBook ? [currentBook] : books;
    byId("info-title").textContent = selected.length === 1 ? "Story credits" : "Credits and licenses";
    const note = element("p", "", "These StoryWeaver editions are shared under ");
    note.append(creditLink("Creative Commons Attribution 4.0", "https://creativecommons.org/licenses/by/4.0/"), ". The reader adds English glosses and transliterations and crops illustrations for the library. Each original PDF includes the publisher’s full page-by-page illustration credits.");
    body.append(note);
    for (const book of selected) {
      const section = element("section");
      const citation = element("p", "", book.citation);
      citation.dir = "ltr";
      const links = element("div", "credit-links");
      links.append(creditLink("Original PDF", "./" + book.pdf), creditLink("Attribution text", "./" + book.attribution), creditLink("StoryWeaver edition", book.source));
      section.append(element("h3", "", book.en), citation, links);
      body.append(section);
    }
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
  if (help) showInfo(help.dataset.info);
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
    goToPage(currentPage + (event.key === "ArrowRight" ? 1 : -1));
  }
});
window.addEventListener("resize", positionLookup);
window.addEventListener("scroll", positionLookup, { passive: true });
window.addEventListener("hashchange", route);
renderShelf();
route();
