import { useState } from 'react'
import { FileCode2, Maximize2 } from 'lucide-react'
import { Modal } from './Modal'
import type { Graph, Reference, Trial } from './types'
import './codeboarding/panel.css'

// Frozen CodeBoarding Markdown diagrams for the two controlled, post-edit examples.
const diagrams = {
  A: new URL('./codeboarding/A.svg', import.meta.url).href,
  B: new URL('./codeboarding/B.svg', import.meta.url).href,
}

export function CodeBoardingPanel({ task, graph, error, onOpen }: {
  task: Trial['task']; graph: Graph | null; error: string; onOpen: (ref: Reference) => void
}) {
  const [enlarged, setEnlarged] = useState(false)
  const diagram = <img src={diagrams[task]} alt="학습과 평가에서 설정, 데이터, 분류기, 학습과 검증 컴포넌트를 호출하는 구조" />
  return <section id="workspace-map" className="panel map-panel cb-document" aria-label="CodeBoarding 구조 문서">
    <div className="cb-content">
      <section className="cb-overview">
        <div className="cb-title">
          <h2>컴포넌트 구조도</h2>
          <button className="button" onClick={() => setEnlarged(true)}><Maximize2 size={14} />크게 보기</button>
        </div>
        {diagram}
        <p>화살표는 호출 방향을 나타냅니다. 선 위에는 호출하는 함수나 클래스 이름이 표시됩니다.</p>
      </section>
      <section className="cb-components" aria-label="컴포넌트 목록">
        <h2>컴포넌트 목록</h2>
        {error ? <p role="alert">{error}</p> : !graph ? <p role="status">목록을 불러오는 중…</p> :
          graph.nodes.map(component => {
            const path = component.refs[0]?.path
            return <article key={component.id}>
              <div className="cb-title">
                <h3>{component.title}</h3>
                {path && <button className="button" onClick={() => onOpen({ path, start: 0, end: 0, name: path })}>
                  <FileCode2 size={14} aria-hidden />{path}
                </button>}
              </div>
              <p>{component.detail}</p>
              {component.refs.length > 0 && <details>
                <summary>관련 클래스와 함수</summary>
                {component.refs.map(ref => <button className="text-button" key={ref.name} onClick={() => onOpen(ref)}>
                  {ref.name} · {ref.start}–{ref.end}행
                </button>)}
              </details>}
            </article>
          })}
      </section>
    </div>
    {enlarged && <Modal className="cb-large" title="컴포넌트 구조도" onClose={() => setEnlarged(false)}>
      <div>{diagram}</div>
      <div className="modal-actions"><button className="button primary" onClick={() => setEnlarged(false)}>문서로 돌아가기</button></div>
    </Modal>}
  </section>
}
