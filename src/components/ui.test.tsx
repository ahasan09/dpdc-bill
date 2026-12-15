// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import axe from 'axe-core'
import type { ReactNode } from 'react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../App'
import { I18nProvider } from '../lib/i18n'
import { isInstalled, needsManualInstall } from '../lib/install'
import { EMPTY_HOME, EMPTY_RENT, type RentData } from '../lib/rent'
import { InstallHint } from './InstallHint'
import { DocumentDialog } from './RentDialogs'
import { RentStatementDialog } from './RentStatementDialog'

// Receipts live in IndexedDB, which the test browser does not have; an empty store stands in for it.
vi.mock('../lib/rentStore', () => ({
  loadRent: async () => ({ version: 1, home: null, receipts: [], lastBackupAt: null }),
  saveRent: async () => {},
  putFile: async () => {},
  getFile: async () => null,
  pruneFiles: async () => {},
  replaceAll: async () => {},
  requestPersistence: async () => false,
}))

beforeAll(() => {
  // Newer Node versions ship a localStorage of their own that hides the test browser's; use a plain in-memory one.
  const stored = new Map<string, string>()
  const storage = {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => void stored.set(key, String(value)),
    removeItem: (key: string) => void stored.delete(key),
    clear: () => stored.clear(),
    key: (i: number) => [...stored.keys()][i] ?? null,
    get length() {
      return stored.size
    },
  }
  vi.stubGlobal('localStorage', storage)
  Object.defineProperty(window, 'localStorage', { value: storage, configurable: true })
  // Pieces of a real browser that the menus, dialogs and theme code expect.
  window.matchMedia ??= ((query: string) => ({
    matches: false,
    media: query,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    dispatchEvent: () => false,
    onchange: null,
  })) as typeof window.matchMedia
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  Element.prototype.scrollIntoView ??= () => {}
  Element.prototype.hasPointerCapture ??= () => false
  Element.prototype.releasePointerCapture ??= () => {}
  vi.stubGlobal('fetch', async () => Promise.reject(new Error('offline in tests')))
})

beforeEach(() => {
  localStorage.clear()
  window.location.hash = ''
})
afterEach(cleanup)

const wrap = (ui: ReactNode) => render(<I18nProvider>{ui}</I18nProvider>)
const tab = (name: string) => screen.getByRole('tab', { name })
const selected = (name: string) => tab(name).getAttribute('aria-selected') === 'true'
/** Radix tabs switch on mouse down, as a real click starts. */
const press = (el: Element) => fireEvent.mouseDown(el, { button: 0 })

/** Everything axe can judge without real rendering; colour contrast needs a real browser. */
async function violations(node: Element) {
  const result = await axe.run(node, { rules: { 'color-contrast': { enabled: false }, region: { enabled: false } } })
  return result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(' | ')}`)
}

describe('main tabs', () => {
  it('opens Check bill first, with three tabs', () => {
    wrap(<App />)
    expect(screen.getAllByRole('tab').map((t) => t.textContent?.trim())).toEqual(['Electricity', 'Rent', 'Gold', 'Check bill', 'Bill history'])
    expect(selected('Electricity')).toBe(true)
    expect(selected('Check bill')).toBe(true)
  })

  it('still honours the old #history link', () => {
    window.location.hash = '#history'
    wrap(<App />)
    expect(selected('Electricity')).toBe(true)
    expect(selected('Bill history')).toBe(true)
  })

  it('loads Rent when it is opened, and comes back to the last electricity screen', async () => {
    wrap(<App />)
    press(tab('Bill history'))
    expect(window.location.hash).toBe('#history')

    press(tab('Rent'))
    expect(window.location.hash).toBe('#rent')
    expect(await screen.findByText('Set up your home')).toBeTruthy()

    press(tab('Electricity'))
    expect(window.location.hash).toBe('#history')
    expect(selected('Bill history')).toBe(true)
  })

  it('has no accessibility violations on the first screen or on Rent', async () => {
    const { container } = wrap(<App />)
    expect(await violations(container)).toEqual([])
    press(tab('Rent'))
    await screen.findByText('Set up your home')
    expect(await violations(container)).toEqual([])
  })
})

describe('rent statement', () => {
  const data: RentData = {
    ...EMPTY_RENT,
    home: { ...EMPTY_HOME, name: 'Test flat', monthlyRent: 34000, startDate: '2026-08-01' },
    receipts: [
      { id: 'a', year: 2026, month: 8, amount: 34000, serviceCharge: null, paidOn: '2026-08-05', note: 'cash', file: null, addedAt: 1 },
      { id: 'b', year: 2026, month: 9, amount: 30000, serviceCharge: null, paidOn: '2026-09-06', note: '', file: null, addedAt: 2 },
    ],
  }

  it('lists the months and copies the statement as text where there is no share sheet', async () => {
    const writeText = vi.fn(async () => {})
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    wrap(<RentStatementDialog open data={data} year={2026} today="2026-10-20" onClose={() => {}} />)

    expect(screen.getByRole('dialog', { name: 'Rent statement 2026' })).toBeTruthy()
    expect(screen.getAllByRole('row')).toHaveLength(5) // heading, Aug, Sep, Oct, total
    expect(screen.getByText('Overdue')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Copy as text' }))
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1))
    const text = (writeText.mock.calls[0] as unknown as [string])[0]
    expect(text.split('\n')[0]).toBe('Rent statement 2026')
    expect(text).toContain('October: Overdue')
    expect(text).toMatch(/Total paid: .*64,000/)
  })

  it('has no accessibility violations', async () => {
    wrap(<RentStatementDialog open data={data} year={2026} today="2026-10-20" onClose={() => {}} />)
    expect(await violations(screen.getByRole('dialog'))).toEqual([])
  })
})

describe('receipt form', () => {
  const open = (onSave = vi.fn(async () => {})) => {
    wrap(
      <DocumentDialog
        open
        title="Rent receipt"
        subtitle="August 2026"
        initial={{ amount: 30000, serviceCharge: null, paidOn: '2026-08-05', note: '', files: [] }}
        defaultAmount={34000}
        expectedAmount={34000}
        onClose={() => {}}
        onSave={onSave}
        addFile={async () => ({ id: 'f', name: 'f.jpg', type: 'image/jpeg', size: 1 })}
      />,
    )
    return onSave
  }

  it('points out an amount below the rent, and saves what was typed', async () => {
    const onSave = open()
    expect(screen.getByRole('status').textContent).toContain('less than this month’s rent')

    fireEvent.change(screen.getByLabelText('Amount'), { target: { value: '34,000' } })
    expect(screen.queryByRole('status')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1))
    expect((onSave.mock.calls[0] as unknown as [{ amount: number }])[0].amount).toBe(34000)
  })

  it('will not save an amount that is not a number', () => {
    const onSave = open()
    fireEvent.change(screen.getByLabelText('Amount'), { target: { value: 'abc' } })
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true)
    expect(screen.getByLabelText('Amount').getAttribute('aria-invalid')).toBe('true')
    expect(onSave).not.toHaveBeenCalled()
  })

  it('has no accessibility violations', async () => {
    open()
    expect(await violations(screen.getByRole('dialog'))).toEqual([])
  })
})

describe('install hint', () => {
  it('stays hidden until the browser offers an install, and is dismissed for good', () => {
    wrap(<InstallHint />)
    expect(screen.queryByText('Keep it on your home screen')).toBeNull()

    fireEvent(window, new Event('beforeinstallprompt', { cancelable: true }))
    expect(screen.getByRole('button', { name: 'Install' })).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(screen.queryByText('Keep it on your home screen')).toBeNull()
    cleanup()
    wrap(<InstallHint />)
    fireEvent(window, new Event('beforeinstallprompt', { cancelable: true }))
    expect(screen.queryByText('Keep it on your home screen')).toBeNull()
  })

  it('knows an iPhone or iPad from a Mac, and an installed app from a tab', () => {
    expect(needsManualInstall('Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X)', 5)).toBe(true)
    expect(needsManualInstall('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 5)).toBe(true)
    expect(needsManualInstall('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 0)).toBe(false)
    expect(needsManualInstall('Mozilla/5.0 (Linux; Android 16)', 5)).toBe(false)
    expect(isInstalled({ standalone: true }, false)).toBe(true)
    expect(isInstalled({}, true)).toBe(true)
    expect(isInstalled({}, false)).toBe(false)
  })
})
