import type { ReactNode } from 'react'

const icon = (children: ReactNode) =>
  function Icon({ size = 20 }: { size?: number }) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        {children}
      </svg>
    )
  }

export const CloseIcon = icon(<path d="M6 6l12 12M18 6L6 18" />)
export const BackIcon = icon(<path d="M15 5l-7 7 7 7" />)
export const ForwardIcon = icon(<path d="M9 5l7 7-7 7" />)
export const PlusIcon = icon(<path d="M12 5v14M5 12h14" />)
export const MinusIcon = icon(<path d="M5 12h14" />)
export const CheckIcon = icon(<path d="M5 12.5l4.5 4.5L19 7.5" />)
export const MoreIcon = icon(<path d="M5 12h.01M12 12h.01M19 12h.01" strokeWidth="3.5" />)
export const UndoIcon = icon(<path d="M9 7L4 12l5 5M4 12h10a6 6 0 016 6" />)
export const TodayIcon = icon(<path d="M3 12h2M19 12h2M7 7v10M17 7v10M7 12h10" />)
export const SheetIcon = icon(<path d="M4 5h16v14H4zM4 10h16M9 5v14" />)
export const ChartIcon = icon(<path d="M4 19h16M5 15l5-5 4 3 6-7" />)
export const PlateIcon = icon(<><circle cx="12" cy="12" r="8.5" /><circle cx="12" cy="12" r="2.5" /></>)
export const UserIcon = icon(<><circle cx="12" cy="8" r="4" /><path d="M4.5 20a7.5 7.5 0 0115 0" /></>)
export const SwapIcon = icon(<path d="M4 8h14l-4-4M20 16H6l4 4" />)
export const SoundIcon = icon(<path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5zM15.5 9a4 4 0 010 6M18 6.5a8 8 0 010 11" />)
export const MuteIcon = icon(<path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5zM16 9.5l5 5M21 9.5l-5 5" />)
export const NoteIcon = icon(<path d="M5 5h14v10l-4 4H5zM9 9h6M9 13h3" />)
export const HelpIcon = icon(<><circle cx="12" cy="12" r="9" /><path d="M9.5 9.5a2.5 2.5 0 114 2c-1 .7-1.5 1.2-1.5 2.2M12 17h.01" /></>)
