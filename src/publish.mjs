import { collection, doc, getDoc, getDocs, query, where, setDoc, deleteDoc, runTransaction } from "firebase/firestore/lite";
import { vocabulary, compilePage, wordKey } from "./format.mjs";
import { catalog, featuredRef } from "./catalog.mjs";

export async function knownWords(db, defaults) {
  const glossary = new Map();
  for (const line of defaults.split(/\r?\n/)) {
    if (!line || line.startsWith("#")) continue;
    const [word, reading, en] = line.split("\t");
    glossary.set(wordKey(word), {reading, en});
  }
  const lists = await getDocs(collection(db, "storyWordLists"));
  for (const list of lists.docs) {
    for (const [key, entry] of JSON.parse(list.data().body)) glossary.set(key, entry);
  }
  return glossary;
}

export async function digest(body) {
  const buffer = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(body));
  return Array.from(new Uint8Array(buffer), byte => byte.toString(16).padStart(2, "0")).join("");
}

export async function publishStory(db, book, glossary, makeImage, progress) {
  const story = doc(db, "storyLibrary", book.slug);
  const removal = doc(db, "storyRemovals", book.slug);
  const previous = (await getDoc(removal)).data();
  if (previous?.pending) throw new Error("Finish removing the previous upload before publishing this filename again.");
  const generation = previous?.version || "";
  const wordList = doc(db, "storyWordLists", book.slug);
  if ((await getDoc(story)).exists()) throw new Error("A story with this filename is already published.");
  const pageIds = [];
  let cover = "";
  for (const [index, source] of book.pages.entries()) {
    progress(`Preparing page ${index + 1} of ${book.pages.length}…`);
    const page = compilePage(source, glossary);
    if (page.image) {
      if (index === 0) cover = await makeImage(page.image, 420);
      page.image = await makeImage(page.image, 1400);
    }
    const body = JSON.stringify(page);
    if (new Blob([body]).size > 990000) throw new Error(`Page ${index + 1} is too large for a Firestore document. Split its text or use a smaller image.`);
    const id = await digest(body);
    // Content-addressed staging makes retries idempotent and keeps partial imports off the shelf.
    await setDoc(doc(story, "pages", id), {body});
    pageIds.push(id);
  }
  const words = [...vocabulary(book).keys()].map(key => [key, glossary.get(key)]);
  const body = JSON.stringify(words);
  if (new Blob([body]).size > 990000) throw new Error("The vocabulary list is too large for a single book.");
  progress("Publishing…");
  await runTransaction(db, async transaction => {
    if ((await transaction.get(story)).exists()) throw new Error("This story has already been published.");
    const manifest = {en: book.en, he: book.he, cover, pageIds};
    if (generation) {
      // Preserve the previous defaults when this filename gets a new edition.
      const previousWords = await transaction.get(wordList);
      if (previousWords.exists()) transaction.set(doc(db, "storyWordLists", ":" + generation), previousWords.data());
      manifest.generation = generation;
    }
    transaction.set(wordList, {body});
    transaction.set(story, manifest);
  });
}

export async function publishedUploads(db) {
  const [stories, removals] = await Promise.all([
    catalog(db, {requireSelection: true}),
    getDocs(query(collection(db, "storyRemovals"), where("pending", "==", true)))
  ]);
  const rows = new Map();
  for (const row of removals.docs) {
    const { en, version } = row.data();
    rows.set(row.id, {slug: row.id, en, removal: version});
  }
  for (const {slug, en, he, count, generation, featured} of stories) {
    rows.set(slug, {slug, en, he, count, generation, featured});
  }
  return [...rows.values()].sort((a, b) => a.en.localeCompare(b.en) || a.slug.localeCompare(b.slug));
}

export async function setFeaturedUpload(db, book) {
  const featured = featuredRef(db);
  if (!book) return deleteDoc(featured);
  await runTransaction(db, async transaction => {
    const story = (await transaction.get(doc(db, "storyLibrary", book.slug))).data();
    if (!story || (story.generation || "") !== book.generation) {
      throw new Error("This upload has changed. Choose a story from the refreshed list.");
    }
    transaction.set(featured, {slug: book.slug});
  });
}

export async function removeUpload(db, book) {
  const story = doc(db, "storyLibrary", book.slug);
  const removal = doc(db, "storyRemovals", book.slug);
  const version = book.removal || crypto.randomUUID();
  if (!book.removal) {
    await runTransaction(db, async transaction => {
      const manifest = (await transaction.get(story)).data();
      if (!manifest || (manifest.generation || "") !== book.generation) {
        throw new Error("This listing has changed. Refresh the list before removing it.");
      }
      const featured = featuredRef(db);
      if ((await transaction.get(featured)).data()?.slug === book.slug) transaction.delete(featured);
      transaction.set(removal, {en: manifest.en, version, pending: true, remaining: [...new Set(manifest.pageIds)]});
      transaction.delete(story);
    });
  }
  // Each page may approach 1 MiB. Commit small groups and their progress together.
  let more = true;
  while (more) {
    more = await runTransaction(db, async transaction => {
      const state = (await transaction.get(removal)).data();
      if (!state?.pending || state.version !== version) return false;
      for (const id of state.remaining.slice(0, 6)) transaction.delete(doc(story, "pages", id));
      const remaining = state.remaining.slice(6);
      if (remaining.length) transaction.update(removal, {remaining});
      else transaction.set(removal, {version, pending: false});
      return remaining.length > 0;
    });
  }
}
