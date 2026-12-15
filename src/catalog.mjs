import { collection, doc, getDoc, getDocs } from "firebase/firestore/lite";

export function featuredRef(db) {
  return doc(db, "storySettings", "featured");
}

export async function catalog(db, {requireSelection = false} = {}) {
  // Readers can still open books if the optional highlight is unavailable.
  const selectionRequest = getDoc(featuredRef(db));
  const [stories, selection] = await Promise.all([
    getDocs(collection(db, "storyLibrary")),
    requireSelection ? selectionRequest : selectionRequest.catch(() => null)
  ]);
  const featured = selection?.data()?.slug;
  return stories.docs.map(row => {
    const { he, en, cover, pageIds, generation = "" } = row.data();
    return { slug: row.id, he, en, cover, pageIds, count: pageIds.length, generation, featured: row.id === featured };
  });
}
