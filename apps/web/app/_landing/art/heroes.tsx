import type { ReactNode } from "react";
import { Bot, Bunny, C, Card, Cat, Coin, Drop, Heart, Knot, Pill, Pocket, Scene, Seal, Sprout, Star, Thread, Twinkle } from "./kit";

/**
 * One picture per page of the public site, each telling that page's idea at a glance with the
 * board's cast. Names and amounts in them are examples, like the rest of the site.
 */

/** Text drawn inside a scene, in the display face. */
function T({ x, y, size = 13, fill = C.ink, anchor = "start", children }: { x: number; y: number; size?: number; fill?: string; anchor?: "start" | "middle" | "end"; children: ReactNode }) {
  return <text x={x} y={y} fontSize={size} fill={fill} textAnchor={anchor} className="art-text">{children}</text>;
}

/** A phone held up: an ink frame round a washi screen. */
function Phone({ x, y, w = 58, h = 94, rot = 0, children }: { x: number; y: number; w?: number; h?: number; rot?: number; children?: ReactNode }) {
  return (
    <Card x={x} y={y} w={w} h={h} r={13} fill={C.ink} shadow={0} rot={rot}>
      <rect x={5} y={8} width={w - 10} height={h - 16} rx={9} fill={C.washi} />
      {children}
    </Card>
  );
}

/** The cross-chain bolt, for Lightning. */
function Bolt({ x, y, s = 1 }: { x: number; y: number; s?: number }) {
  return <path transform={`translate(${x} ${y}) scale(${s})`} d="M3 -15L-9 2h8l-4 13 13-18h-8z" fill={C.bolt} stroke={C.ink} strokeWidth={2 / s} strokeLinejoin="round" />;
}

export function HowItWorksArt() {
  return (
    <Scene id="hero-how" wave={C.fujiLight}
      label="The bunny pays from her phone, and the coin runs along the red thread, through the Fiber Network, straight into the cat's own locked pocket.">
      <Star x={70} y={58} /><Star x={214} y={48} s={0.8} fill={C.sakuraLight} />
      <Twinkle x={150} y={96} /><Twinkle x={512} y={196} delay={1.2} />
      <Thread d="M176 246C240 120 340 120 414 262" />
      <Bunny x={30} y={152} s={1.35} paw="both" bob={0} />
      <Phone x={118} y={196} rot={-10}>
        <Heart x={29} y={30} s={0.9} />
        <rect x={10} y={52} width={38} height={18} rx={9} fill={C.sakura} stroke={C.ink} strokeWidth={2} />
        <T x={29} y={65} size={10} anchor="middle">Pay</T>
      </Phone>
      <Coin x={254} y={160} r={16} label="5" className="art-float" />
      <Knot x={326} y={152} s={0.95} />
      <Pill x={294} y={186} w={64} text="Fiber" fill={C.fujiLight} />
      <Cat x={398} y={104} s={1.2} face="dots" bob={0.6} />
      <Pocket x={384} y={214} s={1.35} />
      <Seal x={490} y={68} en="Direct" ja="直接" />
    </Scene>
  );
}

const ROWS = [
  { text: "Shop", fill: C.sakuraLight }, { text: "Group order", fill: C.yuzuLight }, { text: "Ask", fill: C.matchaLight },
  { text: "Tip jar", fill: C.fujiLight }, { text: "Settle up", fill: C.drop },
] as const;

export function UsesArt() {
  return (
    <Scene id="hero-uses" wave={C.yuzuLight}
      label="One page on a phone with five blocks, shop, group order, ask, tip jar and settle up, and the bunny, the cat, the sprout and the drop each tied to it by the red thread.">
      <Thread d="M112 106C150 120 170 140 206 150" dashed /><Thread d="M140 262C170 250 186 236 206 226" dashed />
      <Thread d="M428 96C400 120 380 130 356 140" dashed /><Thread d="M424 256C400 250 380 236 356 226" dashed />
      <Card x={204} y={26} w={152} h={316} r={26} fill={C.ink} shadow={0}>
        <rect x={8} y={8} width={136} height={300} rx={20} fill={C.washi} />
        <circle cx={76} cy={34} r={16} fill={C.yuzuLight} stroke={C.ink} strokeWidth={2} />
        {ROWS.map((r, i) => (
          <g key={r.text} transform={`translate(16 ${62 + i * 46})`}>
            <rect width={120} height={36} rx={12} fill={r.fill} stroke={C.ink} strokeWidth={2} />
            <circle cx={18} cy={18} r={7} fill={C.white} stroke={C.ink} strokeWidth={1.6} />
            <T x={32} y={23} size={12}>{r.text}</T>
          </g>
        ))}
      </Card>
      <Bunny x={268} y={24} s={0.3} bow={false} face="dots" />
      <Drop x={30} y={40} s={0.9} bob={0.3} />
      <Bunny x={30} y={196} s={1.1} paw="right" bob={0} />
      <Cat x={414} y={36} s={1.0} face="dots" bob={0.8} />
      <Sprout x={420} y={200} s={1.0} face="happy" bob={1.2} />
      <Star x={180} y={326} s={0.9} /><Twinkle x={392} y={330} delay={0.8} /><Twinkle x={170} y={34} />
    </Scene>
  );
}

function QrCard({ x, y }: { x: number; y: number }) {
  const finder = (fx: number, fy: number) => (
    <g key={`${fx}-${fy}`}>
      <rect x={fx} y={fy} width={16} height={16} rx={3} fill="none" stroke={C.ink} strokeWidth={2.4} />
      <rect x={fx + 5} y={fy + 5} width={6} height={6} rx={1} fill={C.ink} />
    </g>
  );
  return (
    <Card x={x} y={y} w={66} h={78} r={12} rot={-6}>
      {finder(9, 9)}{finder(41, 9)}{finder(9, 41)}
      {[[33, 12], [30, 28], [40, 34], [50, 46], [36, 48], [46, 56], [28, 40]].map(([qx, qy]) => <rect key={`${qx}-${qy}`} x={qx} y={qy} width={5} height={5} fill={C.ink} />)}
      <T x={33} y={72} size={8.5} anchor="middle">Scan to pay</T>
    </Card>
  );
}

export function SellingArt() {
  const stripes = Array.from({ length: 16 }, (_, i) => i);
  return (
    <Scene id="hero-selling" wave={C.sakuraLight}
      label="The cat runs a market stall with washi tape and sticker sheets, two left in stock, and a QR code to pay. The bunny brings a coin, and the sale is stamped sold.">
      <rect x={160} y={92} width={10} height={140} fill={C.washiDeep} stroke={C.ink} strokeWidth={2} />
      <rect x={450} y={92} width={10} height={140} fill={C.washiDeep} stroke={C.ink} strokeWidth={2} />
      <g>
        <rect x={150} y={60} width={320} height={38} rx={10} fill={C.white} />
        {stripes.filter((i) => i % 2 === 0).map((i) => <rect key={i} x={150 + i * 20} y={60} width={20} height={38} fill={C.sakura} />)}
        <rect x={150} y={60} width={320} height={38} rx={10} fill="none" stroke={C.ink} strokeWidth={2.5} />
        {Array.from({ length: 8 }, (_, i) => (
          <path key={i} d={`M${150 + i * 40} 96a20 20 0 0040 0z`} fill={i % 2 === 0 ? C.sakura : C.white} stroke={C.ink} strokeWidth={2.5} strokeLinejoin="round" />
        ))}
      </g>
      <Card x={250} y={18} w={120} h={30} r={10} fill={C.washi}><T x={60} y={20} size={12.5} anchor="middle">Hana&apos;s shop</T></Card>
      <Cat x={250} y={122} s={1.2} face="happy" bob={0} />
      <Card x={150} y={222} w={320} h={86} r={14} fill={C.washiDeep}>
        <path d="M20 40h280M20 62h280" stroke={C.ink} strokeWidth={1.4} opacity={0.25} />
      </Card>
      <ellipse cx={278} cy={224} rx={9} ry={7} fill={C.yuzuLight} stroke={C.ink} strokeWidth={2.2} />
      <ellipse cx={342} cy={224} rx={9} ry={7} fill={C.yuzuLight} stroke={C.ink} strokeWidth={2.2} />
      <g>
        <circle cx={202} cy={206} r={18} fill={C.sakura} stroke={C.ink} strokeWidth={2.5} />
        <circle cx={202} cy={206} r={7} fill={C.washi} stroke={C.ink} strokeWidth={2} />
      </g>
      <Card x={386} y={180} w={52} h={42} r={8} fill={C.fujiLight}><Star x={26} y={22} s={0.9} /></Card>
      <Pill x={380} y={146} w={68} text="2 left" fill={C.yuzuLight} size={11.5} />
      <QrCard x={112} y={110} />
      <Bunny x={22} y={224} s={1.05} paw="right" bob={0.5} />
      <Coin x={122} y={318} r={15} label="7" className="art-float" />
      <Seal x={506} y={312} r={30} en="Sold" ja="売約" rot={8} />
      <Twinkle x={500} y={70} /><Star x={60} y={64} s={0.9} />
    </Scene>
  );
}

export function GroupOrdersArt() {
  return (
    <Scene id="hero-group" wave={C.yuzuLight}
      label="Four friends linked by the red thread around a group order that needs six. Two places are still open, and everyone's money is stamped held until it fills.">
      <Thread d="M72 248C60 170 84 140 110 148S190 80 222 92S318 76 338 92" />
      <Thread d="M338 92S430 104 452 124S492 200 486 236" dashed />
      <Bunny x={40} y={196} s={0.64} face="happy" bob={0} />
      <Cat x={78} y={92} s={0.64} face="happy" bob={0.4} />
      <Sprout x={190} y={36} s={0.64} face="happy" bob={0.8} />
      <Drop x={306} y={34} s={0.64} face="happy" bob={1.2} />
      {([[452, 124], [486, 236]] as const).map(([cx, cy]) => (
        <g key={cx}>
          <circle cx={cx} cy={cy} r={28} fill={C.white} stroke={C.ink} strokeWidth={2.2} strokeDasharray="5 5" />
          <path d={`M${cx - 8} ${cy}h16M${cx} ${cy - 8}v16`} stroke={C.ink} strokeWidth={2.6} strokeLinecap="round" />
        </g>
      ))}
      <Card x={164} y={164} w={228} h={150} r={22}>
        <T x={20} y={34} size={16}>Group order</T>
        <text x={20} y={56} fontSize={12} fill={C.sub} className="art-text-ja">Fan zine · 35 CKB each</text>
        <rect x={20} y={74} width={188} height={18} rx={9} fill={C.washi} stroke={C.ink} strokeWidth={2} />
        <rect x={21} y={75} width={124} height={16} rx={8} fill={C.matcha} />
        <path d="M145 75v16" stroke={C.ink} strokeWidth={2} />
        <T x={20} y={124} size={13}>4 of 6 joined</T>
        <T x={208} y={124} size={11} anchor="end" fill={C.sub}>2 days left</T>
      </Card>
      <Seal x={442} y={318} r={32} en="Held" ja="預かり" rot={-10} />
      <Star x={512} y={52} s={0.9} /><Twinkle x={130} y={330} delay={0.6} />
    </Scene>
  );
}

export function RepliesArt() {
  return (
    <Scene id="hero-replies" wave={C.matchaLight}
      label="The bunny asks a question and her coin is locked while she waits. The drop writes the answer at her desk before the clock runs out, and it is stamped on time.">
      <Thread d="M150 290C220 330 300 320 360 252" />
      <Card x={34} y={36} w={112} h={86} r={26}>
        <path d="M36 84l-6 22 26-20" fill={C.white} stroke={C.ink} strokeWidth={2.5} strokeLinejoin="round" />
        <rect x={30} y={78} width={30} height={7} fill={C.white} />
        <T x={56} y={64} size={46} anchor="middle">?</T>
      </Card>
      <Bunny x={36} y={170} s={1.15} paw="right" face="dots" bob={0} />
      <g>
        <Coin x={186} y={300} r={17} />
        <path d="M176 278v-6a10 10 0 0120 0v6" fill="none" stroke={C.ink} strokeWidth={2.6} strokeLinecap="round" />
        <rect x={172} y={276} width={28} height={10} rx={3} fill={C.white} stroke={C.ink} strokeWidth={2} />
      </g>
      <g transform="translate(296 92)">
        <circle r={36} fill={C.white} stroke={C.ink} strokeWidth={2.5} />
        {Array.from({ length: 12 }, (_, i) => {
          const a = (i * Math.PI) / 6;
          return <path key={i} d={`M${Math.sin(a) * 27} ${-Math.cos(a) * 27}L${Math.sin(a) * 31} ${-Math.cos(a) * 31}`} stroke={C.ink} strokeWidth={i % 3 === 0 ? 2.6 : 1.4} strokeLinecap="round" />;
        })}
        <path d="M0 0V-20M0 0L13 7" stroke={C.ink} strokeWidth={3} strokeLinecap="round" />
        <circle r={3.5} fill={C.akane} />
        <path d="M-22 -36a10 10 0 0114 -4M22 -36a10 10 0 00-14 -4" fill={C.yuzu} stroke={C.ink} strokeWidth={2.2} strokeLinecap="round" />
      </g>
      <Drop x={392} y={112} s={1.15} face="dots" paw="left" bob={0.5} />
      <rect x={350} y={252} width={10} height={60} fill={C.washiDeep} stroke={C.ink} strokeWidth={2} />
      <rect x={500} y={252} width={10} height={60} fill={C.washiDeep} stroke={C.ink} strokeWidth={2} />
      <Card x={330} y={230} w={200} h={26} r={10} fill={C.washiDeep} shadow={3} />
      <Card x={352} y={188} w={84} h={52} r={8} rot={-6}>
        <path d="M12 16h56M12 27h48M12 38h34" stroke={C.ink} strokeWidth={2} strokeLinecap="round" opacity={0.6} />
      </Card>
      <path d="M440 190l26-34 7 5-26 34-9 3z" fill={C.yuzu} stroke={C.ink} strokeWidth={2.2} strokeLinejoin="round" />
      <Seal x={238} y={196} r={31} en="On time" ja="期限内" rot={-8} />
      <Star x={500} y={60} s={0.9} /><Twinkle x={200} y={60} />
    </Scene>
  );
}

export function TipsArt() {
  return (
    <Scene id="hero-tips" wave={C.fujiLight}
      label="The bunny tosses hearts and coins into the cat's tip jar. A monthly member card sits above, and the red thread carries a share of the jar to the sprout who helped.">
      <Thread d="M320 268C380 320 440 320 478 296" />
      <Card x={40} y={34} w={150} h={88} r={16} fill={C.fujiLight} rot={-6}>
        <Star x={28} y={30} s={1.1} fill={C.yuzu} />
        <T x={48} y={36} size={15}>Member</T>
        <text x={48} y={56} fontSize={12} fill={C.sub} className="art-text-ja">every month</text>
        <rect x={18} y={66} width={114} height={8} rx={4} fill={C.white} stroke={C.ink} strokeWidth={1.6} />
      </Card>
      <Bunny x={26} y={196} s={1.05} paw="right" bob={0} />
      <Heart x={146} y={176} s={1.1} className="art-float" />
      <Coin x={180} y={130} r={11} className="art-float" />
      <Heart x={214} y={108} s={0.9} fill={C.akane} className="art-float" />
      <g>
        <rect x={198} y={168} width={124} height={144} rx={36} fill={C.white} stroke={C.ink} strokeWidth={2.5} />
        <rect x={198} y={168} width={124} height={144} rx={36} fill={C.drop} opacity={0.45} />
        <rect x={210} y={150} width={100} height={22} rx={7} fill={C.sakura} stroke={C.ink} strokeWidth={2.5} />
        <rect x={222} y={192} width={76} height={24} rx={8} fill={C.yuzuLight} stroke={C.ink} strokeWidth={2} />
        <T x={260} y={209} size={12} anchor="middle">Tips</T>
        <Coin x={236} y={280} r={14} /><Coin x={280} y={286} r={13} /><Heart x={262} y={246} s={1.1} /><Coin x={292} y={244} r={10} />
      </g>
      <Cat x={348} y={140} s={1.1} face="happy" bob={0.6} />
      <Pill x={376} y={108} w={56} text="80%" fill={C.yuzuLight} />
      <Sprout x={456} y={246} s={0.78} face="happy" bob={1} />
      <Pill x={470} y={216} w={56} text="20%" fill={C.matchaLight} />
      <Twinkle x={514} y={72} /><Star x={460} y={50} s={0.9} fill={C.sakuraLight} />
    </Scene>
  );
}

export function SettleUpArt() {
  return (
    <Scene id="hero-settle" wave={C.drop}
      label="Four friends around a low table after a trip, with the shared bill divided by four. Coins pass across the table until everyone is even.">
      <Bunny x={40} y={190} s={1.05} face="happy" bob={0} />
      <Cat x={158} y={150} s={1.05} face="dots" bob={0.4} />
      <Sprout x={300} y={150} s={1.05} face="happy" bob={0.8} />
      <Drop x={412} y={186} s={1.05} face="dots" bob={1.2} />
      <ellipse cx={280} cy={310} rx={236} ry={50} fill={C.ink} />
      <ellipse cx={280} cy={304} rx={236} ry={50} fill={C.washiDeep} stroke={C.ink} strokeWidth={2.5} />
      <Card x={222} y={262} w={116} h={78} r={10} rot={-4}>
        <T x={58} y={22} size={11.5} anchor="middle">Trip to Nara</T>
        <path d="M14 32h88M14 42h70" stroke={C.ink} strokeWidth={1.6} strokeLinecap="round" opacity={0.45} />
        <T x={58} y={66} size={18} anchor="middle">÷ 4</T>
      </Card>
      <Thread d="M150 304C170 280 196 280 214 292" dashed /><Thread d="M346 292C366 280 392 280 410 304" dashed />
      <Coin x={128} y={306} r={14} className="art-float" />
      <Coin x={432} y={306} r={14} className="art-float" />
      <Seal x={496} y={84} r={32} en="Even" ja="精算" rot={8} />
      <Star x={72} y={66} /><Twinkle x={250} y={60} /><Twinkle x={400} y={96} delay={1} />
    </Scene>
  );
}

export function FeesArt() {
  return (
    <Scene id="hero-fees" wave={C.yuzuLight}
      label="A coin worth 100 is paid. 99 goes along the red thread into the cat's pocket and a crumb of 1 goes to the knot as the fee. The calendar shows no monthly fee.">
      <Thread d="M246 206C300 214 330 262 386 270" />
      <Thread d="M222 132C240 96 268 80 296 76" dashed />
      <Coin x={168} y={196} r={78} label="100" />
      <Knot x={304} y={66} s={0.9} />
      <Pill x={330} y={50} w={88} text="1 · the fee" fill={C.white} size={11.5} />
      <Pill x={250} y={292} w={118} text="99 · to you" fill={C.matchaLight} size={12} />
      <Cat x={400} y={108} s={1.1} face="happy" bob={0} />
      <Pocket x={384} y={196} s={1.3} lock={false} />
      <Card x={34} y={296} w={156} h={52} r={12}>
        <rect x={0} y={0} width={156} height={14} rx={12} fill={C.sakura} />
        <rect x={0} y={7} width={156} height={7} fill={C.sakura} />
        <path d="M0 14h156" stroke={C.ink} strokeWidth={2} />
        <T x={78} y={39} size={12.5} anchor="middle">Monthly fee: 0</T>
      </Card>
      <Seal x={500} y={64} r={30} en="Fair" ja="明朗" rot={-8} />
      <Twinkle x={60} y={70} /><Star x={120} y={44} s={0.85} fill={C.sakuraLight} />
    </Scene>
  );
}

const TERMINAL = [
  { text: "GET /api/x/hana", fill: C.washi },
  { text: "← 402 · pay 0.1 CKB", fill: C.yuzu },
  { text: "send_payment ✓", fill: C.washi },
  { text: "GET + preimage", fill: C.washi },
  { text: "← 200 · the answer", fill: C.matcha },
] as const;

export function DevelopersArt() {
  return (
    <Scene id="hero-dev" wave={C.fujiLight}
      label="A little robot app pays 0.1 CKB per request. Its terminal shows a 402 with an invoice, the payment from its own Fiber node, and then a 200 with the answer from the cat's page.">
      <Thread d="M200 268C260 310 330 300 352 246" />
      <Card x={206} y={44} w={318} h={196} r={18} fill={C.ink} shadow={5}>
        {[C.sakura, C.yuzu, C.matcha].map((f, i) => <circle key={f} cx={22 + i * 18} cy={20} r={6} fill={f} />)}
        {TERMINAL.map((l, i) => (
          <text key={l.text} x={20} y={60 + i * 28} fontSize={14} fill={l.fill} className="art-mono">{l.text}</text>
        ))}
      </Card>
      <Bot x={34} y={140} s={1.3} face="dots" bob={0} />
      <Coin x={186} y={272} r={18} label="0.1" className="art-float" />
      <Pill x={50} y={70} w={104} text="HTTP 402" fill={C.yuzuLight} size={12.5} />
      <Cat x={430} y={238} s={0.92} face="happy" bob={0.6} />
      <Star x={60} y={330} s={0.9} /><Twinkle x={180} y={50} /><Twinkle x={380} y={300} delay={1.1} />
    </Scene>
  );
}

const QUESTIONS = ["How fast does it land?", "What if I lose my phone?", "What does it cost?"] as const;

export function HelpArt() {
  return (
    <Scene id="hero-help" wave={C.sakuraLight}
      label="The bunny wonders with a big question mark, and a stack of answer cards opens beside her, one already showing its answer, while the sprout looks on.">
      <Card x={40} y={34} w={136} h={96} r={28}>
        <path d="M54 94l-6 24 28-22" fill={C.white} stroke={C.ink} strokeWidth={2.5} strokeLinejoin="round" />
        <rect x={48} y={88} width={32} height={7} fill={C.white} />
        <T x={68} y={72} size={52} anchor="middle">?</T>
      </Card>
      <Bunny x={44} y={168} s={1.3} face="wow" paw="both" bob={0} />
      {QUESTIONS.map((q, i) => (
        <Card key={q} x={240} y={50 + i * 78} w={280} h={58} r={18} fill={i === 1 ? C.sakuraLight : C.white}>
          <circle cx={28} cy={29} r={13} fill={C.white} stroke={C.ink} strokeWidth={2} />
          <path d={i === 1 ? "M22 29h12" : "M22 29h12M28 23v12"} stroke={C.ink} strokeWidth={2.4} strokeLinecap="round" />
          <T x={50} y={34} size={13}>{q}</T>
        </Card>
      ))}
      <Sprout x={446} y={272} s={0.76} face="happy" bob={0.7} />
      <Seal x={196} y={306} r={30} en="Ask" ja="相談" rot={-6} />
      <Star x={214} y={40} s={0.9} /><Twinkle x={530} y={34} /><Twinkle x={340} y={320} delay={0.9} />
    </Scene>
  );
}

export function LightningArt() {
  const posts = [0.1, 0.3, 0.5, 0.7, 0.9].map((t) => ({ x: 196 + 168 * t, y: 284 - 196 * t * (1 - t) }));
  return (
    <Scene id="hero-lightning" wave={C.yuzuLight}
      label="The bunny pays from a Bitcoin Lightning wallet on one island. A coin crosses a red arched bridge to the cat on the Fiber island, instantly.">
      <path d="M8 276H552V338a28 28 0 01-28 28H36a28 28 0 01-28-28z" fill={C.drop} />
      <path d="M40 316q14-10 28 0t28 0M150 336q14-10 28 0t28 0M400 330q14-10 28 0t28 0M470 306q14-10 28 0" fill="none" stroke={C.dropDeep} strokeWidth={2.4} strokeLinecap="round" />
      <path d="M8 276H552" stroke={C.ink} strokeWidth={2} opacity={0.25} />
      <ellipse cx={110} cy={280} rx={104} ry={24} fill={C.matchaLight} stroke={C.ink} strokeWidth={2.5} />
      <ellipse cx={450} cy={280} rx={104} ry={24} fill={C.matchaLight} stroke={C.ink} strokeWidth={2.5} />
      <g>
        <path d="M196 284Q280 186 364 284" fill="none" stroke={C.ink} strokeWidth={13} strokeLinecap="round" />
        <path d="M196 284Q280 186 364 284" fill="none" stroke={C.akane} strokeWidth={8} strokeLinecap="round" />
        <path d="M196 258Q280 160 364 258" fill="none" stroke={C.ink} strokeWidth={8} strokeLinecap="round" />
        <path d="M196 258Q280 160 364 258" fill="none" stroke={C.akane} strokeWidth={4} strokeLinecap="round" />
        {posts.map((p) => <path key={p.x} d={`M${p.x} ${p.y - 4}v-20`} stroke={C.ink} strokeWidth={4} strokeLinecap="round" />)}
      </g>
      <g className="art-float">
        <circle cx={280} cy={194} r={17} fill={C.yuzu} stroke={C.ink} strokeWidth={2.5} />
        <Bolt x={280} y={194} s={0.8} />
      </g>
      <Bunny x={34} y={160} s={1.12} paw="right" bob={0} />
      <Phone x={140} y={172} w={54} h={88} rot={8}>
        <Bolt x={27} y={36} s={1.1} />
        <T x={27} y={68} size={10} anchor="middle">sats</T>
      </Phone>
      <Cat x={402} y={158} s={1.12} face="happy" bob={0.6} />
      <Pill x={56} y={312} w={104} text="Lightning" fill={C.white} size={12} />
      <Pill x={410} y={312} w={80} text="Fiber" fill={C.white} size={12} />
      <Seal x={280} y={76} r={32} en="Instant" ja="即時" rot={-6} />
      <Star x={64} y={64} /><Twinkle x={470} y={64} /><Star x={512} y={112} s={0.8} fill={C.sakuraLight} />
    </Scene>
  );
}

export function KeepsakeArt() {
  return (
    <Scene id="art-keepsake" w={420} h={270} wave={C.fujiLight}
      label="The bunny holds an omamori charm tied with a red knot: a keepsake of her purchase in her own wallet. About 300 CKB is set inside it, and comes back when it is melted.">
      <Thread d="M318 118C300 70 270 66 252 92" /><Thread d="M252 214C270 246 304 244 318 196" dashed />
      <Bunny x={20} y={118} s={1.1} paw="right" face="happy" bob={0} />
      <g transform="translate(146 64)">
        <path d="M10 36Q10 6 50 6Q90 6 90 36V132a10 10 0 01-10 10H20a10 10 0 01-10-10z" fill={C.ink} transform="translate(0 5)" />
        <path d="M10 36Q10 6 50 6Q90 6 90 36V132a10 10 0 01-10 10H20a10 10 0 01-10-10z" fill={C.fujiLight} stroke={C.ink} strokeWidth={2.5} strokeLinejoin="round" />
        <path d="M22 44h56" stroke={C.ink} strokeWidth={1.6} strokeDasharray="3 4" opacity={0.5} />
        <text x={50} y={100} textAnchor="middle" fontSize={36} fill={C.seal} className="art-text-ja">記</text>
        <rect x={20} y={112} width={60} height={20} rx={10} fill={C.white} stroke={C.ink} strokeWidth={2} />
        <text x={50} y={126} textAnchor="middle" fontSize={10.5} fill={C.ink} className="art-text">Spore</text>
      </g>
      <Knot x={196} y={66} s={0.8} />
      <Coin x={340} y={168} r={22} label="CKB" /><Coin x={336} y={140} r={22} label=" " /><Coin x={344} y={112} r={22} label="300" />
      <Twinkle x={390} y={60} /><Star x={60} y={60} s={0.9} />
    </Scene>
  );
}

/** The picture for each way to use Tsunagu, by its slug in app/for/uses.tsx. */
export const USE_ART: Readonly<Record<string, () => ReactNode>> = {
  "selling": SellingArt,
  "group-orders": GroupOrdersArt,
  "replies": RepliesArt,
  "tips-and-members": TipsArt,
  "settle-up": SettleUpArt,
};
