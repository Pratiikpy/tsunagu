/* Generated from design/screens/C_Notifications.dc.html by scripts/board-to-tsx.py. Wire data by hand. */
export const ICONS = [
  '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><path d="M15 5l-7 7 7 7"/></svg>',
  '<svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><path d="M6 16V11a6 6 0 0112 0v5l2 2H4z"/><path d="M10 20a2 2 0 004 0"/></svg>',
  '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><rect x="3" y="6" width="18" height="12" rx="3"/><circle cx="12" cy="12" r="2.5"/><path d="M7 9v.01M17 15v.01"/></svg>',
  '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><circle cx="8" cy="10" r="3"/><circle cx="16" cy="10" r="3"/><path d="M3 19c.8-3 2.8-4.5 5-4.5s4.2 1.5 5 4.5M11 19c.8-3 2.8-4.5 5-4.5s4.2 1.5 5 4.5"/></svg>',
  '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><circle cx="12" cy="12" r="8"/><path d="M12 7v5l3 2"/></svg>',
  '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><path d="M5 5h14v10H10l-5 4z"/><path d="M9 9h6"/></svg>',
  '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><path d="M12 20s-7-4.5-7-10a4 4 0 017-2.5A4 4 0 0119 10c0 5.5-7 10-7 10z"/></svg>',
  '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><path d="M12 4l2.4 5 5.4.6-4 3.7 1.1 5.4L12 16l-4.9 2.7 1.1-5.4-4-3.7 5.4-.6z"/></svg>',
  '<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><path d="M6 16V11a6 6 0 0112 0v5l2 2H4z"/><path d="M10 20a2 2 0 004 0"/></svg>'
] as const;

function Icon({ svg }: { svg: string }) {
  return <span style={{ display: "inline-flex", lineHeight: 0 }} dangerouslySetInnerHTML={{ __html: svg }} />;
}

export function C_Notifications() {
  return (
    <>

<div style={{ width: '390px', height: '844px', boxSizing: 'border-box', background: '#FBF6EE', color: '#2E2430', fontFamily: "'Zen Maru Gothic', system-ui, sans-serif", fontWeight: '500', position: 'relative', overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
<header style={{ height: '164px', borderBottom: '2px solid #2E2430', position: 'relative', flexShrink: '0' }}>
<img src="/art/c_notifications-1.svg" alt="" width={390} height={164} style={{ position: 'absolute', left: '0', top: '0' }} />
<div style={{ position: 'absolute', left: '20px', top: '14px' }}><a href="#" aria-label={'Back'} className={'tg-press'} style={{ width: '44px', height: '44px', borderRadius: '50%', background: '#FFFFFF', border: '2px solid #2E2430', boxShadow: '0 3px 0 #2E2430', display: 'flex', alignItems: 'center', justifyContent: 'center', boxSizing: 'border-box', flexShrink: '0' }}><Icon svg={ICONS[0]} /></a></div>
<div style={{ position: 'absolute', left: '20px', bottom: '16px', width: '200px', display: 'flex', flexDirection: 'column', gap: '2px' }}>
<h1 style={{ margin: '0', fontFamily: "'Mochiy Pop One', sans-serif", fontWeight: '400', fontSize: '23px', lineHeight: '1.25' }}>Notifications</h1>
<span lang={'ja'} style={{ fontSize: '12px', fontWeight: '900', color: '#6E5A68' }}>おしらせ</span>
</div>
</header>
<main style={{ display: 'flex', flexDirection: 'column', gap: '12px', padding: '14px 20px 0', flexGrow: '1' }}>
<div style={{ background: '#FCF0CC', border: '2px solid #2E2430', borderRadius: '20px', padding: '10px 14px', display: 'flex', gap: '10px', alignItems: 'flex-start' }}>
<Icon svg={ICONS[1]} />
<p style={{ margin: '0', fontSize: '12.5px', fontWeight: '700', lineHeight: '1.45' }}><strong style={{ fontWeight: '900' }}>Waiting money needs you.</strong> Payments wait up to 24 hours for your key, then go back to the sender. Keep these on.</p>
</div>
<div style={{ background: '#FFFFFF', border: '2px solid #2E2430', borderRadius: '24px', boxShadow: '0 3px 0 #2E2430', padding: '4px 12px', display: 'flex', flexDirection: 'column', gap: '2px' }}><div style={{ display: 'flex', alignItems: 'center', gap: '12px', minHeight: '52px' }}>
<span style={{ width: '36px', height: '36px', borderRadius: '12px', background: '#FCF0CC', border: '2px solid #2E2430', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: '0', boxSizing: 'border-box' }}><Icon svg={ICONS[2]} /></span>
<label htmlFor={'nt-wait'} style={{ flexGrow: '1', display: 'flex', flexDirection: 'column', gap: '1px', minWidth: '0', cursor: 'pointer' }}><span style={{ fontWeight: '900', fontSize: '14px', lineHeight: '1.3' }}>Money waiting for you</span><span style={{ fontSize: '12px', fontWeight: '700', color: '#6E5A68', lineHeight: '1.35' }}>The moment it arrives</span></label>
<span style={{ position: 'relative', width: '56px', height: '44px', flexShrink: '0' }}><input id={'nt-wait'} type={'checkbox'} role={'switch'} className={'cg-in'} defaultChecked /><span className={'cg-tr'}><i></i></span></span>
</div>
<div style={{ display: 'flex', alignItems: 'center', gap: '12px', minHeight: '52px' }}>
<span style={{ width: '36px', height: '36px', borderRadius: '12px', background: '#FBE3E8', border: '2px solid #2E2430', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: '0', boxSizing: 'border-box' }}><Icon svg={ICONS[3]} /></span>
<label htmlFor={'nt-fill'} style={{ flexGrow: '1', display: 'flex', flexDirection: 'column', gap: '1px', minWidth: '0', cursor: 'pointer' }}><span style={{ fontWeight: '900', fontSize: '14px', lineHeight: '1.3' }}>Group order filled</span><span style={{ fontSize: '12px', fontWeight: '700', color: '#6E5A68', lineHeight: '1.35' }}>Confirm with one tap</span></label>
<span style={{ position: 'relative', width: '56px', height: '44px', flexShrink: '0' }}><input id={'nt-fill'} type={'checkbox'} role={'switch'} className={'cg-in'} defaultChecked /><span className={'cg-tr'}><i></i></span></span>
</div>
<div style={{ display: 'flex', alignItems: 'center', gap: '12px', minHeight: '52px' }}>
<span style={{ width: '36px', height: '36px', borderRadius: '12px', background: '#ECE8F8', border: '2px solid #2E2430', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: '0', boxSizing: 'border-box' }}><Icon svg={ICONS[4]} /></span>
<label htmlFor={'nt-dead'} style={{ flexGrow: '1', display: 'flex', flexDirection: 'column', gap: '1px', minWidth: '0', cursor: 'pointer' }}><span style={{ fontWeight: '900', fontSize: '14px', lineHeight: '1.3' }}>Deadlines</span><span style={{ fontSize: '12px', fontWeight: '700', color: '#6E5A68', lineHeight: '1.35' }}>Before an order or request closes</span></label>
<span style={{ position: 'relative', width: '56px', height: '44px', flexShrink: '0' }}><input id={'nt-dead'} type={'checkbox'} role={'switch'} className={'cg-in'} defaultChecked /><span className={'cg-tr'}><i></i></span></span>
</div>
<div style={{ display: 'flex', alignItems: 'center', gap: '12px', minHeight: '52px' }}>
<span style={{ width: '36px', height: '36px', borderRadius: '12px', background: '#E6F2E3', border: '2px solid #2E2430', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: '0', boxSizing: 'border-box' }}><Icon svg={ICONS[5]} /></span>
<label htmlFor={'nt-ask'} style={{ flexGrow: '1', display: 'flex', flexDirection: 'column', gap: '1px', minWidth: '0', cursor: 'pointer' }}><span style={{ fontWeight: '900', fontSize: '14px', lineHeight: '1.3' }}>New paid questions</span><span style={{ fontSize: '12px', fontWeight: '700', color: '#6E5A68', lineHeight: '1.35' }}>So you can answer in time</span></label>
<span style={{ position: 'relative', width: '56px', height: '44px', flexShrink: '0' }}><input id={'nt-ask'} type={'checkbox'} role={'switch'} className={'cg-in'} defaultChecked /><span className={'cg-tr'}><i></i></span></span>
</div></div>
<div style={{ background: '#FFFFFF', border: '2px solid #2E2430', borderRadius: '24px', boxShadow: '0 3px 0 #2E2430', padding: '4px 12px', display: 'flex', flexDirection: 'column', gap: '2px' }}><div style={{ display: 'flex', alignItems: 'center', gap: '12px', minHeight: '52px' }}>
<span style={{ width: '36px', height: '36px', borderRadius: '12px', background: '#FCF0CC', border: '2px solid #2E2430', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: '0', boxSizing: 'border-box' }}><Icon svg={ICONS[6]} /></span>
<label htmlFor={'nt-sup'} style={{ flexGrow: '1', display: 'flex', flexDirection: 'column', gap: '1px', minWidth: '0', cursor: 'pointer' }}><span style={{ fontWeight: '900', fontSize: '14px', lineHeight: '1.3' }}>New supporters</span><span style={{ fontSize: '12px', fontWeight: '700', color: '#6E5A68', lineHeight: '1.35' }}>One summary a day</span></label>
<span style={{ position: 'relative', width: '56px', height: '44px', flexShrink: '0' }}><input id={'nt-sup'} type={'checkbox'} role={'switch'} className={'cg-in'} /><span className={'cg-tr'}><i></i></span></span>
</div>
<div style={{ display: 'flex', alignItems: 'center', gap: '12px', minHeight: '52px' }}>
<span style={{ width: '36px', height: '36px', borderRadius: '12px', background: '#ECE8F8', border: '2px solid #2E2430', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: '0', boxSizing: 'border-box' }}><Icon svg={ICONS[7]} /></span>
<label htmlFor={'nt-quiet'} style={{ flexGrow: '1', display: 'flex', flexDirection: 'column', gap: '1px', minWidth: '0', cursor: 'pointer' }}><span style={{ fontWeight: '900', fontSize: '14px', lineHeight: '1.3' }}>Quiet hours</span><span style={{ fontSize: '12px', fontWeight: '700', color: '#6E5A68', lineHeight: '1.35' }}>11 pm to 7 am. Money waiting still comes through</span></label>
<span style={{ position: 'relative', width: '56px', height: '44px', flexShrink: '0' }}><input id={'nt-quiet'} type={'checkbox'} role={'switch'} className={'cg-in'} defaultChecked /><span className={'cg-tr'}><i></i></span></span>
</div></div>
<fieldset style={{ border: '0', margin: '0', padding: '0', minWidth: '0', display: 'flex', flexDirection: 'column', gap: '6px' }}>
<legend style={{ fontSize: '13px', fontWeight: '900', padding: '0 0 6px 4px' }}>Warn me about deadlines</legend>
<div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '8px' }}>
<label style={{ position: 'relative', height: '46px', display: 'block' }}><input type={'radio'} className={'cg-in'} name={'nt-lead'} id={'nt-lead-0'} defaultValue={'1'} /><span className={'cg-pill'} style={{ fontFamily: "'Mochiy Pop One', sans-serif", fontSize: '15px' }}>1 <span style={{ fontFamily: "'Zen Maru Gothic', sans-serif", fontWeight: '900', fontSize: '11.5px', whiteSpace: 'nowrap', flexShrink: '0' }}>hour</span></span></label><label style={{ position: 'relative', height: '46px', display: 'block' }}><input type={'radio'} className={'cg-in'} name={'nt-lead'} id={'nt-lead-1'} defaultValue={'6'} defaultChecked /><span className={'cg-pill'} style={{ fontFamily: "'Mochiy Pop One', sans-serif", fontSize: '15px' }}>6 <span style={{ fontFamily: "'Zen Maru Gothic', sans-serif", fontWeight: '900', fontSize: '11.5px', whiteSpace: 'nowrap', flexShrink: '0' }}>hours</span></span></label><label style={{ position: 'relative', height: '46px', display: 'block' }}><input type={'radio'} className={'cg-in'} name={'nt-lead'} id={'nt-lead-2'} defaultValue={'24'} /><span className={'cg-pill'} style={{ fontFamily: "'Mochiy Pop One', sans-serif", fontSize: '15px' }}>1 <span style={{ fontFamily: "'Zen Maru Gothic', sans-serif", fontWeight: '900', fontSize: '11.5px', whiteSpace: 'nowrap', flexShrink: '0' }}>day</span></span></label>
</div>
</fieldset>
<div style={{ marginTop: 'auto', paddingBottom: '18px' }}><button type={'button'} className={'tg-press'} style={{ height: '44px', padding: '0 12px', borderRadius: '14px', background: '#FFFFFF', border: '2px solid #2E2430', boxShadow: '0 3px 0 #2E2430', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '6px', fontFamily: "'Zen Maru Gothic', sans-serif", fontWeight: '900', fontSize: '13px', color: '#2E2430', cursor: 'pointer', textDecoration: 'none', boxSizing: 'border-box', flexShrink: '0', whiteSpace: 'nowrap', width: '100%' }}><Icon svg={ICONS[8]} />Send me a test notification</button></div>
</main>
</div>

    </>
  );
}
