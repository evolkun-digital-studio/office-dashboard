/** Office mark: an open "O" with a dot, on a dodger-blue tile. */
export function LogoMark({ size = 36, tile = "brand" }: { size?: number; tile?: "brand" | "glass" }) {
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center rounded-[10px] ${
        tile === "glass" ? "bg-white/18 ring-1 ring-white/30" : "bg-gradient-to-b from-[#1E90FF] to-[#1873CC]"
      }`}
      style={{ width: size, height: size }}
      aria-hidden
    >
      <svg viewBox="0 0 64 64" width={size * 0.72} height={size * 0.72}>
        <path d="M32 18a14 14 0 1 0 14 14" fill="none" stroke="#fff" strokeWidth="6.5" strokeLinecap="round" />
        <circle cx="44.5" cy="19.5" r="5" fill="#fff" />
      </svg>
    </span>
  );
}

/** Mark + word. */
export function Logo({ size = 32, className = "" }: { size?: number; className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2.5 ${className}`}>
      <LogoMark size={size} />
      <span className="text-[17px] font-semibold tracking-[-0.01em]">Office</span>
    </span>
  );
}
