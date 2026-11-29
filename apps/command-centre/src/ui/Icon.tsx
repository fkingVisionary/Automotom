import type { ReactNode } from "react";

// Small line drawings that sit beside words. They are decoration: each is
// hidden from assistive technology, and nothing is ever said by an icon
// alone. They are drawn here, as elements, so that the page loads nothing
// from elsewhere and needs no inline style.

const DRAWINGS = {
  overview: (
    <>
      <rect x="3.5" y="3.5" width="7" height="9" rx="1.5" />
      <rect x="13.5" y="3.5" width="7" height="5" rx="1.5" />
      <rect x="13.5" y="11.5" width="7" height="9" rx="1.5" />
      <rect x="3.5" y="15.5" width="7" height="5" rx="1.5" />
    </>
  ),
  account: (
    <>
      <circle cx="12" cy="8.5" r="4" />
      <path d="M4.5 20.5a7.5 7.5 0 0 1 15 0" />
    </>
  ),
  agents: (
    <>
      <rect x="4.5" y="7.5" width="15" height="12" rx="3" />
      <path d="M12 7.5V4" />
      <circle cx="12" cy="3.5" r="0.75" />
      <path d="M9.5 12.5v2M14.5 12.5v2" />
    </>
  ),
  research: (
    <>
      <path d="M9.5 3.5h5" />
      <path d="M10.5 3.5v5.25L5.3 17.6a2 2 0 0 0 1.75 2.9h9.9a2 2 0 0 0 1.75-2.9L13.5 8.75V3.5" />
      <path d="M7.5 15h9" />
    </>
  ),
  activity: <path d="M3 12.5h4l2.5-7 5 14 2.5-7h4" />,
  strategies: (
    <>
      <path d="M4 19.5 9 13l4 3 7-9" />
      <path d="M15.5 7H20v4.5" />
    </>
  ),
  experiments: (
    <>
      <rect x="4.5" y="3.5" width="15" height="17" rx="2" />
      <path d="M8 8.5h8M8 12h8M8 15.5h5" />
    </>
  ),
  mandates: (
    <>
      <path d="M6 3.5h9l3 3v14H6z" />
      <path d="M9 10h6M9 13.5h6M9 17h3.5" />
      <circle cx="17.5" cy="17.5" r="2.5" />
    </>
  ),
  approvals: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="m8.5 12.5 2.5 2.5 4.5-5" />
    </>
  ),
  policies: (
    <>
      <path d="M12 3.5 19 6v5.5c0 4.2-2.8 7.7-7 9-4.2-1.3-7-4.8-7-9V6z" />
      <path d="M9.5 12h5" />
    </>
  ),
  incident: (
    <>
      <path d="M12 4 21 19.5H3z" />
      <path d="M12 10v4.5M12 17v.25" />
    </>
  ),
  "sign-out": (
    <>
      <path d="M10 4H6.5A2.5 2.5 0 0 0 4 6.5v11A2.5 2.5 0 0 0 6.5 20H10" />
      <path d="M15 8l4 4-4 4M19 12H9.5" />
    </>
  ),
  refresh: (
    <>
      <path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3" />
      <path d="M19.5 4.5v4h-4" />
    </>
  ),
  empty: (
    <>
      <path d="M3.5 13.5 6 5.5h12l2.5 8v4a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z" />
      <path d="M3.5 13.5h5l1.25 2.5h4.5L15.5 13.5h5" />
    </>
  ),
} satisfies Record<string, ReactNode>;

export type IconName = keyof typeof DRAWINGS;

/** Every drawing there is. */
export const ICON_NAMES = Object.freeze(Object.keys(DRAWINGS) as IconName[]);

export function Icon({ name }: { readonly name: IconName }) {
  return (
    <svg
      className="icon"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {DRAWINGS[name]}
    </svg>
  );
}
