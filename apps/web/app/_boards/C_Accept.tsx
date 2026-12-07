/* Generated from design/screens/C_Accept.dc.html by scripts/board-to-tsx.py. Wire data by hand. */
export const ICONS = [
  '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><path d="M15 5l-7 7 7 7"/></svg>',
  '<svg aria-hidden="true" width="34" height="34" viewBox="0 0 34 34" style="flex-shrink: 0"><circle cx="17" cy="17" r="15" fill="#CBC3EC" stroke="#2E2430" stroke-width="2"/><circle cx="12.5" cy="16" r="2" fill="#2E2430"/><circle cx="21.5" cy="16" r="2" fill="#2E2430"/><path d="M14 21q3 3 6 0" fill="none" stroke="#2E2430" stroke-width="1.8" stroke-linecap="round"/></svg>',
  '<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><circle cx="12" cy="12" r="8"/><path d="M12 7v5l3 2"/></svg>',
  '<svg aria-hidden="true" width="34" height="34" viewBox="0 0 34 34" style="flex-shrink: 0"><circle cx="17" cy="17" r="15" fill="#BCDDB7" stroke="#2E2430" stroke-width="2"/><circle cx="12.5" cy="16" r="2" fill="#2E2430"/><circle cx="21.5" cy="16" r="2" fill="#2E2430"/><path d="M14 21q3 3 6 0" fill="none" stroke="#2E2430" stroke-width="1.8" stroke-linecap="round"/></svg>',
  '<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><circle cx="12" cy="12" r="8"/><path d="M12 7v5l3 2"/></svg>',
  '<svg aria-hidden="true" width="34" height="34" viewBox="0 0 34 34" style="flex-shrink: 0"><circle cx="17" cy="17" r="15" fill="#F6D98A" stroke="#2E2430" stroke-width="2"/><circle cx="12.5" cy="16" r="2" fill="#2E2430"/><circle cx="21.5" cy="16" r="2" fill="#2E2430"/><path d="M14 21q3 3 6 0" fill="none" stroke="#2E2430" stroke-width="1.8" stroke-linecap="round"/></svg>',
  '<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><circle cx="12" cy="12" r="8"/><path d="M12 7v5l3 2"/></svg>',
  '<svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><rect x="5" y="11" width="14" height="9" rx="2.5"/><path d="M8 11V8a4 4 0 018 0v3"/></svg>',
  '<svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><path d="M12 11v4"/><path d="M8.5 8.5a5 5 0 017 0c1 1 1.5 2.2 1.5 3.5v1"/><path d="M7 12v1a7 7 0 001.5 4.5"/><path d="M5 9a8.5 8.5 0 0114 0"/><path d="M14.5 15.5a8 8 0 01-1 3.5"/><path d="M10 14v1.5a5 5 0 001 3"/></svg>'
] as const;

function Icon({ svg }: { svg: string }) {
  return <span style={{ display: "inline-flex", lineHeight: 0 }} dangerouslySetInnerHTML={{ __html: svg }} />;
}

export function BoardCAccept() {
  return (
    <>

<div style={{ width: '390px', height: '844px', boxSizing: 'border-box', background: '#FBF6EE', color: '#2E2430', fontFamily: "'Zen Maru Gothic', system-ui, sans-serif", fontWeight: '500', position: 'relative', overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
<header style={{ height: '172px', borderBottom: '2px solid #2E2430', position: 'relative', flexShrink: '0' }}>
<img src="/art/c_accept-1.svg" alt="" width={390} height={172} style={{ position: 'absolute', left: '0', top: '0' }} />
<div style={{ position: 'absolute', left: '20px', top: '14px' }}><a href="#" aria-label={'Back'} className={'tg-press'} style={{ width: '44px', height: '44px', borderRadius: '50%', background: '#FFFFFF', border: '2px solid #2E2430', boxShadow: '0 3px 0 #2E2430', display: 'flex', alignItems: 'center', justifyContent: 'center', boxSizing: 'border-box', flexShrink: '0' }}><Icon svg={ICONS[0]} /></a></div>
<div style={{ position: 'absolute', left: '20px', bottom: '16px', width: '230px', display: 'flex', flexDirection: 'column', gap: '2px' }}>
<h1 style={{ margin: '0', fontFamily: "'Mochiy Pop One', sans-serif", fontWeight: '400', fontSize: '23px', lineHeight: '1.25' }}>Waiting for you</h1>
<span lang={'ja'} style={{ fontSize: '12px', fontWeight: '900', color: '#6E5A68' }}>まってるよ</span>
</div>
</header>
<main style={{ display: 'flex', flexDirection: 'column', gap: '12px', padding: '16px 20px 0', flexGrow: '1' }}>
<p style={{ margin: '0', fontSize: '14px', fontWeight: '700', lineHeight: '1.45' }}>This money is on its way to you. It lands when you accept it with your key. Anything you don't accept in time goes back to the sender.</p>
<ul style={{ listStyle: 'none', margin: '0', padding: '0', display: 'flex', flexDirection: 'column', gap: '9px' }}>
<li style={{ background: '#FFFFFF', border: '2px solid #2E2430', borderRadius: '22px', boxShadow: '0 3px 0 #2E2430', padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
<div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
<Icon svg={ICONS[1]} />
<span style={{ flexGrow: '1', display: 'flex', flexDirection: 'column', gap: '1px', minWidth: '0' }}><span style={{ fontWeight: '900', fontSize: '14px' }}>mika</span><span style={{ fontSize: '12px', fontWeight: '700', color: '#6E5A68' }}>Sent a treat: "for batch 4!"</span></span>
<span style={{ fontFamily: "'Mochiy Pop One', sans-serif", fontSize: '17px' }}>₱150</span>
<span style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: '56px', height: '56px', borderRadius: '50%', border: '2px solid #B8323C', boxShadow: 'inset 0 0 0 2px #FFFFFF, inset 0 0 0 3.5px #B8323C', background: '#FFFFFF', color: '#B8323C', fontFamily: "'Mochiy Pop One', sans-serif", fontSize: '9px', lineHeight: '1', transform: 'rotate(-8deg)', flexShrink: '0', boxSizing: 'border-box' }}>Waiting</span>
</div>
<div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}><Icon svg={ICONS[2]} /><span style={{ flexGrow: '1' }}><div role={'img'} aria-label={'9 h left of 24 hours'} style={{ height: '10px', border: '2px solid #2E2430', borderRadius: '999px', overflow: 'hidden', background: '#FFFFFF', boxSizing: 'content-box' }}><span style={{ display: 'block', width: '38%', height: '100%', background: '#F6D98A', borderRight: '2px solid #2E2430', boxSizing: 'border-box' }}></span></div></span><span style={{ fontSize: '12px', fontWeight: '900', whiteSpace: 'nowrap' }}>goes back in 9 h</span></div>
</li>
<li style={{ background: '#FFFFFF', border: '2px solid #2E2430', borderRadius: '22px', boxShadow: '0 3px 0 #2E2430', padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
<div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
<Icon svg={ICONS[3]} />
<span style={{ flexGrow: '1', display: 'flex', flexDirection: 'column', gap: '1px', minWidth: '0' }}><span style={{ fontWeight: '900', fontSize: '14px' }}>ren</span><span style={{ fontSize: '12px', fontWeight: '700', color: '#6E5A68' }}>Sent a treat: "love the new set"</span></span>
<span style={{ fontFamily: "'Mochiy Pop One', sans-serif", fontSize: '17px' }}>₱200</span>
<span style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: '56px', height: '56px', borderRadius: '50%', border: '2px solid #B8323C', boxShadow: 'inset 0 0 0 2px #FFFFFF, inset 0 0 0 3.5px #B8323C', background: '#FFFFFF', color: '#B8323C', fontFamily: "'Mochiy Pop One', sans-serif", fontSize: '9px', lineHeight: '1', transform: 'rotate(-8deg)', flexShrink: '0', boxSizing: 'border-box' }}>Waiting</span>
</div>
<div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}><Icon svg={ICONS[4]} /><span style={{ flexGrow: '1' }}><div role={'img'} aria-label={'17 h 40 min left of 24 hours'} style={{ height: '10px', border: '2px solid #2E2430', borderRadius: '999px', overflow: 'hidden', background: '#FFFFFF', boxSizing: 'content-box' }}><span style={{ display: 'block', width: '74%', height: '100%', background: '#F6D98A', borderRight: '2px solid #2E2430', boxSizing: 'border-box' }}></span></div></span><span style={{ fontSize: '12px', fontWeight: '900', whiteSpace: 'nowrap' }}>goes back in 17 h 40 min</span></div>
</li>
<li style={{ background: '#FFFFFF', border: '2px solid #2E2430', borderRadius: '22px', boxShadow: '0 3px 0 #2E2430', padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
<div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
<Icon svg={ICONS[5]} />
<span style={{ flexGrow: '1', display: 'flex', flexDirection: 'column', gap: '1px', minWidth: '0' }}><span style={{ fontWeight: '900', fontSize: '14px' }}>aiko</span><span style={{ fontSize: '12px', fontWeight: '700', color: '#6E5A68' }}>Sent a treat</span></span>
<span style={{ fontFamily: "'Mochiy Pop One', sans-serif", fontSize: '17px' }}>₱100</span>
<span style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: '56px', height: '56px', borderRadius: '50%', border: '2px solid #B8323C', boxShadow: 'inset 0 0 0 2px #FFFFFF, inset 0 0 0 3.5px #B8323C', background: '#FFFFFF', color: '#B8323C', fontFamily: "'Mochiy Pop One', sans-serif", fontSize: '9px', lineHeight: '1', transform: 'rotate(-8deg)', flexShrink: '0', boxSizing: 'border-box' }}>Waiting</span>
</div>
<div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}><Icon svg={ICONS[6]} /><span style={{ flexGrow: '1' }}><div role={'img'} aria-label={'22 h left of 24 hours'} style={{ height: '10px', border: '2px solid #2E2430', borderRadius: '999px', overflow: 'hidden', background: '#FFFFFF', boxSizing: 'content-box' }}><span style={{ display: 'block', width: '92%', height: '100%', background: '#F6D98A', borderRight: '2px solid #2E2430', boxSizing: 'border-box' }}></span></div></span><span style={{ fontSize: '12px', fontWeight: '900', whiteSpace: 'nowrap' }}>goes back in 22 h</span></div>
</li>
</ul>
<div style={{ background: '#ECE8F8', border: '2px solid #2E2430', borderRadius: '20px', padding: '10px 14px', display: 'flex', gap: '10px', alignItems: 'flex-start' }}>
<Icon svg={ICONS[7]} />
<p style={{ margin: '0', fontSize: '12.5px', fontWeight: '700', lineHeight: '1.45' }}>Your key lives on this phone, so money can only land while you have the app open. Payments wait up to 24 hours for you.</p>
</div>
<div style={{ marginTop: 'auto', display: 'flex', flexDirection: 'column', gap: '2px', paddingBottom: '10px' }}>
<p style={{ margin: '0 0 8px', textAlign: 'center', fontSize: '12.5px', fontWeight: '900', color: '#6E5A68' }}>One touch of your key accepts all three</p>
<a href="#" className={'tg-press'} style={{ height: '60px', borderRadius: '22px', background: '#F4B6C2', border: '2px solid #2E2430', boxShadow: '0 5px 0 #2E2430', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '10px', fontFamily: "'Mochiy Pop One', sans-serif", fontSize: '18px', color: '#2E2430', textDecoration: 'none', boxSizing: 'border-box', flexShrink: '0', whiteSpace: 'nowrap' }}><Icon svg={ICONS[8]} />Accept all ₱450</a>
<a href="#" style={{ minHeight: '44px', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '13.5px', fontWeight: '900', textDecoration: 'underline', textUnderlineOffset: '3px', flexShrink: '0' }}>Sell unlocks while you sleep: set up a helper</a>
</div>
</main>
</div>

    </>
  );
}
