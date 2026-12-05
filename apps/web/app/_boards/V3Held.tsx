/* Generated from design/screens/V3Held.dc.html by scripts/board-to-tsx.py. Wire data by hand. */
export const ICONS = [
  '<svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><path d="M15 5l-7 7 7 7"/></svg>',
  '<svg role="img" aria-label="24 of 30 places linked, and you are number 24, circled in red" width="300" height="78" viewBox="0 0 300 78" style="align-self: center; flex-shrink: 0; overflow: visible"> <defs> <pattern id="hd-on" width="120" height="26" patternUnits="userSpaceOnUse"> <g stroke="#2E2430" stroke-width="1.8"><circle cx="15" cy="13" r="10.5" fill="#F4B6C2"/><circle cx="45" cy="13" r="10.5" fill="#F6D98A"/><circle cx="75" cy="13" r="10.5" fill="#BCDDB7"/><circle cx="105" cy="13" r="10.5" fill="#CBC3EC"/></g> <g fill="#2E2430"><circle cx="11.5" cy="13" r="1.5"/><circle cx="18.5" cy="13" r="1.5"/><circle cx="41.5" cy="13" r="1.5"/><circle cx="48.5" cy="13" r="1.5"/><circle cx="71.5" cy="13" r="1.5"/><circle cx="78.5" cy="13" r="1.5"/><circle cx="101.5" cy="13" r="1.5"/><circle cx="108.5" cy="13" r="1.5"/></g> </pattern> <pattern id="hd-off" width="30" height="26" patternUnits="userSpaceOnUse"> <circle cx="15" cy="13" r="10" fill="#FBF6EE" stroke="#2E2430" stroke-width="1.6" stroke-dasharray="3 4" opacity="0.4"/> </pattern> </defs> <g stroke="#D9434E" stroke-width="2.6" stroke-linecap="round" fill="none" style="animation: sway 3.4s ease-in-out infinite"><path d="M15 13h270"/><path d="M15 39h270"/><path d="M15 65h90"/></g> <rect x="0" y="0" width="300" height="26" fill="url(#hd-on)"/> <rect x="0" y="26" width="300" height="26" fill="url(#hd-on)"/> <rect x="0" y="52" width="120" height="26" fill="url(#hd-on)"/> <rect x="120" y="52" width="180" height="26" fill="url(#hd-off)"/> <g style="animation: pop .55s ease-out both .15s; transform-box: fill-box; transform-origin: center"><circle cx="105" cy="65" r="10.5" fill="#CBC3EC" stroke="#2E2430" stroke-width="1.8"/><circle cx="101.5" cy="65" r="1.5" fill="#2E2430"/><circle cx="108.5" cy="65" r="1.5" fill="#2E2430"/><circle cx="105" cy="65" r="13.4" fill="none" stroke="#D9434E" stroke-width="2.4"/></g> </svg>',
  '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>',
  '<svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><path d="M12 15V4"/><path d="M7 8l5-5 5 5"/><path d="M5 13v6h14v-6"/></svg>'
] as const;

function Icon({ svg }: { svg: string }) {
  return <span style={{ display: "inline-flex", lineHeight: 0 }} dangerouslySetInnerHTML={{ __html: svg }} />;
}

export function BoardV3Held() {
  return (
    <>

<div style={{ width: '390px', height: '844px', boxSizing: 'border-box', background: '#E6F2E3', color: '#2E2430', fontFamily: "'Zen Maru Gothic', system-ui, sans-serif", fontWeight: '500', position: 'relative', overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
<div style={{ position: 'relative', height: '330px', flexShrink: '0' }}>
<img src="/art/boardv3held-1.svg" alt="" width={390} height={330} style={{ position: 'absolute', left: '0', top: '0', opacity: '0.9' }} />
<img src="/art/boardv3held-2.svg" alt="" width={390} height={330} style={{ position: 'absolute', left: '0', top: '0' }} />
<a href="#" aria-label={"Back to Hana's page"} className={'press'} style={{ position: 'absolute', left: '20px', top: '16px', width: '44px', height: '44px', borderRadius: '50%', background: '#FFFFFF', border: '2px solid #2E2430', boxShadow: '0 3px 0 #2E2430', display: 'flex', alignItems: 'center', justifyContent: 'center', boxSizing: 'border-box', zIndex: '3' }}><Icon svg={ICONS[0]} /></a>
<span lang={'ja'} aria-hidden={'true'} style={{ position: 'absolute', top: '18px', right: '22px', writingMode: 'vertical-rl', fontFamily: "'Mochiy Pop One', sans-serif", fontWeight: '400', fontSize: '15px', letterSpacing: '0.2em', padding: '10px 5px 8px', background: '#FFFFFF', border: '2px solid #2E2430', borderRadius: '10px', boxShadow: '0 3px 0 #2E2430', zIndex: '2' }}>預かり中</span>
</div>
<div style={{ background: '#FBF6EE', borderTop: '2px solid #2E2430', flexGrow: '1', display: 'flex', flexDirection: 'column', gap: '14px', padding: '18px 20px 20px', position: 'relative' }}>
<div style={{ position: 'absolute', right: '18px', top: '-42px', zIndex: '2' }}><div style={{ width: '76px', height: '76px', borderRadius: '50%', border: '2.5px solid #B8323C', boxShadow: 'inset 0 0 0 3px #FFFFFF, inset 0 0 0 4.5px #B8323C', background: '#FFFFFF', color: '#B8323C', transform: 'rotate(-10deg)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', boxSizing: 'border-box', flexShrink: '0', lineHeight: '1.05' }}><span style={{ fontFamily: "'Mochiy Pop One', sans-serif", fontWeight: '400', fontSize: '16.3px' }}>Held</span><span lang={'ja'} style={{ fontWeight: '900', fontSize: '11.4px', letterSpacing: '0.1em' }}>預かり</span></div></div><h1 style={{ margin: '0', fontFamily: "'Mochiy Pop One', sans-serif", fontWeight: '400', fontSize: '22.5px', lineHeight: '1.3', paddingRight: '78px' }}>You're in!<br />Your ₱350 is safe.</h1>
<div style={{ background: '#FFFFFF', border: '2px solid #2E2430', borderRadius: '26px', boxShadow: '0 4px 0 #2E2430', padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: '10px', flexShrink: '0' }}>
<Icon svg={ICONS[1]} />
<div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13.5px', fontWeight: '900' }}><span>24 of 30 linked · you're the red circle</span><span style={{ color: '#6E5A68' }}>6 to go</span></div>
<div style={{ height: '2px', background: '#2E2430', opacity: '0.1' }}></div>
<div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13.5px', fontWeight: '700' }}><Icon svg={ICONS[2]} /><span>Closes <strong>8 Dec, 9:00 pm</strong> · 4 days left</span></div>
</div>
<p style={{ margin: '0', fontSize: '13.5px', fontWeight: '700', color: '#6E5A68', lineHeight: '1.45', textAlign: 'center', padding: '0 6px' }}>If 30 people join, everyone is charged together. If not, your ₱350 comes back by itself.</p>
<div style={{ flexGrow: '1' }}></div>
<a href="#" className={'press'} style={{ height: '60px', borderRadius: '22px', background: '#F4B6C2', border: '2px solid #2E2430', boxShadow: '0 4px 0 #2E2430', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '10px', fontFamily: "'Mochiy Pop One', sans-serif", fontWeight: '400', fontSize: '18px', textDecoration: 'none', boxSizing: 'border-box', flexShrink: '0' }}><Icon svg={ICONS[3]} />Share to fill it faster</a>
<a href="#" className={'press'} style={{ height: '50px', borderRadius: '18px', background: '#FFFFFF', border: '2px solid #2E2430', boxShadow: '0 3px 0 #2E2430', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', fontWeight: '900', fontSize: '15px', textDecoration: 'none', boxSizing: 'border-box', flexShrink: '0' }}>Back to Hana's page</a>
</div>
</div>

    </>
  );
}
