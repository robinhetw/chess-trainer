import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'

export default function NotBuiltYet({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="max-w-xl py-6">
      <h1 className="text-2xl font-bold">{title}</h1>
      <p className="mt-4 font-medium">這一頁還沒做。</p>
      <p className="mt-1 text-muted">{children}</p>
      <Link to="/" className="mt-6 inline-block font-medium text-board underline">
        回總覽
      </Link>
    </section>
  )
}
