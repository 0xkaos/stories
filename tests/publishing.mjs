// Run against a local Firestore emulator with the story rules loaded.
import assert from "node:assert/strict";
import { initializeApp } from "firebase/app";
import { getFirestore, connectFirestoreEmulator, deleteDoc, doc, getDoc, setDoc, getDocs, collection } from "firebase/firestore/lite";
import { ownerUid } from "../src/config.mjs";
import { publishStory, knownWords, digest, publishedUploads, removeUpload } from "../src/publish.mjs";
import { wordKey } from "../src/format.mjs";

const host = process.env.FIRESTORE_EMULATOR_HOST;
if (!host || !/^127\.0\.0\.1:\d+$/.test(host)) throw new Error("Set FIRESTORE_EMULATOR_HOST to a loopback emulator.");
function client(name, uid, provider = "google.com", verified = true) {
  const db = getFirestore(initializeApp({projectId: "demo-stories", apiKey: "demo"}, name));
  const opts = uid ? {mockUserToken: {sub: uid, email_verified: verified,
    firebase: {sign_in_provider: provider, identities: {}}}} : {};
  connectFirestoreEmulator(db, "127.0.0.1", Number(host.split(":")[1]), opts);
  return db;
}
const owner = client("owner", ownerUid), visitor = client("visitor");
const other = client("other", "different-account"), unverified = client("unverified", ownerUid, "google.com", false);
const wrongProvider = client("provider", ownerUid, "password");
const slug = "test-" + crypto.randomUUID();
const source = {slug, en: "Hello", he: "שָׁלוֹם", pages: [{image: "", alt: "", sentences: [
  {he: "שָׁלוֹם", en: "Hello"}, {he: "שָׁלוֹם", en: "Peace", overrides: {0: {reading: "shalom", en: "peace"}}}
]}]};
const glossary = new Map([[wordKey(source.he), {reading: "shalom", en: "hello"}]]);
const page = id => ["storyLibrary", slug, "pages", id];
const manifest = {he: source.he, en: source.en, cover: "", pageIds: ["0".repeat(64)]};
const denied = promise => assert.rejects(promise, e => e.code === "permission-denied");
for (const db of [visitor, other, unverified, wrongProvider]) {
  await denied(setDoc(doc(db, "storyLibrary", slug), manifest));
  await denied(setDoc(doc(db, ...page("0".repeat(64))), {body: "{}"}));
  await denied(setDoc(doc(db, "storyWordLists", slug), {body: "[]"}));
  await denied(getDocs(collection(db, "storyWordLists")));
}
await setDoc(doc(owner, ...page("0".repeat(64))), {body: "{}"});
await denied(getDoc(doc(visitor, ...page("0".repeat(64)))));
await publishStory(owner, source, glossary, null, () => {});
const published = (await getDoc(doc(visitor, "storyLibrary", slug))).data();
const content = (await getDoc(doc(visitor, ...page(published.pageIds[0])))).data().body;
assert.equal(await digest(content), published.pageIds[0]);
assert.equal(JSON.parse(content).sentences[0].words[0].reading, "shalom");
assert.equal(JSON.parse(content).sentences[1].words[0].en, "peace");
assert.equal((await knownWords(owner, [])).get(wordKey(source.he)).en, "hello");
await denied(getDoc(doc(visitor, ...page("0".repeat(64)))));
await denied(setDoc(doc(owner, ...page(published.pageIds[0])), {body: "changed"}));
await assert.rejects(publishStory(owner, source, glossary, null, () => {}), /already published/);
console.log("Owner publish, anonymous reads, staged-page privacy, duplicate uploads, word reuse and non-owner denial passed.");

const listing = (await publishedUploads(owner)).find(row => row.slug === slug);
assert.equal(listing.en, source.en);
for (const db of [visitor, other, unverified, wrongProvider]) {
  await denied(deleteDoc(doc(db, "storyLibrary", slug)));
  await denied(deleteDoc(doc(db, ...page(published.pageIds[0]))));
  await denied(setDoc(doc(db, "storyRemovals", slug), {version: "test", pending: true}));
  await denied(getDocs(collection(db, "storyRemovals")));
}
await removeUpload(owner, listing);
assert.equal((await getDoc(doc(visitor, "storyLibrary", slug))).exists(), false);
assert.equal((await getDoc(doc(owner, ...page(published.pageIds[0])))).exists(), false);
await denied(getDoc(doc(visitor, ...page(published.pageIds[0]))));
assert.equal((await knownWords(owner, [])).get(wordKey(source.he)).en, "hello");
assert.ok(!(await publishedUploads(owner)).some(row => row.slug === slug));

// Republish across multiple cleanup batches. A stale confirmation must not remove the replacement.
source.pages = Array.from({length: 12}, (_, n) => ({...source.pages[0], alt: "Picture " + n}));
await publishStory(owner, source, glossary, null, () => {});
await assert.rejects(removeUpload(owner, listing), /listing has changed/);
const replacement = (await publishedUploads(owner)).find(row => row.slug === slug);
assert.equal(replacement.count, 12);
assert.ok(replacement.generation);
const ids = (await getDoc(doc(owner, "storyLibrary", slug))).data().pageIds;
await removeUpload(owner, replacement);
for (const id of ids) assert.equal((await getDoc(doc(owner, ...page(id)))).exists(), false);

// Reopen the upload page with a removal still in progress.
const interrupted = "pending-" + crypto.randomUUID();
const stagedId = "1".repeat(64);
const staged = doc(owner, "storyLibrary", interrupted, "pages", stagedId);
await setDoc(staged, {body: "{}"});
await setDoc(doc(owner, "storyRemovals", interrupted), {version: "interrupted", pending: true, en: "Paused", remaining: [stagedId]});
const resume = (await publishedUploads(owner)).find(row => row.slug === interrupted);
assert.equal(resume.removal, "interrupted");
await assert.rejects(publishStory(owner, {...source, slug:interrupted}, glossary, null, () => {}), /Finish removing/);
await removeUpload(owner, resume);
assert.equal((await getDoc(staged)).exists(), false);
console.log("Owner-only listing and removal, retained vocabulary, resumable cleanup and same-filename republication passed.");
