# Alephbetical Hebrew story library

Open `index.html` to read six illustrated Hebrew editions from StoryWeaver. Tap a word on the page for its English meaning and transliteration. Choose **Sentences** beside the page selector to translate a complete sentence or line. Each page has a shareable address, such as `#read/josephs-coat/2`.

The reader loads all lookup data in `assets/stories.js` at startup. Looking up a word or sentence makes zero network requests. Page illustrations load as you read. The complete directory also works offline when opened from disk.

## Publish

Push the repository to GitHub. In **Settings → Pages**, choose **Deploy from a branch**, select **main** and **/(root)**, then save. The generated site is committed and ready to serve. To host the reader under another site, copy `index.html`, `styles.css`, `app.js`, `assets/`, and `PDF/` together into the destination folder. All local URLs are relative.

## Edit or add a story

Each file in `content/` named for a story contains numbered PDF pages. Each tab-separated row pairs the Hebrew sentence or line with its English translation. A page header on its own represents an illustration-only page. The dictionary in `content/words.tsv` gives the Hebrew spelling, pronunciation, and English gloss. A key may be prefixed with the story slug, page, and sentence number to distinguish different readings of the same spelling.

For a new story, put its PDF and supplied attribution text together in `PDF/`, add an entry to `BOOKS` in `tools/build.py`, and supply its text and vocabulary. Run the following from the repository root with a Python virtual environment active.

```sh
python -m pip install -r tools/requirements.txt
python tools/build.py
```

The builder checks the transcribed letters against their positions in the PDF, verifies that every word has a lookup, renders the page images, and precomputes the word and sentence hit areas. Commit the generated files alongside the edited content.

## Credits

**Credits and licenses** in the footer opens the current story’s attribution and links to its StoryWeaver edition, attribution file, and complete original PDF. On the library page it lists all six stories. The PDFs contain the individual illustration credits and the publishers’ end matter. The reader adds English learning aids and uses cropped illustrations in the library. The stories and illustrations are shared under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Local font licenses are included in `assets/fonts/`.
