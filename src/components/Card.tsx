import type { ReactNode } from 'react'

interface Props {
  title: string
  /** 說明這張卡算了哪些對局 */
  scope?: ReactNode
  className?: string
  children: ReactNode
}

export default function Card({ title, scope, className = '', children }: Props) {
  return (
    <section
      aria-label={title}
      className={`min-w-0 rounded-lg border border-line bg-card p-4 sm:p-5 ${className}`}
    >
      <h2 className="text-lg font-bold">{title}</h2>
      {scope && <p className="mt-0.5 text-sm text-muted">{scope}</p>}
      <div className="mt-4">{children}</div>
    </section>
  )
}
