/** Progress toward a goal (design board F_Goal): a thread-red bar from what is held to the target. */
export function AmountBar({ held, target }: { held: bigint; target: bigint }) {
  const pct = target > 0n ? Number((held * 1000n) / target) / 10 : 0;
  return (
    <div className="amount-bar" role="img" aria-label={`${Math.min(100, pct).toFixed(0)}% of the goal`}>
      <div style={{ width: `${Math.min(100, pct)}%` }} />
    </div>
  );
}
