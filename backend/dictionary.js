const fs = require('fs');
const path = require('path');

const DICTIONARY_PATH = path.join(__dirname, 'dictionary.txt');

/**
 * Load all valid 5-letter words from the offline dictionary file into a Set
 * for O(1) case-insensitive validation.
 */
function loadDictionary() {
  const raw = fs.readFileSync(DICTIONARY_PATH, 'utf8');
  const words = raw
    .split(/\r?\n/)
    .map((line) => line.trim().toUpperCase())
    .filter((word) => /^[A-Z]{5}$/.test(word));

  return new Set(words);
}

const VALID_WORDS = loadDictionary();
console.log(`Loaded ${VALID_WORDS.size} valid 5-letter words from dictionary.txt`);

/**
 * Returns true if the given word is a 5-letter alphabetical word in the dictionary.
 */
function isValidWord(word) {
  if (typeof word !== 'string') return false;
  const normalized = word.trim().toUpperCase();
  if (!/^[A-Z]{5}$/.test(normalized)) return false;
  return VALID_WORDS.has(normalized);
}

module.exports = {
  isValidWord,
  dictionarySize: VALID_WORDS.size,
};
