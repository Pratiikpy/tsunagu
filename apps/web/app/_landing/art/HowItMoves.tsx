import { Bunny, C, Card, Cat, Coin, Heart, Knot, Pill, Scene, Star, Thread, Twinkle } from "./kit";
import { MotionFigure } from "./MotionFigure";

/**
 * The landing page's "how it works" in a few seconds (PLAN 10.5): a fan taps Pay, the coin runs
 * along the red thread over Fiber into the creator's page, and a thank-you comes back. The loop is
 * CSS only (art.css, `hw-*`). Without motion the scene is drawn as its summary: the coin on the
 * thread, the payment landed and the thank-you shown, so the still frame tells the same story.
 */
const CAPTIONS = [
  { n: 1, title: "A fan taps Pay", body: "On your page, from their own pocket. The price and fee are shown first." },
  { n: 2, title: "It moves over Fiber", body: "Straight to your pocket, usually in a few seconds. Nobody holds it on the way." },
  { n: 3, title: "You get it, they get a thank-you", body: "You both get a receipt, and a tip's note can appear on your thank-you wall." },
] as const;

export function HowItMoves() {
  return (
    <MotionFigure label="How a payment moves">
      <div className="hw-stage">
        <Scene id="hw" w={640} h={330} wave={C.sakuraLight} className="hw-scene"
          label="A fan bunny taps Pay on her phone. A coin runs along the red thread through the Fiber knot into the cat's page, which shows plus 5 CKB, a paid stamp, and a thank-you with hearts.">
          <Star x={60} y={52} /><Twinkle x={250} y={56} /><Twinkle x={600} y={286} delay={1.2} /><Star x={330} y={292} s={0.8} fill={C.sakuraLight} />
          <Thread d="M225 175C290 90 365 90 430 175" />
          <Knot x={328} y={104} s={0.85} />
          <Pill x={296} y={136} w={64} text="Fiber" fill={C.fujiLight} />
          <Bunny x={26} y={130} s={1.2} paw="right" face="happy" bob={0} />
          <g transform="translate(146 120) rotate(-6 35 58)">
            <rect width={74} height={118} rx={15} fill={C.ink} />
            <rect x={6} y={8} width={62} height={102} rx={10} fill={C.washi} />
            <text x={37} y={36} textAnchor="middle" fontSize={11} fill={C.sub} className="art-text">Tip Hana</text>
            <text x={37} y={58} textAnchor="middle" fontSize={15} fill={C.ink} className="art-text">5 CKB</text>
            <g className="hw-btn">
              <rect x={12} y={72} width={50} height={24} rx={11} fill={C.sakura} stroke={C.ink} strokeWidth={2} />
              <text x={37} y={88} textAnchor="middle" fontSize={11.5} fill={C.ink} className="art-text">Pay</text>
            </g>
            <circle cx={37} cy={84} r={16} fill="none" stroke={C.akane} strokeWidth={3} className="hw-tap" />
          </g>
          <g className="hw-coin"><Coin x={0} y={0} r={15} label="5" /></g>
          <Cat x={514} y={96} s={1.05} face="happy" bob={0.6} />
          <Card x={420} y={158} w={112} h={122} r={18}>
            <circle cx={24} cy={24} r={11} fill={C.yuzuLight} stroke={C.ink} strokeWidth={2} />
            <text x={42} y={29} fontSize={13} fill={C.ink} className="art-text">Hana</text>
            <path d="M14 46h84" stroke={C.ink} strokeWidth={1.4} opacity={0.2} />
            <g className="hw-plus">
              <rect x={14} y={56} width={84} height={26} rx={13} fill={C.matchaLight} stroke={C.ink} strokeWidth={2} />
              <text x={56} y={74} textAnchor="middle" fontSize={13} fill={C.ink} className="art-text">+5 CKB</text>
            </g>
            <text x={14} y={104} fontSize={10.5} fill={C.sub} className="art-text-ja">Receipt ready</text>
          </Card>
          <g transform="translate(548 262)">
            <g className="hw-seal">
              <circle r={22} fill={C.white} stroke={C.seal} strokeWidth={2.4} />
              <circle r={18} fill="none" stroke={C.seal} strokeWidth={1.2} />
              <text y={-1} textAnchor="middle" fontSize={10} fill={C.seal} className="art-text">Paid</text>
              <text y={12} textAnchor="middle" fontSize={9} fill={C.seal} className="art-text-ja">済</text>
            </g>
          </g>
          <g className="hw-thanks">
            <Card x={444} y={24} w={170} h={50} r={20} fill={C.sakuraLight} shadow={3}>
              <text x={85} y={22} textAnchor="middle" fontSize={13} fill={C.ink} className="art-text">Thank you!</text>
              <text x={85} y={39} textAnchor="middle" fontSize={11} fill={C.sub} className="art-text-ja">ありがとう</text>
            </Card>
            <path d="M520 72l8 16 6-16" fill={C.sakuraLight} stroke={C.ink} strokeWidth={2} strokeLinejoin="round" />
          </g>
          <Heart x={426} y={44} s={0.9} className="hw-heart" />
          <Heart x={612} y={102} s={0.8} fill={C.akane} className="hw-heart hw-heart-2" />
        </Scene>
      </div>
      <ol className="hw-steps">
        {CAPTIONS.map((c) => (
          <li key={c.n} className={`hw-step hw-step-${c.n}`}>
            <span className="hw-step-n display" aria-hidden="true">{c.n}</span>
            <div><strong>{c.title}</strong><span>{c.body}</span></div>
          </li>
        ))}
      </ol>
    </MotionFigure>
  );
}
