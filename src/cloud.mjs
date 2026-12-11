import { initializeApp } from "firebase/app";
import { getFirestore, collection, getDocs, getDoc, doc } from "firebase/firestore/lite";
import { config } from "./config.mjs";

const db = getFirestore(initializeApp(config));
window.StoryCloud = {
  async catalog() {
    const snapshot = await getDocs(collection(db, "storyLibrary"));
    return snapshot.docs.map(row => {
      const { he, en, cover, pageIds } = row.data();
      return { slug: row.id, he, en, cover, pageIds, count: pageIds.length };
    });
  },
  async page(book, index) {
    const snapshot = await getDoc(doc(db, "storyLibrary", book.slug, "pages", book.pageIds[index]));
    if (!snapshot.exists()) throw new Error("This page is unavailable.");
    return JSON.parse(snapshot.data().body);
  }
};
