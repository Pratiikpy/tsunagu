/* Generated from design/screens/V3AddBlock.dc.html by scripts/board-to-tsx.py. Wire data by hand. */
export const ICONS = [
  '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><path d="M15 5l-7 7 7 7"/></svg>',
  '<svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><circle cx="8" cy="10" r="3"/><circle cx="16" cy="10" r="3"/><path d="M3 19c.8-3 2.8-4.5 5-4.5s4.2 1.5 5 4.5M11 19c.8-3 2.8-4.5 5-4.5s4.2 1.5 5 4.5"/></svg>',
  '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><path d="M12 5v14M5 12h14"/></svg>',
  '<svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><path d="M12 20s-7-4.5-7-10a4 4 0 017-2.5A4 4 0 0119 10c0 5.5-7 10-7 10z"/></svg>',
  '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><path d="M12 5v14M5 12h14"/></svg>',
  '<svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><rect x="5" y="11" width="14" height="9" rx="2.5"/><path d="M8 11V8a4 4 0 018 0v3"/></svg>',
  '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><path d="M12 5v14M5 12h14"/></svg>',
  '<svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><path d="M5 5h14v10H10l-5 4z"/><path d="M9 9h6"/></svg>',
  '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><path d="M12 5v14M5 12h14"/></svg>',
  '<svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><path d="M12 4l2.4 5 5.4.6-4 3.7 1.1 5.4L12 16l-4.9 2.7 1.1-5.4-4-3.7 5.4-.6z"/></svg>',
  '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><path d="M12 5v14M5 12h14"/></svg>',
  '<svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><path d="M12 20v-7"/><path d="M12 13L6 7M12 13l6-6"/><path d="M4 9V5h4M20 9V5h-4"/></svg>',
  '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><path d="M12 5v14M5 12h14"/></svg>'
] as const;

function Icon({ svg }: { svg: string }) {
  return <span style={{ display: "inline-flex", lineHeight: 0 }} dangerouslySetInnerHTML={{ __html: svg }} />;
}

export function BoardV3AddBlock() {
  return (
    <>

<div style={{ width: '390px', height: '844px', boxSizing: 'border-box', background: '#FBF6EE', color: '#2E2430', fontFamily: "'Zen Maru Gothic', system-ui, sans-serif", fontWeight: '500', position: 'relative', overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
<header style={{ height: '188px', borderBottom: '2px solid #2E2430', position: 'relative', flexShrink: '0' }}>
<img src="/art/boardv3addblock-1.svg" alt="" width={390} height={188} style={{ position: 'absolute', left: '0', top: '0' }} />
<div style={{ position: 'absolute', left: '20px', top: '14px' }}><a href="#" aria-label={'Back'} className={'tg-press'} style={{ width: '44px', height: '44px', borderRadius: '50%', background: '#FFFFFF', border: '2px solid #2E2430', boxShadow: '0 3px 0 #2E2430', display: 'flex', alignItems: 'center', justifyContent: 'center', boxSizing: 'border-box', flexShrink: '0' }}><Icon svg={ICONS[0]} /></a></div>
<div style={{ position: 'absolute', left: '20px', top: '70px', width: '190px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
<h1 style={{ margin: '0', fontFamily: "'Mochiy Pop One', sans-serif", fontWeight: '400', fontSize: '22px', lineHeight: '1.28' }}>Add your<br />first block</h1>
<p style={{ margin: '0', fontSize: '13px', fontWeight: '700', color: '#6E5A68' }}>Tap one. You can add more later.</p>
</div>
</header>
<main style={{ padding: '18px 20px 0', flexGrow: '1' }}>
<ul style={{ listStyle: 'none', margin: '0', padding: '0', display: 'flex', flexDirection: 'column', gap: '13px' }}>
<li><a href="#" className={'tg-press tg-wig'} style={{ minHeight: '70px', borderRadius: '22px', background: '#FBE3E8', border: '2px solid #2E2430', boxShadow: '0 4px 0 #2E2430', display: 'flex', alignItems: 'center', gap: '12px', padding: '10px 14px', textDecoration: 'none', boxSizing: 'border-box' }}>
<span style={{ width: '42px', height: '42px', borderRadius: '14px', background: '#FFFFFF', border: '2px solid #2E2430', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: '0', boxSizing: 'border-box' }}><Icon svg={ICONS[1]} /></span>
<span style={{ flexGrow: '1', display: 'flex', flexDirection: 'column', gap: '2px', minWidth: '0' }}>
<span style={{ display: 'flex', alignItems: 'center', gap: '8px' }}><span style={{ fontFamily: "'Mochiy Pop One', sans-serif", fontSize: '15px' }}>Group order</span><span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', background: '#F6D98A', border: '2px solid #2E2430', borderRadius: '999px', padding: '1px 8px', fontSize: '11px', fontWeight: '900', whiteSpace: 'nowrap' }}>Popular</span></span>
<span style={{ fontSize: '12.5px', fontWeight: '700', lineHeight: '1.35', color: '#2E2430' }}>Only happens if enough people join. Refunds itself.</span>
</span>
<Icon svg={ICONS[2]} />
</a></li>
<li><a href="#" className={'tg-press tg-wig'} style={{ minHeight: '70px', borderRadius: '22px', background: '#FFFFFF', border: '2px solid #2E2430', boxShadow: '0 3px 0 #2E2430', display: 'flex', alignItems: 'center', gap: '12px', padding: '10px 14px', textDecoration: 'none', boxSizing: 'border-box' }}>
<span style={{ width: '42px', height: '42px', borderRadius: '14px', background: '#FCF0CC', border: '2px solid #2E2430', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: '0', boxSizing: 'border-box' }}><Icon svg={ICONS[3]} /></span>
<span style={{ flexGrow: '1', display: 'flex', flexDirection: 'column', gap: '2px', minWidth: '0' }}>
<span style={{ display: 'flex', alignItems: 'center', gap: '8px' }}><span style={{ fontFamily: "'Mochiy Pop One', sans-serif", fontSize: '15px' }}>Tip jar</span></span>
<span style={{ fontSize: '12.5px', fontWeight: '700', lineHeight: '1.35', color: '#6E5A68' }}>Supporters send any amount with a note.</span>
</span>
<Icon svg={ICONS[4]} />
</a></li>
<li><a href="#" className={'tg-press tg-wig'} style={{ minHeight: '70px', borderRadius: '22px', background: '#FFFFFF', border: '2px solid #2E2430', boxShadow: '0 3px 0 #2E2430', display: 'flex', alignItems: 'center', gap: '12px', padding: '10px 14px', textDecoration: 'none', boxSizing: 'border-box' }}>
<span style={{ width: '42px', height: '42px', borderRadius: '14px', background: '#ECE8F8', border: '2px solid #2E2430', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: '0', boxSizing: 'border-box' }}><Icon svg={ICONS[5]} /></span>
<span style={{ flexGrow: '1', display: 'flex', flexDirection: 'column', gap: '2px', minWidth: '0' }}>
<span style={{ display: 'flex', alignItems: 'center', gap: '8px' }}><span style={{ fontFamily: "'Mochiy Pop One', sans-serif", fontSize: '15px' }}>Unlock</span></span>
<span style={{ fontSize: '12.5px', fontWeight: '700', lineHeight: '1.35', color: '#6E5A68' }}>Sell a file, post or video. Opens the moment it's paid.</span>
</span>
<Icon svg={ICONS[6]} />
</a></li>
<li><a href="#" className={'tg-press tg-wig'} style={{ minHeight: '70px', borderRadius: '22px', background: '#FFFFFF', border: '2px solid #2E2430', boxShadow: '0 3px 0 #2E2430', display: 'flex', alignItems: 'center', gap: '12px', padding: '10px 14px', textDecoration: 'none', boxSizing: 'border-box' }}>
<span style={{ width: '42px', height: '42px', borderRadius: '14px', background: '#E6F2E3', border: '2px solid #2E2430', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: '0', boxSizing: 'border-box' }}><Icon svg={ICONS[7]} /></span>
<span style={{ flexGrow: '1', display: 'flex', flexDirection: 'column', gap: '2px', minWidth: '0' }}>
<span style={{ display: 'flex', alignItems: 'center', gap: '8px' }}><span style={{ fontFamily: "'Mochiy Pop One', sans-serif", fontSize: '15px' }}>Reply or refund</span></span>
<span style={{ fontSize: '12.5px', fontWeight: '700', lineHeight: '1.35', color: '#6E5A68' }}>Paid questions. You're paid when you answer.</span>
</span>
<Icon svg={ICONS[8]} />
</a></li>
<li><a href="#" className={'tg-press tg-wig'} style={{ minHeight: '70px', borderRadius: '22px', background: '#FFFFFF', border: '2px solid #2E2430', boxShadow: '0 3px 0 #2E2430', display: 'flex', alignItems: 'center', gap: '12px', padding: '10px 14px', textDecoration: 'none', boxSizing: 'border-box' }}>
<span style={{ width: '42px', height: '42px', borderRadius: '14px', background: '#FCF0CC', border: '2px solid #2E2430', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: '0', boxSizing: 'border-box' }}><Icon svg={ICONS[9]} /></span>
<span style={{ flexGrow: '1', display: 'flex', flexDirection: 'column', gap: '2px', minWidth: '0' }}>
<span style={{ display: 'flex', alignItems: 'center', gap: '8px' }}><span style={{ fontFamily: "'Mochiy Pop One', sans-serif", fontSize: '15px' }}>Membership</span></span>
<span style={{ fontSize: '12.5px', fontWeight: '700', lineHeight: '1.35', color: '#6E5A68' }}>Monthly supporters with perks you choose.</span>
</span>
<Icon svg={ICONS[10]} />
</a></li>
<li><a href="#" className={'tg-press tg-wig'} style={{ minHeight: '70px', borderRadius: '22px', background: '#FFFFFF', border: '2px solid #2E2430', boxShadow: '0 3px 0 #2E2430', display: 'flex', alignItems: 'center', gap: '12px', padding: '10px 14px', textDecoration: 'none', boxSizing: 'border-box' }}>
<span style={{ width: '42px', height: '42px', borderRadius: '14px', background: '#ECE8F8', border: '2px solid #2E2430', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: '0', boxSizing: 'border-box' }}><Icon svg={ICONS[11]} /></span>
<span style={{ flexGrow: '1', display: 'flex', flexDirection: 'column', gap: '2px', minWidth: '0' }}>
<span style={{ display: 'flex', alignItems: 'center', gap: '8px' }}><span style={{ fontFamily: "'Mochiy Pop One', sans-serif", fontSize: '15px' }}>Split with friends</span></span>
<span style={{ fontSize: '12.5px', fontWeight: '700', lineHeight: '1.35', color: '#6E5A68' }}>Share each payment with collaborators automatically.</span>
</span>
<Icon svg={ICONS[12]} />
</a></li>
</ul>
</main>
</div>

    </>
  );
}
