import { createContext, useContext, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Bell, BellOff, Clock3 } from 'lucide-react'
import type { Trial } from './types'

type Clock = { seconds: number; sound: boolean; toggle: () => void; unavailable: boolean }
const ReviewTime = createContext<Clock | null>(null)
const format = (seconds: number) => Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0')

// Schedule both cues on the audio clock so they don't depend on UI updates.
function chime(audio: AudioContext, after: number, frequency: number) {
  const at = audio.currentTime + after
  const tone = audio.createOscillator()
  const volume = audio.createGain()
  tone.frequency.value = frequency
  volume.gain.setValueAtTime(0, at)
  volume.gain.linearRampToValueAtTime(0.12, at + 0.025)
  volume.gain.exponentialRampToValueAtTime(0.001, at + 0.55)
  tone.connect(volume).connect(audio.destination)
  tone.start(at)
  tone.stop(at + 0.6)
}

export function TimedReview({ trial, children, ended }: { trial: Trial; children: ReactNode; ended: ReactNode }) {
  const [end] = useState(() => trial.taskRemainingMs != null
    ? Date.now() + trial.taskRemainingMs
    : Date.parse(trial.started!) + (trial.taskSeconds ?? 210) * 1000)
  const remaining = () => Math.max(0, Math.ceil((end - Date.now()) / 1000))
  const [seconds, setSeconds] = useState(remaining)
  const audio = useRef<AudioContext | null>(null)
  const [sound, setSound] = useState(false)
  const [unavailable, setUnavailable] = useState(false)

  const toggle = async () => {
    if (audio.current) {
      void audio.current.close()
      audio.current = null
      setSound(false)
      return
    }
    try {
      const ctx = new AudioContext()
      audio.current = ctx
      await ctx.resume()
      if (audio.current !== ctx) return
      const left = (end - Date.now()) / 1000
      if (left > 30) chime(ctx, left - 30, 660)
      if (left > 0) chime(ctx, left, 880)
      setSound(true)
    } catch {
      void audio.current?.close()
      audio.current = null
      setUnavailable(true)
    }
  }

  useEffect(() => {
    const tick = () => {
      const left = remaining()
      setSeconds(left)
      if (left === 0) window.clearInterval(timer)
    }
    const timer = window.setInterval(tick, 250)
    document.addEventListener('visibilitychange', tick)
    window.addEventListener('pageshow', tick)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', tick)
      window.removeEventListener('pageshow', tick)
      void audio.current?.close()
    }
  }, [end])
  useEffect(() => {
    document.title = (seconds ? format(seconds) + ' 남음' : '검토 시간 종료 · 설문으로') + ' | ' + trial.code
  }, [seconds, trial.code])

  // Replace the entire workspace, including any open report or running replay.
  // A separate click advances the trial. No survey response is submitted here.
  if (!seconds) return ended
  return <ReviewTime.Provider value={{ seconds, sound, toggle, unavailable }}>{children}</ReviewTime.Provider>
}

export function ReviewClock() {
  const { seconds, sound, toggle, unavailable } = useContext(ReviewTime)!
  return <div className="review-clock">
    {unavailable ? <small role="status">알림음 사용 불가</small> :
      <button type="button" className="button sound-toggle" aria-pressed={sound} onClick={toggle}
        aria-label="검토 알림음" title="30초 남았을 때와 종료 시 짧은 소리로 알려요">
        {sound ? <Bell size={14} /> : <BellOff size={14} />}<span>알림음 {sound ? '켬' : '끔'}</span>
      </button>}
    <span className={seconds <= 30 ? 'trial-clock ending' : 'trial-clock'}>
      <Clock3 size={15} aria-hidden />
      <span role="timer" aria-label="남은 검토 시간">{format(seconds)}</span>
    </span>
    {seconds <= 30 && <strong role="status">곧 종료</strong>}
  </div>
}
