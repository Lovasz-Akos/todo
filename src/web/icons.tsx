import type { ReactNode } from 'react';

type P = { size?: number };

const svg = (size: number, children: ReactNode, fill = 'none') => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill={fill}
    stroke="currentColor"
    strokeWidth={1.8}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    {children}
  </svg>
);

export const StarIcon = ({ size = 20, filled }: P & { filled: boolean }) =>
  svg(size, <path d="M12 3.5l2.6 5.3 5.9.9-4.25 4.1 1 5.85L12 16.9l-5.25 2.75 1-5.85L3.5 9.7l5.9-.9z" />, filled ? 'currentColor' : 'none');
export const CheckIcon = ({ size = 14 }: P) => svg(size, <path d="M5 12.5l4.5 4.5L19 7.5" strokeWidth={2.6} />);
export const ChevronIcon = ({ size = 16 }: P) => svg(size, <path d="M9 6l6 6-6 6" />);
export const CloseIcon = ({ size = 20 }: P) => svg(size, <path d="M6 6l12 12M18 6L6 18" />);
export const PlusIcon = ({ size = 20 }: P) => svg(size, <path d="M12 5v14M5 12h14" />);
export const TrashIcon = ({ size = 18 }: P) =>
  svg(size, <path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 002 2h6a2 2 0 002-2l1-12M9 7V4h6v3" />);
export const ListIcon = ({ size = 18 }: P) => svg(size, <path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01" strokeWidth={2.2} />);
export const CalendarIcon = ({ size = 18 }: P) =>
  svg(size, <><rect x="3.5" y="5" width="17" height="15" rx="2" /><path d="M3.5 10h17M8 3v4M16 3v4" /></>);
export const NoteIcon = ({ size = 14 }: P) => svg(size, <path d="M6 4h9l4 4v12H6zM14 4v5h5M9 13h6M9 17h4" />);
export const SearchIcon = ({ size = 18 }: P) => svg(size, <><circle cx="11" cy="11" r="6.5" /><path d="M20 20l-4.2-4.2" /></>);
export const MenuIcon = ({ size = 22 }: P) => svg(size, <path d="M4 7h16M4 12h16M4 17h16" />);
export const DotsIcon = ({ size = 20 }: P) =>
  svg(size, <path d="M5 12h.01M12 12h.01M19 12h.01" strokeWidth={3} />);
export const FolderIcon = ({ size = 18 }: P) => svg(size, <path d="M3.5 7a2 2 0 012-2h4l2 2h7a2 2 0 012 2v8a2 2 0 01-2 2h-13a2 2 0 01-2-2z" />);
export const GearIcon = ({ size = 19 }: P) =>
  svg(
    size,
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 11-2.83 2.83l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 11-4 0v-.09A1.65 1.65 0 009 19.4a1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 11-2.83-2.83l.06-.06A1.65 1.65 0 004.68 15a1.65 1.65 0 00-1.51-1H3a2 2 0 110-4h.09A1.65 1.65 0 004.6 9a1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 112.83-2.83l.06.06A1.65 1.65 0 009 4.68a1.65 1.65 0 001-1.51V3a2 2 0 114 0v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 112.83 2.83l-.06.06A1.65 1.65 0 0019.4 9a1.65 1.65 0 001.51 1H21a2 2 0 110 4h-.09a1.65 1.65 0 00-1.51 1z" />
    </>,
  );
export const SunIcon = ({ size = 18 }: P) =>
  svg(
    size,
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2.5v2M12 19.5v2M4.6 4.6l1.4 1.4M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4L6 18M18 6l1.4-1.4" />
    </>,
  );
export const SortIcon = ({ size = 18 }: P) => svg(size, <path d="M7 4v16M3.5 16.5L7 20l3.5-3.5M14 6h7M14 11h5M14 16h3" />);
