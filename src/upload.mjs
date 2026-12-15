import { initializeApp } from "firebase/app";
import { getAuth, onAuthStateChanged, GoogleAuthProvider, signInWithPopup, signOut } from "firebase/auth";
import { getFirestore, doc, getDoc } from "firebase/firestore/lite";
import { config, ownerUid } from "./config.mjs";
import { readExport, readGlossary, vocabulary } from "./format.mjs";
import { knownWords, publishStory, publishedUploads, removeUpload, setFeaturedUpload } from "./publish.mjs";
import wordDefaults from "../content/words.tsv";

const app = initializeApp(config);
const auth = getAuth(app);
const db = getFirestore(app);
const $ = id => document.getElementById(id);
let draft = null, selection = 0;
const status = message => { $("status").textContent = message; };
function reset() {
  selection++;
  draft = null;
  $("review").hidden = true;
  $("new-words").replaceChildren();
  $("read-story").hidden = true;
  $("preview").removeAttribute("src");
  status("");
}
function storyLink(slug) {
  $("read-story").href = "./#read/" + encodeURIComponent(slug) + "/1";
  $("read-story").hidden = false;
}
let listRequest = 0;
let published = [];
let savingFeature = false;
async function refreshPublished(message = "") {
  const request = ++listRequest;
  const list = $("published-list");
  const picker = $("featured-upload");
  picker.disabled = true;
  $("published-status").textContent = message || "Loading published uploads…";
  try {
    const rows = await publishedUploads(db);
    if (request !== listRequest) return;
    published = rows.filter(book => !book.removal);
    picker.replaceChildren(new Option("None", ""), ...published.map(book =>
      new Option(book.en + " (" + book.slug + ")", book.slug, false, book.featured)));
    picker.disabled = savingFeature || !published.length;
    list.replaceChildren();
    for (const book of rows) {
      const row = document.createElement("li");
      const details = document.createElement("div");
      const title = document.createElement(book.removal ? "span" : "a");
      title.textContent = book.en;
      if (!book.removal) title.href = "./#read/" + encodeURIComponent(book.slug) + "/1";
      const meta = document.createElement("small");
      meta.textContent = book.slug + (book.removal ? " · Removal in progress" : " · " + book.count + (book.count === 1 ? " page" : " pages"));
      details.append(title, meta);
      const button = document.createElement("button");
      button.type = "button";
      button.className = "text-button";
      button.textContent = book.removal ? "Finish removal" : "Remove";
      button.setAttribute("aria-label", button.textContent + " “" + book.en + "”");
      button.addEventListener("click", async () => {
        if (!book.removal && !window.confirm("Remove “" + book.en + "” (" + book.slug + ") from the public library? Its pages will be deleted. Your saved vocabulary will be kept.")) return;
        button.disabled = true;
        $("published-status").textContent = "Removing “" + book.en + "”…";
        let result;
        try {
          await removeUpload(db, book);
          result = "Removed “" + book.en + "”.";
          if ($("read-story").hash === "#read/" + encodeURIComponent(book.slug) + "/1") {
            $("read-story").hidden = true;
            status("");
          }
        } catch (error) { result = "Couldn’t finish removing “" + book.en + "”. " + error.message; }
        if (!$("upload-form").hidden) await refreshPublished(result);
      });
      row.append(details, button);
      list.append(row);
    }
    $("published-status").textContent = [message, rows.length ? "" : "No published uploads."].filter(Boolean).join(" ");
  } catch (error) {
    if (request === listRequest) {
      list.replaceChildren();
      picker.replaceChildren();
      published = [];
      $("published-status").textContent = [message, "Couldn’t load the list. " + error.message].filter(Boolean).join(" ");
    }
  }
}
$("featured-upload").addEventListener("change", async event => {
  const book = published.find(item => item.slug === event.target.value);
  savingFeature = true;
  event.target.disabled = true;
  $("published-status").textContent = "Saving featured story…";
  let message;
  try {
    await setFeaturedUpload(db, book);
    message = book ? "Featured story saved." : "Featured story cleared.";
  } catch (error) { message = "Couldn’t save the featured story. " + error.message; }
  finally { savingFeature = false; }
  if (!$("upload-form").hidden) await refreshPublished(message);
});
$("refresh-published").addEventListener("click", () => refreshPublished());
window.addEventListener("pageshow", event => {
  if (event.persisted && !$("upload-form").hidden) refreshPublished();
});
onAuthStateChanged(auth, user => {
  reset();
  const owner = user?.uid === ownerUid && user.emailVerified;
  $("auth-state").textContent = owner ? "Signed in as " + user.email + "."
    : user ? "This account can read stories. Sign in with the library owner’s Google account to publish."
    : "Sign in with the library owner’s Google account to publish a story.";
  $("login").hidden = Boolean(user);
  $("logout").hidden = !user;
  $("upload-form").hidden = !owner;
  listRequest++;
  published = [];
  $("featured-upload").replaceChildren();
  $("featured-upload").disabled = true;
  $("published-list").replaceChildren();
  $("published-status").textContent = "";
  if (owner) refreshPublished();
  $("story-file").value = "";
}, error => { $("auth-state").textContent = "Sign-in is unavailable. " + error.message; });
$("login").addEventListener("click", async () => {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({prompt: "select_account"});
  try { await signInWithPopup(auth, provider); }
  catch (error) { $("auth-state").textContent = "Sign-in did not finish. " + error.message; }
});
$("logout").addEventListener("click", () => signOut(auth).catch(e => { $("auth-state").textContent = e.message; }));

$("download-words").addEventListener("click", async () => {
  $("download-words").disabled = true;
  try {
    const words = [...await knownWords(db, wordDefaults)].map(([word, entry]) => ({word, reading: entry.reading, en: entry.en}));
    const url = URL.createObjectURL(new Blob([JSON.stringify(words)], {type: "application/json"}));
    const link = document.createElement("a");
    link.href = url; link.download = "reader-vocabulary.json"; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (error) { status("Couldn’t download vocabulary. " + error.message); }
  finally { $("download-words").disabled = false; }
});

async function resizeImage(source, maxSide) {
  const img = new Image();
  img.src = source;
  await img.decode();
  const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fffdf7";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  for (const quality of [.85, .7, .52]) {
    const uri = canvas.toDataURL("image/jpeg", quality);
    if (uri.length < 820000) return uri;
  }
  return resizeImage(source, Math.ceil(maxSide * .72));
}

function field(labelText, value, onInput) {
  const label = document.createElement("label");
  label.textContent = labelText;
  const input = document.createElement("input");
  input.required = true;
  input.value = value;
  input.addEventListener("input", () => onInput(input.value.trim()));
  label.append(input);
  return label;
}
function wordFields(key, context, entry) {
  const box = document.createElement("fieldset");
  box.className = "gloss";
  const legend = document.createElement("legend");
  legend.lang = "he"; legend.dir = "rtl"; legend.textContent = key;
  const he = document.createElement("p");
  he.lang = "he"; he.dir = "rtl"; he.textContent = context.he;
  const en = document.createElement("p");
  en.textContent = context.en;
  box.append(legend, he, en, field("English meaning", entry.en, v => { entry.en = v; }),
    field("Transliteration", entry.reading, v => { entry.reading = v; }));
  return box;
}

$("story-file").addEventListener("change", async () => {
  reset();
  const turn = selection;
  const file = $("story-file").files[0];
  if (!file) return;
  try {
    status("Reading the export…");
    const template = document.createElement("template");
    // An inert template cannot run scripts, load frames, or attach event handlers.
    template.innerHTML = await file.text();
    const book = readExport(template.content, file.name);
    if ((await getDoc(doc(db, "storyLibrary", book.slug))).exists()) {
      if (turn !== selection) return;
      status("A story with this filename is already in the library.");
      storyLink(book.slug);
      return;
    }
    const glossary = await knownWords(db, wordDefaults);
    for (const [key, entry] of readGlossary(template.content)) glossary.set(key, entry);
    if (turn !== selection) return;
    const missing = [];
    const known = document.createElement("details");
    const heading = document.createElement("summary");
    heading.textContent = "Review saved word meanings";
    known.append(heading);
    for (const [key, context] of vocabulary(book)) {
      const entry = glossary.get(key);
      if (entry) known.append(wordFields(key, context, entry));
      else {
        const newEntry = {en: "", reading: ""};
        glossary.set(key, newEntry);
        missing.push(wordFields(key, context, newEntry));
      }
    }
    draft = { book, glossary };
    $("new-words").replaceChildren(...missing);
    if (known.children.length > 1) $("new-words").append(known);
    const contextual = document.createElement("details");
    const summary = document.createElement("summary");
    summary.textContent = "Review sentence-specific meanings";
    contextual.append(summary);
    for (const [p, page] of book.pages.entries()) for (const [s, line] of page.sentences.entries()) {
      for (const [at, entry] of Object.entries(line.overrides || {})) {
        const fields = wordFields(line.he.split(" ")[at], line, entry);
        const location = document.createElement("small");
        location.textContent = `Page ${p + 1}, line ${s + 1}, word ${Number(at) + 1}`;
        fields.querySelector("legend").after(location);
        contextual.append(fields);
      }
    }
    if (contextual.children.length > 1) $("new-words").append(contextual);
    $("summary").textContent = book.pages.length + " pages. " + (missing.length
      ? "Add the missing lookups for " + missing.length + (missing.length === 1 ? " new word." : " new words.") + " They’ll be saved for future uploads."
      : "All word and sentence lookups are ready.");
    $("preview-title").textContent = book.en; $("preview-he").textContent = book.he;
    $("preview").hidden = !book.pages[0].image;
    if (book.pages[0].image) $("preview").src = book.pages[0].image;
    $("review").hidden = false;
    status("");
  } catch (error) { if (turn === selection) status("Couldn’t import the file. " + error.message); }
});

$("review").addEventListener("submit", async event => {
  event.preventDefault();
  if (!draft || $("publish").disabled) return;
  const { book, glossary } = draft;
  const turn = selection;
  $("publish").disabled = true;
  $("story-file").disabled = true;
  $("new-words").inert = true;
  try {
    await publishStory(db, book, glossary, resizeImage, text => { if (turn === selection) status(text); });
    if (!$("upload-form").hidden) refreshPublished();
    if (turn === selection) {
      reset(); $("story-file").value = "";
      status("Published “" + book.en + "”."); storyLink(book.slug);
    }
  } catch (error) { if (turn === selection) status("Couldn’t publish the story. " + error.message); }
  finally {
    $("publish").disabled = false; $("story-file").disabled = false; $("new-words").inert = false;
  }
});
