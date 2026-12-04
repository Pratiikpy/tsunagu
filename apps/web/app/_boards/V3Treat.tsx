/* Generated from design/screens/V3Treat.dc.html by scripts/board-to-tsx.py. Wire data by hand. */
export const ICONS = [
  '<svg aria-hidden="true" width="390" height="844" viewBox="0 0 390 844" style="position: absolute; left: 0; top: 0; opacity: 0.45"><defs><pattern id="tr-sp" width="28" height="28" patternUnits="userSpaceOnUse"><g fill="none" stroke="#F4B6C2" stroke-width="1.2"><circle cx="0" cy="0" r="14.0"/><circle cx="28" cy="0" r="14.0"/><circle cx="0" cy="28" r="14.0"/><circle cx="28" cy="28" r="14.0"/><circle cx="14.0" cy="14.0" r="14.0"/></g></pattern></defs><rect width="390" height="844" fill="url(#tr-sp)"/></svg>',
  '<svg role="img" aria-label="Hana\'s avatar, a mochi bunny with a red bow" width="66" height="66" viewBox="0 0 100 100"><g style="animation: bob 3.2s ease-in-out infinite"><path d="M33 38C25 12 33 3 40 6s7 20 5 30z" fill="#FFFFFF" stroke="#2E2430" stroke-width="3.03" stroke-linejoin="round"/><path d="M67 38C75 12 67 3 60 6s-7 20-5 30z" fill="#FFFFFF" stroke="#2E2430" stroke-width="3.03" stroke-linejoin="round"/><path d="M37.5 30c.5-9 0-14 1.5-17M62.5 30c-.5-9 0-14-1.5-17" fill="none" stroke="#FBE3E8" stroke-width="4" stroke-linecap="round"/><ellipse cx="50" cy="61" rx="38" ry="30" fill="#FFFFFF" stroke="#2E2430" stroke-width="3.03"/><path d="M30 60q6-8 12 0M58 60q6-8 12 0" fill="none" stroke="#2E2430" stroke-width="3.4" stroke-linecap="round"/><ellipse cx="27" cy="67" rx="6.5" ry="4" fill="#F4B6C2"/><ellipse cx="73" cy="67" rx="6.5" ry="4" fill="#F4B6C2"/><path d="M43 65q7 12 14 0z" fill="#2E2430" stroke="#2E2430" stroke-width="2.72" stroke-linejoin="round"/><path d="M46.5 69.5q3.5 3 7 0" fill="#F4B6C2"/><path d="M63 31c-7-7-13-3-11 2s8 3 11-2zM63 31c7-7 13-3 11 2s-8 3-11-2z" fill="#D9434E" stroke="#2E2430" stroke-width="2.42" stroke-linejoin="round"/><circle cx="63" cy="31" r="2.8" fill="#D9434E" stroke="#2E2430" stroke-width="2.12"/></g></svg>',
  '<svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  '<svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><path d="M12 20s-7-4.5-7-10a4 4 0 017-2.5A4 4 0 0119 10c0 5.5-7 10-7 10z"/></svg>'
] as const;

function Icon({ svg }: { svg: string }) {
  return <span style={{ display: "inline-flex", lineHeight: 0 }} dangerouslySetInnerHTML={{ __html: svg }} />;
}

export function BoardV3Treat() {
  return (
    <>

<div style={{ width: '390px', height: '844px', boxSizing: 'border-box', background: '#FBE3E8', color: '#2E2430', fontFamily: "'Zen Maru Gothic', system-ui, sans-serif", fontWeight: '500', position: 'relative', overflow: 'hidden', display: 'flex', flexDirection: 'column', justifyContent: 'flex-end' }}>
<Icon svg={ICONS[0]} />
<img src="/art/boardv3treat-1.svg" alt="" width={390} height={300} style={{ position: 'absolute', left: '0', top: '0', pointerEvents: 'none' }} /><div style={{ background: '#FBF6EE', borderTop: '2px solid #2E2430', borderRadius: '34px 34px 0 0', padding: '0 20px 22px', display: 'flex', flexDirection: 'column', gap: '14px', position: 'relative', flexShrink: '0' }}>
<div style={{ display: 'flex', justifyContent: 'center', marginTop: '-46px' }}><div style={{ width: '88px', height: '88px', borderRadius: '50%', background: '#FCF0CC', border: '2px solid #2E2430', boxShadow: '0 4px 0 #2E2430', display: 'flex', alignItems: 'center', justifyContent: 'center', boxSizing: 'border-box', flexShrink: '0' }}><Icon svg={ICONS[1]} /></div></div>
<a href="#" aria-label={"Close and go back to Hana's page"} className={'press'} style={{ position: 'absolute', right: '18px', top: '10px', width: '44px', height: '44px', borderRadius: '50%', background: '#FFFFFF', border: '2px solid #2E2430', boxShadow: '0 3px 0 #2E2430', display: 'flex', alignItems: 'center', justifyContent: 'center', boxSizing: 'border-box', zIndex: '3' }}><Icon svg={ICONS[2]} /></a>
<div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '4px', textAlign: 'center', marginTop: '-4px' }}>
<h1 style={{ margin: '0', fontFamily: "'Mochiy Pop One', sans-serif", fontWeight: '400', fontSize: '22px' }}>Send Hana a treat</h1>
<p style={{ margin: '0', fontSize: '13px', fontWeight: '700', color: '#6E5A68', lineHeight: '1.45' }}>Goes straight to Hana, right away.</p>
</div>
<div role={'group'} aria-label={'Treat amount'} style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: '8px' }}><button type={'button'} aria-pressed={'false'} className={'press'} style={{ height: '52px', borderRadius: '18px', background: '#FFFFFF', border: '2px solid #2E2430', boxShadow: '0 3px 0 #2E2430', transform: 'none', fontFamily: "'Mochiy Pop One', sans-serif", fontWeight: '400', fontSize: '16px', color: '#2E2430', cursor: 'pointer', padding: '0' }}>₱50</button><button type={'button'} aria-pressed={'true'} className={'press'} style={{ height: '52px', borderRadius: '18px', background: '#F4B6C2', border: '2px solid #2E2430', boxShadow: '0 1px 0 #2E2430', transform: 'translateY(2px)', fontFamily: "'Mochiy Pop One', sans-serif", fontWeight: '400', fontSize: '16px', color: '#2E2430', cursor: 'pointer', padding: '0' }}>₱100</button><button type={'button'} aria-pressed={'false'} className={'press'} style={{ height: '52px', borderRadius: '18px', background: '#FFFFFF', border: '2px solid #2E2430', boxShadow: '0 3px 0 #2E2430', transform: 'none', fontFamily: "'Mochiy Pop One', sans-serif", fontWeight: '400', fontSize: '16px', color: '#2E2430', cursor: 'pointer', padding: '0' }}>₱200</button><button type={'button'} aria-pressed={'false'} className={'press'} style={{ height: '52px', borderRadius: '18px', background: '#FFFFFF', border: '2px solid #2E2430', boxShadow: '0 3px 0 #2E2430', transform: 'none', fontFamily: "'Mochiy Pop One', sans-serif", fontWeight: '400', fontSize: '16px', color: '#2E2430', cursor: 'pointer', padding: '0' }}>₱500</button></div>
<div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
<label htmlFor={'treat-note'} style={{ fontSize: '13px', fontWeight: '900', paddingLeft: '4px' }}>Say something nice (optional)</label>
<textarea id={'treat-note'} rows={2} style={{ borderRadius: '18px', background: '#FFFFFF', border: '2px solid #2E2430', padding: '11px 14px', fontFamily: "'Zen Maru Gothic', sans-serif", fontWeight: '700', fontSize: '15px', color: '#2E2430', resize: 'none', outline: '0', boxSizing: 'border-box', width: '100%', lineHeight: '1.4' }} defaultValue={'thank you for running these!'} />
</div>
<div style={{ background: '#FFFFFF', border: '2px dashed #2E2430', borderRadius: '20px', padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: '7px', fontSize: '14px', fontWeight: '700' }}>
<div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: '10px' }}><span>Hana gets</span><span style={{ fontWeight: '900', textAlign: 'right' }}>₱100</span></div>
<div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: '10px' }}><span>Paying from your Tsunagu pocket</span><span style={{ fontWeight: '900', textAlign: 'right' }}>₱650</span></div>
<div style={{ height: '2px', background: '#2E2430', opacity: '0.1' }}></div>
<div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}><span style={{ fontWeight: '900' }}>You pay</span><span style={{ fontFamily: "'Mochiy Pop One', sans-serif", fontWeight: '400', fontSize: '15px' }}>1 × ₱100 = ₱100</span></div>
</div>
<a href="#" className={'press'} style={{ height: '60px', borderRadius: '22px', background: '#F4B6C2', border: '2px solid #2E2430', boxShadow: '0 4px 0 #2E2430', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '10px', fontFamily: "'Mochiy Pop One', sans-serif", fontWeight: '400', fontSize: '18.5px', textDecoration: 'none', boxSizing: 'border-box', flexShrink: '0' }}><Icon svg={ICONS[3]} />Send ₱100 treat</a>
<p style={{ margin: '-2px 0 0', fontSize: '12.5px', fontWeight: '700', color: '#6E5A68', textAlign: 'center' }}>Your note goes on Hana's thank-you wall.</p>
</div>
</div>

    </>
  );
}
