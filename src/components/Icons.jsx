import React from 'react';

const base = { width: 18, height: 18, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.9, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true };
const make = (paths) =>
  function Icon({ size = 18, ...rest }) {
    return (
      <svg {...base} width={size} height={size} {...rest}>
        {paths}
      </svg>
    );
  };

export const SearchIcon = make(<><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></>);
export const ImageSearchIcon = make(<><path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3" /><circle cx="12" cy="12" r="3.2" /></>);
export const CloseIcon = make(<path d="M6 6l12 12M18 6 6 18" />);
export const ChevronLeft = make(<path d="m15 5-7 7 7 7" />);
export const ChevronRight = make(<path d="m9 5 7 7-7 7" />);
export const ChevronDown = make(<path d="m6 9 6 6 6-6" />);
export const PlusIcon = make(<path d="M12 5v14M5 12h14" />);
export const CheckIcon = make(<path d="m5 12.5 4.5 4.5L19 7.5" />);
export const PlayIcon = make(<path d="M8 5.5v13l10.5-6.5z" fill="currentColor" stroke="none" />);
export const PauseIcon = make(<><rect x="6.5" y="5" width="3.8" height="14" rx="1" fill="currentColor" stroke="none" /><rect x="13.7" y="5" width="3.8" height="14" rx="1" fill="currentColor" stroke="none" /></>);
export const ExpandIcon = make(<path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" />);
export const TrashIcon = make(<><path d="M4 7h16M9 7V4.5h6V7M6.5 7l1 13h9l1-13" /></>);
export const EditIcon = make(<path d="M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4" />);
export const DeckIcon = make(<><rect x="3.5" y="7" width="13" height="13" rx="2" /><path d="M7.5 3.5h11a2 2 0 0 1 2 2v11" /></>);
export const UploadIcon = make(<><path d="M12 16V4M7 9l5-5 5 5" /><path d="M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3" /></>);
export const FilterIcon = make(<path d="M4 6h16M7 12h10M10 18h4" />);
export const SimilarIcon = make(<><rect x="3.5" y="3.5" width="7" height="7" rx="1.5" /><rect x="13.5" y="13.5" width="7" height="7" rx="1.5" /><path d="M14 7h3.5a3 3 0 0 1 3 3M10 17H6.5a3 3 0 0 1-3-3" /></>);
export const GridIcon = make(<><rect x="4" y="4" width="7" height="7" rx="1" /><rect x="13" y="4" width="7" height="7" rx="1" /><rect x="4" y="13" width="7" height="7" rx="1" /><rect x="13" y="13" width="7" height="7" rx="1" /></>);
export const ListIcon = make(<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01" />);
export const SlideshowIcon = make(<><rect x="3" y="5" width="18" height="12" rx="2" /><path d="M10 9v4l3.5-2z" fill="currentColor" stroke="none" /><path d="M8 21h8" /></>);
export const ShareIcon = make(<><path d="M10 14 20 4M14 4h6v6" /><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" /></>);
export const PrintIcon = make(<><path d="M7 9V4h10v5" /><rect x="4" y="9" width="16" height="7" rx="1.5" /><path d="M7 14h10v6H7z" /></>);
export const CopyIcon = make(<><rect x="8" y="8" width="12" height="12" rx="2" /><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3" /></>);
export const SelectIcon = make(<><rect x="4" y="4" width="16" height="16" rx="3" /><path d="m8.5 12 2.5 2.5 4.5-5" /></>);
export const DragIcon = make(<path d="M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01" strokeWidth="3" />);
export const LinkIcon = make(<><path d="M10 14a4 4 0 0 0 5.66 0l3-3a4 4 0 0 0-5.66-5.66L11.5 6.8" /><path d="M14 10a4 4 0 0 0-5.66 0l-3 3a4 4 0 0 0 5.66 5.66l1.5-1.46" /></>);
export const PromptIcon = make(<><path d="m4 20 10-10" /><path d="m13 7 1-3 1 3 3 1-3 1-1 3-1-3-3-1z" /><path d="M18.5 14.5 19 13l.5 1.5L21 15l-1.5.5L19 17l-.5-1.5L17 15z" /></>);
export const PaletteIcon = make(<><path d="M12 3a9 9 0 1 0 0 18c1.1 0 1.7-.9 1.4-1.8-.4-1.2.4-2.2 1.6-2.2H17a4 4 0 0 0 4-4c0-5.5-4-10-9-10z" /><circle cx="7.5" cy="11" r="1" fill="currentColor" /><circle cx="10.5" cy="7" r="1" fill="currentColor" /><circle cx="15" cy="7.5" r="1" fill="currentColor" /></>);

export function Logo() {
  return (
    <span className="logo-mark" aria-hidden>
      <svg width="22" height="22" viewBox="0 0 32 32">
        <path d="M6 12V6h6M20 6h6v6M26 20v6h-6M12 26H6v-6" stroke="currentColor" strokeWidth="3" fill="none" strokeLinecap="round" />
      </svg>
    </span>
  );
}
