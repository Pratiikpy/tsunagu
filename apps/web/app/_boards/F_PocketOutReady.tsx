/* Generated from design/screens/F_PocketOutReady.dc.html by scripts/board-to-tsx.py. Wire data by hand. */
export const ICONS = [
  '<svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><path d="M15 5l-7 7 7 7"/></svg>',
  '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><path d="M5 12l5 5 9-10"/></svg>',
  '<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><path d="M6 7V6a2 2 0 012-2h9v3"/><rect x="4" y="7" width="16" height="13" rx="3"/><circle cx="15.5" cy="13.5" r="1.3"/></svg>',
  '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>',
  '<svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><path d="M12 4l9 16H3z"/><path d="M12 10v4M12 17v.5"/></svg>',
  '<svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><path d="M12 15V4"/><path d="M8 8l4-4 4 4"/><path d="M5 14v4a2 2 0 002 2h10a2 2 0 002-2v-4"/></svg>',
  '<svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>',
  '<svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><circle cx="12" cy="12" r="8.5"/><path d="M12 8v8M8 12h8"/></svg>',
  '<svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><path d="M12 15V4"/><path d="M8 8l4-4 4 4"/><path d="M5 14v4a2 2 0 002 2h10a2 2 0 002-2v-4"/></svg>'
] as const;

function Icon({ svg }: { svg: string }) {
  return <span style={{ display: "inline-flex", lineHeight: 0 }} dangerouslySetInnerHTML={{ __html: svg }} />;
}

export function BoardFPocketOutReady() {
  return (
    <>

<div style={{ width: '390px', height: '844px', boxSizing: 'border-box', background: '#E6F2E3', color: '#2E2430', fontFamily: "'Zen Maru Gothic', system-ui, sans-serif", fontWeight: '500', position: 'relative', overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
<div style={{ position: 'relative', height: '164px', flexShrink: '0', background: '#E6F2E3', overflow: 'hidden' }}>
<img src="/art/boardfpocketoutready-1.svg" alt="" width={390} height={164} style={{ position: 'absolute', left: '0', top: '0', opacity: '0.9' }} />
<img src="/art/boardfpocketoutready-2.svg" alt="" width={390} height={164} style={{ position: 'absolute', left: '0', top: '0' }} />
<a href="#" aria-label={'Back to your pocket'} className={'press'} style={{ position: 'absolute', left: '20px', top: '16px', width: '44px', height: '44px', borderRadius: '50%', background: '#FFFFFF', border: '2px solid #2E2430', boxShadow: '0 3px 0 #2E2430', display: 'flex', alignItems: 'center', justifyContent: 'center', boxSizing: 'border-box', zIndex: '3' }}><Icon svg={ICONS[0]} /></a>
<span lang={'ja'} aria-hidden={'true'} style={{ position: 'absolute', top: '18px', right: '22px', writingMode: 'vertical-rl', fontFamily: "'Mochiy Pop One', sans-serif", fontWeight: '400', fontSize: '15px', letterSpacing: '0.2em', padding: '10px 5px 8px', background: '#FFFFFF', border: '2px solid #2E2430', borderRadius: '10px', boxShadow: '0 3px 0 #2E2430', zIndex: '2' }}>出金</span>
</div><div style={{ background: '#FBF6EE', borderTop: '2px solid #2E2430', flexGrow: '1', display: 'flex', flexDirection: 'column', gap: '10px', padding: '14px 20px 14px', position: 'relative' }}>
<div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
<h1 style={{ margin: '0', fontFamily: "'Mochiy Pop One', sans-serif", fontWeight: '400', fontSize: '22px' }}>Take everything out</h1>
<p style={{ margin: '0', fontSize: '13px', fontWeight: '700', color: '#6E5A68', lineHeight: '1.45' }}>In this version the whole pocket comes out at once.</p>
</div>
<div style={{ background: '#E6F2E3', border: '2px solid #2E2430', borderRadius: '18px', padding: '10px 14px', display: 'flex', alignItems: 'center', gap: '10px', flexShrink: '0' }}>
<Icon svg={ICONS[1]} /><p style={{ margin: '0', fontSize: '13.5px', fontWeight: '700', lineHeight: '1.4' }}>Nothing is held right now, so you can take everything out.</p>
</div>
<div style={{ background: '#FFFFFF', border: '2px solid #2E2430', borderRadius: '26px', boxShadow: '0 4px 0 #2E2430', padding: '12px 16px', display: 'flex', flexDirection: 'column', gap: '9px', flexShrink: '0' }}>
<div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: '10px' }}><span>Ready in your pocket</span><span style={{ fontWeight: '900', textAlign: 'right' }}><span style={{ fontFamily: "'Mochiy Pop One', sans-serif", fontWeight: '400', fontSize: '17px' }}>₱650</span></span></div>
<div style={{ height: '2px', background: '#2E2430', opacity: '0.1', flexShrink: '0' }}></div>
<div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}><span style={{ width: '34px', height: '34px', borderRadius: '50%', background: '#ECE8F8', border: '2px solid #2E2430', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: '0', boxSizing: 'border-box' }}><Icon svg={ICONS[2]} /></span><div style={{ display: 'flex', flexDirection: 'column', flexGrow: '1' }}><span style={{ fontSize: '12.5px', fontWeight: '900', color: '#6E5A68' }}>Goes to</span><span style={{ fontWeight: '900', fontSize: '14.5px' }}>Your CKB wallet <span style={{ fontWeight: '700', color: '#6E5A68' }}>ckt1q…7h4x</span></span><span style={{ fontSize: '12.5px', fontWeight: '700', color: '#6E5A68' }}>The one you added money from</span></div></div>
<div style={{ display: 'flex', alignItems: 'center', gap: '10px', fontSize: '13.5px', fontWeight: '700' }}><Icon svg={ICONS[3]} /><span>Arrives in a few minutes · small network fee</span></div>
</div>
<div style={{ background: '#FFFFFF', border: '2px dashed #2E2430', borderRadius: '20px', padding: '10px 14px', display: 'flex', alignItems: 'center', gap: '12px', flexShrink: '0' }}>
<Icon svg={ICONS[4]} /><p style={{ margin: '0', fontSize: '13.5px', fontWeight: '700', lineHeight: '1.4' }}><strong>This closes your pocket.</strong> To pay or receive again later, you set up a new one.</p>
</div>
<div style={{ flexGrow: '1' }}></div>
<div style={{ background: '#FFFFFF', border: '2px dashed #2E2430', borderRadius: '20px', padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: '10px', flexShrink: '0' }}><h2 style={{ margin: '0', fontSize: '14px', fontWeight: '900' }}>What happens next</h2><ol style={{ listStyle: 'none', margin: '0', padding: '0', display: 'flex', flexDirection: 'column', gap: '9px' }}><li style={{ display: 'flex', alignItems: 'center', gap: '10px' }}><span style={{ width: '30px', height: '30px', borderRadius: '50%', background: '#FCF0CC', border: '2px solid #2E2430', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: '0', boxSizing: 'border-box' }}><Icon svg={ICONS[5]} /></span><span style={{ fontSize: '13.5px', fontWeight: '700', lineHeight: '1.35' }}>Your <strong>₱650</strong> leaves the pocket in one go.</span></li><li style={{ display: 'flex', alignItems: 'center', gap: '10px' }}><span style={{ width: '30px', height: '30px', borderRadius: '50%', background: '#ECE8F8', border: '2px solid #2E2430', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: '0', boxSizing: 'border-box' }}><Icon svg={ICONS[6]} /></span><span style={{ fontSize: '13.5px', fontWeight: '700', lineHeight: '1.35' }}>It reaches your CKB wallet in a few minutes.</span></li><li style={{ display: 'flex', alignItems: 'center', gap: '10px' }}><span style={{ width: '30px', height: '30px', borderRadius: '50%', background: '#E6F2E3', border: '2px solid #2E2430', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: '0', boxSizing: 'border-box' }}><Icon svg={ICONS[7]} /></span><span style={{ fontSize: '13.5px', fontWeight: '700', lineHeight: '1.35' }}>Set up a new pocket any time to pay again.</span></li></ol></div><div style={{ flexGrow: '1' }}></div><a href="#" className={'press'} style={{ height: '58px', borderRadius: '22px', background: '#F4B6C2', border: '2px solid #2E2430', boxShadow: '0 4px 0 #2E2430', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '10px', fontFamily: "'Mochiy Pop One', sans-serif", fontWeight: '400', fontSize: '14.5px', textDecoration: 'none', boxSizing: 'border-box', flexShrink: '0' }}><Icon svg={ICONS[8]} />Take out ₱650 and close my pocket</a></div>
</div>

    </>
  );
}
