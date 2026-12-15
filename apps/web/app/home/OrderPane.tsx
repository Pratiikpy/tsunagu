import Link from "next/link";
import { formatAmount, MAX_HOLD_DAYS } from "@tsunagu/core";
import type { CampaignView } from "@/lib/campaigns";
import { ICONS as DB } from "../_boards/S_DeskBuilder";
import { AmountBar } from "../_ui/AmountBar";
import { LocalTime } from "../_ui/LocalTime";
import { Svg } from "../_ui/Svg";
import { Thread } from "../_ui/Thread";

/**
 * A running group order or goal in the builder's middle pane (board S_DeskBuilder). Its terms are
 * shown, not edited: people already hold money against them, so they are fixed once published.
 */
export function OrderPane({ order, split }: { order: CampaignView; split: Array<{ name: string; percent: number }> }) {
  const goal = order.kind === "goal" && order.targetAmount;
  const price = formatAmount(BigInt(order.unitPrice), order.assetId);
  return (
    <div className="pane-form order-pane" data-testid="builder-order-pane">
      <div className="form-field"><span>Name</span><div className="pane-value">{order.title}</div></div>
      <div className="pane-two">
        <div className="form-field">
          <span>{goal ? "Shares from" : "Price per person"}</span>
          <div className="pane-value">{price}</div>
          <span className="pane-hint">Fixed once published</span>
        </div>
        <div className="form-field">
          <span>{goal ? "Goal" : "People needed"}</span>
          <div className="pane-value">{goal ? formatAmount(BigInt(order.targetAmount ?? "0"), order.assetId) : <>{order.target}<span className="pane-unit">people</span></>}</div>
          <span className="pane-hint">{goal ? `${formatAmount(BigInt(order.heldAmount), order.assetId)} held so far` : `${order.joined} ${order.joined === 1 ? "has" : "have"} joined`}</span>
        </div>
      </div>
      {goal ? <AmountBar held={BigInt(order.heldAmount)} target={BigInt(order.targetAmount ?? "0")} /> : <span className="pane-thread"><Thread joined={order.joined} target={order.target} /></span>}
      <div className="form-field">
        <span>Closes</span>
        <div className="pane-value"><LocalTime iso={order.deadline} style="weekdayDateTime" /></div>
        <span className="pane-hint">Money is held until then, and never longer than {MAX_HOLD_DAYS} days from opening.</span>
      </div>
      <div className="pane-note">
        <span className="pane-note-icon"><Svg svg={DB[27]} /></span>
        <div><strong>{goal ? "Everyone's money goes back if it isn't reached" : "Everyone's money goes back if it doesn't fill"}</strong>
          <span>Always on. {goal ? "If the goal isn't reached by the close" : `If ${order.target} haven't joined by the close`}, your pocket returns everyone&apos;s money the next time you open Tsunagu; if you don&apos;t, it goes back by itself a few days later, when the holds end.</span></div>
      </div>
      {split.length > 0 && (
        <div className="form-field">
          <span>Split with collaborators</span>
          <div className="pane-split"><Svg svg={DB[28]} /><span>{split.map((r) => `${r.name} ${r.percent}%`).join(" · ")}</span><span className="sub">paid after it fills</span></div>
        </div>
      )}
      <div className="pane-actions">
        {/* The action the order is waiting for, named (creator audit P1-6): a full order refunds itself unless she confirms. */}
        {order.status === "filled"
          ? <Link href={`/home/orders/${order.id}`} className="btn press" data-testid="builder-open-order">Confirm and charge everyone</Link>
          : <Link href={`/home/orders/${order.id}`} className="btn press" data-testid="builder-open-order">{order.status === "open" ? (goal ? "See supporters and share" : "See who joined and share") : "See how it ended"}</Link>}
      </div>
      {order.status === "filled" && <p className="hint" data-testid="builder-confirm-by">{goal ? "Reached" : "Full"}: confirm by <LocalTime iso={order.deadline} style="weekdayDateTime" />, or everyone&apos;s money goes back to them.</p>}
      <p className="hint">Group orders and goals can&apos;t be changed once published: people hold money against these terms.</p>
    </div>
  );
}
