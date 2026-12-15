import { initializeApp } from "firebase/app";
import { getFirestore, getDoc, doc } from "firebase/firestore/lite";
import { catalog } from "./catalog.mjs";
import { config } from "./config.mjs";

const db = getFirestore(initializeApp(config));
window.StoryCloud = {
  catalog: () => catalog(db),
  async page(book, index) {
    const snapshot = await getDoc(doc(db, "storyLibrary", book.slug, "pages", book.pageIds[index]));
    if (!snapshot.exists()) throw new Error("This page is unavailable.");
    return JSON.parse(snapshot.data().body);
  }
};
