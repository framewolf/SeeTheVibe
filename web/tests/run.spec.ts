import { expect, test } from '@playwright/test'
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { exampleWorkspace } from './exampleWorkspace'

test('records a run and replays its calls, values, and output on the map', async ({ page }) => {
  const workspace = await exampleWorkspace('pipeline', 'main.py --epochs 12')
  try {
    const errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(workspace.url)
    await page.getByRole('button', { name: 'Explore the map' }).click()
    const map = page.getByRole('region', { name: 'Architecture map' })
    await expect(map.getByRole('region', { name: 'Replay', exact: true })).toHaveCount(0)
    await map.getByRole('button', { name: 'Replay', exact: true }).click()
    const run = map.getByRole('region', { name: 'Replay', exact: true })
    await expect(run).toContainText('See what happens when the code runs')
    await expect(run).toContainText('main.py --epochs 12')

    await run.getByRole('button', { name: 'Run and record' }).click()
    const position = page.locator('.run-position')
    const running = map.locator('.architecture-node.run-current')
    const next = page.getByRole('button', { name: 'Next step', exact: true })
    await expect(position).toHaveText('Step 1 of 84')
    await expect(running).toContainText('Entry point')
    await expect(running.locator('.run-badge')).toHaveText('1/14')
    await expect(map.locator('.architecture-node.run-idle')).toHaveCount(3)
    await expect(map.getByRole('list', { name: 'Run legend' })).toContainText('Link seen only when running')
    await expect(map.locator('.react-flow__edge[aria-label="Train → Entry point · found only by running"]')).toHaveCount(1)

    for (let count = 0; count < 4; count++) await next.click()
    await expect(position).toHaveText('Step 5 of 84')
    await expect(run.locator('.run-sentence')).toHaveText('main runs normalize in preprocess.py')
    await expect(running).toContainText('Data')
    await expect(map.locator('.architecture-node.run-stack')).toContainText('Entry point')
    await expect(map.locator('.react-flow__edge.run-edge-current')).toHaveAttribute('aria-label', /^Entry point → Data/)
    await expect(run.getByRole('region', { name: 'Input' })).toContainText('table, 96 rows × 4 columns')
    const output = run.getByRole('region', { name: 'Output' })
    await expect(output).not.toContainText('scale')
    await output.locator('summary').click()
    await expect(output).toContainText('mean -5.62e-17')
    const source = page.getByRole('region', { name: 'Source editor' })
    const notes = source.locator('.cm-run-value')
    await expect(source.locator('.editor-tab.active')).toContainText('preprocess.py')
    await expect(source.locator('.cm-run-current')).toHaveText('def normalize(rows, scale=None):')
    await expect(notes.filter({ hasText: 'means =' }).first()).toHaveText('means = [97.76, 0.1828, 2.208, 3.083]')
    await expect(notes.last()).toHaveText('returns table, 96 rows × 4 columns  +  table, 2 rows × 4 columns')

    await page.getByRole('slider', { name: 'Replay position' }).fill('14')
    await expect(run.locator('.run-sentence')).toContainText('EarlyStopping.step')
    await expect(run.getByRole('region', { name: 'Output' })).toContainText('self.best')
    await expect(source.locator('.cm-line', { hasText: 'self.best = loss' })).toContainText(/self\.best = loss\s*self\.best = \d/)
    await expect(run.locator('.run-repeat')).toContainText('time 1 of 12')
    await run.getByRole('button', { name: 'Next time' }).click()
    await expect(position).toHaveText('Step 20 of 84')
    await expect(run.getByRole('region', { name: 'Output' })).toContainText('self.best')

    await map.getByRole('button', { name: 'Files', exact: true }).click()
    await expect(running).toContainText('early_stopping.py')
    await expect(running.locator('.run-badge')).toHaveText('3/13')
    await map.locator('.react-flow__node', { hasText: 'data.py' }).click()
    await expect(page.getByRole('region', { name: 'Source editor' })).toBeVisible()
    await map.getByRole('button', { name: 'Next step here' }).click()
    await expect(position).toHaveText('Step 3 of 84')

    await run.getByRole('button', { name: 'Ask about this' }).click()
    const chat = page.getByRole('region', { name: 'AI assistant' })
    await expect(chat.locator('.context-chip')).toContainText('Step 3 · load_csv')
    await chat.getByRole('textbox', { name: 'Message assistant' }).fill('What does this call load?')
    await chat.getByRole('button', { name: 'Send message' }).click()
    await expect(chat.locator('.assistant-message')).toContainText('Called from main at main.py:24.')

    await page.keyboard.press('.')
    await expect(position).toHaveText('Step 4 of 84')
    await page.keyboard.press(',')
    await page.keyboard.press(',')
    await expect(position).toHaveText('Step 2 of 84')
    await chat.getByRole('textbox', { name: 'Message assistant' }).press('.')
    await expect(position).toHaveText('Step 2 of 84')
    await chat.getByRole('textbox', { name: 'Message assistant' }).fill('')
    await page.getByRole('slider', { name: 'Replay position' }).fill('84')
    await expect(position).toHaveText('Step 84 of 84')
    await expect(run.getByLabel('Printed output')).toContainText('12 epochs')
    await expect(run.getByRole('region', { name: 'Output' })).toContainText(/\d/)
    await page.getByRole('button', { name: 'Play', exact: true }).click()
    await expect(position).toHaveText(/^Step [2-9] of 84$/)
    await page.getByRole('button', { name: 'Pause', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible()

    await source.getByRole('button', { name: 'Close preprocess.py' }).click()
    await page.getByRole('slider', { name: 'Replay position' }).fill('5')
    await expect(source.locator('.editor-tab.active')).not.toContainText('preprocess.py')
    await run.getByRole('button', { name: 'Show code' }).click()
    await expect(run.getByRole('button', { name: 'Show code' })).toHaveCount(0)
    await expect(source.locator('.editor-tab.active')).toContainText('preprocess.py')
    await expect(source.locator('.cm-run-current')).toHaveText('def normalize(rows, scale=None):')
    await page.getByRole('button', { name: 'Previous step', exact: true }).click()
    await expect(source.locator('.editor-tab.active')).toContainText('data.py')
    await expect(source.locator('.cm-run-current')).toHaveText('def split(features, targets, fraction=0.8):')
    await page.getByRole('button', { name: 'Previous step', exact: true }).click()
    await page.getByRole('button', { name: 'Previous step', exact: true }).click()
    await expect(source.locator('.cm-run-current')).toHaveText('def main():')
    await expect(source.locator('.cm-run-site')).toHaveText('    main()')

    await expect(run).not.toContainText('The code has changed.')
    await source.getByRole('button', { name: 'preprocess.py', exact: true }).click()
    await expect(source.locator('.editor-tab.active')).toContainText('preprocess.py')
    await page.getByRole('textbox', { name: 'Source code editor' }).click()
    await page.keyboard.press('ControlOrMeta+End')
    await page.keyboard.type('# reviewed')
    await page.keyboard.press('ControlOrMeta+s')
    await expect(run).toContainText('The code has changed.')
    await expect(source.locator('.editor-tab.active')).toContainText('preprocess.py')
    await expect(position).toHaveText('Step 2 of 84')
    await expect(notes).toHaveCount(0)

    await map.getByRole('button', { name: 'Replay', exact: true }).click()
    await expect(map.locator('.run-badge')).toHaveCount(0)
    await expect(source.locator('.cm-run-current')).toHaveCount(0)
    expect(errors).toEqual([])
  } finally {
    await workspace.close()
  }
})

test('shows image previews of recorded arrays', async ({ page }) => {
  const workspace = await exampleWorkspace('policy', 'main.py --steps 3')
  try {
    await page.goto(workspace.url)
    await page.getByRole('button', { name: 'Explore the map' }).click()
    await page.getByRole('button', { name: 'Replay', exact: true }).click()
    const run = page.getByRole('region', { name: 'Replay', exact: true })
    await run.getByRole('button', { name: 'Run and record' }).click()
    await page.getByRole('slider', { name: 'Replay position' }).fill('6')
    await expect(run.locator('.run-sentence')).toContainText('crop')
    const before = run.getByRole('img', { name: 'Preview of frame' })
    const after = run.getByRole('img', { name: 'Preview of result' })
    await expect(run.getByRole('region', { name: 'Input' })).toContainText('image, 120 × 160 × 3')
    await expect(run.getByRole('region', { name: 'Output' })).toContainText('image, 96 × 160 × 3')
    expect(await before.evaluate((image: HTMLImageElement) => [image.complete, image.naturalWidth, image.naturalHeight])).toEqual([true, 80, 60])
    expect(await after.evaluate((image: HTMLImageElement) => [image.complete, image.naturalWidth, image.naturalHeight])).toEqual([true, 80, 48])
  } finally {
    await workspace.close()
  }
})

test('writes a study log of the session when enabled', async ({ page }) => {
  const folder = await mkdtemp(join(tmpdir(), 'seethevibe-log-'))
  const workspace = await exampleWorkspace('pipeline', 'main.py --epochs 6', ['--study-log', folder])
  try {
    await page.goto(`${workspace.url}/?participant=P07&task=T2&condition=replay`)
    await page.getByRole('button', { name: 'Explore the map' }).click()
    const map = page.getByRole('region', { name: 'Architecture map' })
    await map.getByRole('button', { name: 'Replay', exact: true }).click()
    const run = map.getByRole('region', { name: 'Replay', exact: true })
    await run.getByRole('button', { name: 'Run and record' }).click()
    await page.getByRole('button', { name: 'Next step', exact: true }).click()
    await run.getByRole('button', { name: 'Ask about this' }).click()
    const chat = page.getByRole('region', { name: 'AI assistant' })
    await chat.getByRole('textbox', { name: 'Message assistant' }).fill('What does this call do?')
    await chat.getByRole('button', { name: 'Send message' }).click()
    await expect(chat.locator('.assistant-message')).toBeVisible()
    let rows: Record<string, unknown>[] = []
    await expect.poll(async () => {
      const files = await readdir(folder).catch(() => [])
      rows = files.length ? (await readFile(join(folder, files[0]), 'utf8')).trim().split('\n').map(line => JSON.parse(line)) : []
      return rows.some(row => row.type === 'reply')
    }, { timeout: 10_000 }).toBe(true)
    const types = rows.map(row => row.type)
    expect(rows[0]).toMatchObject({ type: 'session', participant: 'P07', task: 'T2', condition: 'replay', replay: true })
    for (const type of ['run-mode', 'record', 'step', 'attach', 'send', 'reply']) expect(types).toContain(type)
    expect(rows.find(row => row.type === 'attach')).toMatchObject({ kind: 'step' })
    expect(rows.find(row => row.type === 'send')).toMatchObject({ length: 23, kinds: ['step'] })
    expect(rows.find(row => row.type === 'send')).not.toHaveProperty('text')
  } finally {
    await workspace.close()
    await rm(folder, { recursive: true, force: true })
  }
})

test('compares a run with the one recorded before an edit', async ({ page }) => {
  const workspace = await exampleWorkspace('pipeline', 'main.py')
  try {
    const path = join(workspace.path, 'train.py')
    const finished = await readFile(path, 'utf8')
    await writeFile(path, finished.replace('stop = stopper.step(loss)', 'stop = False'))
    await page.goto(workspace.url)
    await page.getByRole('button', { name: 'Explore the map' }).click()
    await page.getByRole('button', { name: 'Replay', exact: true }).click()
    const run = page.getByRole('region', { name: 'Replay', exact: true })
    await run.getByRole('button', { name: 'Run and record' }).click()
    await expect(page.locator('.run-position')).toContainText('Step 1 of')
    await expect(run.locator('.run-compare')).toHaveCount(0)

    await writeFile(path, finished)
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await expect(run).toContainText('The code has changed.')
    await run.getByRole('button', { name: 'Run again' }).click()
    await run.getByRole('button', { name: 'See what changed' }).click()
    const compare = page.getByRole('dialog', { name: 'What changed' })
    await expect(compare).toContainText('You edited train.py and ran the program again.')
    await expect(compare.locator('.compare-result section').first()).toContainText('60 epochs')
    await expect(compare.locator('.compare-result section').last()).toContainText('28 epochs')
    await expect(compare.getByRole('row', { name: /EarlyStopping\.step/ })).toHaveText('EarlyStopping.stepnew028')
    await expect(compare.getByRole('row', { name: /^predict/ })).toHaveText('predict12157')
    if (process.env.SEETHEVIBE_SHOT) await page.screenshot({ path: process.env.SEETHEVIBE_SHOT })
    await compare.getByRole('button', { name: 'EarlyStopping.step' }).click()
    await expect(compare).toHaveCount(0)
    await expect(run.locator('.run-sentence')).toContainText('EarlyStopping.step')
  } finally {
    await workspace.close()
  }
})

test('hides the replay in the study baseline and records that in the log', async ({ page }) => {
  const folder = await mkdtemp(join(tmpdir(), 'seethevibe-log-'))
  const workspace = await exampleWorkspace('pipeline', 'main.py', ['--no-replay', '--study-log', folder])
  try {
    const requests: string[] = []
    page.on('request', request => requests.push(new URL(request.url()).pathname))
    await page.goto(`${workspace.url}/?participant=P08&condition=baseline`)
    await page.getByRole('button', { name: 'Explore the map' }).click()
    const map = page.getByRole('region', { name: 'Architecture map' })
    await expect(map.getByText('4 components', { exact: false })).toBeVisible()
    await expect(map.getByRole('button', { name: 'Replay', exact: true })).toHaveCount(0)
    await page.getByRole('button', { name: 'Workspace help' }).click()
    await expect(page.getByRole('dialog', { name: 'Using SeeTheVibe' })).not.toContainText('watch the program run')
    await page.getByRole('button', { name: 'Close dialog' }).click()

    await map.getByRole('button', { name: 'Files', exact: true }).click()
    await map.locator('.react-flow__node', { hasText: 'train.py' }).click()
    await page.getByRole('textbox', { name: 'Source code editor' }).click()
    await page.keyboard.type('# baseline edit')
    await page.keyboard.press('ControlOrMeta+s')
    await expect(page.getByText('train.py saved.')).toBeVisible()
    expect(requests.filter(path => path.startsWith('/api/trace'))).toEqual([])
    const status = await page.evaluate(() => fetch('/api/trace/run', { method: 'POST', body: '{}', headers: { 'Content-Type': 'application/json',
      'X-Threadline-Token': document.querySelector<HTMLMetaElement>('meta[name="threadline-token"]')!.content } }).then(response => response.status))
    expect(status).toBe(404)

    await expect.poll(async () => {
      const files = await readdir(folder)
      return files.length ? JSON.parse((await readFile(join(folder, files[0]), 'utf8')).split('\n')[0]) : {}
    }, { timeout: 10_000 }).toMatchObject({ type: 'session', participant: 'P08', condition: 'baseline', replay: false })
  } finally {
    await workspace.close()
    await rm(folder, { recursive: true, force: true })
  }
})

test('keeps every replay control in place while the steps change', async ({ page }) => {
  const workspace = await exampleWorkspace('pipeline', 'main.py')
  try {
    await page.goto(workspace.url)
    await page.getByRole('button', { name: 'Explore the map' }).click()
    await page.getByRole('button', { name: 'Replay', exact: true }).click()
    const run = page.getByRole('region', { name: 'Replay', exact: true })
    await run.getByRole('button', { name: 'Run and record' }).click()
    await expect(page.locator('.run-position')).toHaveText('Step 1 of 180')
    const slider = page.getByRole('slider', { name: 'Replay position' })
    const places = () => page.evaluate(() => ['.diagram', '.run-panel', '.run-sentence', '.run-actions', '.run-actions button', '.run-body', '.run-console', '.run-bar', '.run-bar button', '.source-panel']
      .flatMap(selector => [...document.querySelectorAll(selector)].map(element => {
        const box = element.getBoundingClientRect()
        return [box.x, box.y, box.width, box.height].map(Math.round).join(' ')
      })))
    const bottom = async (selector: string) => { const box = (await page.locator(selector).boundingBox())!; return Math.round(box.y + box.height) }
    expect(Math.abs(await bottom('.run-bar') - await bottom('#workspace-map'))).toBeLessThanOrEqual(1)
    await expect(page.locator('.source-panel .code-editor')).toBeVisible()
    await page.waitForTimeout(250)
    const before = await places()
    for (const step of [2, 3, 5, 7, 30, 66, 120, 176, 180]) {
      await slider.fill(String(step))
      await expect(page.locator('.run-position')).toHaveText(`Step ${step} of 180`)
      expect(await places(), `step ${step}`).toEqual(before)
    }
    await page.locator('.react-flow__edge').first().focus()
    await page.keyboard.press('Enter')
    await expect(page.locator('.inspector.floating')).toBeVisible()
    expect(await places(), 'details open').toEqual(before)
    await page.getByRole('button', { name: 'Close details' }).click()

    const next = async (skip: boolean) => {
      await slider.fill('14')
      await page.getByRole('checkbox', { name: 'Skip repeats' }).setChecked(skip)
      await page.getByRole('combobox', { name: 'Replay speed' }).selectOption('4')
      await page.getByRole('button', { name: 'Play', exact: true }).click()
      await expect(page.locator('.run-position')).not.toHaveText('Step 14 of 180')
      const text = await page.locator('.run-position').textContent()
      await page.getByRole('button', { name: 'Pause', exact: true }).click()
      return text
    }
    expect(await next(true)).toBe('Step 171 of 180')
    expect(await next(false)).toBe('Step 15 of 180')
  } finally {
    await workspace.close()
  }
})
