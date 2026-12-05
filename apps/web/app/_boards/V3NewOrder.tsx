/* Generated from design/screens/V3NewOrder.dc.html by scripts/board-to-tsx.py. Wire data by hand. */
export const ICONS = [
  '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><path d="M15 5l-7 7 7 7"/></svg>',
  '<svg role="img" aria-label="30 empty places, waiting for joiners" width="300" height="40" viewBox="0 0 300 40" style="display: block; flex-shrink: 0"> <defs> <pattern id="no-prev-on" width="80" height="20" patternUnits="userSpaceOnUse"><g stroke="#2E2430" stroke-width="2"><circle cx="10" cy="10" r="8.0" fill="#F4B6C2"/><circle cx="30" cy="10" r="8.0" fill="#F6D98A"/><circle cx="50" cy="10" r="8.0" fill="#BCDDB7"/><circle cx="70" cy="10" r="8.0" fill="#CBC3EC"/></g><g fill="#2E2430"><circle cx="7.4" cy="10" r="1.16"/><circle cx="12.6" cy="10" r="1.16"/><circle cx="27.4" cy="10" r="1.16"/><circle cx="32.6" cy="10" r="1.16"/><circle cx="47.4" cy="10" r="1.16"/><circle cx="52.6" cy="10" r="1.16"/><circle cx="67.4" cy="10" r="1.16"/><circle cx="72.6" cy="10" r="1.16"/></g></pattern> <pattern id="no-prev-off" width="20" height="20" patternUnits="userSpaceOnUse"><circle cx="10" cy="10" r="7.6" fill="none" stroke="#6E5A68" stroke-width="1.5" stroke-dasharray="3 3"/></pattern> </defs> <g stroke="#D9434E" stroke-width="3" stroke-linecap="round" fill="none"></g> <rect x="0" y="0" width="300" height="20" fill="url(#no-prev-off)"/><rect x="0" y="20" width="300" height="20" fill="url(#no-prev-off)"/> </svg>',
  '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><path d="M6 16V11a6 6 0 0112 0v5l2 2H4z"/><path d="M10 20a2 2 0 004 0"/></svg>',
  '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><path d="M5 12h14"/><path d="M13 6l6 6-6 6"/></svg>'
] as const;

function Icon({ svg }: { svg: string }) {
  return <span style={{ display: "inline-flex", lineHeight: 0 }} dangerouslySetInnerHTML={{ __html: svg }} />;
}

export function BoardV3NewOrder() {
  return (
    <>

<div style={{ width: '390px', height: '844px', boxSizing: 'border-box', background: '#FBF6EE', color: '#2E2430', fontFamily: "'Zen Maru Gothic', system-ui, sans-serif", fontWeight: '500', position: 'relative', overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
<header style={{ height: '172px', borderBottom: '2px solid #2E2430', position: 'relative', flexShrink: '0' }}>
<img src="/art/boardv3neworder-1.svg" alt="" width={390} height={172} style={{ position: 'absolute', left: '0', top: '0' }} />
<div style={{ position: 'absolute', left: '20px', top: '14px' }}><a href="#" aria-label={'Back'} className={'tg-press'} style={{ width: '44px', height: '44px', borderRadius: '50%', background: '#FFFFFF', border: '2px solid #2E2430', boxShadow: '0 3px 0 #2E2430', display: 'flex', alignItems: 'center', justifyContent: 'center', boxSizing: 'border-box', flexShrink: '0' }}><Icon svg={ICONS[0]} /></a></div>
<div style={{ position: 'absolute', left: '20px', top: '92px', display: 'flex', flexDirection: 'column', gap: '2px' }}>
<h1 style={{ margin: '0', fontFamily: "'Mochiy Pop One', sans-serif", fontWeight: '400', fontSize: '22px', lineHeight: '1.28' }}>New group order</h1>
<span lang={'ja'} style={{ fontSize: '12px', fontWeight: '900', color: '#6E5A68' }}>みんなで買う</span>
</div>
</header>
<main style={{ display: 'flex', flexDirection: 'column', gap: '14px', padding: '16px 20px 0', flexGrow: '1' }}>
<div style={{ display: 'flex', flexDirection: 'column', gap: '6px', minWidth: '0' }}>
<label htmlFor={'no-what'} style={{ fontSize: '13.5px', fontWeight: '900', paddingLeft: '4px' }}>What are you ordering?</label>
<div style={{ height: '50px', borderRadius: '16px', background: '#FFFFFF', border: '2px solid #2E2430', display: 'flex', alignItems: 'center', padding: '0 14px', gap: '4px', boxSizing: 'border-box' }}><input id={'no-what'} className={'tg-ctl'} type={'text'} defaultValue={'Sticker sheet set, batch 3'} style={{ flexGrow: '1', minWidth: '0', height: '44px', border: '0', outline: '0', background: 'transparent', fontFamily: "'Zen Maru Gothic', sans-serif", fontWeight: '900', fontSize: '15.5px', color: '#2E2430', padding: '0' }} /></div>
</div>
<div style={{ display: 'flex', gap: '12px' }}>
<div style={{ display: 'flex', flexDirection: 'column', gap: '6px', minWidth: '0', flex: '1' }}>
<label htmlFor={'no-price'} style={{ fontSize: '13.5px', fontWeight: '900', paddingLeft: '4px' }}>Price per person</label>
<div style={{ height: '50px', borderRadius: '16px', background: '#FFFFFF', border: '2px solid #2E2430', display: 'flex', alignItems: 'center', padding: '0 14px', gap: '4px', boxSizing: 'border-box' }}><span style={{ fontFamily: "'Mochiy Pop One', sans-serif", fontSize: '15px' }}>₱</span><input id={'no-price'} className={'tg-ctl'} type={'text'} defaultValue={'350'} style={{ flexGrow: '1', minWidth: '0', height: '44px', border: '0', outline: '0', background: 'transparent', fontFamily: "'Zen Maru Gothic', sans-serif", fontWeight: '900', fontSize: '15.5px', color: '#2E2430', padding: '0' }} /></div>
</div>
<div style={{ display: 'flex', flexDirection: 'column', gap: '6px', minWidth: '0', flex: '1' }}>
<label htmlFor={'no-people'} style={{ fontSize: '13.5px', fontWeight: '900', paddingLeft: '4px' }}>People needed</label>
<div style={{ height: '50px', borderRadius: '16px', background: '#FFFFFF', border: '2px solid #2E2430', display: 'flex', alignItems: 'center', padding: '0 14px', gap: '4px', boxSizing: 'border-box' }}><input id={'no-people'} className={'tg-ctl'} type={'text'} defaultValue={'30'} style={{ flexGrow: '1', minWidth: '0', height: '44px', border: '0', outline: '0', background: 'transparent', fontFamily: "'Zen Maru Gothic', sans-serif", fontWeight: '900', fontSize: '15.5px', color: '#2E2430', padding: '0' }} /></div>
</div>
</div>
<fieldset style={{ border: '0', margin: '0', padding: '0', display: 'flex', flexDirection: 'column', gap: '6px' }}>
<legend style={{ fontSize: '13.5px', fontWeight: '900', padding: '0 0 6px 4px' }}>Closes in</legend>
<div role={'radiogroup'} aria-label={'Closes in'} style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: '8px' }}>
<button type={'button'} role={'radio'} className={'tg-ctl'}>3<span style={{ fontFamily: "'Zen Maru Gothic', sans-serif", fontWeight: '900', fontSize: '12px' }}> days</span></button><button type={'button'} role={'radio'} className={'tg-ctl'}>5<span style={{ fontFamily: "'Zen Maru Gothic', sans-serif", fontWeight: '900', fontSize: '12px' }}> days</span></button><button type={'button'} role={'radio'} className={'tg-ctl'}>7<span style={{ fontFamily: "'Zen Maru Gothic', sans-serif", fontWeight: '900', fontSize: '12px' }}> days</span></button><button type={'button'} role={'radio'} className={'tg-ctl'}>13<span style={{ fontFamily: "'Zen Maru Gothic', sans-serif", fontWeight: '900', fontSize: '12px' }}> days</span></button>
</div>
<p style={{ margin: '2px 0 0', fontSize: '12.5px', fontWeight: '700', color: '#6E5A68', lineHeight: '1.4', paddingLeft: '4px' }}>13 days at most: that's how long money can stay safely locked.</p>
</fieldset>
<section aria-label={'Summary'} style={{ background: '#FFFFFF', border: '2px solid #2E2430', borderRadius: '24px', boxShadow: '0 4px 0 #2E2430', padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
<span style={{ fontSize: '13px', fontWeight: '900', color: '#6E5A68' }}>If it fills, you get</span>
<span style={{ fontFamily: "'Mochiy Pop One', sans-serif", fontSize: '21px', lineHeight: '1.2' }}>30 × ₱350 = ₱10,500</span>
<Icon svg={ICONS[1]} />
<span style={{ fontSize: '12.5px', fontWeight: '700', lineHeight: '1.4' }}>&#123;&#123; closes &#125;&#125;</span>
</section>
<p style={{ margin: '0', display: 'flex', gap: '10px', alignItems: 'flex-start', fontSize: '13px', fontWeight: '700', lineHeight: '1.45' }}><Icon svg={ICONS[2]} /><span>When it fills, we'll ask you to confirm with one tap. Then everyone is charged together.</span></p>
<div style={{ marginTop: 'auto', paddingBottom: '20px' }}>
<a href="#" className={'tg-press'} style={{ height: '60px', borderRadius: '22px', background: '#F4B6C2', border: '2px solid #2E2430', boxShadow: '0 5px 0 #2E2430', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '10px', fontFamily: "'Mochiy Pop One', sans-serif", fontSize: '18px', textDecoration: 'none', boxSizing: 'border-box', flexShrink: '0' }}>Publish group order<Icon svg={ICONS[3]} /></a>
</div>
</main>
</div>

    </>
  );
}
