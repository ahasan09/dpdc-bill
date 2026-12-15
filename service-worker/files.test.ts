import { describe, expect, it } from 'vitest'
import { splitFiles } from './files.ts'

describe('service worker file list', () => {
  it('keeps the app shell, and leaves the big optional parts for first use', () => {
    const { core, all } = splitFiles([
      'sw.js',
      '404.html',
      'index.html',
      'gold.json',
      'favicon.svg',
      'assets/index-abc.js',
      'assets/index-abc.css',
      'assets/RentCard-abc.js',
      'assets/pdf-abc.js',
      'assets/pdf.worker.min-abc.mjs',
      'assets/index.esm-abc.js',
    ])
    expect(core).toEqual(['assets/RentCard-abc.js', 'assets/index-abc.css', 'assets/index-abc.js', 'favicon.svg', 'index.html'])
    expect(all).toHaveLength(9)
    expect(all).not.toContain('sw.js')
    expect(all).not.toContain('404.html')
  })
})
