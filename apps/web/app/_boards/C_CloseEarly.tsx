/* Generated from design/screens/C_CloseEarly.dc.html by scripts/board-to-tsx.py. Wire data by hand. */
export const ICONS = [
  '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><path d="M9 7L4 12l5 5"/><path d="M4 12h10a6 6 0 010 12"/></svg>',
  '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><rect x="3" y="6" width="18" height="12" rx="3"/><circle cx="12" cy="12" r="2.5"/><path d="M7 9v.01M17 15v.01"/></svg>',
  '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><path d="M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1-1"/></svg>',
  '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><rect x="5" y="11" width="14" height="9" rx="2.5"/><path d="M8 11V8a4 4 0 018 0v3"/></svg>',
  '<svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><path d="M9 7L4 12l5 5"/><path d="M4 12h10a6 6 0 010 12"/></svg>'
] as const;

function Icon({ svg }: { svg: string }) {
  return <span style={{ display: "inline-flex", lineHeight: 0 }} dangerouslySetInnerHTML={{ __html: svg }} />;
}

export function BoardCCloseEarly() {
  return (
    <>

<div style={{ width: '390px', height: '844px', boxSizing: 'border-box', background: '#FBF6EE', color: '#2E2430', fontFamily: "'Zen Maru Gothic', system-ui, sans-serif", fontWeight: '500', position: 'relative', overflow: 'hidden' }}>
<img src="/art/boardccloseearly-1.svg" alt="" width={390} height={844} style={{ position: 'absolute', left: '0', top: '0' }} />
<img src="/art/boardccloseearly-2.svg" alt="" width={390} height={120} style={{ position: 'absolute', left: '0', top: '196px' }} />
<section role={'dialog'} aria-modal={'true'} aria-labelledby={'ce-title'} style={{ position: 'absolute', left: '0', right: '0', bottom: '0', height: '534px', background: '#FBF6EE', borderTop: '2px solid #2E2430', borderRadius: '30px 30px 0 0', boxShadow: '0 -4px 0 #2E2430', padding: '12px 20px 18px', boxSizing: 'border-box', display: 'flex', flexDirection: 'column', gap: '12px' }}>
<span aria-hidden={'true'} style={{ alignSelf: 'center', width: '52px', height: '6px', borderRadius: '3px', background: '#CBC3EC', border: '2px solid #2E2430' }}></span>
<div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
<h1 id={'ce-title'} style={{ margin: '0', fontFamily: "'Mochiy Pop One', sans-serif", fontWeight: '400', fontSize: '23px', lineHeight: '1.25' }}>Close batch 3 early?</h1>
<p style={{ margin: '0', fontSize: '14px', fontWeight: '700', lineHeight: '1.45' }}>It hasn't filled yet: 23 of 30 joined. Closing now means:</p>
</div>
<div style={{ background: '#FFFFFF', border: '2px solid #2E2430', borderRadius: '24px', boxShadow: '0 4px 0 #2E2430', padding: '12px 14px' }}><ul style={{ listStyle: 'none', margin: '0', padding: '0', display: 'flex', flexDirection: 'column', gap: '6px' }}>
<li style={{ display: 'flex', gap: '12px', alignItems: 'center', minHeight: '44px' }}><span style={{ width: '34px', height: '34px', borderRadius: '11px', background: '#E6F2E3', border: '2px solid #2E2430', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: '0', boxSizing: 'border-box' }}><Icon svg={ICONS[0]} /></span><span style={{ fontSize: '13.5px', fontWeight: '700', lineHeight: '1.4' }}><strong style={{ fontWeight: '900' }}>All 23 joiners get ₱350 back.</strong> ₱8,050 in total goes back by itself.</span></li>
<li style={{ display: 'flex', gap: '12px', alignItems: 'center', minHeight: '44px' }}><span style={{ width: '34px', height: '34px', borderRadius: '11px', background: '#FCF0CC', border: '2px solid #2E2430', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: '0', boxSizing: 'border-box' }}><Icon svg={ICONS[1]} /></span><span style={{ fontSize: '13.5px', fontWeight: '700', lineHeight: '1.4' }}>Nobody is charged, and you pay no fee.</span></li>
<li style={{ display: 'flex', gap: '12px', alignItems: 'center', minHeight: '44px' }}><span style={{ width: '34px', height: '34px', borderRadius: '11px', background: '#ECE8F8', border: '2px solid #2E2430', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: '0', boxSizing: 'border-box' }}><Icon svg={ICONS[2]} /></span><span style={{ fontSize: '13.5px', fontWeight: '700', lineHeight: '1.4' }}>The order link stops taking new joins.</span></li>
<li style={{ display: 'flex', gap: '12px', alignItems: 'center', minHeight: '44px' }}><span style={{ width: '34px', height: '34px', borderRadius: '11px', background: '#FBE3E8', border: '2px solid #2E2430', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: '0', boxSizing: 'border-box' }}><Icon svg={ICONS[3]} /></span><span style={{ fontSize: '13.5px', fontWeight: '700', lineHeight: '1.4' }}>It can't be reopened. You can start batch 4 any time.</span></li>
</ul></div>
<div style={{ marginTop: 'auto', display: 'flex', flexDirection: 'column', gap: '12px' }}>
<a href="#" className={'tg-press'} style={{ height: '60px', borderRadius: '22px', background: '#F4B6C2', border: '2px solid #2E2430', boxShadow: '0 5px 0 #2E2430', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '10px', fontFamily: "'Mochiy Pop One', sans-serif", fontSize: '16.5px', color: '#2E2430', textDecoration: 'none', boxSizing: 'border-box', flexShrink: '0', whiteSpace: 'nowrap' }}><Icon svg={ICONS[4]} />Close and refund everyone</a>
<a href="#" className={'tg-press'} style={{ height: '54px', borderRadius: '22px', background: '#FFFFFF', border: '2px solid #2E2430', boxShadow: '0 5px 0 #2E2430', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '10px', fontFamily: "'Mochiy Pop One', sans-serif", fontSize: '16px', color: '#2E2430', textDecoration: 'none', boxSizing: 'border-box', flexShrink: '0', whiteSpace: 'nowrap' }}>Keep it open</a>
</div>
</section>
</div>

    </>
  );
}
