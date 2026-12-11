import { expect, test } from '@playwright/test'
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { once } from 'node:events'

const project = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const demoRepository = join(project, 'demo-repo')
const original = existsSync(demoRepository) ? demoRepository : join(project, '..', 'CodeBoarding')
const sourcePath = 'codeboarding_cli/main.py'

async function isolatedWorkspace() {
  const path = await mkdtemp(join(tmpdir(), 'threadline-browser-'))
  let child: ReturnType<typeof spawn> | undefined
  try {
    await mkdir(join(path, 'codeboarding_cli'))
    await cp(join(original, 'codeboarding_cli'), join(path, 'codeboarding_cli'), { recursive: true })
    await cp(join(original, 'infra'), join(path, 'infra'), { recursive: true })
    await cp(join(original, 'agents'), join(path, 'agents'), { recursive: true })
    child = spawn('python3', ['-u', join(project, 'server.py'), '--port', '0', '--demo',
      '--workspace', path, '--analysis', join(original, '.codeboarding/analysis.json')], { stdio: ['ignore', 'pipe', 'pipe'] })
    const server = child
    const [line] = await Promise.race([
      once(server.stdout!, 'data').then(([bytes]) => [String(bytes)]),
      once(server, 'exit').then(() => { throw new Error('SeeTheVibe exited before opening a port') }),
    ])
    const url = line.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0]
    if (!url) throw new Error(`Could not read SeeTheVibe URL from ${line}`)
    return { url, path, close: async () => { server.kill(); await once(server, 'exit'); await rm(path, { recursive: true, force: true }) } }
  } catch (error) {
    child?.kill()
    await rm(path, { recursive: true, force: true })
    throw error
  }
}

test('navigates and annotates the real graph, reviews a change, and edits the file', async ({ page }) => {
  const workspace = await isolatedWorkspace()
  try {
    const errors: string[] = []
    const sourceRequests: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    page.on('request', request => {
      if (new URL(request.url()).pathname === '/api/source') sourceRequests.push(request.url())
    })
    const source = join(workspace.path, sourcePath)
    const initial = await readFile(source, 'utf8')
    await page.goto(workspace.url)
    const guide = page.getByRole('dialog', { name: 'Get started with SeeTheVibe' })
    await expect(guide.getByRole('heading', { name: 'Explore the architecture' })).toBeVisible()
    await expect(guide.getByRole('heading', { name: 'Open the source' })).toBeVisible()
    await expect(guide.getByRole('heading', { name: 'Ask with diagram context' })).toBeVisible()
    const explore = guide.getByRole('button', { name: 'Explore the map' })
    await expect(explore).toBeFocused()
    await explore.click()
    await expect(guide).toHaveCount(0)
    const mapPane = page.getByRole('region', { name: 'Architecture map' })
    const sourcePane = page.getByRole('region', { name: 'Source editor' })
    const chatPane = page.getByRole('region', { name: 'AI assistant' })
    const editor = page.getByRole('textbox', { name: 'Source code editor' })
    await expect(mapPane).toBeVisible()
    await expect(chatPane).toBeVisible()
    const attachmentTip = chatPane.getByRole('complementary', { name: 'Diagram attachment tip' })
    await expect(attachmentTip).toContainText('Shift+click')
    await expect(sourcePane).toHaveCount(0)
    await expect(page.getByText('6 components', { exact: false })).toBeVisible()
    expect(sourceRequests).toHaveLength(0)

    const dragDivider = async (label: string, distance: number) => {
      const divider = page.getByRole('separator', { name: label })
      const box = (await divider.boundingBox())!
      const x = box.x + box.width / 2
      const y = box.y + box.height / 2
      await page.mouse.move(x, y)
      await page.mouse.down()
      await page.mouse.move(x + distance, y, { steps: 5 })
      await page.mouse.up()
    }
    const originalMapWidth = (await mapPane.boundingBox())!.width
    const originalChatWidth = (await chatPane.boundingBox())!.width
    await dragDivider('Resize Architecture and Assistant', -48)
    expect((await mapPane.boundingBox())!.width).toBeCloseTo(originalMapWidth - 48, 0)
    expect((await chatPane.boundingBox())!.width).toBeCloseTo(originalChatWidth + 48, 0)
    await expect(page.locator('.react-flow__edge-path')).toHaveCount(14)
    const workflow = page.locator('.react-flow__node[aria-label="CLI Workflows and Report Rendering"]')
    const infrastructure = page.locator('.react-flow__node[aria-label="Shared Infrastructure Services"]')
    const canvas = page.locator('.react-flow__pane')
    await expect(page.getByRole('button', { name: 'Lay out left to right' })).toBeVisible()
    const first = (await workflow.boundingBox())!
    const last = (await infrastructure.boundingBox())!
    expect(first.y).toBeLessThan(last.y)
    expect(last.y + last.height - first.y).toBeGreaterThan((await canvas.boundingBox())!.height * 0.85)

    const zoomOut = page.getByRole('button', { name: 'Zoom Out' })
    const viewport = page.locator('.react-flow__viewport')
    const transform = () => viewport.evaluate(element => getComputedStyle(element).transform)
    const scale = () => viewport.evaluate(element => new DOMMatrixReadOnly(getComputedStyle(element).transform).a)
    const dragCanvas = async () => {
      const origin = await canvas.evaluate(element => {
        const box = element.getBoundingClientRect()
        for (let y = box.top + 50; y < box.bottom - 25; y += 20) {
          for (let x = box.left + 12; x < box.right - 12; x += 20) {
            if (document.elementFromPoint(x, y) === element) return { x, y }
          }
        }
        throw new Error('No background target for dragging')
      })
      await page.mouse.move(origin.x, origin.y)
      await page.mouse.down()
      await page.mouse.move(origin.x + 820, origin.y + 120, { steps: 5 })
      await page.mouse.up()
    }
    const fitted = await transform()
    const fittedScale = await scale()
    await expect(zoomOut).toBeDisabled()
    await dragCanvas()
    expect(await transform()).toBe(fitted)
    await page.getByRole('button', { name: 'Zoom In' }).click()
    await expect(canvas).toHaveClass(/\bdraggable\b/)
    const zoomed = await transform()
    await dragCanvas()
    const panned = await transform()
    expect(panned).not.toBe(zoomed)
    await dragCanvas()
    expect(await transform()).toBe(panned)
    await canvas.hover()
    await page.mouse.wheel(0, 2000)
    await expect(zoomOut).toBeDisabled()
    expect(await scale()).toBeCloseTo(fittedScale, 5)
    await page.getByRole('button', { name: 'Fit diagram' }).click()
    await expect(canvas).not.toHaveClass(/\bdraggable\b/)

    await workflow.click({ modifiers: ['Shift'] })
    await expect(page.getByText('1 attached', { exact: true })).toBeVisible()
    await expect(attachmentTip).toHaveCount(0)
    await expect(workflow.locator('.attachment-badge')).toBeVisible()
    await expect(workflow).toHaveAttribute('aria-description', 'Attached to chat')
    await expect(page.getByRole('heading', { name: 'Repository overview' })).toBeVisible()
    await workflow.click({ modifiers: ['Shift'] })
    await expect(page.locator('.context-chip')).toHaveCount(0)
    await expect(workflow.locator('.attachment-badge')).toHaveCount(0)
    await workflow.click({ modifiers: ['Shift'] })
    await expect(page.getByText('1 attached', { exact: true })).toBeVisible()

    const hit = await page.locator('.react-flow__edge-interaction').evaluateAll(paths => {
      for (const path of paths) {
        if (!(path instanceof SVGPathElement)) continue
        const group = path.closest('.react-flow__edge')
        const label = group?.getAttribute('aria-label')
        const transform = path.getScreenCTM()
        if (!label || !transform) continue
        for (let tenth = 2; tenth < 9; tenth++) {
          const point = path.getPointAtLength(path.getTotalLength() * tenth / 10).matrixTransform(transform)
          if (document.elementFromPoint(point.x, point.y)?.closest('.react-flow__edge') === group) {
            return { x: point.x, y: point.y, label }
          }
        }
      }
      throw new Error('No visible edge hit target')
    })
    const shiftClickEdge = async () => {
      await page.keyboard.down('Shift')
      try { await page.mouse.click(hit.x, hit.y) }
      finally { await page.keyboard.up('Shift') }
    }
    await shiftClickEdge()
    await expect(page.getByText('2 attached', { exact: true })).toBeVisible()
    const edge = page.getByRole('group', { name: hit.label, exact: true })
    await page.mouse.move(20, 40)
    await expect(edge.locator('.edge-attachment-marker')).toBeVisible()
    await expect(edge).toHaveAttribute('aria-description', 'Attached to chat')
    await expect(workflow.locator('.attachment-badge')).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Repository overview' })).toBeVisible()
    await shiftClickEdge()
    await expect(page.getByText('1 attached', { exact: true })).toBeVisible()
    await expect(edge.locator('.edge-attachment-marker')).toHaveCount(0)
    await expect(workflow.locator('.attachment-badge')).toBeVisible()
    await shiftClickEdge()
    await expect(page.getByText('2 attached', { exact: true })).toBeVisible()
    await workflow.click({ modifiers: ['Shift'] })
    await expect(workflow.locator('.attachment-badge')).toHaveCount(0)

    await edge.focus()
    await page.keyboard.press('Enter')
    await expect(page.getByText('Relationship', { exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Source evidence' }).click()
    await expect(page.locator('.evidence button').first()).toBeVisible()
    await expect(page.getByRole('button', { name: 'Attached', exact: true })).toBeDisabled()
    await expect(page.getByText('1 attached', { exact: true })).toBeVisible()
    await page.locator('.context-chip button').first().click()
    await page.getByLabel('Note for this attachment').fill('Trace how this dependency is used.')
    await page.getByRole('textbox', { name: 'Message assistant' }).fill('Explain this dependency.')
    await page.getByRole('button', { name: 'Send message' }).click()
    await expect(page.locator('.assistant-message')).toContainText('Trace how this dependency is used.')
    await page.locator('.sent-chips button').first().click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await page.getByRole('button', { name: 'Close dialog' }).click()
    await page.getByRole('button', { name: /^Remove / }).click()
    await expect(edge.locator('.edge-attachment-marker')).toHaveCount(0)

    await page.locator('.react-flow__node[aria-label="CLI Workflows and Report Rendering"]').click()
    await expect(page.getByRole('button', { name: 'Files', exact: true })).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByRole('heading', { name: 'CLI Workflows and Report Rendering' })).toBeVisible()
    await expect(page.locator('.diagram-key')).toContainText('7 of 19 files')
    await page.getByRole('button', { name: /Show all/ }).click()
    await expect(page.locator('.react-flow__node')).toHaveCount(19)
    await expect(page.locator('.react-flow__edge-path')).toHaveCount(24)
    await expect(zoomOut).toBeDisabled()
    await page.getByRole('textbox', { name: 'Filter graph nodes' }).fill('codeboarding_cli/main.py')
    await expect(sourcePane).toHaveCount(0)
    expect(sourceRequests).toHaveLength(0)
    await page.locator('.react-flow__node[aria-label="main.py"]').click()
    await expect(editor).toBeVisible()
    expect(sourceRequests).toHaveLength(1)
    const editorWidth = (await sourcePane.boundingBox())!.width
    const chatWidth = (await chatPane.boundingBox())!.width
    await dragDivider('Resize Architecture and Source', -48)
    expect((await sourcePane.boundingBox())!.width).toBeCloseTo(editorWidth + 48, 0)
    expect((await chatPane.boundingBox())!.width).toBeCloseTo(chatWidth, 0)
    const mapWidth = (await mapPane.boundingBox())!.width
    const rightDivider = page.getByRole('separator', { name: 'Resize Source and Assistant' })
    await rightDivider.press('ArrowRight')
    expect((await chatPane.boundingBox())!.width).toBeCloseTo(chatWidth - 24, 0)
    expect((await mapPane.boundingBox())!.width).toBeCloseTo(mapWidth, 0)
    await page.getByRole('button', { name: 'View symbols' }).click()
    await page.getByRole('textbox', { name: 'Filter graph nodes' }).fill('build_parser')
    await page.locator('.react-flow__node[aria-label="build_parser"]').click()
    await expect(page.locator('.cm-activeLine')).toContainText('def build_parser()')
    await page.getByRole('button', { name: 'Attach to chat' }).click()
    await page.getByRole('textbox', { name: 'Message assistant' }).fill('Add a source comment to the attached Python declaration.')
    await page.getByRole('button', { name: 'Send message' }).click()
    await page.getByRole('button', { name: 'Review diff' }).click()
    await expect(page.getByRole('dialog')).toContainText('+# Entry point for build_parser.')
    expect(await readFile(source, 'utf8')).toBe(initial)
    await page.getByRole('button', { name: 'Apply change', exact: true }).click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    expect(await readFile(source, 'utf8')).toContain('# Entry point for build_parser.')

    await editor.press('Control+Home')
    await page.keyboard.insertText('# browser save verified\n')
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect.poll(async () => readFile(source, 'utf8')).toMatch(/^# browser save verified/m)
    await editor.press('Control+Home')
    await page.keyboard.insertText('# unsaved local draft\n')
    const disk = await readFile(source, 'utf8')
    await writeFile(source, '# external edit\n' + disk)
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(page.getByRole('alert')).toContainText('changed on disk')
    expect(await readFile(source, 'utf8')).not.toContain('unsaved local draft')
    const overview = page.getByRole('button', { name: 'Back to overview' })
    expect((await overview.boundingBox())!.height).toBeGreaterThanOrEqual(44)
    await overview.click()
    await expect(page.getByRole('button', { name: 'Components', exact: true })).toHaveAttribute('aria-pressed', 'true')
    await expect(page.locator('.react-flow__edge-path')).toHaveCount(14)
    await page.getByRole('button', { name: 'Expand map' }).click()
    await expect(page.getByRole('button', { name: 'Lay out top to bottom' })).toBeVisible()
    await expect(chatPane).toBeVisible()
    await expect(sourcePane).toBeHidden()
    expect((await workflow.boundingBox())!.x).toBeLessThan((await infrastructure.boundingBox())!.x)
    await page.getByRole('button', { name: 'Restore split view' }).click()
    await expect(editor).toBeVisible()
    expect((await chatPane.boundingBox())!.width).toBeCloseTo(chatWidth - 24, 0)
    expect(errors).toEqual([])
    expect(await readFile(join(original, sourcePath), 'utf8')).toBe(initial)
  } finally {
    await workspace.close()
  }
})

test('remembers dismissed onboarding and reopens the guide from workspace help', async ({ page }) => {
  const workspace = await isolatedWorkspace()
  try {
    await page.goto(workspace.url)
    const guide = page.getByRole('dialog', { name: 'Get started with SeeTheVibe' })
    await expect(guide).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(guide).toHaveCount(0)

    const tip = page.getByRole('complementary', { name: 'Diagram attachment tip' })
    await expect(tip).toBeVisible()
    await tip.getByRole('button', { name: 'Dismiss attachment tip' }).click()
    await expect(tip).toHaveCount(0)

    await page.reload()
    await expect(page.getByText('Local demo', { exact: true })).toBeVisible()
    await expect(guide).toHaveCount(0)
    await expect(tip).toHaveCount(0)

    await page.getByRole('button', { name: 'Workspace help' }).click()
    await page.getByRole('button', { name: 'Show quick start' }).click()
    await expect(guide).toBeVisible()
    await guide.getByRole('button', { name: 'Explore the map' }).click()
    await expect(guide).toHaveCount(0)
  } finally {
    await workspace.close()
  }
})
