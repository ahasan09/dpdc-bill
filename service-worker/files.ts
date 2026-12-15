/** Which of the built files the service worker keeps on the device, and when. */

export interface SwFiles {
  /** Saved when the app is first opened, so it starts without a connection. */
  core: string[]
  /** Every file of this build; anything else in the cache is from an older build and is removed. */
  all: string[]
}

/** Never cached: the worker itself, and the copy of the page that GitHub Pages serves for unknown paths. */
const SKIP = new Set(['sw.js', '404.html'])
/**
 * Large and only needed by some: the PDF reader and the sign-in library are saved the first time they are used.
 * So are the font files few browsers ask for: the older .woff format and the extended Latin letters.
 */
const ON_FIRST_USE = /^assets\/(pdf[.-]|index\.esm-)|\.woff$|-latin-ext-/
/** Data that changes daily; fetched fresh and kept only as a fallback. */
const DATA = new Set(['gold.json'])

export function splitFiles(files: string[]): SwFiles {
  const all = files.filter((f) => !SKIP.has(f)).sort()
  return { core: all.filter((f) => !ON_FIRST_USE.test(f) && !DATA.has(f)), all }
}
