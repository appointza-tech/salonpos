import{S as e,_ as t,c as n,f as r,g as i,h as a,m as o,p as s,u as c,y as l}from"./tenant-C37E39Qd.js";import{o as u}from"./brand-s3lxdgIb.js";import{i as d}from"./sales-analytics-kJkGRDDD.js";function f(e){return String(e??``).trim()}function p(e,t){let n=String(t.locationId??``).trim(),r=c(t.franchises,n),i=(t.locations??[]).find(e=>String(e.locationId??e.id)===n),a=(e,...t)=>{if(f(e))return f(e);for(let e of t){let t=f(e);if(t)return t}return``};return{...e,address:a(e.address,r?.address,i?.address),city:a(e.city,r?.city,i?.city),state:a(e.state,r?.state,i?.state),pincode:a(e.pincode,r?.pincode,i?.pincode),phone:a(e.phone,r?.phone,i?.phone),email:a(e.email,i?.email)}}function m(e,t){let n=String(t??``).trim();return n?String(e.invoiceId??``)===n||String(e.referenceId??``)===n:!1}function h(e,t){let n=String(e.status??``);return n!==`Redeemed`&&n!==`Used`?!1:m(e,t)}function g(e,t,n){let r=[],i=n?.invoicePrefix;for(let n of e.wheelSpins??[]){if(!h(n,t))continue;let e=String(n.label??`Wheel prize`).trim()||`Wheel prize`,i=String(n.rewardType??``).toLowerCase().includes(`partner`)?e:`Wheel · ${e}`;r.push({label:i,amount:0})}for(let n of e.scratchPlays??[]){if(!h(n,t))continue;let e=String(n.label??`Scratch prize`).trim()||`Scratch prize`;r.push({label:`Scratch · ${e}`,amount:0})}for(let n of e.partnerCoupons??[]){if(!h(n,t))continue;let e=String(n.offer??`Partner gift`).trim(),i=String(n.couponCode??n.id);r.push({label:`Partner gift: ${e} · Code ${i}`,amount:0})}if(r.length===0)return r;let a=o(t,i);return r.map(e=>({...e,label:(e.label.includes(a),e.label)}))}function _(e,t,n){return g(e,t,n).map(e=>e.label)}function v(e){return e.replace(/&/g,`&amp;`).replace(/</g,`&lt;`).replace(/>/g,`&gt;`).replace(/"/g,`&quot;`)}function y(e){let t=e?new Date(e):new Date;if(Number.isNaN(t.getTime())){let e=new Date;return`${String(e.getDate()).padStart(2,`0`)}/${String(e.getMonth()+1).padStart(2,`0`)}/${e.getFullYear()}`}return`${String(t.getDate()).padStart(2,`0`)}/${String(t.getMonth()+1).padStart(2,`0`)}/${t.getFullYear()}`}function b(e,t=5){let n=Number(e.gstRate??t),r=Number.isFinite(n)&&n>=0?n:t,i=Number(e.total??0),a=String(e.items??``).split(`,`).map(e=>e.trim()).filter(Boolean);if(!a.length)return[{name:`Sale`,qty:1,gstRate:r,amount:i}];let o=a.map(e=>{let t=e.match(/^(.*)\s+x(\d+)$/i),n=t?Math.max(1,Number(t[2])):1;return{name:(t?t[1]:e).trim()||`Item`,qty:n,gstRate:r}}),s=o.reduce((e,t)=>e+t.qty,0)||o.length;return o.map(e=>({...e,amount:i*(e.qty/s)}))}function x(e,t){return e?t:``}function S(e,t,n,r){let i=x(e.settings.address,`<div class="addr">${v(e.settings.address)}</div>`),a=x(e.settings.landmark,`<div>${v(e.settings.landmark)}</div>`),o=x(e.settings.phone,`<div class="phone">Ph: ${v(e.settings.phone)}</div>`),s=x(e.settings.email,`<div>${v(e.settings.email)}</div>`),c=x(e.settings.tagline,`<div class="tag">${v(e.settings.tagline)}</div>`),l=x(t,`<div class="name small">${v(t)}</div>`),u=x(t,`<div class="name">${v(t)}</div>`),d=[e.settings.gstin?`GSTIN:`+v(e.settings.gstin):``,n?v(n.toUpperCase()):``].filter(Boolean).join(` `),f=d?`<div style="margin-top:4px;font-size:11px;font-weight:600;">${d}</div>`:``,p=e.settings.compactHeader?`${i}${a}${o}${s}${l}${c}`:`${u}${c}${i}${a}${o}${s}`;return`${x(r,`<img src="${v(r)}" alt="" />`)}${p}${f}`}function C(e){let a=t(e.settings),o=a?Number(e.gstRate??e.lines[0]?.gstRate??e.settings.defaultGstRate)||5:0,c=e.lines.length?e.lines.map(e=>({...e,gstRate:Number(e.gstRate)||o})):[{name:`Sale`,qty:1,gstRate:o,amount:0}],d=c.reduce((e,t)=>e+t.amount,0),f=c.reduce((e,t)=>e+t.qty,0),p=(e.discountLines??[]).filter(e=>e.amount>0),m=Math.min(p.reduce((e,t)=>e+t.amount,0),d),h=Math.max(0,d-m),g=a&&(e.pricesIncludeGst??(o>0&&(l(e.settings)||!!e.settings.pricesIncludeGst))),_=g?s(h,o):r(h,o),y=_.taxable,b=g||!a?h:_.total,x=e.cashReceived??b,C=Math.max(0,b-x),w=a&&o>0&&e.settings.showGstSplit!==!1,T=g?`GST (${o}% included)`:`GST (${o}%)`,E=String(e.settings.legalName??``).trim(),D=[e.settings.city,e.settings.state,e.settings.pincode].filter(Boolean).join(`-`),O=e.settings.showLogo?u(e.logo):``,k=n(e.settings.logoSize),A=e.payment||`Cash`,j=c.map(e=>{let t=e.amount/Math.max(1,e.qty);return`<tr>
        <td>${v(e.name.toUpperCase())}</td>
        <td class="r">${i(t)}</td>
        <td class="r">${e.qty}</td>
        ${a?`<td class="r">${o}</td>`:``}
        <td class="r">${i(e.amount)}</td>
      </tr>`}).join(``),M=p.map(e=>`<tr><td colspan="${a?4:3}">${v(e.label)}</td><td class="r">-${i(e.amount)}</td></tr>`).join(``),N=S(e,E,D,O),P=`<div style="margin-top:6px;font-size:11px;">
    <div style="display:flex;justify-content:space-between;"><span>Subtotal</span><span>${i(d)}</span></div>
    ${m>0?`<div style="display:flex;justify-content:space-between;"><span>Discount</span><span>-${i(m)}</span></div>`:``}
    <div style="display:flex;justify-content:space-between;"><span>Taxable</span><span>${i(y)}</span></div>
    ${a&&o>0?`<div style="display:flex;justify-content:space-between;"><span>${T}</span><span>${i(_.tax)}</span></div>`:``}
  </div>`,F=w&&o>0?`<table>
        <thead>
          <tr><th>GST%</th><th class="r">Taxable</th><th class="r">CGST%</th><th class="r">CGST</th><th class="r">SGST%</th><th class="r">SGST</th></tr>
        </thead>
        <tbody>
          <tr>
            <td>${o}%</td>
            <td class="r">${i(_.taxable)}</td>
            <td class="r">${_.cgstRate}</td>
            <td class="r">${i(_.cgst)}</td>
            <td class="r">${_.sgstRate}</td>
            <td class="r">${i(_.sgst)}</td>
          </tr>
        </tbody>
      </table>`:``;return`<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Bill ${v(e.billNo)}</title>
  <style>
    @page { size: 80mm auto; margin: 4mm; }
    html, body { margin: 0; padding: 0; background: #fff; color: #000; }
    body { font-family: Arial, Helvetica, sans-serif; width: 72mm; margin: 0 auto; font-size: 12px; }
    img { display: block; margin: 0 auto 4px; height: auto; max-height: ${k}px; max-width: 100%; width: auto; object-fit: contain; }
    .c { text-align: center; }
    .name { font-size: 18px; font-weight: 800; letter-spacing: 0.04em; text-transform: uppercase; }
    .name.small { font-size: 13px; font-weight: 700; margin-top: 6px; letter-spacing: 0.06em; }
    .tag { font-size: 10px; letter-spacing: 0.18em; text-transform: uppercase; margin-top: 2px; }
    .addr { font-size: 11px; font-weight: 700; margin-top: 4px; }
    .phone { font-size: 11px; }
    .meta { border-top: 1px solid #000; border-bottom: 1px solid #000; padding: 4px 0; margin-top: 8px; font-weight: 700; display: flex; justify-content: space-between; gap: 8px; }
    table { width: 100%; border-collapse: collapse; font-size: 11px; margin-top: 6px; }
    th { text-align: left; border-bottom: 1px solid #000; padding: 3px 0; }
    td { padding: 3px 0; vertical-align: top; }
    .r { text-align: right; white-space: nowrap; }
    .total { border-top: 1px solid #000; border-bottom: 1px solid #000; text-align: right; font-weight: 800; padding: 4px 0; margin-top: 6px; }
    .pay { text-align: center; font-weight: 700; margin-top: 8px; }
    .foot { text-align: center; margin-top: 14px; font-size: 11px; }
    .soft { margin-top: 10px; font-size: 10px; }
  </style>
</head>
<body>
  <div class="c">
    ${N}
  </div>
  <div class="meta">
    <span>Bill No: ${v(e.billNo)}</span>
    <span>Date:${v(e.date)}</span>
  </div>
  <table>
    <thead>
      <tr><th>PARTICULARS</th><th class="r">RATE</th><th class="r">QTY</th>${a?`<th class="r">GST%</th>`:``}<th class="r">AMT</th></tr>
    </thead>
    <tbody>${j}${M}</tbody>
  </table>
  ${P}
  <div class="total">Total&nbsp;&nbsp;${i(b)}</div>
  <div class="pay">${v(A)} Received : ${i(x)} &nbsp; Balance : ${i(C)}</div>
  <div>Tot Qty: ${f}</div>
  ${F}
  ${(e.footerNotes??[]).filter(Boolean).map(e=>`<div class="foot" style="margin-top:8px;font-weight:700;">${v(e)}</div>`).join(``)}
  ${e.settings.footer?`<div class="foot">${v(e.settings.footer)}</div>`:``}
  ${e.settings.softwareBy?`<div class="soft">${v(e.settings.softwareBy)}</div>`:``}
</body>
</html>`}function w(){document.querySelectorAll(`iframe[data-krios-print]`).forEach(e=>e.remove());let e=document.createElement(`iframe`);e.setAttribute(`data-krios-print`,`1`),e.setAttribute(`aria-hidden`,`true`),e.style.cssText=`position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden;`,document.body.appendChild(e);let t=e.contentWindow;if(!t)return e.remove(),null;try{t.document.open(),t.document.write(`<!doctype html><title>Print</title><body></body>`),t.document.close()}catch{return e.remove(),null}return{iframe:e,win:t}}function T(e){if(e)try{e.iframe.remove()}catch{}}function E(e,t){let{iframe:n,win:r}=e;try{r.document.open(),r.document.write(C(t)),r.document.close()}catch{return T(e),!1}let i=!1,a=()=>{window.setTimeout(()=>{try{n.remove()}catch{}},2e3)},o=()=>{if(!i){i=!0;try{r.focus(),r.print()}catch{i=!1}finally{a()}}},s=Array.from(r.document.images);if(!s.length)return window.setTimeout(o,200),!0;let c=s.length,l=()=>{--c,c<=0&&o()};for(let e of s)e.complete?l():(e.addEventListener(`load`,l,{once:!0}),e.addEventListener(`error`,l,{once:!0}));return window.setTimeout(o,1500),!0}function D(e){let t=w();return t?E(t,e):!1}function O(e){let t=[],n=(n,r)=>{let i=Number(e[r]??0);i>0&&t.push({label:n,amount:i})};if(n(`Discount`,`discount`),n(`Membership`,`membershipDiscount`),n(`Rewards`,`rewardDiscount`),n(`Coupon`,`couponDiscount`),n(`Points redeemed`,`pointsValue`),!t.length){let n=d(e);n>0&&t.push({label:`Discount`,amount:n})}return t}function k(e,t,n,r,i){let a=i?_(i,e.id,t):void 0;return D({settings:t,salonName:n,logo:r,billNo:o(e.id,t.invoicePrefix),date:y(String(e.date??``)),lines:b(e,t.defaultGstRate),payment:String(e.payment||`Cash`),cashReceived:Number(e.total??0),discountLines:O(e),footerNotes:a})}function A(t,n){let r=String(t.locationId??`0`);return k(t,p(a(e(n.orgRow,n.orgId,r),n.db?.franchises,r),{franchises:n.db?.franchises,locations:n.db?.locations,locationId:r}),n.salonName,n.logo,n.db)?!0:!!window.open(`/invoices/${t.id}/print`,`_blank`,`noopener,noreferrer`)}export{k as a,g as c,y as i,p as l,T as n,D as o,E as r,A as s,w as t};