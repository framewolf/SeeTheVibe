import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import { BookOpen, Clock3, FileCode2, FolderGit2, LockKeyhole } from 'lucide-react'
import Markdown from 'react-markdown'
import type { Trial } from './types'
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

/** Both groups see the same saved sources here, without workspace editing or execution. */
export function StudyReader({ code, name, reading }: { code: string; name: string; reading: Reading }) {
  const [active, setActive] = useState('README.md')
  const docs = useMemo(() => Object.entries(reading.files).map(([path, text]) => ({
    path, text, start: 1, end: text.split('\n').length, name: path, stale: false, truncated: false,
  })), [reading])
  return <main className="study-reader">
    <header>
      <div><span className="trial-code">{code}</span><FolderGit2 size={17} aria-hidden /><strong>comibear/{name}</strong></div>
      <ReadingClock remainingMs={reading.remainingMs} />
    </header>
    <div className="reading-guide">
      <h1>코드 자유 탐색</h1>
      <span>파일을 골라 데이터가 모델에 전달되는 과정을 살펴보세요. 시간이 끝나면 사전 설문으로 이동합니다.</span>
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
