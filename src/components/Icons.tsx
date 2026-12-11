// Plain one-colour line icons: they take the text colour and carry no fill, like the rest of the paper-and-ink look.
const base = { width: 14, height: 14, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true } as const

export function Lock({ size = 14 }: { size?: number }) {
  return (
    <svg {...base} width={size} height={size}>
      <path d="M7.5 10.5V7.5a4.5 4.5 0 0 1 9 0v3" />
      <rect x="4.5" y="10.5" width="15" height="10" rx="2.5" />
      <path d="M12 14.5v2.5" />
    </svg>
  )
}

export function HomeIcon({ size = 14 }: { size?: number }) {
  return (
    <svg {...base} width={size} height={size}>
      <path d="M4 11 12 4l8 7" />
      <path d="M6 10v10h12V10" />
    </svg>
  )
}

export function ClockIcon({ size = 14 }: { size?: number }) {
  return (
    <svg {...base} width={size} height={size}>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5V12l3 2" />
    </svg>
  )
}

// Side-bar toggle: a rounded panel with a divider and an arrow. `open` points the arrow away from the bar (hide), closed points into it (show).
export function SidebarIcon({ open = true, size = 18 }: { open?: boolean; size?: number }) {
  return (
    <svg {...base} width={size} height={size} strokeWidth={1.8}>
      <rect x="3" y="3" width="18" height="18" rx="5" />
      <path d="M9 3.2v17.6" />
      <path d={open ? 'M15.5 9 12.5 12l3 3' : 'M12.5 9l3 3-3 3'} />
    </svg>
  )
}
