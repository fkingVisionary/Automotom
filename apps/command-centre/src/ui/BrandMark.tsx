// The product's mark: a core with bodies in orbit around it. The colours are
// attributes of the drawing, so it needs no stylesheet and no inline style,
// and it contains no text. A screen shows one mark, so the gradient's id is
// unique in the document.

export function BrandMark() {
  return (
    <svg className="brand-mark" viewBox="0 0 32 32" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="brand-mark-fill" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#8b7dff" />
          <stop offset="1" stopColor="#4f46e5" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="8" fill="url(#brand-mark-fill)" />
      <circle cx="16" cy="16" r="8" fill="none" stroke="#ffffff" strokeWidth="1.75" opacity="0.5" />
      <circle cx="16" cy="16" r="3.25" fill="#ffffff" />
      <circle cx="24" cy="16" r="2.25" fill="#ffffff" />
      <circle cx="10.3" cy="10.3" r="1.6" fill="#ffffff" opacity="0.85" />
    </svg>
  );
}
