import { useState } from 'react'
import type { FormEvent } from 'react'
import { ArrowRight, Check, ClipboardList, Copy, ExternalLink } from 'lucide-react'
import Markdown from 'react-markdown'
import { api } from './api'
import { Modal } from './Modal'
import type { Trial, WorkspaceInfo } from './types'
import './study.css'

function useAdvance(phase: Trial['phase']) {
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  async function advance(data = {}) {
    if (pending) return
    setPending(true)
    try {
      await api('trial', { phase, ...data })
      window.location.reload()
    } catch (e) {
      setError(e instanceof Error ? e.message : '저장하지 못했어요. 다시 시도해 주세요.')
      setPending(false)
    }
  }
  return { pending, error, advance }
}

function Scale({ trial, name, index }: { trial: Trial; name: 'understanding' | 'tracing' | 'interface'; index: number }) {
  const q = trial.questions
  return <fieldset className="trial-question">
    <legend><b>{index}.</b> {q[name]}</legend>
    <div className="trial-ratings">
      {q.ratings.map((label, i) => <label key={i}>
        <input required type="radio" name={name} value={i + 1} />
        <span><b>{i + 1}</b>{label}</span>
      </label>)}
    </div>
    {name === 'tracing' && <label className="trial-check"><input type="radio" name={name} value="NA" />{q.notTried}</label>}
  </fieldset>
}

export function Survey({ trial }: { trial: Trial }) {
  const { questions: q, phase, code, task, link } = trial
  const before = phase === 'before'
  const { pending, error, advance } = useAdvance(phase)
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (link) { void advance({ submitted: true }); return }
    const answers: Record<string, string | number> = {}
    new FormData(e.currentTarget).forEach((v, key) => {
      answers[key] = key === 'obstacle' || v === 'NA' ? String(v).trim() : Number(v)
    })
    void advance({ answers })
  }
  return <main className="survey-page">
    <article>
      <header><b>{code}</b><span>{task === 'A' ? '센서 데이터 분류' : '손글씨 숫자 분류'}</span></header>
      {phase === 'done' ? <>
        <h1>과제 {task}의 응답을 마쳤습니다.</h1>
        <p>{task === 'A' ? '진행자에게 완료를 알리고 다음 과제 안내를 기다려 주세요.' : '두 과제에 참여해 주셔서 감사합니다. 진행자에게 완료를 알려 주세요.'}</p>
      </> : <>
        <h1>{before ? '사용 전 이해도' : '사용 후 경험'}</h1>
        {before ? <p>{task === 'A' ? '학습 정확도가 검증 정확도보다 10%p 이상 높으면 경고하는 기능을 추가합니다.' :
          '검증 정확도가 처음으로 95% 이상이 되면 학습을 멈추는 기능을 추가합니다.'} 코드를 열기 전, 지금 설명할 수 있는 정도에 답해 주세요.</p>
          : <p>방금 마친 과제에서 제공된 화면을 기준으로 답해 주세요. 기능을 완성하지 못했어도 괜찮습니다.</p>}
        <form onSubmit={submit}>
          {link ? <div className="trial-external">
            <a className="button primary" href={link} target="_blank" rel="noreferrer">Google 설문 열기 <ExternalLink size={16} /></a>
            <p>새 탭에서 과제 코드 <strong>{code}</strong>와 응답 시점 <strong>{before ? '사용 전' : '사용 후'}</strong>을 확인하고 제출한 뒤 돌아오세요.</p>
            <label className="trial-check"><input type="checkbox" required />Google 설문을 제출했습니다.</label>
          </div> : <>
            {!before && <>
              <Scale trial={trial} name="tracing" index={2} />
              <Scale trial={trial} name="interface" index={3} />
              <label className="trial-question"><strong>4. {q.obstacle}</strong>
                <small>{q.hint}</small><textarea name="obstacle" rows={4} maxLength={2000} required />
              </label>
            </>}
            <Scale trial={trial} name="understanding" index={before ? 1 : 5} />
          </>}
          {error && <p role="alert">{error}</p>}
          <footer>
            <span>{link ? '설문 응답은 Google Forms에 저장됩니다.' : '응답은 이 기기에 과제 코드와 함께 저장됩니다.'}
              {before && ' 과제 진행 중 화면 조작 기록이 저장되며, 언제든 참여를 중단할 수 있습니다.'}</span>
            <button className="button primary" disabled={pending}>{link ? '제출 확인' : before ? '과제 시작' : '응답 제출'} <ArrowRight size={16} /></button>
          </footer>
        </form>
      </>}
    </article>
  </main>
}

export function StudyBar({ info, trial, busy, dirty }: { info: WorkspaceInfo; trial: Trial; busy: boolean; dirty: boolean }) {
  const [dialog, setDialog] = useState<'task' | 'finish' | null>('task')
  const [copied, setCopied] = useState(false)
  const { pending, error, advance } = useAdvance('task')
  const close = () => { if (!pending) setDialog(null) }
  const copy = async () => {
    try { await navigator.clipboard.writeText(trial.folder!); setCopied(true) }
    catch { setCopied(false) }
  }
  return <>
    <strong className="trial-code">{trial.code}</strong>
    <span className="trial-name">{info.name}</span>
    <button className="button subtle" onClick={() => setDialog('task')}><ClipboardList size={14} />과제 보기</button>
    <button className="button primary" disabled={busy} onClick={() => setDialog('finish')}>과제 마치기</button>
    {dialog === 'task' && <Modal title={trial.code + ' · 과제 안내'} className="example-dialog" onClose={close}>
      <div className="task-notes">
        <div className="trial-path">
          <strong>작업 폴더</strong>
          <button className="text-button" onClick={copy}>{copied ? <Check size={14} /> : <Copy size={14} />}{copied ? '복사됨' : '경로 복사'}</button>
          <code>{trial.folder}</code>
        </div>
        <p>{trial.condition === 'baseline' ? '코드 지도에서 구조를 살펴보고 위 폴더를 원하는 편집기에서 열어 구현하세요.' :
          '화면의 편집기나 원하는 편집기에서 구현하세요. Replay → 학습 → Run and record로 실행하고, 수정 후에는 Run again을 누르세요.'}</p>
        {trial.condition === 'ours' && <p>{info.mode === 'demo' ? '채팅은 로컬 예제 응답만 제공합니다.' :
          '채팅을 전송하면 질문, 첨부한 코드와 실행 정보, 최근 대화가 OpenAI로 전송됩니다.'}</p>}
        <Markdown>{info.task}</Markdown>
        <p>학습이 시작되는 곳을 찾고 학습과 검증을 어떻게 구분하는지 살펴보세요. 가능하면 <code>run_epoch</code>가 실행 중에 받은 값과 반환한 값도 확인해 보세요.</p>
      </div>
      <div className="modal-actions"><button className="button primary" onClick={close}>확인</button></div>
    </Modal>}
    {dialog === 'finish' && <Modal title="과제를 마칠까요?" onClose={close}>
      <div className="task-notes">{dirty ? '화면에 저장하지 않은 수정 사항이 있습니다. 먼저 저장하거나 닫아 주세요.' :
        '사용 후 설문으로 넘어가면 이 화면에서 과제 작업을 계속할 수 없습니다. 편집기에서 변경한 내용을 저장했는지 확인하세요.'}
        {error && <p role="alert">{error}</p>}
      </div>
      <div className="modal-actions">
        <button className="button subtle" onClick={close}>돌아가기</button>
        <button className="button primary" disabled={dirty || busy || pending} onClick={() => void advance()}>사용 후 설문으로</button>
      </div>
    </Modal>}
  </>
}
