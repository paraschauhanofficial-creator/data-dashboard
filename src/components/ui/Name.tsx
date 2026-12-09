// A project or client name that may be very long: wraps to two lines at most,
// full text on hover. Use inside a container with min-w-0.
export default function Name({
  text,
  className = "",
  fallback = "—",
}: {
  text?: string | null;
  className?: string;
  fallback?: string;
}) {
  return (
    <span title={text || undefined} className={`name-2 ${className}`}>
      {text || fallback}
    </span>
  );
}
