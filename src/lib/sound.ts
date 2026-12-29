import { useSyncExternalStore } from 'react'

export type Sound = 'pick' | 'move' | 'capture' | 'check' | 'correct' | 'wrong'

const KEY = 'chess-trainer:sound'

/** 從棋譜看這步該發什麼聲音。將軍比吃子優先。 */
export function moveSound(san: string): Sound {
  if (/[+#]/.test(san)) return 'check'
  return san.includes('x') ? 'capture' : 'move'
}

let on = read()
const listeners = new Set<() => void>()

function read(): boolean {
  try {
    return localStorage.getItem(KEY) !== 'off'
  } catch {
    return true
  }
}

export function setSound(value: boolean): void {
  on = value
  try {
    localStorage.setItem(KEY, value ? 'on' : 'off')
  } catch {
    // 記不住就只在這次有效
  }
  listeners.forEach((listener) => listener())
}

export const useSoundOn = (): boolean =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => on,
  )

let audio: AudioContext | null = null
let noise: AudioBuffer | null = null

/** 發一個聲音，delay 是幾秒後。瀏覽器不給播就安靜，不影響下棋。 */
export function play(sound: Sound, delay = 0): void {
  if (!on || typeof AudioContext === 'undefined') return
  try {
    // 要等使用者點過畫面才能建立，所以第一次用到才開
    audio ??= new AudioContext()
    if (audio.state !== 'running') void audio.resume().catch(() => {})
    const at = audio.currentTime + delay + 0.01
    if (sound === 'pick') knock(audio, at, 1300, 0.2)
    if (sound === 'move') knock(audio, at, 900, 0.5)
    if (sound === 'capture') {
      knock(audio, at, 1500, 0.6)
      knock(audio, at + 0.06, 750, 0.6)
    }
    if (sound === 'check') {
      knock(audio, at, 900, 0.5)
      tone(audio, at + 0.05, 880, 0.25)
    }
    if (sound === 'correct') {
      tone(audio, at, 587, 0.16)
      tone(audio, at + 0.12, 880, 0.3)
    }
    if (sound === 'wrong') {
      tone(audio, at, 262, 0.18)
      tone(audio, at + 0.14, 196, 0.32)
    }
  } catch (error) {
    console.warn('播不出聲音', error)
  }
}

export const playMove = (san: string) => play(moveSound(san))

/** 木頭碰一下：很短的雜音加一點低音。 */
function knock(audio: AudioContext, at: number, pitch: number, volume: number): void {
  if (!noise) {
    noise = audio.createBuffer(1, Math.round(audio.sampleRate * 0.08), audio.sampleRate)
    const data = noise.getChannelData(0)
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
  }
  const source = audio.createBufferSource()
  source.buffer = noise
  const filter = audio.createBiquadFilter()
  filter.type = 'bandpass'
  filter.frequency.value = pitch
  source.connect(filter).connect(fade(audio, at, volume, 0.07))
  source.start(at)
  tone(audio, at, 170, 0.09, volume * 0.6)
}

function tone(audio: AudioContext, at: number, pitch: number, seconds: number, volume = 0.15): void {
  const source = audio.createOscillator()
  source.frequency.value = pitch
  source.connect(fade(audio, at, volume, seconds))
  source.start(at)
  source.stop(at + seconds)
}

/** 音量從 volume 很快降到聽不見，頭尾才不會有爆音。 */
function fade(audio: AudioContext, at: number, volume: number, seconds: number): GainNode {
  const gain = audio.createGain()
  gain.gain.setValueAtTime(0.0001, at)
  gain.gain.exponentialRampToValueAtTime(volume, at + 0.004)
  gain.gain.exponentialRampToValueAtTime(0.0001, at + seconds)
  gain.connect(audio.destination)
  return gain
}
