import { useEffect } from 'react'

const day = 86_400_000
const beijingOffset = 28_800_000

export function useTicketBusinessDay(refresh: () => void) {
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>
    const schedule = () => {
      timer = setTimeout(() => {
        refresh()
        schedule()
      }, day - ((Date.now() + beijingOffset) % day) + 100)
    }
    schedule()
    return () => clearTimeout(timer)
  }, [refresh])
}
