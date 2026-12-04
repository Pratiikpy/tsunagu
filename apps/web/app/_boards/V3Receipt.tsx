/* Generated from design/screens/V3Receipt.dc.html by scripts/board-to-tsx.py. Wire data by hand. */
export const ICONS = [
  '<svg aria-hidden="true" width="390" height="844" viewBox="0 0 390 844" style="position: absolute; left: 0; top: 0; opacity: 0.45"><defs><pattern id="rc-sp" width="28" height="28" patternUnits="userSpaceOnUse"><g fill="none" stroke="#BCDDB7" stroke-width="1.2"><circle cx="0" cy="0" r="14.0"/><circle cx="28" cy="0" r="14.0"/><circle cx="0" cy="28" r="14.0"/><circle cx="28" cy="28" r="14.0"/><circle cx="14.0" cy="14.0" r="14.0"/></g></pattern></defs><rect width="390" height="844" fill="url(#rc-sp)"/></svg>',
  '<svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><path d="M15 5l-7 7 7 7"/></svg>',
  '<svg aria-hidden="true" width="330" height="10" viewBox="0 0 330 10" preserveAspectRatio="none" style="display: block"><path d="M0 10L7.5 2L15 10L22.5 2L30 10L37.5 2L45 10L52.5 2L60 10L67.5 2L75 10L82.5 2L90 10L97.5 2L105 10L112.5 2L120 10L127.5 2L135 10L142.5 2L150 10L157.5 2L165 10L172.5 2L180 10L187.5 2L195 10L202.5 2L210 10L217.5 2L225 10L232.5 2L240 10L247.5 2L255 10L262.5 2L270 10L277.5 2L285 10L292.5 2L300 10L307.5 2L315 10L322.5 2L330 10" fill="#FFFFFF" stroke="#2E2430" stroke-width="2" stroke-linejoin="round"/></svg>',
  '<svg role="img" aria-label="Tsunagu bunny" width="30" height="30" viewBox="0 0 100 100"><g><path d="M33 38C25 12 33 3 40 6s7 20 5 30z" fill="#FFFFFF" stroke="#2E2430" stroke-width="6.67" stroke-linejoin="round"/><path d="M67 38C75 12 67 3 60 6s-7 20-5 30z" fill="#FFFFFF" stroke="#2E2430" stroke-width="6.67" stroke-linejoin="round"/><path d="M37.5 30c.5-9 0-14 1.5-17M62.5 30c-.5-9 0-14-1.5-17" fill="none" stroke="#FBE3E8" stroke-width="4" stroke-linecap="round"/><ellipse cx="50" cy="61" rx="38" ry="30" fill="#FFFFFF" stroke="#2E2430" stroke-width="6.67"/><circle cx="36" cy="58" r="6.333333333333333" fill="#2E2430"/><circle cx="64" cy="58" r="6.333333333333333" fill="#2E2430"/><circle cx="37.5" cy="56.4" r="1.90" fill="#FFFFFF"/><circle cx="65.5" cy="56.4" r="1.90" fill="#FFFFFF"/><ellipse cx="27" cy="67" rx="6.5" ry="4" fill="#F4B6C2"/><ellipse cx="73" cy="67" rx="6.5" ry="4" fill="#F4B6C2"/><path d="M44 67q6 6.5 12 0" fill="none" stroke="#2E2430" stroke-width="5.0" stroke-linecap="round"/><path d="M63 31c-7-7-13-3-11 2s8 3 11-2zM63 31c7-7 13-3 11 2s-8 3-11-2z" fill="#D9434E" stroke="#2E2430" stroke-width="5.34" stroke-linejoin="round"/><circle cx="63" cy="31" r="2.8" fill="#D9434E" stroke="#2E2430" stroke-width="4.67"/></g></svg>',
  '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><path d="M5 12l5 5 9-10"/></svg>',
  '<svg aria-hidden="true" width="330" height="10" viewBox="0 0 330 10" preserveAspectRatio="none" style="display: block; transform: scaleY(-1)"><path d="M0 10L7.5 2L15 10L22.5 2L30 10L37.5 2L45 10L52.5 2L60 10L67.5 2L75 10L82.5 2L90 10L97.5 2L105 10L112.5 2L120 10L127.5 2L135 10L142.5 2L150 10L157.5 2L165 10L172.5 2L180 10L187.5 2L195 10L202.5 2L210 10L217.5 2L225 10L232.5 2L240 10L247.5 2L255 10L262.5 2L270 10L277.5 2L285 10L292.5 2L300 10L307.5 2L315 10L322.5 2L330 10" fill="#FFFFFF" stroke="#2E2430" stroke-width="2" stroke-linejoin="round"/></svg>',
  '<svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><path d="M12 15V4"/><path d="M7 8l5-5 5 5"/><path d="M5 13v6h14v-6"/></svg>'
] as const;

function Icon({ svg }: { svg: string }) {
  return <span style={{ display: "inline-flex", lineHeight: 0 }} dangerouslySetInnerHTML={{ __html: svg }} />;
}

export function BoardV3Receipt() {
  return (
    <>

<div style={{ width: '390px', height: '844px', boxSizing: 'border-box', background: '#E6F2E3', color: '#2E2430', fontFamily: "'Zen Maru Gothic', system-ui, sans-serif", fontWeight: '500', position: 'relative', overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
<Icon svg={ICONS[0]} />
<div style={{ position: 'relative', height: '84px', flexShrink: '0' }}>
<a href="#" aria-label={'Back to your order'} className={'press'} style={{ position: 'absolute', left: '20px', top: '16px', width: '44px', height: '44px', borderRadius: '50%', background: '#FFFFFF', border: '2px solid #2E2430', boxShadow: '0 3px 0 #2E2430', display: 'flex', alignItems: 'center', justifyContent: 'center', boxSizing: 'border-box', zIndex: '3' }}><Icon svg={ICONS[1]} /></a>
<span style={{ position: 'absolute', left: '76px', top: '26px', fontWeight: '900', fontSize: '15px' }}>Receipt</span>
</div>
<div style={{ margin: '0 30px', position: 'relative', filter: 'drop-shadow(0 4px 0 #2E2430)', flexShrink: '0' }}>
<Icon svg={ICONS[2]} />
<div style={{ background: '#FFFFFF', borderLeft: '2px solid #2E2430', borderRight: '2px solid #2E2430', padding: '8px 20px 16px', display: 'flex', flexDirection: 'column', gap: '10px', position: 'relative' }}>
<div style={{ position: 'absolute', right: '14px', top: '6px' }}><div style={{ width: '74px', height: '74px', borderRadius: '50%', border: '2.5px solid #B8323C', boxShadow: 'inset 0 0 0 3px #FFFFFF, inset 0 0 0 4.5px #B8323C', background: '#FFFFFF', color: '#B8323C', transform: 'rotate(-12deg)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', boxSizing: 'border-box', flexShrink: '0', lineHeight: '1.05' }}><span style={{ fontFamily: "'Mochiy Pop One', sans-serif", fontWeight: '400', fontSize: '15.9px' }}>Paid</span><span lang={'ja'} style={{ fontWeight: '900', fontSize: '11.1px', letterSpacing: '0.1em' }}>支払済</span></div></div>
<div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}><Icon svg={ICONS[3]} /><span style={{ fontWeight: '900', fontSize: '13px', color: '#6E5A68' }}>Tsunagu receipt <span lang={'ja'}>領収書</span></span></div>
<h1 style={{ margin: '0', fontFamily: "'Mochiy Pop One', sans-serif", fontWeight: '400', fontSize: '34px', lineHeight: '1.1' }}>₱350</h1>
<span style={{ fontSize: '13.5px', fontWeight: '700', marginTop: '-6px' }}>Group order, paid together with 29 others</span>
<div style={{ height: '2px', background: '#2E2430', opacity: '0.1', margin: '2px 0' }}></div>
<div style={{ display: 'flex', justifyContent: 'space-between', gap: '12px', fontSize: '14px', fontWeight: '700' }}><span style={{ color: '#6E5A68' }}>Item</span><span style={{ fontWeight: '900', textAlign: 'right' }}>Sticker sheet set, batch 3</span></div><div style={{ display: 'flex', justifyContent: 'space-between', gap: '12px', fontSize: '14px', fontWeight: '700' }}><span style={{ color: '#6E5A68' }}>Amount</span><span style={{ fontWeight: '900', textAlign: 'right' }}>1 × ₱350 = ₱350</span></div><div style={{ display: 'flex', justifyContent: 'space-between', gap: '12px', fontSize: '14px', fontWeight: '700' }}><span style={{ color: '#6E5A68' }}>From</span><span style={{ fontWeight: '900', textAlign: 'right' }}>you, Tsunagu pocket</span></div><div style={{ display: 'flex', justifyContent: 'space-between', gap: '12px', fontSize: '14px', fontWeight: '700' }}><span style={{ color: '#6E5A68' }}>To</span><span style={{ fontWeight: '900', textAlign: 'right' }}>tsunagu/hana</span></div><div style={{ display: 'flex', justifyContent: 'space-between', gap: '12px', fontSize: '14px', fontWeight: '700' }}><span style={{ color: '#6E5A68' }}>Time</span><span style={{ fontWeight: '900', textAlign: 'right' }}>6 Dec 2026, 7:42 pm</span></div><div style={{ display: 'flex', justifyContent: 'space-between', gap: '12px', fontSize: '14px', fontWeight: '700' }}><span style={{ color: '#6E5A68' }}>Receipt no.</span><span style={{ fontWeight: '900', textAlign: 'right' }}>TSG-B3-0024</span></div>
</div>
<div style={{ background: '#FFFFFF', borderLeft: '2px solid #2E2430', borderRight: '2px solid #2E2430', position: 'relative', height: '0' }}>
<span style={{ position: 'absolute', left: '-13px', top: '-13px', width: '24px', height: '24px', borderRadius: '50%', background: '#E6F2E3', border: '2px solid #2E2430', boxSizing: 'border-box' }}></span><span style={{ position: 'absolute', right: '-13px', top: '-13px', width: '24px', height: '24px', borderRadius: '50%', background: '#E6F2E3', border: '2px solid #2E2430', boxSizing: 'border-box' }}></span>
<div style={{ position: 'absolute', left: '18px', right: '18px', top: '-1px', borderTop: '2px dashed #2E2430', opacity: '0.45' }}></div>
</div>
<div style={{ background: '#FFFFFF', borderLeft: '2px solid #2E2430', borderRight: '2px solid #2E2430', padding: '18px 20px 10px', display: 'flex', alignItems: 'center', gap: '12px' }}>
<span style={{ width: '40px', height: '40px', borderRadius: '50%', background: '#E6F2E3', border: '2px solid #2E2430', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: '0', boxSizing: 'border-box' }}><Icon svg={ICONS[4]} /></span>
<p style={{ margin: '0', fontSize: '13.5px', fontWeight: '700', lineHeight: '1.4' }}><strong>Anyone can check this is real.</strong> Open the receipt link to see it confirmed.</p>
</div>
<Icon svg={ICONS[5]} />
</div>
<img src="/art/boardv3receipt-1.svg" alt="" width={390} height={118} style={{ position: 'relative', flexShrink: '0', marginTop: '10px' }} />
<div style={{ flexGrow: '1' }}></div>
<div style={{ display: 'flex', flexDirection: 'column', gap: '12px', padding: '0 20px 22px', position: 'relative' }}>
<button type={'button'} className={'press'} style={{ height: '60px', borderRadius: '22px', background: '#F4B6C2', border: '2px solid #2E2430', boxShadow: '0 4px 0 #2E2430', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '10px', fontFamily: "'Mochiy Pop One', sans-serif", fontWeight: '400', fontSize: '18px', color: '#2E2430', cursor: 'pointer', padding: '0' }}><Icon svg={ICONS[6]} />Share receipt</button>
<a href="#" className={'press'} style={{ height: '50px', borderRadius: '18px', background: '#FFFFFF', border: '2px solid #2E2430', boxShadow: '0 3px 0 #2E2430', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', fontWeight: '900', fontSize: '15px', textDecoration: 'none', boxSizing: 'border-box', flexShrink: '0' }}>Done</a>
</div>
</div>

    </>
  );
}
