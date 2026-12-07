/* Generated from design/screens/V3Share.dc.html by scripts/board-to-tsx.py. Wire data by hand. */
export const ICONS = [
  '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><path d="M15 5l-7 7 7 7"/></svg>',
  '<svg aria-hidden="true" width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><rect x="4" y="4" width="6" height="6" rx="1"/><rect x="14" y="4" width="6" height="6" rx="1"/><rect x="4" y="14" width="6" height="6" rx="1"/><path d="M14 14h2v2M20 14v6h-6"/></svg>',
  '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><path d="M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1-1"/></svg>',
  '<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><rect x="8" y="8" width="12" height="12" rx="2.5"/><path d="M16 8V6a2 2 0 00-2-2H6a2 2 0 00-2 2v8a2 2 0 002 2h2"/></svg>',
  '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><path d="M12 15V4"/><path d="M7 8l5-5 5 5"/><path d="M5 13v6h14v-6"/></svg>',
  '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><rect x="4" y="4" width="6" height="6" rx="1"/><rect x="14" y="4" width="6" height="6" rx="1"/><rect x="4" y="14" width="6" height="6" rx="1"/><path d="M14 14h2v2M20 14v6h-6"/></svg>',
  '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><path d="M8 8l-4 4 4 4M16 8l4 4-4 4M13.5 6l-3 12"/></svg>',
  '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><rect x="5" y="11" width="14" height="9" rx="2.5"/><path d="M8 11V8a4 4 0 018 0v3"/></svg>',
  '<svg role="img" aria-label="0 of 30 joined so far" width="240" height="32" viewBox="0 0 240 32" style="display: block; flex-shrink: 0"> <defs> <pattern id="sh-prev-on" width="64" height="16" patternUnits="userSpaceOnUse"><g stroke="#2E2430" stroke-width="1.5"><circle cx="8" cy="8" r="6.4" fill="#F4B6C2"/><circle cx="24" cy="8" r="6.4" fill="#F6D98A"/><circle cx="40" cy="8" r="6.4" fill="#BCDDB7"/><circle cx="56" cy="8" r="6.4" fill="#CBC3EC"/></g><g fill="#2E2430"><circle cx="5.9" cy="8" r="0.93"/><circle cx="10.1" cy="8" r="0.93"/><circle cx="21.9" cy="8" r="0.93"/><circle cx="26.1" cy="8" r="0.93"/><circle cx="37.9" cy="8" r="0.93"/><circle cx="42.1" cy="8" r="0.93"/><circle cx="53.9" cy="8" r="0.93"/><circle cx="58.1" cy="8" r="0.93"/></g></pattern> <pattern id="sh-prev-off" width="16" height="16" patternUnits="userSpaceOnUse"><circle cx="8" cy="8" r="6.1" fill="none" stroke="#6E5A68" stroke-width="1.5" stroke-dasharray="3 3"/></pattern> </defs> <g stroke="#D9434E" stroke-width="2.2" stroke-linecap="round" fill="none"></g> <rect x="0" y="0" width="240" height="16" fill="url(#sh-prev-off)"/><rect x="0" y="16" width="240" height="16" fill="url(#sh-prev-off)"/> </svg>',
  '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><path d="M5 12h14"/><path d="M13 6l6 6-6 6"/></svg>'
] as const;

function Icon({ svg }: { svg: string }) {
  return <span style={{ display: "inline-flex", lineHeight: 0 }} dangerouslySetInnerHTML={{ __html: svg }} />;
}

export function BoardV3Share() {
  return (
    <>

<div style={{ width: '390px', height: '844px', boxSizing: 'border-box', background: '#FBF6EE', color: '#2E2430', fontFamily: "'Zen Maru Gothic', system-ui, sans-serif", fontWeight: '500', position: 'relative', overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
<header style={{ height: '318px', borderBottom: '2px solid #2E2430', position: 'relative', flexShrink: '0' }}>
<img src="/art/v3share-1.svg" alt="" width={390} height={318} style={{ position: 'absolute', left: '0', top: '0' }} />
<div style={{ position: 'absolute', left: '20px', top: '14px' }}><a href="#" aria-label={'Back'} className={'tg-press'} style={{ width: '44px', height: '44px', borderRadius: '50%', background: '#FFFFFF', border: '2px solid #2E2430', boxShadow: '0 3px 0 #2E2430', display: 'flex', alignItems: 'center', justifyContent: 'center', boxSizing: 'border-box', flexShrink: '0' }}><Icon svg={ICONS[0]} /></a></div>
<span lang={'ja'} aria-hidden={'true'} style={{ writingMode: 'vertical-rl', fontFamily: "'Mochiy Pop One', sans-serif", letterSpacing: '0.18em', color: '#6E5A68', position: 'absolute', right: '28px', top: '18px', fontSize: '15px' }}>できた</span>
<div className={'tg-wig'} style={{ position: 'absolute', left: '50%', top: '40px', marginLeft: '-86px', width: '172px', height: '172px', background: '#FFFFFF', border: '2px solid #2E2430', borderRadius: '24px', boxShadow: '0 4px 0 #2E2430', padding: '12px', boxSizing: 'border-box', transform: 'rotate(-3deg)' }}>
<div role={'img'} aria-label={'Placeholder: the real QR code for this group order appears here'} style={{ width: '100%', height: '100%', border: '2px dashed #6E5A68', borderRadius: '14px', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '6px', textAlign: 'center', boxSizing: 'border-box', background: '#FBF6EE' }}>
<Icon svg={ICONS[1]} />
<span style={{ fontSize: '12.5px', fontWeight: '900', lineHeight: '1.3' }}>QR code<br />placeholder</span>
<span style={{ fontSize: '11px', fontWeight: '700', color: '#6E5A68' }}>tsunagu/hana/batch-3</span>
</div>
</div>
</header>
<main style={{ display: 'flex', flexDirection: 'column', gap: '14px', padding: '18px 20px 0', flexGrow: '1' }}>
<div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px' }}>
<h1 style={{ margin: '0', fontFamily: "'Mochiy Pop One', sans-serif", fontWeight: '400', fontSize: '22px', lineHeight: '1.28' }}>Your group order<br />is live!</h1>
<span style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: '50px', height: '50px', borderRadius: '50%', border: '2px solid #B8323C', boxShadow: 'inset 0 0 0 2px #FFFFFF, inset 0 0 0 3.5px #B8323C', background: '#FFFFFF', color: '#B8323C', fontFamily: "'Mochiy Pop One', sans-serif", fontSize: '11.5px', lineHeight: '1', transform: 'rotate(8deg)', flexShrink: '0', boxSizing: 'border-box' }}>Live</span>
</div>
<div style={{ height: '56px', borderRadius: '18px', background: '#FFFFFF', border: '2px solid #2E2430', display: 'flex', alignItems: 'center', padding: '0 5px 0 14px', gap: '8px', boxSizing: 'border-box' }}>
<Icon svg={ICONS[2]} />
<span style={{ flexGrow: '1', fontWeight: '900', fontSize: '14.5px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>tsunagu/hana/batch-3</span>
<button type={'button'} className={'tg-press'} style={{ height: '44px', padding: '0 14px', borderRadius: '14px', background: '#F4B6C2', border: '2px solid #2E2430', boxShadow: '0 3px 0 #2E2430', display: 'flex', alignItems: 'center', gap: '6px', fontFamily: "'Zen Maru Gothic', sans-serif", fontWeight: '900', fontSize: '13.5px', color: '#2E2430', cursor: 'pointer' }}><Icon svg={ICONS[3]} />Copy</button>
</div>
<div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '10px' }}>
<button type={'button'} className={'tg-press'} style={{ height: '76px', borderRadius: '20px', background: '#FFFFFF', border: '2px solid #2E2430', boxShadow: '0 3px 0 #2E2430', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '6px', fontFamily: "'Zen Maru Gothic', sans-serif", fontSize: '13px', fontWeight: '900', color: '#2E2430', cursor: 'pointer', padding: '0' }}><span style={{ width: '34px', height: '34px', borderRadius: '11px', background: '#E6F2E3', border: '2px solid #2E2430', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: '0', boxSizing: 'border-box' }}><Icon svg={ICONS[4]} /></span>Share</button><button type={'button'} className={'tg-press'} style={{ height: '76px', borderRadius: '20px', background: '#FFFFFF', border: '2px solid #2E2430', boxShadow: '0 3px 0 #2E2430', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '6px', fontFamily: "'Zen Maru Gothic', sans-serif", fontSize: '13px', fontWeight: '900', color: '#2E2430', cursor: 'pointer', padding: '0' }}><span style={{ width: '34px', height: '34px', borderRadius: '11px', background: '#E6F2E3', border: '2px solid #2E2430', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: '0', boxSizing: 'border-box' }}><Icon svg={ICONS[5]} /></span>Save QR</button><button type={'button'} className={'tg-press'} style={{ height: '76px', borderRadius: '20px', background: '#FFFFFF', border: '2px solid #2E2430', boxShadow: '0 3px 0 #2E2430', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '6px', fontFamily: "'Zen Maru Gothic', sans-serif", fontSize: '13px', fontWeight: '900', color: '#2E2430', cursor: 'pointer', padding: '0' }}><span style={{ width: '34px', height: '34px', borderRadius: '11px', background: '#E6F2E3', border: '2px solid #2E2430', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: '0', boxSizing: 'border-box' }}><Icon svg={ICONS[6]} /></span>Embed</button>
</div>
<div style={{ background: '#FCF0CC', border: '2px solid #2E2430', borderRadius: '20px', padding: '11px 14px', display: 'flex', gap: '10px', alignItems: 'flex-start' }}>
<Icon svg={ICONS[7]} />
<p style={{ margin: '0', fontSize: '13px', fontWeight: '700', lineHeight: '1.45' }}><strong style={{ fontWeight: '900' }}>Tip:</strong> tell joiners their money is held, not sent. If 30 people don't join, it comes back to them by itself.</p>
</div>
<div style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: '0 4px' }}>
<Icon svg={ICONS[8]} />
<span style={{ fontSize: '12px', fontWeight: '900', lineHeight: '1.3' }}>0 of 30<br /><span style={{ color: '#6E5A68', fontWeight: '700' }}>5 days left</span></span>
</div>
<div style={{ marginTop: 'auto', paddingBottom: '20px' }}>
<a href="#" className={'tg-press'} style={{ height: '60px', borderRadius: '22px', background: '#F4B6C2', border: '2px solid #2E2430', boxShadow: '0 5px 0 #2E2430', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '10px', fontFamily: "'Mochiy Pop One', sans-serif", fontSize: '18px', textDecoration: 'none', boxSizing: 'border-box', flexShrink: '0' }}>Go to my money<Icon svg={ICONS[9]} /></a>
</div>
</main>
</div>

    </>
  );
}
