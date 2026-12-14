const icons = {
  sync: <path d="M3 8h17m-4-4 4 4-4 4M21 16H4m4-4-4 4 4 4" />,
  sliders: (
    <>
      <path d="M3 7h3m5 0h10M3 17h10m5 0h3" />
      <circle cx="8.5" cy="7" r="2.5" />
      <circle cx="15.5" cy="17" r="2.5" />
    </>
  ),
  plus: (
    <>
      <path d="M5 12h14M12 5v14" />
    </>
  ),
  minus: (
    <>
      <path d="M5 12h14" />
    </>
  ),
  reset: (
    <>
      <path d="M4 5v5h5M4.3 10A8 8 0 1 1 6 17.3" />
    </>
  ),
  calendar: (
    <>
      <rect x="3" y="5" width="18" height="16" rx="2" />
      <path d="M7 3v4m10-4v4M3 10h18" />
    </>
  ),
  refresh: (
    <>
      <path d="M20 7v5h-5M4 17v-5h5" />
      <path d="M5.6 8a7.6 7.6 0 0 1 12.8-2L20 9M4 15l1.7 2.5A7.6 7.6 0 0 0 18.4 16" />
    </>
  ),
  search: (
    <>
      <circle cx="10.5" cy="10.5" r="6.7" />
      <path d="m16 16 4.4 4.4" />
    </>
  ),
  'chevron-down': (
    <>
      <path d="m6.5 9 5.5 5.5L17.5 9" />
    </>
  ),
  'chevron-left': (
    <>
      <path d="m15 6-6 6 6 6" />
    </>
  ),
  'chevron-right': (
    <>
      <path d="m9 6 6 6-6 6" />
    </>
  ),
  layers: (
    <>
      <path d="m12 3 9 4.5-9 4.5-9-4.5L12 3z" />
      <path d="m3 12 9 4.5 9-4.5" />
      <path d="m3 16.5 9 4.5 9-4.5" />
    </>
  ),
  expand: (
    <>
      <path d="M4 9V4h5M15 4h5v5m0 6v5h-5M9 20H4v-5" />
    </>
  ),
  collapse: (
    <>
      <path d="M9 4v5H4m11-5v5h5M9 20v-5H4m11 5v-5h5" />
    </>
  ),
  list: (
    <>
      <path d="M9 6h12M9 12h12M9 18h12M3 6h1M3 12h1M3 18h1" />
    </>
  ),
  download: (
    <>
      <path d="M12 3v12m-4-4 4 4 4-4M4 16v4h16v-4" />
    </>
  ),
  info: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v6m0-10v.5" />
    </>
  ),
  star: (
    <>
      <path d="m12 2.5 2.9 6 6.6.9-4.8 4.6 1.2 6.6-5.9-3.1-5.9 3.1 1.2-6.6L2.5 9.4l6.6-.9z" />
    </>
  ),
  sort: (
    <>
      <path d="m7 5-3 3m3-3 3 3M7 5v14m10 0-3-3m3 3 3-3m-3 3V5" />
    </>
  ),
  grid: (
    <>
      <rect x="3" y="3" width="7" height="7" rx="1" />
      <rect x="14" y="3" width="7" height="7" rx="1" />
      <rect x="3" y="14" width="7" height="7" rx="1" />
      <rect x="14" y="14" width="7" height="7" rx="1" />
    </>
  ),
  columns: (
    <>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M9 4v16M15 4v16" />
    </>
  ),
  terminal: (
    <>
      <path d="m4 17 6-6-6-6M12 19h8" />
    </>
  ),
  folder: (
    <>
      <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
    </>
  ),
  x: (
    <>
      <path d="m5 5 14 14m0-14L5 19" />
    </>
  ),
}
export default function Icon({ name }: { name: keyof typeof icons }) {
  return (
    <i data-icon={name}>
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        {icons[name]}
      </svg>
    </i>
  )
}
