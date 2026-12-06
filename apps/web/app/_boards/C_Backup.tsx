/* Generated from design/screens/C_Backup.dc.html by scripts/board-to-tsx.py. Wire data by hand. */
export const ICONS = [
  '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><path d="M15 5l-7 7 7 7"/></svg>',
  '<svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><path d="M5 12l5 5 9-10"/></svg>',
  '<svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><path d="M5 12l5 5 9-10"/></svg>',
  '<svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><path d="M5 12l5 5 9-10"/></svg>',
  '<svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="3" stroke-linecap="round" style="flex-shrink: 0"><path d="M7 7l10 10M17 7L7 17"/></svg>',
  '<svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><path d="M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6z"/><path d="M9 12l2 2 4-4"/></svg>',
  '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><path d="M5 12l5 5 9-10"/></svg>'
] as const;

function Icon({ svg }: { svg: string }) {
  return <span style={{ display: "inline-flex", lineHeight: 0 }} dangerouslySetInnerHTML={{ __html: svg }} />;
}

export function C_Backup() {
  return (
    <>

<div style={{ width: '390px', height: '844px', boxSizing: 'border-box', background: '#FBF6EE', color: '#2E2430', fontFamily: "'Zen Maru Gothic', system-ui, sans-serif", fontWeight: '500', position: 'relative', overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
<header style={{ height: '222px', borderBottom: '2px solid #2E2430', position: 'relative', flexShrink: '0' }}>
<img src="/art/c_backup-1.svg" alt="" width={390} height={222} style={{ position: 'absolute', left: '0', top: '0' }} />
<div style={{ position: 'absolute', left: '20px', top: '14px' }}><a href="#" aria-label={'Back'} className={'tg-press'} style={{ width: '44px', height: '44px', borderRadius: '50%', background: '#FFFFFF', border: '2px solid #2E2430', boxShadow: '0 3px 0 #2E2430', display: 'flex', alignItems: 'center', justifyContent: 'center', boxSizing: 'border-box', flexShrink: '0' }}><Icon svg={ICONS[0]} /></a></div>
<span lang={'ja'} aria-hidden={'true'} style={{ writingMode: 'vertical-rl', fontFamily: "'Mochiy Pop One', sans-serif", letterSpacing: '0.18em', color: '#6E5A68', position: 'absolute', right: '26px', top: '18px', fontSize: '15px' }}>あんしん</span>
</header>
<main style={{ display: 'flex', flexDirection: 'column', gap: '11px', padding: '14px 20px 0', flexGrow: '1' }}>
<div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}><h1 style={{ margin: '0', fontFamily: "'Mochiy Pop One', sans-serif", fontWeight: '400', fontSize: '23px', lineHeight: '1.25' }}>If you lose this phone</h1><p style={{ margin: '0', fontSize: '13.5px', fontWeight: '700', lineHeight: '1.45' }}>Your pocket is backed up to your passkey before every payment it signs. Sign in on a new phone, open your pocket, and tap I lost that phone: your money comes back to your wallet.</p></div>
<div style={{ background: '#E6F2E3', border: '2px solid #2E2430', borderRadius: '24px', boxShadow: '0 3px 0 #2E2430', padding: '10px 14px', display: 'flex', flexDirection: 'column', gap: '6px' }}><h2 style={{ margin: '0', fontSize: '14px', fontWeight: '900' }}>Safe</h2>
<ul style={{ listStyle: 'none', margin: '0', padding: '0', display: 'flex', flexDirection: 'column', gap: '6px' }}>
<li style={{ display: 'flex', gap: '10px', alignItems: 'flex-start', fontSize: '13px', fontWeight: '700', lineHeight: '1.4' }}><Icon svg={ICONS[1]} /><span>Your page, your name tsunagu/hana and your record.</span></li>
<li style={{ display: 'flex', gap: '10px', alignItems: 'flex-start', fontSize: '13px', fontWeight: '700', lineHeight: '1.4' }}><Icon svg={ICONS[2]} /><span>Your balance comes back to the CKB wallet you filled it from, after the network's safety wait (about 4 hours).</span></li><li style={{ display: 'flex', gap: '10px', alignItems: 'flex-start', fontSize: '13px', fontWeight: '700', lineHeight: '1.4' }}><Icon svg={ICONS[3]} /><span>Money you had put into an order comes back once its hold runs out, unless the order filled; your balance waits for it and comes back with it.</span></li>
</ul></div>
<div style={{ background: '#FBE3E8', border: '2px solid #2E2430', borderRadius: '24px', boxShadow: '0 3px 0 #2E2430', padding: '10px 14px', display: 'flex', flexDirection: 'column', gap: '6px' }}><h2 style={{ margin: '0', fontSize: '14px', fontWeight: '900' }}>Lost</h2>
<ul style={{ listStyle: 'none', margin: '0', padding: '0', display: 'flex', flexDirection: 'column', gap: '6px' }}>
<li style={{ display: 'flex', gap: '10px', alignItems: 'flex-start', fontSize: '13px', fontWeight: '700', lineHeight: '1.4' }}><Icon svg={ICONS[4]} /><span>Payments still waiting for you go back to the people who sent them.</span></li>
</ul></div>
<section aria-labelledby={'bk-now'} style={{ background: '#FFFFFF', border: '2px solid #2E2430', borderRadius: '22px', boxShadow: '0 4px 0 #2E2430', padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
<div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}><span style={{ width: '36px', height: '36px', borderRadius: '12px', background: '#F6D98A', border: '2px solid #2E2430', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: '0', boxSizing: 'border-box' }}><Icon svg={ICONS[5]} /></span><h2 id={'bk-now'} style={{ margin: '0', fontSize: '14px', fontWeight: '900', lineHeight: '1.35' }}>Check this one thing now</h2></div>
<p style={{ margin: '0', fontSize: '13px', fontWeight: '700', lineHeight: '1.45' }}>Your money comes back to your CKB wallet: make sure you can still open it.</p>
<button type={'button'} className={'tg-press'} style={{ height: '52px', borderRadius: '18px', background: '#F4B6C2', border: '2px solid #2E2430', boxShadow: '0 4px 0 #2E2430', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', fontFamily: "'Mochiy Pop One', sans-serif", fontSize: '16px', color: '#2E2430', cursor: 'pointer' }}><Icon svg={ICONS[6]} />Check my CKB wallet</button>
</section>
<div style={{ marginTop: 'auto', paddingBottom: '10px' }}><a href="#" style={{ minHeight: '44px', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '13.5px', fontWeight: '900', textDecoration: 'underline', textUnderlineOffset: '3px', flexShrink: '0' }}>Moving to a new phone? See the steps</a></div>
</main>
</div>

    </>
  );
}
