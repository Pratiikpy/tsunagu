/* Generated from design/screens/C_Devices.dc.html by scripts/board-to-tsx.py. Wire data by hand. */
export const ICONS = [
  '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><path d="M15 5l-7 7 7 7"/></svg>',
  '<svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><path d="M5 12h14"/><path d="M13 6l6 6-6 6"/></svg>',
  '<svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><path d="M5 12h14"/><path d="M13 6l6 6-6 6"/></svg>',
  '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><path d="M8 8l-4 4 4 4M16 8l4 4-4 4M13.5 6l-3 12"/></svg>',
  '<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><path d="M12 5v14M5 12h14"/></svg>',
  '<svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><path d="M5 12l5 5 9-10"/></svg>'
] as const;

function Icon({ svg }: { svg: string }) {
  return <span style={{ display: "inline-flex", lineHeight: 0 }} dangerouslySetInnerHTML={{ __html: svg }} />;
}

export function C_Devices() {
  return (
    <>

<div style={{ width: '390px', height: '844px', boxSizing: 'border-box', background: '#FBF6EE', color: '#2E2430', fontFamily: "'Zen Maru Gothic', system-ui, sans-serif", fontWeight: '500', position: 'relative', overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
<header style={{ height: '150px', borderBottom: '2px solid #2E2430', position: 'relative', flexShrink: '0' }}>
<img src="/art/c_devices-1.svg" alt="" width={390} height={150} style={{ position: 'absolute', left: '0', top: '0' }} />
<div style={{ position: 'absolute', left: '20px', top: '14px' }}><a href="#" aria-label={'Back'} className={'tg-press'} style={{ width: '44px', height: '44px', borderRadius: '50%', background: '#FFFFFF', border: '2px solid #2E2430', boxShadow: '0 3px 0 #2E2430', display: 'flex', alignItems: 'center', justifyContent: 'center', boxSizing: 'border-box', flexShrink: '0' }}><Icon svg={ICONS[0]} /></a></div>
<div style={{ position: 'absolute', left: '20px', bottom: '16px', width: '190px', display: 'flex', flexDirection: 'column', gap: '2px' }}>
<h1 style={{ margin: '0', fontFamily: "'Mochiy Pop One', sans-serif", fontWeight: '400', fontSize: '22px', lineHeight: '1.25' }}>Move to a<br />new phone</h1>
<span lang={'ja'} style={{ fontSize: '12px', fontWeight: '900', color: '#6E5A68' }}>ひっこし</span>
</div>
</header>
<main style={{ display: 'flex', flexDirection: 'column', gap: '11px', padding: '14px 20px 0', flexGrow: '1' }}>
<p style={{ margin: '0', fontSize: '13.5px', fontWeight: '700', lineHeight: '1.45' }}>Your key stays on one phone at a time. Moving takes four steps, in this order:</p>
<div style={{ background: '#FFFFFF', border: '2px solid #2E2430', borderRadius: '24px', boxShadow: '0 3px 0 #2E2430', padding: '4px 14px' }}><ol style={{ listStyle: 'none', margin: '0', padding: '0', display: 'flex', flexDirection: 'column' }}>
<li><a href="#" className={'tg-press'} style={{ minHeight: '50px', display: 'flex', alignItems: 'center', gap: '10px', textDecoration: 'none' }}><span style={{ width: '28px', height: '28px', borderRadius: '50%', border: '2px solid #2E2430', background: '#FFFFFF', display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: "'Mochiy Pop One', sans-serif", fontSize: '13px', flexShrink: '0', boxSizing: 'border-box' }}>1</span><span style={{ flexGrow: '1', display: 'flex', flexDirection: 'column', gap: '1px', minWidth: '0' }}><span style={{ fontWeight: '900', fontSize: '13.5px' }}>Finish or close open orders</span><span style={{ fontSize: '12px', fontWeight: '700', color: '#6E5A68' }}>Batch 3 is still open</span></span><Icon svg={ICONS[1]} /></a></li>
<li aria-hidden={'true'} style={{ height: '0', borderTop: '2px dashed #CBC3EC' }}></li>
<li><a href="#" className={'tg-press'} style={{ minHeight: '50px', display: 'flex', alignItems: 'center', gap: '10px', textDecoration: 'none' }}><span style={{ width: '28px', height: '28px', borderRadius: '50%', border: '2px solid #2E2430', background: '#FFFFFF', display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: "'Mochiy Pop One', sans-serif", fontSize: '13px', flexShrink: '0', boxSizing: 'border-box' }}>2</span><span style={{ flexGrow: '1', display: 'flex', flexDirection: 'column', gap: '1px', minWidth: '0' }}><span style={{ fontWeight: '900', fontSize: '13.5px' }}>Take everything out</span><span style={{ fontSize: '12px', fontWeight: '700', color: '#6E5A68' }}>It goes to your CKB wallet</span></span><Icon svg={ICONS[2]} /></a></li>
<li aria-hidden={'true'} style={{ height: '0', borderTop: '2px dashed #CBC3EC' }}></li>
<li style={{ minHeight: '50px', display: 'flex', alignItems: 'center', gap: '10px' }}><span style={{ width: '28px', height: '28px', borderRadius: '50%', border: '2px solid #2E2430', background: '#FFFFFF', display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: "'Mochiy Pop One', sans-serif", fontSize: '13px', flexShrink: '0', boxSizing: 'border-box' }}>3</span><span style={{ flexGrow: '1', display: 'flex', flexDirection: 'column', gap: '1px', minWidth: '0' }}><span style={{ fontWeight: '900', fontSize: '13.5px' }}>Sign in on the new phone</span><span style={{ fontSize: '12px', fontWeight: '700', color: '#6E5A68' }}>With your passkey</span></span></li>
<li aria-hidden={'true'} style={{ height: '0', borderTop: '2px dashed #CBC3EC' }}></li>
<li style={{ minHeight: '50px', display: 'flex', alignItems: 'center', gap: '10px' }}><span style={{ width: '28px', height: '28px', borderRadius: '50%', border: '2px solid #2E2430', background: '#FFFFFF', display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: "'Mochiy Pop One', sans-serif", fontSize: '13px', flexShrink: '0', boxSizing: 'border-box' }}>4</span><span style={{ flexGrow: '1', display: 'flex', flexDirection: 'column', gap: '1px', minWidth: '0' }}><span style={{ fontWeight: '900', fontSize: '13.5px' }}>Set up your pocket again</span><span style={{ fontSize: '12px', fontWeight: '700', color: '#6E5A68' }}>Then your blocks take money again</span></span></li>
</ol></div>
<section aria-labelledby={'dv-helper'} style={{ border: '2px dashed #2E2430', borderRadius: '22px', background: '#ECE8F8', padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: '9px' }}>
<div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}><span style={{ width: '40px', height: '40px', borderRadius: '13px', background: '#FFFFFF', border: '2px solid #2E2430', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: '0', boxSizing: 'border-box' }}><Icon svg={ICONS[3]} /></span><h2 id={'dv-helper'} style={{ margin: '0', flexGrow: '1', fontFamily: "'Mochiy Pop One', sans-serif", fontWeight: '400', fontSize: '15px', lineHeight: '1.3' }}>A device that stays on</h2></div>
<div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12.5px', fontWeight: '900' }}>Helper status <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', background: '#FFFFFF', border: '2px solid #2E2430', borderRadius: '999px', padding: '2px 10px', fontSize: '12px', fontWeight: '900', whiteSpace: 'nowrap' }}>Not set up</span></div>
<p style={{ margin: '0', fontSize: '12.5px', fontWeight: '700', lineHeight: '1.45' }}>A helper is a <strong style={{ fontWeight: '900' }}>separate pocket</strong> on a computer you leave on. It takes money for the blocks you give it: unlocks, pay as you go and access for apps. It never holds a copy of this phone's key.</p>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', alignItems: 'center' }}><span style={{ fontSize: '12px', fontWeight: '900' }}>It could take money for:</span><span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', background: '#ECE8F8', border: '2px solid #2E2430', borderRadius: '999px', padding: '2px 10px', fontSize: '12px', fontWeight: '900', whiteSpace: 'nowrap' }}>Packing day vlog</span><span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', background: '#ECE8F8', border: '2px solid #2E2430', borderRadius: '999px', padding: '2px 10px', fontSize: '12px', fontWeight: '900', whiteSpace: 'nowrap' }}>How I make stickers</span><span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', background: '#E6F2E3', border: '2px solid #2E2430', borderRadius: '999px', padding: '2px 10px', fontSize: '12px', fontWeight: '900', whiteSpace: 'nowrap' }}>Access for apps</span></div>
<button type={'button'} className={'tg-press'} style={{ height: '44px', padding: '0 12px', borderRadius: '14px', background: '#F4B6C2', border: '2px solid #2E2430', boxShadow: '0 3px 0 #2E2430', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '6px', fontFamily: "'Zen Maru Gothic', sans-serif", fontWeight: '900', fontSize: '13px', color: '#2E2430', cursor: 'pointer', textDecoration: 'none', boxSizing: 'border-box', flexShrink: '0', whiteSpace: 'nowrap', width: '100%' }}><Icon svg={ICONS[4]} />Set up a helper</button>
</section>
<div style={{ marginTop: 'auto', paddingBottom: '16px' }}><a href="#" className={'tg-press'} style={{ height: '54px', borderRadius: '22px', background: '#F4B6C2', border: '2px solid #2E2430', boxShadow: '0 5px 0 #2E2430', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '10px', fontFamily: "'Mochiy Pop One', sans-serif", fontSize: '18px', color: '#2E2430', textDecoration: 'none', boxSizing: 'border-box', flexShrink: '0', whiteSpace: 'nowrap' }}>Done<Icon svg={ICONS[5]} /></a></div>
</main>
</div>

    </>
  );
}
