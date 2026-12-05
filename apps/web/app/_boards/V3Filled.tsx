/* Generated from design/screens/V3Filled.dc.html by scripts/board-to-tsx.py. Wire data by hand. */
export const ICONS = [
  '<svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><path d="M15 5l-7 7 7 7"/></svg>',
  '<svg role="img" aria-label="All 30 places linked, tied together with a red knot" width="300" height="104" viewBox="0 0 300 104" style="align-self: center; flex-shrink: 0; overflow: visible"> <defs> <pattern id="fl-on" width="120" height="26" patternUnits="userSpaceOnUse"> <g stroke="#2E2430" stroke-width="1.8"><circle cx="15" cy="13" r="10.5" fill="#F4B6C2"/><circle cx="45" cy="13" r="10.5" fill="#F6D98A"/><circle cx="75" cy="13" r="10.5" fill="#BCDDB7"/><circle cx="105" cy="13" r="10.5" fill="#CBC3EC"/></g> <g fill="#2E2430"><circle cx="11.5" cy="13" r="1.5"/><circle cx="18.5" cy="13" r="1.5"/><circle cx="41.5" cy="13" r="1.5"/><circle cx="48.5" cy="13" r="1.5"/><circle cx="71.5" cy="13" r="1.5"/><circle cx="78.5" cy="13" r="1.5"/><circle cx="101.5" cy="13" r="1.5"/><circle cx="108.5" cy="13" r="1.5"/></g> </pattern> <pattern id="fl-off" width="30" height="26" patternUnits="userSpaceOnUse"> <circle cx="15" cy="13" r="10" fill="#FBF6EE" stroke="#2E2430" stroke-width="1.6" stroke-dasharray="3 4" opacity="0.4"/> </pattern> </defs> <g stroke="#D9434E" stroke-width="2.6" stroke-linecap="round" fill="none" style="animation: sway 3.4s ease-in-out infinite"><path d="M15 13h270"/><path d="M15 39h270"/><path d="M15 65h270"/><path d="M15 65c0 22 70 26 121 27"/><path d="M285 65c0 22-70 26-121 27"/></g> <rect x="0" y="0" width="300" height="26" fill="url(#fl-on)"/> <rect x="0" y="26" width="300" height="26" fill="url(#fl-on)"/> <rect x="0" y="52" width="300" height="26" fill="url(#fl-on)"/> <g transform="translate(150 91) scale(0.62)" fill="none" stroke="#D9434E" stroke-width="4.19" stroke-linecap="round" stroke-linejoin="round"><path d="M-4 0c-10-12-24-6-20 4s16 4 20-4"/><path d="M4 0c10-12 24-6 20 4s-16 4-20-4"/><path d="M-4 0c-2 10 2 14 4 14s6-4 4-14"/><path d="M-4 0q4-6 8 0"/><path d="M-2 13l-8 9M2 13l8 9"/></g> </svg>',
  '<svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><path d="M12 20s-7-4.5-7-10a4 4 0 017-2.5A4 4 0 0119 10c0 5.5-7 10-7 10z"/></svg>',
  '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><path d="M12 4v11"/><path d="M7 10l5 5 5-5"/><path d="M5 20h14"/></svg>'
] as const;

function Icon({ svg }: { svg: string }) {
  return <span style={{ display: "inline-flex", lineHeight: 0 }} dangerouslySetInnerHTML={{ __html: svg }} />;
}

export function BoardV3Filled() {
  return (
    <>

<div style={{ width: '390px', height: '844px', boxSizing: 'border-box', background: '#FCF0CC', color: '#2E2430', fontFamily: "'Zen Maru Gothic', system-ui, sans-serif", fontWeight: '500', position: 'relative', overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
<div style={{ position: 'relative', height: '266px', flexShrink: '0' }}>
<img src="/art/boardv3filled-1.svg" alt="" width={390} height={266} style={{ position: 'absolute', left: '0', top: '0', opacity: '0.9' }} />
<img src="/art/boardv3filled-2.svg" alt="" width={390} height={266} style={{ position: 'absolute', left: '0', top: '0' }} />
<a href="#" aria-label={"Back to Hana's page"} className={'press'} style={{ position: 'absolute', left: '20px', top: '16px', width: '44px', height: '44px', borderRadius: '50%', background: '#FFFFFF', border: '2px solid #2E2430', boxShadow: '0 3px 0 #2E2430', display: 'flex', alignItems: 'center', justifyContent: 'center', boxSizing: 'border-box', zIndex: '3' }}><Icon svg={ICONS[0]} /></a>
<span lang={'ja'} aria-hidden={'true'} style={{ position: 'absolute', top: '70px', right: '22px', writingMode: 'vertical-rl', fontFamily: "'Mochiy Pop One', sans-serif", fontWeight: '400', fontSize: '15px', letterSpacing: '0.2em', padding: '10px 5px 8px', background: '#FFFFFF', border: '2px solid #2E2430', borderRadius: '10px', boxShadow: '0 3px 0 #2E2430', zIndex: '2' }}>成立</span>
</div>
<div style={{ background: '#FBF6EE', borderTop: '2px solid #2E2430', flexGrow: '1', display: 'flex', flexDirection: 'column', gap: '14px', padding: '18px 20px 20px', position: 'relative' }}>
<div style={{ position: 'absolute', right: '18px', top: '-42px', zIndex: '2' }}><div style={{ width: '74px', height: '74px', borderRadius: '50%', border: '2.5px solid #B8323C', boxShadow: 'inset 0 0 0 3px #FFFFFF, inset 0 0 0 4.5px #B8323C', background: '#FFFFFF', color: '#B8323C', transform: 'rotate(-10deg)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', boxSizing: 'border-box', flexShrink: '0', lineHeight: '1.05' }}><span style={{ fontFamily: "'Mochiy Pop One', sans-serif", fontWeight: '400', fontSize: '15.9px' }}>Paid</span><span lang={'ja'} style={{ fontWeight: '900', fontSize: '11.1px', letterSpacing: '0.1em' }}>支払済</span></div></div><h1 style={{ margin: '0', fontFamily: "'Mochiy Pop One', sans-serif", fontWeight: '400', fontSize: '22.5px', lineHeight: '1.3', paddingRight: '78px' }}>It filled!<br />Your order is on.</h1>
<div style={{ background: '#FFFFFF', border: '2px solid #2E2430', borderRadius: '26px', boxShadow: '0 4px 0 #2E2430', padding: '14px 16px 12px', display: 'flex', flexDirection: 'column', gap: '6px', flexShrink: '0' }}>
<Icon svg={ICONS[1]} />
<p style={{ margin: '-2px 0 0', fontSize: '13.5px', fontWeight: '900', textAlign: 'center' }}>30 of 30 linked · everyone was charged together</p>
</div>
<div style={{ background: '#FFFFFF', border: '2px dashed #2E2430', borderRadius: '20px', padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: '7px', fontSize: '13.5px', fontWeight: '700', flexShrink: '0' }}>
<div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: '10px' }}><span>Sticker sheet set, batch 3</span><span style={{ fontWeight: '900', textAlign: 'right' }}>1 × ₱350</span></div>
<div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: '10px' }}><span>Paid to</span><span style={{ fontWeight: '900', textAlign: 'right' }}>tsunagu/hana</span></div>
<div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: '10px' }}><span>Time</span><span style={{ fontWeight: '900', textAlign: 'right' }}>6 Dec, 7:42 pm</span></div>
<div style={{ height: '2px', background: '#2E2430', opacity: '0.1' }}></div>
<div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: '10px' }}><span>Pocket balance</span><span style={{ fontWeight: '900', textAlign: 'right' }}><span style={{ fontFamily: "'Mochiy Pop One', sans-serif", fontWeight: '400' }}>₱650</span></span></div>
</div>
<div style={{ flexGrow: '1' }}></div>
<a href="#" className={'press'} style={{ height: '58px', borderRadius: '22px', background: '#F4B6C2', border: '2px solid #2E2430', boxShadow: '0 4px 0 #2E2430', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '10px', fontFamily: "'Mochiy Pop One', sans-serif", fontWeight: '400', fontSize: '16.5px', textDecoration: 'none', boxSizing: 'border-box', flexShrink: '0' }}><Icon svg={ICONS[2]} />Send Hana a thank-you treat</a>
<a href="#" className={'press'} style={{ height: '50px', borderRadius: '18px', background: '#FFFFFF', border: '2px solid #2E2430', boxShadow: '0 3px 0 #2E2430', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', fontWeight: '900', fontSize: '15px', textDecoration: 'none', boxSizing: 'border-box', flexShrink: '0' }}><Icon svg={ICONS[3]} />Save receipt</a>
</div>
</div>

    </>
  );
}
