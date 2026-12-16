import { useState } from 'react'
import { api } from './api'
import type { Trial } from './types'

export function useAdvance(phase: Trial['phase']) {
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  async function advance(data = {}) {
    if (pending) return
    setError('')
    setPending(true)
    try {
      await api('trial', { phase, ...data })
      window.scrollTo(0, 0)
      window.location.reload()
    } catch (e) {
      setError(e instanceof TypeError
        ? '연결이 끊겼습니다. 이 화면을 그대로 두고 연구 서버가 연결되면 다시 눌러 주세요.'
        : e instanceof Error ? e.message : '저장하지 못했어요. 다시 시도해 주세요.')
      setPending(false)
    }
  }
  return { pending, error, advance }
}
