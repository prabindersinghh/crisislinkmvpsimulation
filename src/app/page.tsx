'use client'

import { useState, useEffect, useRef, useCallback } from 'react'
import { motion, AnimatePresence } from 'framer-motion'

// ─── Types ────────────────────────────────────────────────────────────────────

type SimStage =
  | 'idle'
  | 'calling'
  | 'transcribing'
  | 'classifying'
  | 'triage'
  | 'dispatched'
  | 'guidance'

// ─── Constants ────────────────────────────────────────────────────────────────

const HINDI_WORDS = ['मेरे', 'पिताजी', 'को', 'दिल', 'का', 'दौरा', 'पड़ा', 'है,', 'जल्दी', 'आइये!']

const CPR_STEPS = [
  { hindi: 'घबराओ मत, मैं आपके साथ हूँ', english: "Don't panic, I am with you" },
  { hindi: 'उन्हें सीधा लेटाओ किसी सख्त जगह पर', english: 'Lay them flat on a hard surface' },
  { hindi: 'अपने दोनों हाथ उनके सीने के बीच रखो', english: 'Place both hands on center of chest' },
  { hindi: 'ज़्यादा ज़्यादा दबाओ — 30 बार', english: 'Push hard and fast — 30 times' },
  { hindi: 'मदद आ रही है — AMB-007 ETA 4.2 मिनट', english: 'Help is coming — ETA 4.2 min' },
]

const TIMELINE_NODES = [
  { label: 'CALL RECEIVED', time: '0s' },
  { label: 'WHISPER STT', time: '1.2s' },
  { label: 'GEMINI TRIAGE', time: '1.8s' },
  { label: 'DISPATCH CONFIRMED', time: '2.1s' },
  { label: 'CPR GUIDANCE ACTIVE', time: '2.4s' },
]

const TRIAGE_FIELDS = [
  { label: 'EMERGENCY TYPE', value: 'MEDICAL — CARDIAC', badge: 'red' },
  { label: 'SEVERITY', value: 'P1 — CRITICAL', badge: 'red' },
  { label: 'CALLER STATE', value: 'HIGH PANIC / BYSTANDER', badge: 'amber' },
  { label: 'LANGUAGE', value: 'Hindi (hi-IN) 97.3%', badge: 'blue' },
  { label: 'NEAREST UNIT', value: 'AMB-007 (ALS) ETA 4.2 MIN', badge: 'green' },
  { label: 'CPR GUIDANCE', value: 'ACTIVE — Neural2 TTS', badge: 'green' },
  { label: 'CONFIDENCE', value: '98.4%', badge: 'green' },
]

const PIPELINE_TASKS = [
  { label: 'Call A: Emergency Classification', duration: 1.2, width: 88 },
  { label: 'Call B: Caller State Intelligence', duration: 0.9, width: 66 },
  { label: 'Call C: Guidance Protocol', duration: 1.1, width: 77 },
]

// ─── Helpers ──────────────────────────────────────────────────────────────────

function BadgePill({ type, children }: { type: string; children: React.ReactNode }) {
  const colors: Record<string, string> = {
    red: 'bg-red-900/40 text-red-400 border border-red-700/50',
    amber: 'bg-amber-900/40 text-amber-400 border border-amber-700/50',
    blue: 'bg-blue-900/40 text-blue-400 border border-blue-700/50',
    green: 'bg-green-900/40 text-green-400 border border-green-700/50',
  }
  return (
    <span className={`text-xs font-semibold px-2 py-0.5 rounded-md ${colors[type] ?? colors.blue}`}>
      {children}
    </span>
  )
}

function PulsingDot({ color = 'bg-blue-400' }: { color?: string }) {
  return (
    <span className="relative flex h-2.5 w-2.5">
      <span className={`animate-ping absolute inline-flex h-full w-full rounded-full ${color} opacity-75`} />
      <span className={`relative inline-flex rounded-full h-2.5 w-2.5 ${color}`} />
    </span>
  )
}

// ─── Waveform ─────────────────────────────────────────────────────────────────

function AudioWaveform({ active }: { active: boolean }) {
  const bars = Array.from({ length: 24 })
  return (
    <div className="flex items-center justify-center gap-0.5 h-10 mt-3">
      {bars.map((_, i) => (
        <motion.div
          key={i}
          className="w-1 rounded-full bg-blue-400"
          animate={
            active
              ? {
                  height: [6, Math.random() * 28 + 6, 6],
                  opacity: [0.4, 1, 0.4],
                }
              : { height: 4, opacity: 0.2 }
          }
          transition={
            active
              ? {
                  duration: 0.4 + (i % 5) * 0.07,
                  repeat: Infinity,
                  delay: i * 0.04,
                  ease: 'easeInOut',
                }
              : {}
          }
        />
      ))}
    </div>
  )
}

// ─── Animated Counter ─────────────────────────────────────────────────────────

function AnimatedCounter({ target, duration = 2000 }: { target: number; duration?: number }) {
  const [count, setCount] = useState(0)
  useEffect(() => {
    const start = Date.now()
    const step = () => {
      const elapsed = Date.now() - start
      const progress = Math.min(elapsed / duration, 1)
      const eased = 1 - Math.pow(1 - progress, 3)
      setCount(Math.floor(eased * target))
      if (progress < 1) requestAnimationFrame(step)
    }
    requestAnimationFrame(step)
  }, [target, duration])
  return <>{count.toLocaleString()}</>
}

// ─── Progress Bar ─────────────────────────────────────────────────────────────

function ProgressBar({ value, color = '#1E88E5', delay = 0 }: { value: number; color?: string; delay?: number }) {
  return (
    <div className="w-full h-1.5 bg-white/10 rounded-full overflow-hidden">
      <motion.div
        className="h-full rounded-full"
        style={{ background: color }}
        initial={{ width: 0 }}
        animate={{ width: `${value}%` }}
        transition={{ duration: 1.2, delay, ease: 'easeOut' }}
      />
    </div>
  )
}

// ─── Column 1 — Incoming Call ─────────────────────────────────────────────────

function IncomingCallColumn({
  stage,
  hindiWordCount,
  onSimulate,
}: {
  stage: SimStage
  hindiWordCount: number
  onSimulate: () => void
}) {
  const isActive = stage !== 'idle'
  const showHindi = stage === 'transcribing' || stage === 'classifying' || stage === 'triage' || stage === 'dispatched' || stage === 'guidance'
  const showProgress = stage === 'transcribing' || stage === 'classifying' || stage === 'triage' || stage === 'dispatched' || stage === 'guidance'
  const transcribeDone = stage === 'classifying' || stage === 'triage' || stage === 'dispatched' || stage === 'guidance'
  const classifyDone = stage === 'triage' || stage === 'dispatched' || stage === 'guidance'

  return (
    <div className="flex flex-col gap-3">
      {/* Header */}
      <div className="flex items-center gap-2 mb-1">
        <PulsingDot color={isActive ? 'bg-red-500' : 'bg-red-800'} />
        <span className="text-xs font-bold tracking-widest text-red-400 uppercase">Incoming Call — 112</span>
      </div>

      {/* Call button */}
      <motion.button
        onClick={onSimulate}
        disabled={stage !== 'idle'}
        whileHover={stage === 'idle' ? { scale: 1.03 } : {}}
        whileTap={stage === 'idle' ? { scale: 0.97 } : {}}
        className={`relative w-full py-4 rounded-xl text-sm font-bold tracking-wider uppercase overflow-hidden transition-all duration-300 ${
          stage === 'idle'
            ? 'bg-red-600 hover:bg-red-500 text-white pulse-red cursor-pointer'
            : 'bg-red-900/40 text-red-400 border border-red-800/50 cursor-default'
        }`}
      >
        {stage === 'idle' ? (
          <span className="flex items-center justify-center gap-2">
            <span className="text-base">▶</span> Simulate Emergency Call
          </span>
        ) : (
          <span className="flex items-center justify-center gap-2">
            <span className="animate-pulse">●</span> Call Active — Processing
          </span>
        )}
      </motion.button>

      {/* Hindi transcript */}
      <AnimatePresence>
        {showHindi && (
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            className="rounded-xl border border-[#1E3A5F] bg-[#0D1F3C] p-4 card-glow"
          >
            <div className="text-[10px] font-semibold tracking-widest text-[#90A4C8] uppercase mb-2">
              Live Transcript
            </div>
            <div className="text-lg font-medium leading-relaxed text-white mb-2">
              {HINDI_WORDS.slice(0, hindiWordCount).map((word, i) => (
                <motion.span
                  key={i}
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.2 }}
                  className="mr-1"
                >
                  {word}
                </motion.span>
              ))}
            </div>
            {hindiWordCount >= HINDI_WORDS.length && (
              <motion.p
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                className="text-sm italic text-[#90A4C8]"
              >
                "My father is having a heart attack, come quickly!"
              </motion.p>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* STT Progress */}
      <AnimatePresence>
        {showProgress && (
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            className="rounded-xl border border-[#1E3A5F] bg-[#0D1F3C] p-3 space-y-2"
          >
            <div className="flex items-center justify-between text-xs">
              <span className="text-[#90A4C8]">Whisper Large-v3 Processing...</span>
              {transcribeDone && <span className="text-green-400 font-semibold">Done</span>}
            </div>
            <ProgressBar value={transcribeDone ? 100 : 60} color="#1E88E5" />
            {transcribeDone && (
              <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-1">
                <div className="flex items-center gap-1.5 text-xs text-green-400">
                  <span>✓</span>
                  <span>Hindi detected — 97.3% confidence</span>
                </div>
                {classifyDone && (
                  <motion.div
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    className="flex items-center gap-1.5 text-xs text-green-400"
                  >
                    <span>✓</span>
                    <span>Gemini 1.5 Pro classifying...</span>
                  </motion.div>
                )}
              </motion.div>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Waveform */}
      <AnimatePresence>
        {isActive && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="rounded-xl border border-[#1E3A5F] bg-[#0D1F3C] px-3 py-2"
          >
            <div className="text-[10px] font-semibold tracking-widest text-[#90A4C8] uppercase mb-1">
              Audio Input
            </div>
            <AudioWaveform active={stage === 'calling' || stage === 'transcribing'} />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

// ─── Column 2 — AI Triage ─────────────────────────────────────────────────────

function TriageColumn({
  stage,
  onDispatch,
}: {
  stage: SimStage
  onDispatch: () => void
}) {
  const showFields = stage === 'triage' || stage === 'dispatched' || stage === 'guidance'
  const dispatched = stage === 'dispatched' || stage === 'guidance'
  const isProcessing = stage === 'calling' || stage === 'transcribing' || stage === 'classifying'

  return (
    <div className="flex flex-col gap-3">
      {/* Header */}
      <div className="flex items-center justify-between mb-1">
        <div className="flex items-center gap-2">
          <span className="text-xs font-bold tracking-widest text-blue-400 uppercase">
            AI Triage — Gemini 1.5 Pro
          </span>
        </div>
        {isProcessing && (
          <motion.div
            animate={{ rotate: 360 }}
            transition={{ duration: 1, repeat: Infinity, ease: 'linear' }}
            className="w-4 h-4 border-2 border-blue-400 border-t-transparent rounded-full"
          />
        )}
        {showFields && (
          <motion.div
            initial={{ scale: 0 }}
            animate={{ scale: 1 }}
            className="w-4 h-4 rounded-full bg-green-500 flex items-center justify-center"
          >
            <span className="text-[9px] text-white">✓</span>
          </motion.div>
        )}
      </div>

      {/* Triage fields */}
      <div className="rounded-xl border border-[#1E3A5F] bg-[#0D1F3C] p-4 card-glow space-y-2">
        {!showFields && (
          <div className="text-center py-6 text-[#90A4C8] text-sm">
            {stage === 'idle'
              ? 'Awaiting emergency call...'
              : 'Processing emergency data...'}
          </div>
        )}
        {showFields &&
          TRIAGE_FIELDS.map((field, i) => (
            <motion.div
              key={field.label}
              initial={{ opacity: 0, x: -10 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: i * 0.12, duration: 0.3 }}
              className="flex items-center justify-between py-1.5 border-b border-white/5 last:border-0"
            >
              <span className="text-[10px] font-semibold tracking-wider text-[#90A4C8] uppercase w-32 shrink-0">
                {field.label}
              </span>
              <span className="text-xs font-semibold text-white mx-2 flex-1">{field.value}</span>
              <BadgePill type={field.badge}>{field.value.split(' ')[0]}</BadgePill>
            </motion.div>
          ))}
      </div>

      {/* Confidence meter */}
      <AnimatePresence>
        {showFields && (
          <motion.div
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            className="rounded-xl border border-[#1E3A5F] bg-[#0D1F3C] p-3"
          >
            <div className="flex items-center justify-between text-xs mb-2">
              <span className="text-[#90A4C8] uppercase tracking-wider font-semibold">
                AI Confidence
              </span>
              <span className="text-green-400 font-bold">98.4%</span>
            </div>
            <ProgressBar value={98.4} color="#00C853" delay={0.8} />
          </motion.div>
        )}
      </AnimatePresence>

      {/* Dispatch button */}
      <AnimatePresence>
        {showFields && (
          <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.9 }}>
            {!dispatched ? (
              <motion.button
                onClick={onDispatch}
                whileHover={{ scale: 1.02 }}
                whileTap={{ scale: 0.98 }}
                className="w-full py-4 rounded-xl bg-red-600 hover:bg-red-500 text-white font-bold tracking-wider uppercase text-sm pulse-red cursor-pointer transition-colors"
              >
                [ ONE-TAP DISPATCH CONFIRM ]
              </motion.button>
            ) : (
              <motion.div
                initial={{ scale: 0.95, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                className="w-full py-4 rounded-xl bg-green-700/30 border border-green-600/50 text-green-400 font-bold tracking-wider uppercase text-sm text-center glow-green"
              >
                ✓ DISPATCHED — AMB-007 EN ROUTE
              </motion.div>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Latency stat */}
      <AnimatePresence>
        {dispatched && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="text-center text-xs text-[#90A4C8]"
          >
            Total AI orchestration:{' '}
            <span className="text-blue-400 font-semibold">1.8s</span>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

// ─── Column 3 — System Health ─────────────────────────────────────────────────

function SystemHealthColumn({ stage }: { stage: SimStage }) {
  const showStats = stage !== 'idle'
  const showPipeline = stage === 'classifying' || stage === 'triage' || stage === 'dispatched' || stage === 'guidance'

  return (
    <div className="flex flex-col gap-3">
      {/* Header */}
      <div className="flex items-center gap-2 mb-1">
        <PulsingDot color="bg-teal-400" />
        <span className="text-xs font-bold tracking-widest text-teal-400 uppercase">System Health</span>
      </div>

      {/* Metric cards */}
      <div className="grid grid-cols-2 gap-2">
        {[
          { label: 'Calls Today', value: null, counter: 700000, suffix: '' },
          { label: 'Avg Dispatch', value: '8-14 min → 4 min', counter: null, suffix: '' },
          { label: 'Languages', value: '22+', counter: null, suffix: '' },
          { label: 'Uptime', value: '99.5%', counter: null, suffix: '' },
        ].map((m, i) => (
          <motion.div
            key={m.label}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: i * 0.1 }}
            className="rounded-xl border border-[#1E3A5F] bg-[#0D1F3C] p-3 card-glow"
          >
            <div className="text-[10px] font-semibold tracking-wider text-[#90A4C8] uppercase mb-1">
              {m.label}
            </div>
            <div className="text-base font-bold text-white leading-tight">
              {m.counter !== null ? (
                showStats ? (
                  <AnimatedCounter target={m.counter} duration={2500} />
                ) : (
                  '—'
                )
              ) : (
                m.value
              )}
            </div>
          </motion.div>
        ))}
      </div>

      {/* Async pipeline */}
      <div className="rounded-xl border border-[#1E3A5F] bg-[#0D1F3C] p-3 card-glow">
        <div className="text-[10px] font-semibold tracking-widest text-[#90A4C8] uppercase mb-3">
          Async Pipeline
        </div>
        <div className="space-y-3">
          {PIPELINE_TASKS.map((task, i) => (
            <div key={i} className="space-y-1">
              <div className="flex items-center justify-between text-[10px]">
                <span className="text-white/80 font-medium">{task.label}</span>
                {showPipeline && (
                  <motion.span
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    transition={{ delay: i * 0.3 + 0.5 }}
                    className="text-green-400 font-semibold"
                  >
                    {task.duration}s ✓
                  </motion.span>
                )}
              </div>
              <div className="w-full h-1.5 bg-white/10 rounded-full overflow-hidden">
                {showPipeline && (
                  <motion.div
                    className="h-full rounded-full bg-blue-400"
                    initial={{ width: 0 }}
                    animate={{ width: `${task.width}%` }}
                    transition={{ duration: task.duration, delay: i * 0.25, ease: 'easeOut' }}
                  />
                )}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Firebase sync */}
      <motion.div
        className="rounded-xl border border-teal-900/60 bg-teal-900/10 px-3 py-2 flex items-center gap-2"
      >
        <PulsingDot color="bg-teal-400" />
        <span className="text-xs text-teal-400 font-semibold">Firebase State Bus — LIVE</span>
      </motion.div>
    </div>
  )
}

// ─── CPR Guidance Panel ───────────────────────────────────────────────────────

function CPRGuidancePanel({ stage }: { stage: SimStage }) {
  const [activeStep, setActiveStep] = useState(0)
  const active = stage === 'guidance'

  useEffect(() => {
    if (!active) { setActiveStep(0); return }
    const interval = setInterval(() => {
      setActiveStep(prev => (prev < CPR_STEPS.length - 1 ? prev + 1 : prev))
    }, 1500)
    return () => clearInterval(interval)
  }, [active])

  return (
    <AnimatePresence>
      {active && (
        <motion.div
          initial={{ opacity: 0, y: 40 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 40 }}
          transition={{ duration: 0.5, ease: 'easeOut' }}
          className="rounded-xl border border-red-800/50 bg-[#0D1F3C] card-glow-red p-5"
        >
          {/* Header */}
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <PulsingDot color="bg-red-500" />
              <span className="text-xs font-bold tracking-widest text-red-400 uppercase">
                Gemini Caller Guidance — Hindi Neural2 TTS — Active
              </span>
            </div>
            <BadgePill type="blue">Speaking in Hindi — Google Cloud Neural2</BadgePill>
          </div>

          {/* Steps */}
          <div className="grid grid-cols-1 md:grid-cols-5 gap-2">
            {CPR_STEPS.map((step, i) => (
              <motion.div
                key={i}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: i * 0.15 }}
                className={`rounded-lg border p-3 transition-all duration-500 ${
                  i === activeStep
                    ? 'border-red-500 bg-red-900/20 shadow-[0_0_16px_rgba(229,57,53,0.25)]'
                    : i < activeStep
                    ? 'border-green-800/50 bg-green-900/10'
                    : 'border-[#1E3A5F] bg-white/3'
                }`}
              >
                {/* Step number */}
                <div className="flex items-center gap-1.5 mb-2">
                  <span
                    className={`w-5 h-5 rounded-full text-[10px] font-bold flex items-center justify-center ${
                      i < activeStep
                        ? 'bg-green-500 text-white'
                        : i === activeStep
                        ? 'bg-red-500 text-white'
                        : 'bg-white/10 text-[#90A4C8]'
                    }`}
                  >
                    {i < activeStep ? '✓' : i + 1}
                  </span>
                  {i === activeStep && (
                    <motion.span
                      animate={{ opacity: [1, 0.3, 1] }}
                      transition={{ duration: 0.8, repeat: Infinity }}
                      className="text-[9px] text-red-400 font-bold uppercase tracking-wider"
                    >
                      ACTIVE
                    </motion.span>
                  )}
                </div>
                <p className={`text-sm font-medium leading-snug mb-1 ${i === activeStep ? 'text-white' : 'text-white/70'}`}>
                  {step.hindi}
                </p>
                <p className="text-[11px] text-[#90A4C8] italic">{step.english}</p>
              </motion.div>
            ))}
          </div>

          {/* Progress stepper bar */}
          <div className="mt-4 flex items-center gap-1">
            {CPR_STEPS.map((_, i) => (
              <div key={i} className="flex-1 h-1 rounded-full overflow-hidden bg-white/10">
                <motion.div
                  className="h-full rounded-full"
                  style={{ background: i < activeStep ? '#00C853' : i === activeStep ? '#E53935' : 'transparent' }}
                  animate={{ width: i <= activeStep ? '100%' : '0%' }}
                  transition={{ duration: 0.4 }}
                />
              </div>
            ))}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}

// ─── Timeline Bar ─────────────────────────────────────────────────────────────

function TimelineBar({ stage }: { stage: SimStage }) {
  const stageIndex: Record<SimStage, number> = {
    idle: -1,
    calling: 0,
    transcribing: 1,
    classifying: 2,
    triage: 2,
    dispatched: 3,
    guidance: 4,
  }
  const active = stageIndex[stage]
  const show = stage !== 'idle'

  return (
    <AnimatePresence>
      {show && (
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0 }}
          className="rounded-xl border border-[#1E3A5F] bg-[#0D1F3C] p-4"
        >
          <div className="text-[10px] font-bold tracking-widest text-[#90A4C8] uppercase mb-3">
            Event Timeline
          </div>
          <div className="flex items-center">
            {TIMELINE_NODES.map((node, i) => (
              <div key={i} className="flex items-center flex-1 last:flex-none">
                {/* Node */}
                <div className="flex flex-col items-center">
                  <motion.div
                    animate={
                      i <= active
                        ? { backgroundColor: '#00C853', boxShadow: '0 0 12px rgba(0,200,83,0.6)' }
                        : { backgroundColor: '#1E3A5F', boxShadow: 'none' }
                    }
                    transition={{ delay: i * 0.2 }}
                    className="w-3 h-3 rounded-full border-2 border-[#1E3A5F]"
                  />
                  <div className="mt-1.5 text-center">
                    <div
                      className={`text-[9px] font-bold tracking-wider uppercase ${i <= active ? 'text-green-400' : 'text-[#90A4C8]'}`}
                    >
                      {node.label}
                    </div>
                    <div className={`text-[9px] ${i <= active ? 'text-green-300' : 'text-[#4A6080]'}`}>
                      {node.time}
                    </div>
                  </div>
                </div>
                {/* Connector */}
                {i < TIMELINE_NODES.length - 1 && (
                  <div className="flex-1 h-0.5 bg-[#1E3A5F] mx-1 overflow-hidden">
                    <motion.div
                      className="h-full bg-green-500"
                      initial={{ width: 0 }}
                      animate={{ width: i < active ? '100%' : '0%' }}
                      transition={{ duration: 0.4, delay: i * 0.2 + 0.1 }}
                    />
                  </div>
                )}
              </div>
            ))}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}

// ─── Main Page ────────────────────────────────────────────────────────────────

export default function Home() {
  const [stage, setStage] = useState<SimStage>('idle')
  const [hindiWordCount, setHindiWordCount] = useState(0)
  const timeoutsRef = useRef<ReturnType<typeof setTimeout>[]>([])

  const clearAllTimeouts = useCallback(() => {
    timeoutsRef.current.forEach(clearTimeout)
    timeoutsRef.current = []
  }, [])

  const schedule = useCallback((fn: () => void, ms: number) => {
    const id = setTimeout(fn, ms)
    timeoutsRef.current.push(id)
  }, [])

  const startSimulation = useCallback(() => {
    if (stage !== 'idle') return
    setStage('calling')
    setHindiWordCount(0)

    // Start transcription after 0.8s
    schedule(() => setStage('transcribing'), 800)

    // Reveal Hindi words one by one
    HINDI_WORDS.forEach((_, i) => {
      schedule(() => setHindiWordCount(i + 1), 1000 + i * 200)
    })

    // Move to classifying after STT
    schedule(() => setStage('classifying'), 1000 + HINDI_WORDS.length * 200 + 600)

    // Show triage results
    schedule(() => setStage('triage'), 1000 + HINDI_WORDS.length * 200 + 1800)
  }, [stage, schedule])

  const handleDispatch = useCallback(() => {
    if (stage !== 'triage') return
    setStage('dispatched')
    schedule(() => setStage('guidance'), 600)
  }, [stage, schedule])

  const resetSimulation = useCallback(() => {
    clearAllTimeouts()
    setStage('idle')
    setHindiWordCount(0)
  }, [clearAllTimeouts])

  return (
    <div className="min-h-screen bg-[#0A1628] grid-bg font-inter text-white">

      {/* ── Navbar ── */}
      <nav className="sticky top-0 z-50 border-b border-[#1E3A5F] bg-[#0A1628]/95 backdrop-blur-sm">
        <div className="max-w-[1440px] mx-auto px-4 py-3 flex items-center justify-between gap-4">
          {/* Logo */}
          <div className="flex items-center gap-2 shrink-0">
            <span className="text-lg font-black tracking-[0.2em] text-white uppercase">CrisisLink</span>
            <PulsingDot color="bg-blue-400" />
          </div>
          {/* Center */}
          <div className="hidden md:block text-center text-[10px] font-semibold tracking-widest text-[#90A4C8] uppercase">
            Solution Challenge 2026 — Google Developers × Hack2Skill
          </div>
          {/* Right */}
          <div className="flex items-center gap-3 shrink-0">
            <span className="flex items-center gap-1.5 text-[11px] font-bold text-red-400 bg-red-900/30 border border-red-800/50 px-2.5 py-1 rounded-lg">
              <motion.span
                animate={{ opacity: [1, 0.3, 1] }}
                transition={{ duration: 1, repeat: Infinity }}
              >
                ●
              </motion.span>
              Simulation Mode
            </span>
            <span className="hidden sm:block text-[10px] font-semibold text-[#90A4C8] uppercase tracking-wider">
              Team Incognito | TIET
            </span>
          </div>
        </div>
      </nav>

      {/* ── Main Content ── */}
      <main className="max-w-[1440px] mx-auto px-4 py-6 space-y-5">

        {/* 3-column grid */}
        <div className="grid grid-cols-1 lg:grid-cols-[1fr_1.6fr_1fr] gap-4">

          {/* Column 1 */}
          <div className="rounded-xl border border-[#1E3A5F] bg-[#0D1F3C] p-4 card-glow">
            <IncomingCallColumn
              stage={stage}
              hindiWordCount={hindiWordCount}
              onSimulate={startSimulation}
            />
          </div>

          {/* Column 2 */}
          <div className="rounded-xl border border-[#1E3A5F] bg-[#0D1F3C] p-4 card-glow">
            <TriageColumn stage={stage} onDispatch={handleDispatch} />
          </div>

          {/* Column 3 */}
          <div className="rounded-xl border border-[#1E3A5F] bg-[#0D1F3C] p-4 card-glow">
            <SystemHealthColumn stage={stage} />
          </div>
        </div>

        {/* CPR Guidance Panel */}
        <CPRGuidancePanel stage={stage} />

        {/* Timeline */}
        <TimelineBar stage={stage} />

        {/* Reset + Footer row */}
        <div className="flex items-center justify-between pt-1">
          <div className="text-[10px] text-[#4A6080] font-medium tracking-wider">
            CrisisLink v1.0 — AI Emergency Co-Pilot — Demo Build
          </div>
          <motion.button
            onClick={resetSimulation}
            whileHover={{ scale: 1.05 }}
            whileTap={{ scale: 0.95 }}
            className="text-xs font-semibold tracking-widest text-[#90A4C8] uppercase border border-[#1E3A5F] hover:border-blue-500/50 hover:text-white px-4 py-2 rounded-lg transition-all duration-200"
          >
            ↺ Reset Simulation
          </motion.button>
        </div>

      </main>
    </div>
  )
}
