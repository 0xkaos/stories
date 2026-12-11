import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { parseHTML } from "linkedom";
import vm from "node:vm";
import { readExport, readGlossary, wordKey, vocabulary, compilePage } from "../src/format.mjs";

test("both exported books retain every bilingual pair and have complete local lookups", async () => {
  const context = {window: {}};
  vm.runInNewContext(await readFile("assets/stories.js", "utf8"), context);
  const books = context.window.STORIES.books;
  assert.deepEqual(Array.from(books, b => b.slug), ["a-ride-to-school", "ready-for-school"]);
  for (const book of books) {
    const html = await readFile("content/" + book.slug + ".html", "utf8");
    const source = readExport(parseHTML(html).document, book.slug + ".html");
    assert.equal(book.count, source.pages.length);
    for (const [n, page] of book.pages.entries()) {
      assert.ok((await readFile(page.image)).length > 0);
      assert.equal(page.sentences.length, source.pages[n].sentences.length);
      for (const [s, line] of page.sentences.entries()) {
        assert.deepEqual({he: line.he, en: line.en}, source.pages[n].sentences[s]);
        assert.equal(line.words.map(w => w.text).join(" "), line.he);
        assert.ok(line.words.every(w => w.en && w.reading));
      }
    }
  }
});

test("new exports accept optional word data and report incomplete pairs or missing words", () => {
  const root = parseHTML('<html><body><section><div class="pair"><p lang="he">״שָׁלוֹם!״</p><p lang="en">Hello!</p></div></section><script id="story-glossary" type="application/json">[{"word":"שָׁלוֹם","en":"hello","reading":"shalom"}]</script></body></html>').document;
  const book = readExport(root, "Another Morning.html");
  assert.equal(book.slug, "another-morning");
  assert.deepEqual([...vocabulary(book).keys()], [wordKey("שָׁלוֹם")]);
  assert.throws(() => compilePage(book.pages[0], new Map()), /Missing word/);
  const page = compilePage(book.pages[0], readGlossary(root));
  assert.equal(page.sentences[0].reading, '"shalom!"');
  root.querySelector('[lang="en"]').remove();
  assert.throws(() => readExport(root, "a.html"), /incomplete/);
});

test("occurrence meanings override only the selected word and contribute to sentence pronunciation", () => {
  const root = parseHTML('<html><section><div class="pair"><p lang="he"><button data-word-index="0" data-reading="sapar" data-en="a barber">ספר</button> — ספר.</p><p lang="en">A barber, a book.</p></div></section><script type="application/json" id="story-glossary">[{"word":"ספר","reading":"sefer","en":"a book"}]</script></html>').document;
  const glossary = readGlossary(root), book = readExport(root, "same-spelling.html");
  const line = compilePage(book.pages[0], glossary).sentences[0];
  assert.deepEqual(line.words.map(w => w.en), ["a barber", undefined, "a book"]);
  assert.equal(line.reading, "sapar — sefer.");
  assert.equal(glossary.get("ספר").en, "a book");
  root.querySelector("button").setAttribute("data-word-index","1");
  assert.throws(() => readExport(root,"bad.html"), /does not match/);
});
