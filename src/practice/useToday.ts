import { useEffect, useState } from 'react'
import { type Day, toDay } from './schedule'

/** 今天的日期。網頁開著過了半夜，或隔天再切回來，都會更新。 */
export function useToday(): Day {
  const [today, setToday] = useState(() => toDay(new Date()))
  useEffect(() => {
    const check = () => setToday(toDay(new Date()))
    const timer = setInterval(check, 60_000)
    document.addEventListener('visibilitychange', check)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', check)
    }
  }, [])
  return today
}
