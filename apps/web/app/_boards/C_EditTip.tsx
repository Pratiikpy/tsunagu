/* Generated from design/screens/C_EditTip.dc.html by scripts/board-to-tsx.py. Wire data by hand. */
export const ICONS = [
  '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><path d="M15 5l-7 7 7 7"/></svg>',
  '<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>',
  '<svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><path d="M5 12l5 5 9-10"/></svg>'
] as const;

function Icon({ svg }: { svg: string }) {
  return <span style={{ display: "inline-flex", lineHeight: 0 }} dangerouslySetInnerHTML={{ __html: svg }} />;
}

export function BoardCEditTip() {
  return (
    <>

<div style={{ width: '390px', height: '844px', boxSizing: 'border-box', background: '#FBF6EE', color: '#2E2430', fontFamily: "'Zen Maru Gothic', system-ui, sans-serif", fontWeight: '500', position: 'relative', overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
<header style={{ height: '168px', borderBottom: '2px solid #2E2430', position: 'relative', flexShrink: '0' }}>
<img src="/art/boardcedittip-1.svg" alt="" width={390} height={168} style={{ position: 'absolute', left: '0', top: '0' }} />
<div style={{ position: 'absolute', left: '20px', top: '14px' }}><a href="#" aria-label={'Back'} className={'tg-press'} style={{ width: '44px', height: '44px', borderRadius: '50%', background: '#FFFFFF', border: '2px solid #2E2430', boxShadow: '0 3px 0 #2E2430', display: 'flex', alignItems: 'center', justifyContent: 'center', boxSizing: 'border-box', flexShrink: '0' }}><Icon svg={ICONS[0]} /></a></div>
<div style={{ position: 'absolute', left: '20px', bottom: '16px', width: '230px', display: 'flex', flexDirection: 'column', gap: '2px' }}>
<h1 style={{ margin: '0', fontFamily: "'Mochiy Pop One', sans-serif", fontWeight: '400', fontSize: '22px', lineHeight: '1.25' }}>Tip jar</h1>
<span lang={'ja'} style={{ fontSize: '12px', fontWeight: '900', color: '#6E5A68' }}>おひねり</span>
</div>
</header>
<main style={{ display: 'flex', flexDirection: 'column', gap: '12px', padding: '14px 20px 0', flexGrow: '1', minHeight: '0' }}>
<div style={{ display: 'flex', flexDirection: 'column', gap: '5px', minWidth: '0' }}>
<label htmlFor={'et-title'} style={{ fontSize: '13px', fontWeight: '900', paddingLeft: '4px' }}>Block title</label>
<div style={{ height: '48px', borderRadius: '16px', background: '#FFFFFF', border: '2px solid #2E2430', display: 'flex', alignItems: 'center', padding: '0 12px 0 14px', gap: '4px', boxSizing: 'border-box' }}><input id={'et-title'} className={'tg-ctl'} type={'text'} defaultValue={'Send Hana a treat'} style={{ flexGrow: '1', minWidth: '0', height: '44px', border: '0', outline: '0', background: 'transparent', fontFamily: "'Zen Maru Gothic', sans-serif", fontWeight: '900', fontSize: '15px', color: '#2E2430', padding: '0' }} /></div>
</div>
<fieldset style={{ border: '0', margin: '0', padding: '0', minWidth: '0' }}>
<legend style={{ fontSize: '13px', fontWeight: '900', padding: '0 0 6px 4px' }}>Amounts to offer</legend>
<div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: '8px' }}><div style={{ height: '46px', borderRadius: '14px', background: '#FFFFFF', border: '2px solid #2E2430', display: 'flex', alignItems: 'center', padding: '0 6px 0 10px', gap: '2px', boxSizing: 'border-box', minWidth: '0' }}><span style={{ fontFamily: "'Mochiy Pop One', sans-serif", fontSize: '15px' }}>₱</span><input id={'et-a1'} aria-label={'Amount 1'} className={'tg-ctl'} type={'text'} inputMode={'numeric'} defaultValue={'50'} style={{ minWidth: '0', width: '100%', height: '44px', border: '0', outline: '0', background: 'transparent', fontFamily: "'Zen Maru Gothic', sans-serif", fontWeight: '900', fontSize: '15px', color: '#2E2430', padding: '0' }} /></div><div style={{ height: '46px', borderRadius: '14px', background: '#FFFFFF', border: '2px solid #2E2430', display: 'flex', alignItems: 'center', padding: '0 6px 0 10px', gap: '2px', boxSizing: 'border-box', minWidth: '0' }}><span style={{ fontFamily: "'Mochiy Pop One', sans-serif", fontSize: '15px' }}>₱</span><input id={'et-a2'} aria-label={'Amount 2'} className={'tg-ctl'} type={'text'} inputMode={'numeric'} defaultValue={'100'} style={{ minWidth: '0', width: '100%', height: '44px', border: '0', outline: '0', background: 'transparent', fontFamily: "'Zen Maru Gothic', sans-serif", fontWeight: '900', fontSize: '15px', color: '#2E2430', padding: '0' }} /></div><div style={{ height: '46px', borderRadius: '14px', background: '#FFFFFF', border: '2px solid #2E2430', display: 'flex', alignItems: 'center', padding: '0 6px 0 10px', gap: '2px', boxSizing: 'border-box', minWidth: '0' }}><span style={{ fontFamily: "'Mochiy Pop One', sans-serif", fontSize: '15px' }}>₱</span><input id={'et-a3'} aria-label={'Amount 3'} className={'tg-ctl'} type={'text'} inputMode={'numeric'} defaultValue={'200'} style={{ minWidth: '0', width: '100%', height: '44px', border: '0', outline: '0', background: 'transparent', fontFamily: "'Zen Maru Gothic', sans-serif", fontWeight: '900', fontSize: '15px', color: '#2E2430', padding: '0' }} /></div><div style={{ height: '46px', borderRadius: '14px', background: '#FFFFFF', border: '2px solid #2E2430', display: 'flex', alignItems: 'center', padding: '0 6px 0 10px', gap: '2px', boxSizing: 'border-box', minWidth: '0' }}><span style={{ fontFamily: "'Mochiy Pop One', sans-serif", fontSize: '15px' }}>₱</span><input id={'et-a4'} aria-label={'Amount 4'} className={'tg-ctl'} type={'text'} inputMode={'numeric'} defaultValue={'500'} style={{ minWidth: '0', width: '100%', height: '44px', border: '0', outline: '0', background: 'transparent', fontFamily: "'Zen Maru Gothic', sans-serif", fontWeight: '900', fontSize: '15px', color: '#2E2430', padding: '0' }} /></div></div>
</fieldset>
<div style={{ background: '#FFFFFF', border: '2px solid #2E2430', borderRadius: '24px', boxShadow: '0 3px 0 #2E2430', padding: '2px 12px 2px 14px' }}><div style={{ display: 'flex', alignItems: 'center', gap: '12px', minHeight: '52px' }}>
<label htmlFor={'et-any'} style={{ flexGrow: '1', display: 'flex', flexDirection: 'column', gap: '1px', minWidth: '0', cursor: 'pointer' }}><span style={{ fontWeight: '900', fontSize: '14px', lineHeight: '1.3' }}>Any amount</span><span style={{ fontSize: '12px', fontWeight: '700', color: '#6E5A68', lineHeight: '1.35' }}>Fans can type their own</span></label>
<span style={{ position: 'relative', width: '56px', height: '44px', flexShrink: '0' }}><input id={'et-any'} type={'checkbox'} role={'switch'} className={'cg-in'} defaultChecked /><span className={'cg-tr'}><i></i></span></span>
</div><div style={{ display: 'flex', alignItems: 'center', gap: '12px', minHeight: '52px' }}>
<label htmlFor={'et-msg'} style={{ flexGrow: '1', display: 'flex', flexDirection: 'column', gap: '1px', minWidth: '0', cursor: 'pointer' }}><span style={{ fontWeight: '900', fontSize: '14px', lineHeight: '1.3' }}>Messages with tips</span><span style={{ fontSize: '12px', fontWeight: '700', color: '#6E5A68', lineHeight: '1.35' }}>Shown on your thank-you wall</span></label>
<span style={{ position: 'relative', width: '56px', height: '44px', flexShrink: '0' }}><input id={'et-msg'} type={'checkbox'} role={'switch'} className={'cg-in'} defaultChecked /><span className={'cg-tr'}><i></i></span></span>
</div></div>
<div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
<label htmlFor={'et-thanks'} style={{ fontSize: '13px', fontWeight: '900', paddingLeft: '4px' }}>Thank-you note</label>
<textarea id={'et-thanks'} className={'tg-ctl'} rows={2} style={{ borderRadius: '16px', background: '#FFFFFF', border: '2px solid #2E2430', padding: '10px 14px', boxSizing: 'border-box', fontFamily: "'Zen Maru Gothic', sans-serif", fontWeight: '700', fontSize: '14px', lineHeight: '1.45', color: '#2E2430', resize: 'none', width: '100%' }} defaultValue={'Thank you so much! Every treat goes into new ink and paper.'} />
</div>
<div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
<span style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '13px', fontWeight: '900', paddingLeft: '4px' }}><Icon svg={ICONS[1]} />What fans see</span>
<div aria-hidden={'true'} style={{ background: '#FBF6EE', border: '2px solid #2E2430', borderRadius: '18px', padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
<span style={{ fontFamily: "'Mochiy Pop One', sans-serif", fontSize: '14px' }}>Send Hana a treat</span>
<div style={{ display: 'flex', gap: '6px' }}><span style={{ flex: '1', height: '28px', borderRadius: '10px', border: '2px solid #2E2430', background: '#FFFFFF', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: '900', fontSize: '12px' }}>₱50</span><span style={{ flex: '1', height: '28px', borderRadius: '10px', border: '2px solid #2E2430', background: '#F4B6C2', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: '900', fontSize: '12px' }}>₱100</span><span style={{ flex: '1', height: '28px', borderRadius: '10px', border: '2px solid #2E2430', background: '#FFFFFF', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: '900', fontSize: '12px' }}>₱200</span><span style={{ flex: '1', height: '28px', borderRadius: '10px', border: '2px solid #2E2430', background: '#FFFFFF', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: '900', fontSize: '12px' }}>₱500</span></div>
<div style={{ display: 'flex', gap: '6px' }}><span style={{ flexGrow: '1', height: '30px', borderRadius: '10px', border: '2px solid #2E2430', background: '#FFFFFF', display: 'flex', alignItems: 'center', padding: '0 8px', fontSize: '11.5px', fontWeight: '700', color: '#6E5A68' }}>Say something nice</span><span style={{ height: '30px', padding: '0 10px', borderRadius: '10px', border: '2px solid #2E2430', background: '#F4B6C2', display: 'flex', alignItems: 'center', fontFamily: "'Mochiy Pop One', sans-serif", fontSize: '12px' }}>Tip ₱100</span></div>
</div>
</div>
<div style={{ marginTop: 'auto', paddingBottom: '16px' }}><a href="#" className={'tg-press'} style={{ height: '56px', borderRadius: '22px', background: '#F4B6C2', border: '2px solid #2E2430', boxShadow: '0 5px 0 #2E2430', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '10px', fontFamily: "'Mochiy Pop One', sans-serif", fontSize: '18px', color: '#2E2430', textDecoration: 'none', boxSizing: 'border-box', flexShrink: '0', whiteSpace: 'nowrap' }}>Save tip jar<Icon svg={ICONS[2]} /></a></div>
</main>
</div>

    </>
  );
}
