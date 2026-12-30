/** A match score out of five: the number, and five ticks filled to that amount. */
export function Score({ value, large = false }: { value: number; large?: boolean }) {
  const skipped = value === 0;
  return (
    <span
      className={`inline-grid shrink-0 ${large ? 'gap-1.5' : 'gap-1'}`}
      role="img"
      aria-label={skipped ? 'Ruled out' : `Match ${value.toFixed(1)} out of 5`}
    >
      <span
        className={`font-bold ${large ? 'text-[44px] leading-none tracking-[-0.03em]' : 'text-[17px] leading-none'} ${skipped ? 'text-muted' : ''}`}
      >
        {skipped ? 'No' : value.toFixed(1)}
      </span>
      <span className={`flex ${large ? 'gap-1' : 'gap-[2px]'}`}>
        {[0, 1, 2, 3, 4].map((i) => (
          <span
            key={i}
            className={`overflow-hidden rounded-[2px] bg-sunk ${large ? 'h-1.5 w-4' : 'h-[3px] w-[5px]'}`}
          >
            <span
              className="block h-full bg-accent"
              style={{ width: `${Math.max(0, Math.min(1, value - i)) * 100}%` }}
            />
          </span>
        ))}
      </span>
    </span>
  );
}
