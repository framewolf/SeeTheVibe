import { ArrowRight, FileCode2, Network, Paperclip } from 'lucide-react'
import { Modal } from './ChatPanel'

const STORAGE_KEYS = {
  guide: 'threadline.quick-start.v1',
  shortcut: 'threadline.annotation-shortcut.v1',
}
type OnboardingItem = keyof typeof STORAGE_KEYS

export function hasSeenOnboarding(item: OnboardingItem) {
  try { return window.localStorage.getItem(STORAGE_KEYS[item]) === 'seen' }
  catch { return false }
}

export function rememberOnboarding(item: OnboardingItem) {
  try { window.localStorage.setItem(STORAGE_KEYS[item], 'seen') }
  catch { /* The current session still remembers the dismissal. */ }
}

export function QuickStart({ onClose, onExplore }: { onClose: () => void; onExplore: () => void }) {
  return <Modal title="Get started with SeeTheVibe" className="quick-start" onClose={onClose}>
    <ol className="quick-start-steps">
      <li><span className="quick-start-icon"><Network size={19} aria-hidden="true" /></span><div>
        <h3>Explore the architecture</h3>
        <p>Select a component to see its files and how they connect.</p>
      </div></li>
      <li><span className="quick-start-icon"><FileCode2 size={19} aria-hidden="true" /></span><div>
        <h3>Open the source</h3>
        <p>Select a file or symbol to open it in the editor.</p>
      </div></li>
      <li><span className="quick-start-icon"><Paperclip size={19} aria-hidden="true" /></span><div>
        <h3>Ask with diagram context</h3>
        <p><span className="shortcut-keyboard"><kbd>Shift</kbd> + click a node or edge to attach it to chat. </span>
          <span className="shortcut-touch">Select a node or edge and tap <strong>Attach to chat</strong>. </span>
          Select its attachment chip to add a note.</p>
      </div></li>
    </ol>
    <div className="modal-actions quick-start-actions">
      <button className="button primary" onClick={onExplore} data-dialog-focus>Explore the map <ArrowRight size={15} aria-hidden="true" /></button>
    </div>
  </Modal>
}
