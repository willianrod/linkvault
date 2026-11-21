const p = { width: 22, height: 22, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;
export const IcLibrary = () => <svg {...p}><rect x="3" y="3" width="7.5" height="7.5" rx="1.5" /><rect x="13.5" y="3" width="7.5" height="7.5" rx="1.5" /><rect x="3" y="13.5" width="7.5" height="7.5" rx="1.5" /><rect x="13.5" y="13.5" width="7.5" height="7.5" rx="1.5" /></svg>;
export const IcPlus = () => <svg {...p}><path d="M12 5v14M5 12h14" /></svg>;
export const IcUser = () => <svg {...p}><circle cx="12" cy="8" r="4" /><path d="M4 21c1-4 4.5-6 8-6s7 2 8 6" /></svg>;
export const IcSearch = () => <svg {...p} width={18} height={18}><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>;
export const IcStar = ({ on }: { on?: boolean }) => <svg {...p} width={18} height={18} fill={on ? 'currentColor' : 'none'}><path d="m12 3 2.7 5.6 6.1.8-4.5 4.2 1.1 6-5.4-3-5.4 3 1.1-6L3.2 9.4l6.1-.8z" /></svg>;
export const IcBack = () => <svg {...p}><path d="m15 5-7 7 7 7" /></svg>;
export const IcExternal = () => <svg {...p} width={16} height={16}><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" /></svg>;
export const IcX = () => <svg {...p} width={16} height={16}><path d="M6 6l12 12M18 6 6 18" /></svg>;
