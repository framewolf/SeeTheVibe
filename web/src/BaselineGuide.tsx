import { useEffect, useState } from 'react'
import { ArrowRight, Bot, Check, ClipboardList, Copy, FolderOpen, Map, Terminal } from 'lucide-react'
import { Modal } from './Modal'
import { TaskTimer } from './StudyPanel'
import type { ReviewBrief, Trial } from './types'
import './baseline.css'

type GuideProps = { trial: Trial; brief: ReviewBrief }

function CopyAction({ command, value }: { command?: boolean; value: string }) {
  const [status, setStatus] = useState<'idle' | 'copied' | 'manual'>('idle')
  const label = command ? '실행 명령' : '경로'
  useEffect(() => {
    if (status !== 'copied') return
    const id = window.setTimeout(() => setStatus('idle'), 2500)
    return () => window.clearTimeout(id)
  }, [status])
  async function copy() {
    try { await navigator.clipboard.writeText(value); setStatus('copied') }
    catch { setStatus('manual') }
  }
  return <div className="baseline-copy">
    <button className="button" onClick={copy} title={value}>
      {status === 'copied' ? <Check size={14} /> : <Copy size={14} />}
      <span aria-live="polite">{label} {status === 'copied' ? '복사됨' : '복사'}</span>
    </button>
    {status === 'manual' && <div role="status">아래 내용을 직접 복사하세요.<code>{value}</code></div>}
  </div>
}

function Steps({ trial, brief, onFiles }: GuideProps & { onFiles?: () => void }) {
  const compact = Boolean(onFiles)
  return <ol className="baseline-steps">
    <li>
      <strong>웹에서 관련 파일 찾기</strong>
      <p>{compact ? '파일을 누르면 지도 아래에 역할이 표시돼요.' : <>아래 <b>코드 지도 열기 → Files</b>에서 파일과 연결선을 눌러 보세요. 이 탭은 열어 두세요.</>}</p>
      {onFiles && <button className="button" onClick={onFiles}><Map size={14} />파일 지도 보기</button>}
    </li>
    <li>
      <strong>VS Code에서 폴더 열기</strong>
      <p><b>파일 → 폴더 열기</b>에 복사한 경로를 붙여 넣으세요. {compact ? '지도에서 찾은 파일을 여세요.' : 'SSH라면 같은 서버에 연결된 창을 사용하세요.'}</p>
      {trial.folder && <CopyAction value={trial.folder} />}
    </li>
    <li>
      <strong>{compact ? '터미널에서 학습 실행' : 'VS Code 터미널에서 학습 실행'}</strong>
      {trial.trainCommand ? <>
        <p><b>터미널 → 새 터미널</b>에 실행 명령만 붙여 넣고 <kbd>Enter</kbd>를 누르세요.{!compact && ' 폴더 이동과 가상환경 선택이 포함돼요.'}</p>
        <CopyAction command value={trial.trainCommand} />
      </> : <p>작업 폴더에서 <b>터미널 → 새 터미널</b>을 열고 <code>python train.py</code>를 실행하세요.</p>}
    </li>
    <li>
      <strong>모델 입력 확인 → 수정 → 저장 → 재실행</strong>
      <p>{brief.task === 'A'
        ? <>첫 줄의 <code>val</code>은 준비한 건수예요. 출력문이나 디버거로 모델이 실제 받은 검증 건수를 확인하세요.</>
        : '출력문이나 디버거로 검증 이미지의 픽셀 범위를 데이터 분할 직후와 모델에 넣을 때 비교하세요.'}</p>
      <p>{compact ? '수정 후 같은 명령으로 결과를 비교하세요.' : '입력 처리 코드를 고쳐 저장하고 같은 명령으로 전후를 비교하세요. 데이터 분할과 배치 크기는 유지하세요.'}</p>
    </li>
    <li>
      <strong>브라우저로 돌아와 설문 제출</strong>
      <p>완료하거나 시간이 끝나면 오른쪽 위 <b>과제 마치기 → 사용 후 설문으로</b>를 누르세요.{!compact && ' 미완성이어도 괜찮아요.'}</p>
    </li>
  </ol>
}

function Resources({ trial, brief }: GuideProps) {
  return <div className="baseline-resources">
    <details><summary>막혔을 때 볼 힌트</summary><p>{brief.hint}</p></details>
    <details><summary>경로와 명령 직접 보기</summary>
      <p><FolderOpen size={14} />VS Code의 폴더 열기</p><code>{trial.folder}</code>
      <p><Terminal size={14} />터미널 실행 명령</p><code>{trial.trainCommand ?? 'python train.py'}</code>
    </details>
  </div>
}

export function BaselineBrief({ trial, brief, name, onClose }: GuideProps & { name: string; onClose: () => void }) {
  return <Modal title="과제 안내 · 코드 지도와 VS Code" className="baseline-dialog" onClose={onClose}>
    <div className="baseline-body">
      <div className="baseline-meta">
        <strong>{trial.code} · {name}</strong>
        {trial.started && <TaskTimer started={trial.started} duration={trial.taskSeconds} />}
      </div>
      <h2>{brief.task === 'A' ? '검증 데이터 80건이 모두 모델에 전달되도록 고치세요.' : '학습과 검증 이미지의 픽셀을 0~1로 한 번만 변환하도록 고치세요.'}</h2>
      <p className="baseline-lead">웹에서는 코드 구조를 살펴보세요. <b>VS Code에서 학습을 실행</b>하고 Agent의 설명과 다른 동작을 찾아 고치세요.</p>
      <div className="review-memo"><strong><Bot size={17} />Agent 작업 메모 <small>실험용 시나리오</small></strong><p>{brief.memo}</p></div>
      <Steps trial={trial} brief={brief} />
      <Resources trial={trial} brief={brief} />
    </div>
    <div className="modal-actions">
      <span>지도를 열어도 진행 순서와 복사 버튼을 다시 볼 수 있어요.</span>
      <button className="button primary" onClick={onClose}>코드 지도 열기 <ArrowRight size={15} /></button>
    </div>
  </Modal>
}

export function BaselineGuide({ trial, brief, onFiles }: GuideProps & { onFiles: () => void }) {
  return <aside className="panel baseline-guide" aria-label="VS Code 과제 진행 순서">
    <div className="panel-heading"><ClipboardList size={17} /><strong>VS Code 과제 진행 순서</strong></div>
    <div className="baseline-body">
      <div className="trial-goal"><strong>완료 기준</strong>{brief.goal}</div>
      <Steps trial={trial} brief={brief} onFiles={onFiles} />
      <Resources trial={trial} brief={brief} />
    </div>
  </aside>
}
