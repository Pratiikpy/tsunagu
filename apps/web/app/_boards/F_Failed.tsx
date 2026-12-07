/* Generated from design/screens/F_Failed.dc.html by scripts/board-to-tsx.py. Wire data by hand. */
export const ICONS = [
  '<svg aria-hidden="true" width="390" height="316" viewBox="0 0 390 316" style="position: absolute; left: 0; top: 0; opacity: 0.5"><defs><pattern id="fl-sp" width="28" height="28" patternUnits="userSpaceOnUse"><g fill="none" stroke="#F4B6C2" stroke-width="1.2"><circle cx="0" cy="0" r="14.0"/><circle cx="28" cy="0" r="14.0"/><circle cx="0" cy="28" r="14.0"/><circle cx="28" cy="28" r="14.0"/><circle cx="14.0" cy="14.0" r="14.0"/></g></pattern></defs><rect width="390" height="316" fill="url(#fl-sp)"/></svg>',
  '<svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><path d="M15 5l-7 7 7 7"/></svg>',
  '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><path d="M6 7V6a2 2 0 012-2h9v3"/><rect x="4" y="7" width="16" height="13" rx="3"/><circle cx="15.5" cy="13.5" r="1.3"/></svg>',
  '<svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><path d="M3 3l18 18"/><path d="M8.5 16.5a5 5 0 017 0"/><path d="M5 12.6a10 10 0 015.2-2.8M19 12.6a10 10 0 00-3.2-2.3"/><path d="M2 9a15 15 0 014.8-3M22 9a15 15 0 00-9.6-3.9"/><path d="M12 20v.5"/></svg>',
  '<svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><path d="M20 11a8 8 0 10-2.3 5.7"/><path d="M20 4v7h-7"/></svg>',
  '<svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><path d="M20 11a8 8 0 10-2.3 5.7"/><path d="M20 4v7h-7"/></svg>'
] as const;

function Icon({ svg }: { svg: string }) {
  return <span style={{ display: "inline-flex", lineHeight: 0 }} dangerouslySetInnerHTML={{ __html: svg }} />;
}

export function BoardFFailed() {
  return (
    <>

<div style={{ width: '390px', height: '844px', boxSizing: 'border-box', background: '#FBE3E8', color: '#2E2430', fontFamily: "'Zen Maru Gothic', system-ui, sans-serif", fontWeight: '500', position: 'relative', overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
<div style={{ position: 'relative', height: '316px', flexShrink: '0', background: '#FBE3E8', overflow: 'hidden' }}>
<Icon svg={ICONS[0]} />
<img src="/art/f_failed-1.svg" alt="" width={390} height={316} style={{ position: 'absolute', left: '0', top: '0' }} />
<a href="#" aria-label={'Back to the group order'} className={'press'} style={{ position: 'absolute', left: '20px', top: '16px', width: '44px', height: '44px', borderRadius: '50%', background: '#FFFFFF', border: '2px solid #2E2430', boxShadow: '0 3px 0 #2E2430', display: 'flex', alignItems: 'center', justifyContent: 'center', boxSizing: 'border-box', zIndex: '3' }}><Icon svg={ICONS[1]} /></a>
<span lang={'ja'} aria-hidden={'true'} style={{ position: 'absolute', top: '18px', right: '22px', writingMode: 'vertical-rl', fontFamily: "'Mochiy Pop One', sans-serif", fontWeight: '400', fontSize: '15px', letterSpacing: '0.2em', padding: '10px 5px 8px', background: '#FFFFFF', border: '2px solid #2E2430', borderRadius: '10px', boxShadow: '0 3px 0 #2E2430', zIndex: '2' }}>もう一度</span>
</div><div style={{ background: '#FBF6EE', borderTop: '2px solid #2E2430', flexGrow: '1', display: 'flex', flexDirection: 'column', gap: '12px', padding: '18px 20px 20px', position: 'relative' }}>
<h1 style={{ margin: '0', fontFamily: "'Mochiy Pop One', sans-serif", fontWeight: '400', fontSize: '22.5px', lineHeight: '1.3' }}>That didn't go through</h1>
<p style={{ margin: '0', fontSize: '13.5px', fontWeight: '700', color: '#6E5A68', lineHeight: '1.45' }}>Your phone lost its connection for a moment, before anything reached Hana. It happens, and nothing was taken.</p>
<div style={{ background: '#E6F2E3', border: '2px solid #2E2430', borderRadius: '20px', boxShadow: '0 3px 0 #2E2430', padding: '12px 14px', display: 'flex', alignItems: 'center', gap: '12px', flexShrink: '0' }}>
<span style={{ width: '44px', height: '44px', borderRadius: '50%', background: '#FFFFFF', border: '2px solid #2E2430', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: '0', boxSizing: 'border-box' }}><Icon svg={ICONS[2]} /></span>
<div style={{ display: 'flex', flexDirection: 'column', gap: '1px' }}><span style={{ fontFamily: "'Mochiy Pop One', sans-serif", fontWeight: '400', fontSize: '16px' }}>₱350 never left your pocket</span><span style={{ fontSize: '13px', fontWeight: '700' }}>Pocket still ₱1,000</span></div>
</div>
<div style={{ background: '#FFFFFF', border: '2px dashed #2E2430', borderRadius: '20px', padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: '10px', flexShrink: '0' }}><h2 style={{ margin: '0', fontSize: '14px', fontWeight: '900' }}>Before you try again</h2><ol style={{ listStyle: 'none', margin: '0', padding: '0', display: 'flex', flexDirection: 'column', gap: '9px' }}><li style={{ display: 'flex', alignItems: 'center', gap: '10px' }}><span style={{ width: '30px', height: '30px', borderRadius: '50%', background: '#ECE8F8', border: '2px solid #2E2430', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: '0', boxSizing: 'border-box' }}><Icon svg={ICONS[3]} /></span><span style={{ fontSize: '13.5px', fontWeight: '700', lineHeight: '1.35' }}>Check you have signal or Wi-Fi.</span></li><li style={{ display: 'flex', alignItems: 'center', gap: '10px' }}><span style={{ width: '30px', height: '30px', borderRadius: '50%', background: '#FCF0CC', border: '2px solid #2E2430', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: '0', boxSizing: 'border-box' }}><Icon svg={ICONS[4]} /></span><span style={{ fontSize: '13.5px', fontWeight: '700', lineHeight: '1.35' }}>Tap try again. You are only charged once.</span></li></ol></div>
<div style={{ flexGrow: '1' }}></div>
<a href="#" className={'press'} style={{ height: '58px', borderRadius: '22px', background: '#F4B6C2', border: '2px solid #2E2430', boxShadow: '0 4px 0 #2E2430', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '10px', fontFamily: "'Mochiy Pop One', sans-serif", fontWeight: '400', fontSize: '17.5px', textDecoration: 'none', boxSizing: 'border-box', flexShrink: '0' }}><Icon svg={ICONS[5]} />Try again: hold ₱350</a>
<a href="#" className={'press'} style={{ height: '48px', borderRadius: '18px', background: '#FFFFFF', border: '2px solid #2E2430', boxShadow: '0 3px 0 #2E2430', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', fontWeight: '900', fontSize: '15px', textDecoration: 'none', boxSizing: 'border-box', flexShrink: '0' }}>Back to Hana's page</a></div>
</div>

    </>
  );
}
