import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { join } from 'node:path'
import { exampleWorkspace, project } from '../tests/exampleWorkspace'

const OUTPUT = join(project, 'web', 'demo-results', 'seethevibe-replay.webm')

async function caption(page: Page, text: string, hold = 2600) {
  await page.evaluate(value => {
    let box = document.getElementById('demo-caption')
    if (!box) {
      box = document.createElement('div')
      box.id = 'demo-caption'
      box.setAttribute('style', 'position:fixed;z-index:100;left:50%;bottom:92px;transform:translateX(-50%);max-width:760px;padding:10px 18px;'
        + 'border-radius:10px;background:#211735e6;color:#fff;font:600 17px/1.45 Inter Variable,system-ui,sans-serif;text-align:center;'
        + 'box-shadow:0 8px 30px #21173540;pointer-events:none')
    }
    (document.querySelector('dialog[open]') || document.body).append(box)
    box.textContent = value
  }, text)
  await page.waitForTimeout(hold)
}

test('demo: replay a training run on the architecture map', async ({ page }) => {
  const workspace = await exampleWorkspace('pipeline', 'main.py')
  try {
    await page.goto(workspace.url)
    await page.getByRole('button', { name: 'Explore the map' }).click()
    await page.getByRole('button', { name: 'Dismiss attachment tip' }).click()
    const map = page.getByRole('region', { name: 'Architecture map' })
    await caption(page, 'The CodeBoarding map shows how the training repository is organized.', 3200)

    await map.getByRole('button', { name: 'Replay', exact: true }).click()
    const run = map.getByRole('region', { name: 'Replay', exact: true })
    await caption(page, 'Replay runs main.py once and plays it back on the same map.')
    await run.getByRole('button', { name: 'Run and record' }).click()
    await expect(page.locator('.run-position')).toHaveText(/^Step 1 of \d+$/)
    await caption(page, 'Orange is the part running now.', 2400)

    for (let call = 0; call < 4; call++) {
      await page.keyboard.press('.')
      await page.waitForTimeout(1600)
    }
    await caption(page, 'Each step says what runs, what went in, and what came out.', 4200)
    await caption(page, 'The code shows what every line did, with its real values.', 4600)

    await caption(page, 'Press play to watch it. Repeats are skipped, so you see each function once at the start and once at the end.', 1500)
    await page.getByRole('button', { name: 'Play', exact: true }).click()
    await page.waitForTimeout(12_500)
    await page.getByRole('button', { name: 'Pause', exact: true }).click()

    await map.getByRole('button', { name: 'Files', exact: true }).click()
    await caption(page, 'The same replay works at the file level...', 2600)
    await map.locator('.react-flow__node', { hasText: 'train.py' }).click()
    await map.getByRole('button', { name: 'View symbols' }).click()
    await caption(page, '...and for single functions. Dashed links were found only by running the code.', 3600)

    await page.getByRole('slider', { name: 'Replay position' }).fill('1')
    const steps = await page.locator('.run-position').textContent()
    const total = Number(steps?.match(/of (\d+)/)?.[1])
    const events = await page.evaluate(() => fetch('/api/trace', { headers: {
      'X-Threadline-Token': document.querySelector<HTMLMetaElement>('meta[name="threadline-token"]')!.content } }).then(response => response.json()))
    const stop = events.events.filter((event: { name: string }) => event.name === 'EarlyStopping.step').at(-1).id + 1
    await page.getByRole('slider', { name: 'Replay position' }).fill(String(Math.min(stop, total)))
    await caption(page, 'Why did training stop? The loss had not improved for 5 epochs, so this step answered True.', 3800)

    await run.getByRole('button', { name: 'Ask about this' }).click()
    const chat = page.getByRole('region', { name: 'AI assistant' })
    await chat.getByRole('textbox', { name: 'Message assistant' }).pressSequentially('Why did training stop here?', { delay: 45 })
    await chat.getByRole('button', { name: 'Send message' }).click()
    await expect(chat.locator('.assistant-message')).toBeVisible()
    await caption(page, 'Any step can be added to the chat as context for a question.', 4200)

    const source = page.getByRole('region', { name: 'Source editor' })
    await source.getByRole('button', { name: 'main.py', exact: true }).click()
    await source.locator('.cm-line', { hasText: '"--patience"' }).click()
    await page.keyboard.press('End')
    await caption(page, 'Now change the program: lower the early-stopping patience from 5 to 1.', 1800)
    await page.keyboard.press('Backspace')
    await page.keyboard.press('Backspace')
    await page.keyboard.type('1)', { delay: 250 })
    await page.waitForTimeout(700)
    await page.keyboard.press('ControlOrMeta+s')
    await run.getByRole('button', { name: 'Run again' }).click()
    await run.getByRole('button', { name: 'See what changed' }).click()
    await expect(page.locator('.run-compare')).toContainText('main.py')
    await caption(page, 'Run again to see the effect of the edit: training now stops after 24 epochs instead of 28.', 5200)
  } finally {
    await page.close()
    await page.video()?.saveAs(OUTPUT)
    await workspace.close()
  }
})
