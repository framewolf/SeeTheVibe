import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import { ArrowRight, BookOpen, Clock3, FileCode2, FolderGit2, LockKeyhole } from 'lucide-react'
import Markdown from 'react-markdown'
import type { Trial } from './types'
import { useAdvance } from './useAdvance'
import './reader.css'

const SourceExcerpt = lazy(() => import('./SourcePanel').then(module => ({ default: module.SourceExcerpt })))
type Reading = NonNullable<Trial['reading']>

function ReadingClock({ remainingMs }: Pick<Reading, 'remainingMs'>) {
  const [deadline] = useState(() => Date.now() + remainingMs)
  const [seconds, setSeconds] = useState(Math.ceil(remainingMs / 1000))
  useEffect(() => {
    const tick = () => {
      const remaining = Math.max(0, Math.ceil((deadline - Date.now()) / 1000))
      setSeconds(remaining)
      if (remaining === 0) window.location.reload()
    }
    const interval = window.setInterval(tick, 200)
    document.addEventListener('visibilitychange', tick)
    window.addEventListener('pageshow', tick)
    return () => {
      window.clearInterval(interval)
      document.removeEventListener('visibilitychange', tick)
      window.removeEventListener('pageshow', tick)
    }
  }, [deadline])
  return <span className={`trial-clock${seconds <= 10 ? ' ending' : ''}`} role="timer" aria-label="남은 탐색 시간">
    <Clock3 size={17} aria-hidden />{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}
  </span>
}

export function ReadingControls({ remainingMs, canFinish }: { remainingMs: number; canFinish?: boolean }) {
  const { pending, error, advance } = useAdvance('explore')
  return <div className="reading-actions">
    <ReadingClock remainingMs={remainingMs} />
    {canFinish && <button className="button primary" disabled={pending} onClick={() => void advance()}>
      {pending ? '이동 중…' : '사전 설문으로'} <ArrowRight size={16} aria-hidden />
    </button>}
    {error && <span role="alert">{error}</span>}
  </div>
}

export function readingHint(canFinish?: boolean) {
  return canFinish
    ? '준비되면 ‘사전 설문으로’를 누르세요. 시간이 끝나면 자동으로 이동합니다.'
    : '시간이 끝나면 사전 설문이 열립니다.'
}

/** Plain file reader for Baseline and the original timed study. */
export function StudyReader({ trial, name, reading }: { trial: Trial; name: string; reading: Reading }) {
  const [active, setActive] = useState('README.md')
  const docs = useMemo(() => Object.entries(reading.files).map(([path, text]) => ({
    path, text, start: 1, end: text.split('\n').length, name: path, stale: false, truncated: false,
  })), [reading])
  return <main className="study-reader">
    <header>
      <div><span className="trial-code">{trial.code}</span><FolderGit2 size={17} aria-hidden /><strong>comibear/{name}</strong></div>
      <ReadingControls remainingMs={reading.remainingMs} canFinish={trial.canFinishExploration} />
    </header>
    <div className="reading-guide">
      <h1>코드 자유 탐색</h1>
      <span>파일을 눌러 데이터가 모델에 전달되는 과정을 살펴보세요. 모두 읽을 필요는 없어요. {readingHint(trial.canFinishExploration)}</span>
    </div>
    <div className="reading-workspace">
      <nav aria-label="프로젝트 파일">
        <h2>프로젝트 파일</h2>
        {docs.map(({ path }) => <button key={path} aria-pressed={active === path} onClick={() => setActive(path)}>
          {path === 'README.md' ? <BookOpen size={16} /> : <FileCode2 size={16} />}{path}
        </button>)}
      </nav>
      <section aria-label="파일 내용">
        <div className="reading-bar">
          <strong>{active}</strong>
          <select aria-label="파일 선택" value={active} onChange={e => setActive(e.target.value)}>
            {docs.map(({ path }) => <option key={path}>{path}</option>)}
          </select>
          <span><LockKeyhole size={14} />읽기 전용</span>
        </div>
        {docs.map(doc => <div className="reading-file" key={doc.path} hidden={active !== doc.path}>
          {doc.path === 'README.md'
            ? <article className="markdown"><Markdown>{doc.text}</Markdown></article>
            : <Suspense fallback={<pre>{doc.text}</pre>}><SourceExcerpt excerpt={doc} /></Suspense>}
        </div>)}
      </section>
    </div>
  </main>
}
