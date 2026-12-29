interface Props<T extends string> {
  label: string
  options: { value: T; label: string }[]
  value: T
  onChange: (value: T) => void
}

export default function ToggleGroup<T extends string>({ label, options, value, onChange }: Props<T>) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap items-center gap-1.5">
      <span className="mr-1 text-sm text-muted">{label}</span>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={option.value === value}
          onClick={() => onChange(option.value)}
          className={`rounded-md border px-2.5 py-1 text-sm ${
            option.value === value
              ? 'border-board bg-board text-white'
              : 'border-line bg-card hover:border-board'
          }`}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}
