import { useEffect, useRef } from 'react'
import gsap from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import MacDesktop from './MacDesktop'
import macbook from '../assets/macbook-studio.jpg'
import '../mac-desktop.css'

/**
 * The footer's MacBook. The photo is a real-machine studio shot, framed to a
 * tight 16:9 crop of the 1408×768 source (x 136–1272, y 62–700) so the ENTIRE
 * laptop — lid to base — fills the footer screen, big and sharp. The screen
 * box is measured off that photo (x 399–1009, y 105.5–510), so the live
 * desktop sits exactly inside the bezel with no gap at any size.
 */
export default function MacLaptop() {
  const stageRef = useRef<HTMLDivElement>(null)
  const frameRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    if (window.innerWidth <= 960) return
    const stage = stageRef.current
    const frame = frameRef.current
    if (!stage || !frame) return

    gsap.registerPlugin(ScrollTrigger)
    const ctx = gsap.context(() => {
      gsap.fromTo(
        frame,
        { scale: 1, transformOrigin: '50% 39%' },
        {
          scale: 1.88,
          ease: 'none',
          scrollTrigger: {
            trigger: stage,
            start: 'top 20%',
            end: '+=100%',
            scrub: true,
            pin: true,
          },
        },
      )
    }, stage)
    return () => ctx.revert()
  }, [])

  return (
    <div className="lap-stage" ref={stageRef}>
      <div className="lap-glow" aria-hidden="true" />
      <div className="lap-frame" ref={frameRef}>
        <img className="lap-photo" src={macbook} alt="" aria-hidden="true" decoding="async" />
        <div className="lap-floor" aria-hidden="true" />
        <div
          className="lap-screen"
          role="group"
          aria-label="Sambit’s MacBook Pro — an interactive desktop where every app is a way to reach him"
        >
          <MacDesktop />
        </div>
        <div className="lap-glare" aria-hidden="true" />
        <div className="lap-base" aria-hidden="true" />
      </div>
    </div>
  )
}
