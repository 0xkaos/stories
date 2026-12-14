# Alephbetical Hebrew story library

Read **Ready for School** and **A Ride to School** at [stories.alephbetical.com](https://stories.alephbetical.com/). Select Hebrew text to open its English translation and transliteration. Switch between **Words** and **Sentences** beside the page selector. Lookup data is computed before publication. The two bundled stories also work offline from `index.html`. Turn pages right to left with **Next** (left arrow) and **Previous** (right arrow). The **Hebrew font** selector in the footer applies to the shelf, story text, and Hebrew lookups. Its five typefaces are bundled locally.

## Add a story remotely

1. Open **Add a story** in the library footer and sign in with the owner’s Google account. Stories shares Phrases’ Firebase Authentication project. The sign-in is local to the Stories domain.
2. Choose the generator’s HTML export. Its filename becomes its permanent story address. The importer reads the illustrated sections and their Hebrew/English pairs.
3. Review any new vocabulary, then choose **Publish story**. Known words are filled from the bundled stories and previous uploads. **Review saved word meanings** edits defaults. **Review sentence-specific meanings** edits readings attached to individual occurrences by the workshop. These exceptions appear in the published word and sentence lookups. The shared vocabulary keeps the default for future stories.
4. Open the new story or share its link. The public shelf picks it up on its next load. Publishing a story from the uploader takes effect independently of GitHub Pages deployments.

Current generator files supply sentence translations. An export can also provide word-level defaults for a hands-off import. Include a JSON list anywhere in the HTML.

```html
<script id="story-glossary" type="application/json">
[{"word":"שָׁלוֹם","en":"hello","reading":"shalom"}]
</script>
```

Only text and embedded raster images are imported. The source HTML is parsed in an inert template. The reader creates its own page elements. Illustrations are resized on upload. Immutable page documents are staged first, and the shelf entry and vocabulary are published together. A failed import can be retried with the same file. Published filenames are unique.

For a different sense or pronunciation at one position, wrap the original token inside its Hebrew paragraph. For example, `<span data-word-index="0" data-reading="sapar" data-en="a barber">ספר</span>` supplies a reading for the first word. Indices start at zero in each sentence and count whitespace-separated tokens, including standalone punctuation. Include the ordinary default in the embedded glossary. **Download saved vocabulary** in the owner’s uploader exports defaults as JSON for the workshop’s **Import reader vocabulary** control.

## Remove a published upload

Sign in and open **Published uploads** on the upload page. Select **Remove** beside the title and confirm. The story leaves the public shelf, its shared link stops opening the book, and its uploaded pages are deleted. Saved vocabulary remains available for downloads and future books. After removal, the same filename can be published again. If the browser closes mid-removal, select **Finish removal** to complete it. The two bundled starter books are managed in the repository.

## Development and deployment

Run `npm ci`, `npm run build`, and `npm test`. The build reads the bundled `content/*.html` exports and the word readings in `content/words.tsv`. It writes the static reader data, optimized illustrations, and bundled Firebase code into `assets/`. Push the generated files to `main` to deploy through GitHub Pages. Run a local web server for Google sign-in and remote stories.

Firebase project `alephbetical-11f49` serves the public catalog and remote pages. The library owner is identified by the verified Google account’s Firebase UID in `src/config.mjs` and `firebase/stories.rules.fragment`. Firestore enforces the restriction on the server. The browser configuration is public.

`node tools/configure-firebase.mjs` validates the managed fragment against the current live Firestore rules using an authorized gcloud session. Add `--apply` to publish the merged rules and add the domain in `CNAME` to Firebase Auth. The tool reads the live rules first and preserves other applications’ rules outside the Stories block.

The publishing integration test uses a local Firestore emulator with the Stories fragment inside the database's document scope. Set `FIRESTORE_EMULATOR_HOST` to the loopback emulator address and run `node tests/publishing.mjs`. It checks owner and non-owner access, public reads, incomplete uploads, duplicate publication, resumable removal, same-filename republication, and vocabulary reuse.
