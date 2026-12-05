/* Generated from design/screens/C_Filled.dc.html by scripts/board-to-tsx.py. Wire data by hand. */
export const ICONS = [
  '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><path d="M15 5l-7 7 7 7"/></svg>',
  '<svg role="img" aria-label="30 of 30 joined, money held" width="300" height="40" viewBox="0 0 300 40" style="display: block; flex-shrink: 0"> <defs> <pattern id="fl-all-on" width="80" height="20" patternUnits="userSpaceOnUse"><g stroke="#2E2430" stroke-width="2"><circle cx="10" cy="10" r="8.0" fill="#F4B6C2"/><circle cx="30" cy="10" r="8.0" fill="#F6D98A"/><circle cx="50" cy="10" r="8.0" fill="#BCDDB7"/><circle cx="70" cy="10" r="8.0" fill="#CBC3EC"/></g><g fill="#2E2430"><circle cx="7.4" cy="10" r="1.16"/><circle cx="12.6" cy="10" r="1.16"/><circle cx="27.4" cy="10" r="1.16"/><circle cx="32.6" cy="10" r="1.16"/><circle cx="47.4" cy="10" r="1.16"/><circle cx="52.6" cy="10" r="1.16"/><circle cx="67.4" cy="10" r="1.16"/><circle cx="72.6" cy="10" r="1.16"/></g></pattern> <pattern id="fl-all-off" width="20" height="20" patternUnits="userSpaceOnUse"><circle cx="10" cy="10" r="7.6" fill="none" stroke="#6E5A68" stroke-width="1.5" stroke-dasharray="3 3"/></pattern> </defs> <g stroke="#D9434E" stroke-width="3" stroke-linecap="round" fill="none"><path d="M10 10h280"/><path d="M10 30h280"/></g> <rect x="0" y="0" width="300" height="20" fill="url(#fl-all-on)"/><rect x="0" y="20" width="300" height="20" fill="url(#fl-all-on)"/> </svg>',
  '<svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><circle cx="12" cy="12" r="8"/><path d="M12 7v5l3 2"/></svg>',
  '<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><path d="M5 12l5 5 9-10"/></svg>',
  '<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><path d="M5 12l5 5 9-10"/></svg>',
  '<svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><path d="M12 11v4"/><path d="M8.5 8.5a5 5 0 017 0c1 1 1.5 2.2 1.5 3.5v1"/><path d="M7 12v1a7 7 0 001.5 4.5"/><path d="M5 9a8.5 8.5 0 0114 0"/><path d="M14.5 15.5a8 8 0 01-1 3.5"/><path d="M10 14v1.5a5 5 0 001 3"/></svg>'
] as const;

function Icon({ svg }: { svg: string }) {
  return <span style={{ display: "inline-flex", lineHeight: 0 }} dangerouslySetInnerHTML={{ __html: svg }} />;
}

export function BoardCFilled() {
  return (
    <>

<div style={{ width: '390px', height: '844px', boxSizing: 'border-box', background: '#FBF6EE', color: '#2E2430', fontFamily: "'Zen Maru Gothic', system-ui, sans-serif", fontWeight: '500', position: 'relative', overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
<header style={{ height: '292px', borderBottom: '2px solid #2E2430', position: 'relative', flexShrink: '0' }}>
<img src="/art/boardcfilled-1.svg" alt="" width={390} height={292} style={{ position: 'absolute', left: '0', top: '0' }} />
<div style={{ position: 'absolute', left: '20px', top: '14px' }}><a href="#" aria-label={'Back'} className={'tg-press'} style={{ width: '44px', height: '44px', borderRadius: '50%', background: '#FFFFFF', border: '2px solid #2E2430', boxShadow: '0 3px 0 #2E2430', display: 'flex', alignItems: 'center', justifyContent: 'center', boxSizing: 'border-box', flexShrink: '0' }}><Icon svg={ICONS[0]} /></a></div>
<span lang={'ja'} aria-hidden={'true'} style={{ writingMode: 'vertical-rl', fontFamily: "'Mochiy Pop One', sans-serif", letterSpacing: '0.18em', color: '#6E5A68', position: 'absolute', right: '26px', top: '18px', fontSize: '15px' }}>まんいん</span>
</header>
<main style={{ display: 'flex', flexDirection: 'column', gap: '12px', padding: '16px 20px 0', flexGrow: '1' }}>
<div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px' }}>
<div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}><h1 style={{ margin: '0', fontFamily: "'Mochiy Pop One', sans-serif", fontWeight: '400', fontSize: '25px', lineHeight: '1.25' }}>Batch 3 is full!</h1><span style={{ fontSize: '13px', fontWeight: '700', color: '#6E5A68', lineHeight: '1.35' }}>Sticker sheet set · 30 of 30 joined</span></div>
<span style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: '52px', height: '52px', borderRadius: '50%', border: '2px solid #B8323C', boxShadow: 'inset 0 0 0 2px #FFFFFF, inset 0 0 0 3.5px #B8323C', background: '#FFFFFF', color: '#B8323C', fontFamily: "'Mochiy Pop One', sans-serif", fontSize: '11.5px', lineHeight: '1', transform: 'rotate(8deg)', flexShrink: '0', boxSizing: 'border-box' }}>Held</span>
</div>
<div style={{ background: '#FFFFFF', border: '2px solid #2E2430', borderRadius: '24px', boxShadow: '0 4px 0 #2E2430', padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: '8px' }}><Icon svg={ICONS[1]} />
<div style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginTop: '4px' }}>
<div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: '10px' }}>
<span style={{ fontSize: '13px', fontWeight: '900', color: '#6E5A68' }}>30 × ₱350</span>
<span style={{ fontWeight: '900', fontSize: '14px', whiteSpace: 'nowrap' }}>₱10,500</span>
</div>
<div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: '10px' }}>
<span style={{ fontSize: '13px', fontWeight: '900', color: '#6E5A68' }}>Fee, 1% of a filled order</span>
<span style={{ fontWeight: '900', fontSize: '14px', whiteSpace: 'nowrap' }}>− ₱105</span>
</div>
<div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: '10px', borderTop: '2px dashed #CBC3EC', paddingTop: '8px' }}>
<span style={{ fontSize: '14px', fontWeight: '900' }}>You get</span>
<span style={{ fontFamily: "'Mochiy Pop One', sans-serif", fontSize: '18px', whiteSpace: 'nowrap' }}>₱10,395</span>
</div>
</div></div>
<div style={{ display: 'flex', gap: '10px', alignItems: 'center', background: '#FCF0CC', border: '2px solid #2E2430', borderRadius: '20px', padding: '10px 14px' }}>
<span style={{ width: '36px', height: '36px', borderRadius: '12px', background: '#F6D98A', border: '2px solid #2E2430', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: '0', boxSizing: 'border-box' }}><Icon svg={ICONS[2]} /></span>
<p style={{ margin: '0', fontSize: '12.5px', fontWeight: '700', lineHeight: '1.45' }}><strong style={{ fontWeight: '900' }}>2 days 6 h left to confirm</strong> (Tue 8 Dec, 8 pm). If you don't confirm by then, everyone is refunded.</p>
</div>
<ul style={{ listStyle: 'none', margin: '0', padding: '0 4px', display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '13px', fontWeight: '700' }}>
<li style={{ display: 'flex', alignItems: 'center', gap: '8px' }}><Icon svg={ICONS[3]} />All 30 are charged together, in one go</li>
<li style={{ display: 'flex', alignItems: 'center', gap: '8px' }}><Icon svg={ICONS[4]} />Each joiner gets a receipt right away</li>
</ul>
<div style={{ marginTop: 'auto', display: 'flex', flexDirection: 'column', gap: '2px', paddingBottom: '12px' }}>
<a href="#" className={'tg-press'} style={{ height: '60px', borderRadius: '22px', background: '#F4B6C2', border: '2px solid #2E2430', boxShadow: '0 5px 0 #2E2430', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '10px', fontFamily: "'Mochiy Pop One', sans-serif", fontSize: '16.5px', color: '#2E2430', textDecoration: 'none', boxSizing: 'border-box', flexShrink: '0', whiteSpace: 'nowrap' }}><Icon svg={ICONS[5]} />Confirm and charge everyone</a>
<a href="#" style={{ minHeight: '44px', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '13.5px', fontWeight: '900', textDecoration: 'underline', textUnderlineOffset: '3px', flexShrink: '0' }}>See who joined</a>
</div>
</main>
</div>

    </>
  );
}
