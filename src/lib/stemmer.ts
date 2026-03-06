function isConsonant(word: string, index: number): boolean {
  const char = word[index];
  if (char === 'a' || char === 'e' || char === 'i' || char === 'o' || char === 'u') {
    return false;
  }
  if (char === 'y') {
    return index === 0 ? true : !isConsonant(word, index - 1);
  }
  return true;
}

function measure(word: string): number {
  let count = 0;
  let inVowelRun = false;
  for (let index = 0; index < word.length; index += 1) {
    const consonant = isConsonant(word, index);
    if (consonant) {
      if (inVowelRun) {
        count += 1;
        inVowelRun = false;
      }
      continue;
    }
    inVowelRun = true;
  }
  return count;
}

function containsVowel(word: string): boolean {
  for (let index = 0; index < word.length; index += 1) {
    if (!isConsonant(word, index)) {
      return true;
    }
  }
  return false;
}

function endsWithDoubleConsonant(word: string): boolean {
  if (word.length < 2) {
    return false;
  }
  const last = word[word.length - 1];
  return last === word[word.length - 2] && isConsonant(word, word.length - 1);
}

function cvc(word: string): boolean {
  if (word.length < 3) {
    return false;
  }
  const lastIndex = word.length - 1;
  if (!isConsonant(word, lastIndex) || isConsonant(word, lastIndex - 1) || !isConsonant(word, lastIndex - 2)) {
    return false;
  }
  const last = word[lastIndex];
  return last !== 'w' && last !== 'x' && last !== 'y';
}

function replaceSuffix(word: string, suffix: string, replacement: string, minMeasure = 0): string {
  if (!word.endsWith(suffix)) {
    return word;
  }
  const stem = word.slice(0, -suffix.length);
  if (measure(stem) <= minMeasure) {
    return word;
  }
  return `${stem}${replacement}`;
}

function step1a(word: string): string {
  if (word.endsWith('sses')) {
    return `${word.slice(0, -4)}ss`;
  }
  if (word.endsWith('ies')) {
    return `${word.slice(0, -3)}i`;
  }
  if (word.endsWith('ss')) {
    return word;
  }
  if (word.endsWith('s')) {
    return word.slice(0, -1);
  }
  return word;
}

function step1b(word: string): string {
  if (word.endsWith('eed')) {
    const stem = word.slice(0, -3);
    return measure(stem) > 0 ? `${stem}ee` : word;
  }

  let stem = '';
  if (word.endsWith('ed')) {
    stem = word.slice(0, -2);
  } else if (word.endsWith('ing')) {
    stem = word.slice(0, -3);
  }

  if (stem.length === 0 || !containsVowel(stem)) {
    return word;
  }

  let next = stem;
  if (next.endsWith('at') || next.endsWith('bl') || next.endsWith('iz')) {
    next = `${next}e`;
  } else if (endsWithDoubleConsonant(next) && !/[lsz]$/.test(next)) {
    next = next.slice(0, -1);
  } else if (measure(next) === 1 && cvc(next)) {
    next = `${next}e`;
  }
  return next;
}

function step1c(word: string): string {
  if (!word.endsWith('y')) {
    return word;
  }
  const stem = word.slice(0, -1);
  return containsVowel(stem) ? `${stem}i` : word;
}

const STEP2_RULES: Array<[string, string]> = [
  ['ational', 'ate'],
  ['tional', 'tion'],
  ['enci', 'ence'],
  ['anci', 'ance'],
  ['izer', 'ize'],
  ['abli', 'able'],
  ['alli', 'al'],
  ['entli', 'ent'],
  ['eli', 'e'],
  ['ousli', 'ous'],
  ['ization', 'ize'],
  ['ation', 'ate'],
  ['ator', 'ate'],
  ['alism', 'al'],
  ['iveness', 'ive'],
  ['fulness', 'ful'],
  ['ousness', 'ous'],
  ['aliti', 'al'],
  ['iviti', 'ive'],
  ['biliti', 'ble'],
  ['logi', 'log'],
];

function step2(word: string): string {
  for (const [suffix, replacement] of STEP2_RULES) {
    if (word.endsWith(suffix)) {
      const stem = word.slice(0, -suffix.length);
      return measure(stem) > 0 ? `${stem}${replacement}` : word;
    }
  }
  return word;
}

const STEP3_RULES: Array<[string, string]> = [
  ['icate', 'ic'],
  ['ative', ''],
  ['alize', 'al'],
  ['iciti', 'ic'],
  ['ical', 'ic'],
  ['ful', ''],
  ['ness', ''],
];

function step3(word: string): string {
  for (const [suffix, replacement] of STEP3_RULES) {
    if (word.endsWith(suffix)) {
      const stem = word.slice(0, -suffix.length);
      return measure(stem) > 0 ? `${stem}${replacement}` : word;
    }
  }
  return word;
}

function step4(word: string): string {
  const suffixes = ['al', 'ance', 'ence', 'er', 'ic', 'able', 'ible', 'ant', 'ement', 'ment', 'ent', 'ou', 'ism', 'ate', 'iti', 'ous', 'ive', 'ize'];
  for (const suffix of suffixes) {
    if (word.endsWith(suffix)) {
      const stem = word.slice(0, -suffix.length);
      return measure(stem) > 1 ? stem : word;
    }
  }
  if (word.endsWith('ion')) {
    const stem = word.slice(0, -3);
    if (measure(stem) > 1 && /[st]$/.test(stem)) {
      return stem;
    }
  }
  return word;
}

function step5a(word: string): string {
  if (!word.endsWith('e')) {
    return word;
  }
  const stem = word.slice(0, -1);
  const stemMeasure = measure(stem);
  if (stemMeasure > 1) {
    return stem;
  }
  if (stemMeasure === 1 && !cvc(stem)) {
    return stem;
  }
  return word;
}

function step5b(word: string): string {
  if (measure(word) > 1 && endsWithDoubleConsonant(word) && word.endsWith('l')) {
    return word.slice(0, -1);
  }
  return word;
}

export function stemPorter(word: string): string {
  if (!/^[a-z]+$/.test(word) || word.length < 3) {
    return word;
  }
  let stemmed = word;
  stemmed = step1a(stemmed);
  stemmed = step1b(stemmed);
  stemmed = step1c(stemmed);
  stemmed = step2(stemmed);
  stemmed = step3(stemmed);
  stemmed = step4(stemmed);
  stemmed = step5a(stemmed);
  stemmed = step5b(stemmed);
  return stemmed;
}
