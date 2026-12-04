/* Generated from design/screens/V3AddMoney.dc.html by scripts/board-to-tsx.py. Wire data by hand. */
export const ICONS = [
  '<svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><path d="M15 5l-7 7 7 7"/></svg>',
  '<svg aria-hidden="true" width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><path d="M4 8V6a2 2 0 012-2h2"/><path d="M16 4h2a2 2 0 012 2v2"/><path d="M20 16v2a2 2 0 01-2 2h-2"/><path d="M8 20H6a2 2 0 01-2-2v-2"/><path d="M9 10v1"/><path d="M15 10v1"/><path d="M9.5 15q2.5 2 5 0"/></svg>',
  '<svg aria-hidden="true" width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><path d="M6 7V6a2 2 0 012-2h9v3"/><rect x="4" y="7" width="16" height="13" rx="3"/><circle cx="15.5" cy="13.5" r="1.3"/></svg>'
] as const;

function Icon({ svg }: { svg: string }) {
  return <span style={{ display: "inline-flex", lineHeight: 0 }} dangerouslySetInnerHTML={{ __html: svg }} />;
}

export function BoardV3AddMoney() {
  return (
    <>

<div style={{ width: '390px', height: '844px', boxSizing: 'border-box', background: '#FBF6EE', color: '#2E2430', fontFamily: "'Zen Maru Gothic', system-ui, sans-serif", fontWeight: '500', position: 'relative', overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
<div style={{ height: '318px', background: '#FCF0CC', borderBottom: '2px solid #2E2430', position: 'relative', flexShrink: '0', overflow: 'hidden' }}>
<img src="/art/boardv3addmoney-1.svg" alt="" width={390} height={318} style={{ position: 'absolute', left: '0', top: '0', opacity: '1.0' }} />
<img src="/art/boardv3addmoney-2.svg" alt="" width={390} height={318} style={{ position: 'absolute', left: '0', top: '0' }} />
<a href="#" aria-label={'Back to the group order'} className={'press'} style={{ position: 'absolute', left: '20px', top: '14px', width: '44px', height: '44px', borderRadius: '50%', background: '#FFFFFF', border: '2px solid #2E2430', boxShadow: '0 3px 0 #2E2430', display: 'flex', alignItems: 'center', justifyContent: 'center', boxSizing: 'border-box', zIndex: '3' }}><Icon svg={ICONS[0]} /></a>
<span lang={'ja'} aria-hidden={'true'} style={{ position: 'absolute', top: '14px', right: '22px', writingMode: 'vertical-rl', fontFamily: "'Mochiy Pop One', sans-serif", fontWeight: '400', fontSize: '15px', letterSpacing: '0.2em', padding: '10px 5px 8px', background: '#FFFFFF', border: '2px solid #2E2430', borderRadius: '10px', boxShadow: '0 3px 0 #2E2430', zIndex: '2' }}>はじめて</span>
</div>
<div style={{ display: 'flex', flexDirection: 'column', gap: '14px', padding: '18px 20px 20px', flexGrow: '1' }}>
<h1 style={{ margin: '0', fontFamily: "'Mochiy Pop One', sans-serif", fontWeight: '400', fontSize: '22px', lineHeight: '1.3', textAlign: 'center' }}>One quick setup,<br />then one tap to pay</h1>
<div style={{ display: 'flex', gap: '12px', alignItems: 'center', background: '#FFFFFF', border: '2px solid #2E2430', borderRadius: '20px', boxShadow: '0 3px 0 #2E2430', padding: '10px 14px 10px 10px' }}>
<span style={{ width: '34px', height: '34px', borderRadius: '50%', background: '#FCF0CC', border: '2px solid #2E2430', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: '0', boxSizing: 'border-box', fontFamily: "'Mochiy Pop One', sans-serif", fontWeight: '400', fontSize: '15px' }}>1</span>
<div style={{ display: 'flex', flexDirection: 'column', gap: '1px', flexGrow: '1' }}><span style={{ fontWeight: '900', fontSize: '14.5px', lineHeight: '1.3' }}>Make your key with your face or fingerprint</span><span style={{ fontSize: '12.5px', fontWeight: '700', color: '#6E5A68' }}>No password, nothing to write down.</span></div>
<Icon svg={ICONS[1]} />
</div><div style={{ display: 'flex', gap: '12px', alignItems: 'center', background: '#FFFFFF', border: '2px solid #2E2430', borderRadius: '20px', boxShadow: '0 3px 0 #2E2430', padding: '10px 14px 10px 10px' }}>
<span style={{ width: '34px', height: '34px', borderRadius: '50%', background: '#FCF0CC', border: '2px solid #2E2430', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: '0', boxSizing: 'border-box', fontFamily: "'Mochiy Pop One', sans-serif", fontWeight: '400', fontSize: '15px' }}>2</span>
<div style={{ display: 'flex', flexDirection: 'column', gap: '1px', flexGrow: '1' }}><span style={{ fontWeight: '900', fontSize: '14.5px', lineHeight: '1.3' }}>Add money once</span><span style={{ fontSize: '12.5px', fontWeight: '700', color: '#6E5A68' }}>After this, every payment is one tap.</span></div>
<Icon svg={ICONS[2]} />
</div>
<div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
<span id={'am-label'} style={{ fontSize: '13px', fontWeight: '900', paddingLeft: '4px' }}>How much to add</span>
<div role={'group'} aria-labelledby={'am-label'} style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '8px' }}><button type={'button'} aria-pressed={'false'} className={'press'} style={{ height: '52px', borderRadius: '18px', background: '#FFFFFF', border: '2px solid #2E2430', boxShadow: '0 3px 0 #2E2430', transform: 'none', fontFamily: "'Mochiy Pop One', sans-serif", fontWeight: '400', fontSize: '16px', color: '#2E2430', cursor: 'pointer', padding: '0' }}>₱500</button><button type={'button'} aria-pressed={'true'} className={'press'} style={{ height: '52px', borderRadius: '18px', background: '#F6D98A', border: '2px solid #2E2430', boxShadow: '0 1px 0 #2E2430', transform: 'translateY(2px)', fontFamily: "'Mochiy Pop One', sans-serif", fontWeight: '400', fontSize: '16px', color: '#2E2430', cursor: 'pointer', padding: '0' }}>₱1,000</button><button type={'button'} aria-pressed={'false'} className={'press'} style={{ height: '52px', borderRadius: '18px', background: '#FFFFFF', border: '2px solid #2E2430', boxShadow: '0 3px 0 #2E2430', transform: 'none', fontFamily: "'Mochiy Pop One', sans-serif", fontWeight: '400', fontSize: '16px', color: '#2E2430', cursor: 'pointer', padding: '0' }}>₱2,000</button></div>
</div>
<p style={{ margin: '0', fontSize: '13px', fontWeight: '700', color: '#6E5A68', lineHeight: '1.45', textAlign: 'center' }}>Covers this ₱350 order with ₱650 left over.<br />Unused money is yours. Take it out any time.</p>
<div style={{ flexGrow: '1' }}></div>
<a href="#" className={'press'} style={{ height: '60px', borderRadius: '22px', background: '#F4B6C2', border: '2px solid #2E2430', boxShadow: '0 4px 0 #2E2430', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '10px', fontFamily: "'Mochiy Pop One', sans-serif", fontWeight: '400', fontSize: '16px', textDecoration: 'none', boxSizing: 'border-box', flexShrink: '0' }}>Make my pocket and add ₱1,000</a>
</div>
</div>

    </>
  );
}
