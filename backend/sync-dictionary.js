const fs = require('fs');
const path = require('path');

const DICT_TXT_PATH = path.join(__dirname, 'dictionary.txt');
const CATEGORY_JSON_PATH = path.join(__dirname, 'category_words.json');
const ROOT_DICT_JS_PATH = path.join(__dirname, '..', 'dictionary.js');

function syncDictionaries() {
  const existingRaw = fs.readFileSync(DICT_TXT_PATH, 'utf8');
  const existingWords = existingRaw
    .split(/\r?\n/)
    .map((w) => w.trim().toUpperCase())
    .filter((w) => /^[A-Z]{5}$/.test(w));

  const categoryData = JSON.parse(fs.readFileSync(CATEGORY_JSON_PATH, 'utf8'));
  const mergedSet = new Set(existingWords);
  const addedWords = [];

  for (const [category, words] of Object.entries(categoryData)) {
    for (const rawWord of words) {
      const normalized = String(rawWord).trim().toUpperCase();
      if (!/^[A-Z]{5}$/.test(normalized)) {
        throw new Error(`Invalid 5-letter word "${rawWord}" in category "${category}"`);
      }
      if (!mergedSet.has(normalized)) {
        mergedSet.add(normalized);
        addedWords.push(normalized);
      }
    }
  }

  const sortedUpper = Array.from(mergedSet).sort();
  const sortedLower = sortedUpper.map((w) => w.toLowerCase());

  fs.writeFileSync(DICT_TXT_PATH, sortedLower.join('\n') + '\n', 'utf8');
  fs.writeFileSync(
    ROOT_DICT_JS_PATH,
    `window.VALID_WORDS = new Set(${JSON.stringify(sortedUpper)});\n`,
    'utf8'
  );

  console.log(
    JSON.stringify({
      previousCount: existingWords.length,
      addedCount: addedWords.length,
      totalCount: sortedUpper.length,
      sampleAdded: addedWords.slice(0, 20),
    })
  );
}

syncDictionaries();
