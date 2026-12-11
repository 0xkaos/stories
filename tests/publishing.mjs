// Run against a local Firestore emulator with the story rules loaded.
import assert from "node:assert/strict";
import { initializeApp } from "firebase/app";
import { getFirestore, connectFirestoreEmulator, doc, getDoc, setDoc, getDocs, collection } from "firebase/firestore/lite";
import { ownerUid } from "../src/config.mjs";
import { publishStory, knownWords, digest } from "../src/publish.mjs";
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
