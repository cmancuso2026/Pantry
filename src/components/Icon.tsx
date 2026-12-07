/**
 * Renders an icon from the legacy ICONS set (SVG path markup carried over as-is,
 * stored in the Icon table, managed only by the Owner — never user-submitted).
 */
export function Icon({ paths, width = 1.6, className }: { paths: string | undefined; width?: number; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={width}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
      dangerouslySetInnerHTML={{ __html: paths ?? "" }}
    />
  );
}

export const CheckIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M5 12l5 5 9-10" />
  </svg>
);
