/* Generated from design/screens/F_NotFound.dc.html by scripts/board-to-tsx.py. Wire data by hand. */
export const ICONS = [
  '<svg aria-hidden="true" width="390" height="330" viewBox="0 0 390 330" style="position: absolute; left: 0; top: 0; opacity: 0.5"><defs><pattern id="nf-sp" width="28" height="28" patternUnits="userSpaceOnUse"><g fill="none" stroke="#CBC3EC" stroke-width="1.2"><circle cx="0" cy="0" r="14.0"/><circle cx="28" cy="0" r="14.0"/><circle cx="0" cy="28" r="14.0"/><circle cx="28" cy="28" r="14.0"/><circle cx="14.0" cy="14.0" r="14.0"/></g></pattern></defs><rect width="390" height="330" fill="url(#nf-sp)"/></svg>',
  '<svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><path d="M15 5l-7 7 7 7"/></svg>',
  '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/></svg>',
  '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><path d="M12 4v5M12 15v5M4 12h5M15 12h5"/></svg>',
  '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><path d="M4 11l8-7 8 7"/><path d="M6 10v10h12V10"/></svg>'
] as const;

function Icon({ svg }: { svg: string }) {
  return <span style={{ display: "inline-flex", lineHeight: 0 }} dangerouslySetInnerHTML={{ __html: svg }} />;
}

export function BoardFNotFound() {
  return (
    <>

<div style={{ width: '390px', height: '844px', boxSizing: 'border-box', background: '#ECE8F8', color: '#2E2430', fontFamily: "'Zen Maru Gothic', system-ui, sans-serif", fontWeight: '500', position: 'relative', overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
<div style={{ position: 'relative', height: '330px', flexShrink: '0', background: '#ECE8F8', overflow: 'hidden' }}>
<Icon svg={ICONS[0]} />
<img src="/art/boardfnotfound-1.svg" alt="" width={390} height={330} style={{ position: 'absolute', left: '0', top: '0' }} />
<a href="#" aria-label={'Back to Tsunagu home'} className={'press'} style={{ position: 'absolute', left: '20px', top: '16px', width: '44px', height: '44px', borderRadius: '50%', background: '#FFFFFF', border: '2px solid #2E2430', boxShadow: '0 3px 0 #2E2430', display: 'flex', alignItems: 'center', justifyContent: 'center', boxSizing: 'border-box', zIndex: '3' }}><Icon svg={ICONS[1]} /></a>
<span lang={'ja'} aria-hidden={'true'} style={{ position: 'absolute', top: '18px', right: '22px', writingMode: 'vertical-rl', fontFamily: "'Mochiy Pop One', sans-serif", fontWeight: '400', fontSize: '15px', letterSpacing: '0.2em', padding: '10px 5px 8px', background: '#FFFFFF', border: '2px solid #2E2430', borderRadius: '10px', boxShadow: '0 3px 0 #2E2430', zIndex: '2' }}>迷子</span>
</div><div style={{ background: '#FBF6EE', borderTop: '2px solid #2E2430', flexGrow: '1', display: 'flex', flexDirection: 'column', gap: '12px', padding: '18px 20px 20px', position: 'relative' }}>
<h1 style={{ margin: '0', fontFamily: "'Mochiy Pop One', sans-serif", fontWeight: '400', fontSize: '22px', lineHeight: '1.3' }}>There's no page at tsunagu/xyz</h1>
<p style={{ margin: '0', fontSize: '13.5px', fontWeight: '700', color: '#6E5A68', lineHeight: '1.45' }}>Check the spelling, or ask the person for their link again. It may have changed.</p>
<form role={'search'} action={'F_NotFound.dc.html'} style={{ display: 'flex', flexDirection: 'column', gap: '6px', margin: '0' }}>
<label htmlFor={'nf-q'} style={{ fontSize: '13px', fontWeight: '900', paddingLeft: '4px' }}>Find a creator</label>
<div style={{ display: 'flex', gap: '8px' }}>
<input id={'nf-q'} type={'search'} name={'q'} value={'xyz'} style={{ flexGrow: '1', minWidth: '0', height: '50px', borderRadius: '16px', background: '#FFFFFF', border: '2px solid #2E2430', padding: '0 14px', fontFamily: "'Zen Maru Gothic', sans-serif", fontWeight: '700', fontSize: '15px', color: '#2E2430', outline: '0', boxSizing: 'border-box' }} />
<button type={'submit'} aria-label={'Search'} className={'press'} style={{ width: '54px', height: '50px', borderRadius: '16px', background: '#CBC3EC', border: '2px solid #2E2430', boxShadow: '0 3px 0 #2E2430', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '0', cursor: 'pointer', flexShrink: '0' }}><Icon svg={ICONS[2]} /></button>
</div>
</form>
<div style={{ background: '#FCF0CC', border: '2px solid #2E2430', borderRadius: '22px', boxShadow: '0 3px 0 #2E2430', padding: '14px', display: 'flex', flexDirection: 'column', gap: '10px', flexShrink: '0' }}>
<div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}><span style={{ width: '40px', height: '40px', borderRadius: '50%', background: '#FFFFFF', border: '2px solid #2E2430', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: '0', boxSizing: 'border-box' }}><Icon svg={ICONS[3]} /></span><div style={{ display: 'flex', flexDirection: 'column' }}><span style={{ fontWeight: '900', fontSize: '14.5px' }}>This name is free</span><span style={{ fontSize: '13px', fontWeight: '700', color: '#6E5A68' }}>tsunagu/xyz could be your page, live in a minute.</span></div></div>
<a href="#" className={'press'} style={{ height: '52px', borderRadius: '22px', background: '#F4B6C2', border: '2px solid #2E2430', boxShadow: '0 4px 0 #2E2430', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '10px', fontFamily: "'Mochiy Pop One', sans-serif", fontWeight: '400', fontSize: '16px', textDecoration: 'none', boxSizing: 'border-box', flexShrink: '0' }}>Claim tsunagu/xyz</a>
</div>
<div style={{ flexGrow: '1' }}></div>
<a href="#" className={'press'} style={{ height: '48px', borderRadius: '18px', background: '#FFFFFF', border: '2px solid #2E2430', boxShadow: '0 3px 0 #2E2430', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', fontWeight: '900', fontSize: '15px', textDecoration: 'none', boxSizing: 'border-box', flexShrink: '0' }}><Icon svg={ICONS[4]} />Go to Tsunagu home</a></div>
</div>

    </>
  );
}
