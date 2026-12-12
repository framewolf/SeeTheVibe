import { spawn } from 'node:child_process'
import { cp, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { once } from 'node:events'

export const project = resolve(dirname(fileURLToPath(import.meta.url)), '../..')

export async function exampleWorkspace(example: string, command: string, options: string[] = []) {
  // The copy keeps the example's folder name because the header shows it.
  const parent = await mkdtemp(join(tmpdir(), 'seethevibe-run-'))
  const path = join(parent, example)
  let child: ReturnType<typeof spawn> | undefined
  try {
    await cp(join(project, 'examples', example), path, { recursive: true, filter: source => !['.seethevibe', '__pycache__'].includes(basename(source)) })
    child = spawn('python3', ['-u', join(project, 'server.py'), '--port', '0', '--demo', '--workspace', path, '--run', command, ...options], { stdio: ['ignore', 'pipe', 'pipe'] })
    const server = child
    const [line] = await Promise.race([
      once(server.stdout!, 'data').then(([bytes]) => [String(bytes)]),
      once(server, 'exit').then(() => { throw new Error('SeeTheVibe exited before opening a port') }),
    ])
    const url = line.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0]
    if (!url) throw new Error(`Could not read SeeTheVibe URL from ${line}`)
    return { url, path, close: async () => { server.kill(); await once(server, 'exit'); await rm(parent, { recursive: true, force: true }) } }
  } catch (error) {
    child?.kill()
    await rm(parent, { recursive: true, force: true })
    throw error
  }
}
