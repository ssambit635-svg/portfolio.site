import { useEffect, useState } from 'react'

function getIstTime(): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date())
}

export function HeroClock() {
  const [time, setTime] = useState(getIstTime)

  useEffect(() => {
    const id = window.setInterval(() => {
      setTime(getIstTime())
    }, 1000)
    return () => window.clearInterval(id)
  }, [])

  return (
    <div className="hero-clock" aria-label={`Current IST time ${time}`}>
      <span>{time}</span>
    </div>
  )
}
