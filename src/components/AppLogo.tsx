import { useId } from 'react'
import { cn } from '@/lib/utils'

/** The app mark: a gold house on the blue tile. Same drawing as public/favicon.svg. */
export function AppLogo({ className }: { className?: string }) {
  const id = useId()
  return (
    <svg viewBox="0 0 64 64" className={cn('shrink-0', className)} aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={`${id}bg`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#3a5cf0" />
          <stop offset="1" stopColor="#1c34a8" />
        </linearGradient>
        <linearGradient id={`${id}gold`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffe08a" />
          <stop offset="1" stopColor="#f5a524" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="14" fill={`url(#${id}bg)`} />
      <path
        d="M32 10.5 8.5 31H15v18.5a4 4 0 0 0 4 4h26a4 4 0 0 0 4-4V31h6.5z"
        fill={`url(#${id}gold)`}
        stroke={`url(#${id}gold)`}
        strokeWidth={3}
        strokeLinejoin="round"
      />
      <path d="M26.5 53.5V43a5.5 5.5 0 0 1 11 0v10.5z" fill="#2440c4" />
    </svg>
  )
}
