import { useCallback, useState } from 'react'

/** CONTENT-CREATIVE-SIDE-001 — which side of the scorecard the reader last chose: the figures or the creative reading. */
export type ScoreView = 'numbers' | 'creative'

const STORE_KEY = 'ch.content-score-view'

const read = (): ScoreView => {
  try {
    return window.localStorage.getItem(STORE_KEY) === 'creative' ? 'creative' : 'numbers'
  } catch {
    return 'numbers'
  }
}

/** The reader's last choice, kept on this browser only; a refused store falls back to the figures. */
export function useScoreView(): [ScoreView, (v: ScoreView) => void] {
  const [view, setView] = useState<ScoreView>(read)
  const choose = useCallback((v: ScoreView) => {
    setView(v)
    try {
      window.localStorage.setItem(STORE_KEY, v)
    } catch {
      /* storage refused: the choice lasts for this view only */
    }
  }, [])

  return [view, choose]
}
