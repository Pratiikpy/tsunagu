/* Generated from design/screens/F_Empty.dc.html by scripts/board-to-tsx.py. Wire data by hand. */
export const ICONS = [
  '<svg role="img" aria-label="Yui\'s avatar, a sprout" width="66" height="66" viewBox="0 0 100 100"><g style="animation: bob 3.2s ease-in-out infinite"><path d="M50 34V18" stroke="#2E2430" stroke-width="3.03" stroke-linecap="round"/><path d="M50 22C44 8 26 8 24 16c7 8 18 10 26 6z" fill="#BCDDB7" stroke="#2E2430" stroke-width="3.03" stroke-linejoin="round"/><path d="M50 18c5-12 21-13 24-5-6 8-17 9-24 5z" fill="#BCDDB7" stroke="#2E2430" stroke-width="3.03" stroke-linejoin="round"/><ellipse cx="50" cy="63" rx="36" ry="30" fill="#E6F2E3" stroke="#2E2430" stroke-width="3.03"/><path d="M30 62q6-8 12 0M58 62q6-8 12 0" fill="none" stroke="#2E2430" stroke-width="3.4" stroke-linecap="round"/><ellipse cx="27" cy="69" rx="6.5" ry="4" fill="#F4B6C2"/><ellipse cx="73" cy="69" rx="6.5" ry="4" fill="#F4B6C2"/><path d="M43 67q7 12 14 0z" fill="#2E2430" stroke="#2E2430" stroke-width="2.72" stroke-linejoin="round"/><path d="M46.5 71.5q3.5 3 7 0" fill="#F4B6C2"/></g></svg>',
  '<svg aria-hidden="true" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><path d="M12 4v5M12 15v5M4 12h5M15 12h5"/></svg>',
  '<svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><path d="M6 16v-5a6 6 0 0112 0v5l2 2H4z"/><path d="M10 20.5a2 2 0 004 0"/></svg>',
  '<svg aria-hidden="true" width="240" height="26" viewBox="0 0 240 26" style="align-self: center"><circle cx="15" cy="13" r="10" fill="#FBF6EE" stroke="#2E2430" stroke-width="1.6" stroke-dasharray="3 4" opacity="0.45"/><circle cx="45" cy="13" r="10" fill="#FBF6EE" stroke="#2E2430" stroke-width="1.6" stroke-dasharray="3 4" opacity="0.45"/><circle cx="75" cy="13" r="10" fill="#FBF6EE" stroke="#2E2430" stroke-width="1.6" stroke-dasharray="3 4" opacity="0.45"/><circle cx="105" cy="13" r="10" fill="#FBF6EE" stroke="#2E2430" stroke-width="1.6" stroke-dasharray="3 4" opacity="0.45"/><circle cx="135" cy="13" r="10" fill="#FBF6EE" stroke="#2E2430" stroke-width="1.6" stroke-dasharray="3 4" opacity="0.45"/><circle cx="165" cy="13" r="10" fill="#FBF6EE" stroke="#2E2430" stroke-width="1.6" stroke-dasharray="3 4" opacity="0.45"/><circle cx="195" cy="13" r="10" fill="#FBF6EE" stroke="#2E2430" stroke-width="1.6" stroke-dasharray="3 4" opacity="0.45"/><circle cx="225" cy="13" r="10" fill="#FBF6EE" stroke="#2E2430" stroke-width="1.6" stroke-dasharray="3 4" opacity="0.45"/></svg>',
  '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><path d="M4 11l8-7 8 7"/><path d="M6 10v10h12V10"/></svg>',
  '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><path d="M12 4v5M12 15v5M4 12h5M15 12h5"/></svg>'
] as const;

function Icon({ svg }: { svg: string }) {
  return <span style={{ display: "inline-flex", lineHeight: 0 }} dangerouslySetInnerHTML={{ __html: svg }} />;
}

export function BoardFEmpty() {
  return (
    <>

<div style={{ width: '390px', height: '844px', boxSizing: 'border-box', background: '#FBF6EE', color: '#2E2430', fontFamily: "'Zen Maru Gothic', system-ui, sans-serif", fontWeight: '500', position: 'relative', overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
<div style={{ height: '128px', background: '#E6F2E3', borderBottom: '2px solid #2E2430', position: 'relative', flexShrink: '0', overflow: 'hidden' }}>
<img src="/art/boardfempty-1.svg" alt="" width={390} height={128} style={{ position: 'absolute', left: '0', top: '0', opacity: '1.0' }} />
<img src="/art/boardfempty-2.svg" alt="" width={390} height={128} style={{ position: 'absolute', left: '0', top: '0' }} />
<a href="#" aria-label={'Tsunagu home'} className={'press'} style={{ position: 'absolute', left: '20px', top: '14px', height: '40px', padding: '0 14px', borderRadius: '999px', background: '#FFFFFF', border: '2px solid #2E2430', boxShadow: '0 3px 0 #2E2430', display: 'flex', alignItems: 'center', boxSizing: 'border-box', textDecoration: 'none', fontFamily: "'Mochiy Pop One', sans-serif", fontWeight: '400', fontSize: '14px' }}><span lang={'ja'}>つなぐ</span></a>
</div>
<div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '4px', marginTop: '-46px', position: 'relative', flexShrink: '0' }}>
<div style={{ width: '88px', height: '88px', borderRadius: '50%', background: '#E6F2E3', border: '2px solid #2E2430', boxShadow: '0 4px 0 #2E2430', display: 'flex', alignItems: 'center', justifyContent: 'center', boxSizing: 'border-box', flexShrink: '0' }}><Icon svg={ICONS[0]} /></div>
<div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '6px' }}><h1 style={{ margin: '0', fontFamily: "'Mochiy Pop One', sans-serif", fontWeight: '400', fontSize: '23px', lineHeight: '1.1' }}>tsunagu/yui</h1><span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', background: '#FCF0CC', border: '2px solid #2E2430', borderRadius: '999px', padding: '3px 11px 3px 7px', fontSize: '12px', fontWeight: '900', whiteSpace: 'nowrap' }}><Icon svg={ICONS[1]} />New page</span></div>
<p style={{ margin: '0', fontSize: '13.5px', fontWeight: '700', textAlign: 'center', padding: '0 30px', lineHeight: '1.4' }}>Tiny clay charms, made by hand in Cebu.</p>
</div>
<div style={{ display: 'flex', flexDirection: 'column', gap: '12px', padding: '12px 20px 18px', flexGrow: '1' }}>
<div style={{ background: '#FFFFFF', border: '2px solid #2E2430', borderRadius: '26px', boxShadow: '0 4px 0 #2E2430', padding: '12px 16px 16px', display: 'flex', flexDirection: 'column', gap: '10px', flexShrink: '0' }}>
<img src="/art/boardfempty-3.svg" alt="" width={306} height={116} style={{ alignSelf: 'center', flexShrink: '0' }} />
<div style={{ display: 'flex', flexDirection: 'column', gap: '3px', textAlign: 'center' }}>
<h2 style={{ margin: '0', fontFamily: "'Mochiy Pop One', sans-serif", fontWeight: '400', fontSize: '17px' }}>Nothing here yet</h2>
<p style={{ margin: '0', fontSize: '13px', fontWeight: '700', color: '#6E5A68', lineHeight: '1.45', textAlign: 'center' }}>Yui hasn't added anything to buy or support. New pages usually fill up within a few days.</p>
</div>
<button type={'button'} className={'press'} style={{ height: '52px', borderRadius: '22px', background: '#F4B6C2', border: '2px solid #2E2430', boxShadow: '0 4px 0 #2E2430', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '10px', fontFamily: "'Mochiy Pop One', sans-serif", fontWeight: '400', fontSize: '14.5px', color: '#2E2430', cursor: 'pointer', padding: '0', flexShrink: '0', width: '100%' }}><Icon svg={ICONS[2]} />Tell me when Yui adds things</button>
</div>
<div style={{ background: '#FFFFFF', border: '2px dashed #2E2430', borderRadius: '20px', padding: '10px 14px 12px', display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '13.5px', fontWeight: '700', flexShrink: '0' }}>
<div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}><span style={{ fontWeight: '900', fontSize: '13.5px' }}>Thank-you wall</span><span style={{ fontSize: '12.5px', color: '#6E5A68' }}>0 notes</span></div>
<Icon svg={ICONS[3]} />
<p style={{ margin: '0', fontSize: '13px', lineHeight: '1.4', textAlign: 'center' }}>No notes yet. Supporters' notes will hang here on the red thread.</p>
</div>
<div style={{ flexGrow: '1' }}></div>
<a href="#" className={'press'} style={{ minHeight: '58px', borderRadius: '20px', background: '#FFFFFF', border: '2px solid #2E2430', boxShadow: '0 3px 0 #2E2430', display: 'flex', alignItems: 'center', gap: '12px', padding: '8px 14px 8px 10px', textDecoration: 'none', boxSizing: 'border-box', flexShrink: '0' }}><span style={{ width: '38px', height: '38px', borderRadius: '12px', background: '#E6F2E3', border: '2px solid #2E2430', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: '0', boxSizing: 'border-box' }}><Icon svg={ICONS[4]} /></span><span style={{ display: 'flex', flexDirection: 'column', gap: '1px', flexGrow: '1', minWidth: '0' }}><span style={{ fontWeight: '900', fontSize: '14.5px', lineHeight: '1.25' }}>See a page in full swing</span><span style={{ fontSize: '12.5px', fontWeight: '700', color: '#6E5A68', lineHeight: '1.3' }}>tsunagu/hana · group orders, treats, unlocks</span></span><span style={{ fontFamily: "'Mochiy Pop One', sans-serif", fontWeight: '400', fontSize: '14px', whiteSpace: 'nowrap' }}></span></a>
<a href="#" className={'press'} style={{ height: '48px', borderRadius: '18px', background: '#FFFFFF', border: '2px solid #2E2430', boxShadow: '0 3px 0 #2E2430', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', fontWeight: '900', fontSize: '15px', textDecoration: 'none', boxSizing: 'border-box', flexShrink: '0' }}><Icon svg={ICONS[5]} />Make a page like this</a>
</div>
</div>

    </>
  );
}
