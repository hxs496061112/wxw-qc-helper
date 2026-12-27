(()=>{
'use strict';
if(location.hostname!=='v3.wxwerp.com'||globalThis.__wxwQcLiveBooted)return;
globalThis.__wxwQcLiveBooted=true;
const ID='wxw-qc-live';
const DUPLICATE_MESSAGE='这单重复了，重复扫描了。';
const WAITING='等待本次扫码结果，上一单已清除';
const onScanPage=()=>/^\/order\/startjob\/?$/.test(location.pathname);
const routeKey=()=>onScanPage()?location.pathname+'?taskId='+new URL(location.href).searchParams.get('taskId'):'';
let activeRoute='',observer=null;
let host=null,shadow=null,bound=null,pending=null,timer=null,lastKey='',renderedKey='',candidate='',candidateTime=0;
let workspace=null,fitKey='';
let shownCodes=[];
const tokens=value=>value.split(/[,，;；\s]+/).filter(Boolean);
const clean=e=>(e?.textContent||'').replace(/\s+/g,' ').trim();
const visible=e=>!!e&&e.getClientRects().length>0&&getComputedStyle(e).visibility!=='hidden';
function duplicateNotices(){
 return Array.from(document.querySelectorAll('.el-message,.el-notification,[role="alert"]'))
  .filter(visible).map(node=>({node,text:clean(node)}))
  .filter(({text})=>/已存在被扫描过的订单|扫码订单已重复|订单扫码已?重复|(?:订单|单号).{0,24}(?:重复扫描|重复扫码)|(?:重复扫描|重复扫码).{0,24}(?:订单|单号)/.test(text));
}
function counters(){
 const m=(document.body.innerText||'').match(/累计扫描\s*(\d+)\s*次\s*[,，]\s*成功\s*(\d+)\s*次\s*[,，]\s*失败\s*(\d+)\s*次/);
 return m?{all:+m[1],success:+m[2],fail:+m[3]}:null;
}
function sizeOf(name,spec){
 const a=[...name.matchAll(/[（(]\s*(\d{2}(?:\.\d)?)\s*[)）]/g)].map(x=>x[1]);
 const b=[...spec.matchAll(/(?:尺码|鞋码|码数|size)\s*[:：]?\s*(\d{2}(?:\.\d)?)/gi)].map(x=>x[1]);
 const end=spec.match(/[-－]\s*(\d{2}(?:\.\d)?)\s*$/);if(end)b.push(end[1]);
 const values=[...new Set([...a,...b].filter(v=>+v>=20&&+v<=55))];
 return values.length===1?values[0]:values.length>1?'尺码待核对':'尺码未识别';
}
const unknownRemarks={ready:false,remark:'',picking:''};
let lastTableMatch=null;
const tableObserver=new MutationObserver(clearTableMatch);
function clearTableMatch(){
 tableObserver.disconnect();
 lastTableMatch=null;
}
function readTableRemarks(scope,order,codes){
 const unknown=unknownRemarks;
 const headers=Array.from(scope.querySelectorAll(':scope>.listview table.vxe-table--header th'));
 const columns={};
 for(const name of ['平台订单号','运单号','备注','拣货备注']){
  const ids=[...new Set(headers.filter(e=>clean(e)===name).map(e=>Array.from(e.classList).find(c=>/^col_\d+$/.test(c))).filter(Boolean))];
  if(ids.length!==1)return unknown;
  columns[name]=ids[0];
 }
 const orders=new Set(tokens(order)),currentCodes=new Set(codes.flatMap(tokens));
 const rows=Array.from(scope.querySelectorAll(':scope>.listview table.vxe-table--body tbody tr'));
 const matched=new Map(),coveredOrders=new Set(),trackings=new Set();
 for(const row of rows){
  const cell=name=>row.querySelector(':scope>td.'+columns[name]);
  const ids=tokens(clean(cell('平台订单号')));
  if(!ids.length||!ids.every(id=>orders.has(id)))continue;
  const tracking=clean(cell('运单号'));
  if(!currentCodes.has(tracking))continue;
  const noteCell=cell('备注'),pickCell=cell('拣货备注');
  if(!noteCell||!pickCell)return unknown;
  const value=e=>{
   const text=((e.querySelector(':scope>.vxe-cell')||e).textContent||'').replace(/\r\n?/g,'\n').trim();
   return /^[-—–]?$/.test(text)?'':text;
  };
  const notes={remark:value(noteCell),picking:value(pickCell)};
  const key=JSON.stringify([ids.slice().sort(),tracking]);
  if(matched.has(key)&&JSON.stringify(matched.get(key))!==JSON.stringify(notes))return unknown;
  matched.set(key,notes);
  trackings.add(tracking);
  ids.forEach(id=>coveredOrders.add(id));
 }
 if(!matched.size||Array.from(orders).some(id=>!coveredOrders.has(id)))return unknown;
 const values=Array.from(matched.values());
 const join=field=>[...new Set(values.map(v=>v[field]).filter(Boolean))].join('\n\n');
 return {ready:true,remark:join('remark'),picking:join('picking'),tracking:trackings.size===1?[...trackings][0]:''};
}
function readRemarks(root,order,codes){
 const scope=root.closest('.el-card__body');
 if(!scope)return unknownRemarks;
 const lists=scope.querySelectorAll(':scope>.listview');
 const list=lists.length===1?lists[0]:null;
 const key=JSON.stringify([order,codes]);
 // Reuse only a complete match for this exact table and order. The table reader
 // depends on text, child nodes and classes. Banners are checked on every pass.
 if(lastTableMatch&&lastTableMatch.list===list&&lastTableMatch.key===key&&!tableObserver.takeRecords().length){
  return checkBanners(scope,lastTableMatch.notes);
 }
 clearTableMatch();
 const notes=readTableRemarks(scope,order,codes);
 if(!notes.ready)return unknownRemarks;
 if(list){
  tableObserver.observe(list,{childList:true,subtree:true,characterData:true,attributeFilter:['class']});
  lastTableMatch={list,key,notes};
 }
 return checkBanners(scope,notes);
}
function checkBanners(scope,notes){
 // Avoid showing stale notes while the current banner and table update.
 const normalized=s=>s.replace(/\s+/g,' ').trim();
 const banners=Array.from(scope.querySelectorAll(':scope>.tips')).filter(visible).map(clean).filter(Boolean);
 if(banners.some(t=>![notes.remark,notes.picking].some(v=>normalized(v).includes(t))))return {...unknownRemarks,tracking:notes.tracking};
 return notes;
}
// Element UI may replace its img with an error icon before the helper reads it.
function skuPhotoUrl(slot){
 if(!slot)return null;
 const widget=slot.querySelector('.el-image');
 let componentUrl='';
 if(widget){
  widget.dispatchEvent(new Event('wxw-qc-read-photo',{bubbles:true}));
  componentUrl=widget.getAttribute('data-wxw-qc-photo')||'';
  if(componentUrl)widget.removeAttribute('data-wxw-qc-photo');
 }
 const img=slot.querySelector('img');
 const raw=componentUrl||img?.getAttribute('data-src')||img?.currentSrc||img?.getAttribute('src');
 if(!raw?.trim())return null;
 try{
  const url=new URL(raw,document.baseURI);
  if(url.protocol!=='https:')return null;
  return url.href;
 }catch{return null;}
}
function read(){
 const roots=Array.from(document.querySelectorAll('.center-body>.body-right')).filter(visible);
 if(roots.length!==1)return null;
 const root=roots[0],centers=Array.from(root.querySelectorAll(':scope>.right-center')).filter(visible),title=root.querySelector(':scope>.right-title');
 if(!centers.length||!title)return null;
 const totalCell=Array.from(title.children).find(e=>clean(e).startsWith('合计数量'));
 const total=clean(totalCell).match(/^合计数量\s*(\d+)$/);
 const order=root.parentElement.querySelector('.body-left .shop .PRIMARY');
 if(!order||!total||!+total[1])return null;
 const signs=centers.flatMap(center=>Array.from(center.querySelectorAll('.select-center :is(.sign,.sign-list)')).filter(visible).map(sign=>({center,sign})));
 if(!signs.length)return null;
 const items=[];
 for(const {center,sign} of signs){
  const n=clean(sign).match(/^[x×]\s*(\d+)$/i);if(!n||+n[1]<1)return null;
  let card=sign.parentElement;
  while(card&&card!==center&&!card.querySelector('.select-image'))card=card.parentElement;
  if(!card||card===center||card.querySelectorAll('.select-image').length!==1||card.querySelectorAll('.sign,.sign-list').length!==1)return null;
  const slot=card.querySelector('.select-image'),names=card.querySelectorAll('.wrap');
  const name=clean(names[0]);if(!name)return null;
  const spec=clean(sign.parentElement.querySelector(':scope>div')).replace(clean(names[names.length-1]),'').trim();
  items.push({name,spec,qty:+n[1],pic:skuPhotoUrl(slot),size:sizeOf(name,spec)});
 }
 if(items.reduce((n,i)=>n+i.qty,0)!==+total[1])return null;
 const status=Array.from(title.children).map(clean).filter(t=>/已作废|已发货|待发货|配货|异常|取消/.test(t)).join(' / ');
 const codes=Array.from(root.parentElement.querySelectorAll('.body-left .shop')).map(clean);
 return {root,codes,order:clean(order),total:+total[1],status,items,remarks:readRemarks(root,clean(order),codes)};
}
const style='*{box-sizing:border-box}:host{font:14px \"Microsoft YaHei\",sans-serif;color:#203e33}.panel{container-type:inline-size;background:#fff;border:2px solid #28674d;border-radius:10px;overflow:hidden}.details{display:grid;grid-template-columns:minmax(0,1fr) 300px;align-items:start}.details.no-remarks{grid-template-columns:minmax(0,1fr)}.remarks[hidden]{display:none}.remarks{padding:12px 12px 12px 0;display:grid;gap:14px;min-width:0}.remark-box{padding:16px;border:2px solid #d84c42;border-radius:9px;background:#fff1ec;min-width:0}.remark-label{font-size:17px;font-weight:800;color:#a62b22;margin-bottom:10px}.remark-text{font-size:26px;font-weight:800;line-height:1.5;color:#a4231b;white-space:pre-wrap;overflow-wrap:anywhere}@container(max-width:1230px){.details.multiple{grid-template-columns:minmax(0,1fr)}.details.multiple>.remarks{padding:0 12px 12px;grid-template-columns:repeat(auto-fit,minmax(min(100%,250px),1fr))}}@container(max-width:750px){.details{grid-template-columns:minmax(0,1fr)}.remarks{padding:0 12px 12px;grid-template-columns:repeat(auto-fit,minmax(min(100%,250px),1fr))}}.items{padding:12px;display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,300px),1fr));gap:12px;align-items:start}.item{min-width:0}.item:only-child{border:0}.item:not(:only-child){border:1px solid #dce8de;border-radius:8px;padding:10px}.photo{width:100%;height:auto;aspect-ratio:1 / 1;max-height:420px;display:block;object-fit:contain;background:#f4f6f2;border-radius:7px}.spec{display:flex;justify-content:center;align-items:center;gap:24px;flex-wrap:wrap;text-align:center;margin:10px 0}.size{font-size:68px;line-height:1.1;font-weight:800;color:#000}.size small{font-size:18px;margin-left:5px}.unknown{font-size:24px;color:#a35d20}.quantity{background:#eef3ed;padding:9px 12px;border-radius:8px;text-align:center}.quantity small{display:block;font-size:12px}.quantity b{display:block;font-size:32px;font-weight:500}.quantity.alert{background:#fff0ef;border:2px solid #d52b2b;color:#bd2020}.quantity.alert b,.quantity.alert small{font-weight:800}.name{text-align:center;font-size:28px;font-weight:800;line-height:1.35;overflow-wrap:anywhere}.name+.props{text-align:center}.props{font-size:12px;color:#6b7c70;line-height:1.5;overflow-wrap:anywhere;margin-top:5px}.empty{padding:38px 18px;text-align:center;color:#8a632f;font-size:16px;line-height:1.8}.failed-image{height:120px;display:grid;place-items:center;color:#a4482d}';
function el(tag,cls,text){const e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=text;return e;}
// Keep the website's own input, listeners, buttons and table nodes in place.
function scanInput(){
 return document.getElementById('scanInput')||document.querySelector('input[name="scanInput"]');
}
function syncWorkspace(){
 const input=document.querySelector('input#scanInput,input[name="scanInput"]');
 const section=input?.closest('.section');
 const navbar=input?.closest('.navbar');
 const next=section&&navbar?.parentElement===section?section:null;
 if(workspace!==next){clearWorkspace();workspace=next;}
 if(!workspace)return;
 if(!workspace.classList.contains('wxw-qc-workspace'))workspace.classList.add('wxw-qc-workspace');
 for(const child of workspace.children){
  if(child===navbar||child.classList.contains('wxw-qc-counter')||child.querySelector('input,button,.center-body'))continue;
  if(/^累计扫描\s*\d+/.test(clean(child)))child.classList.add('wxw-qc-counter');
 }
}
function clearWorkspace(){
 if(workspace){
  workspace.classList.remove('wxw-qc-workspace');
  workspace.querySelectorAll('.wxw-qc-counter').forEach(e=>e.classList.remove('wxw-qc-counter'));
 }
 workspace=null;fitKey='';
}
function setStyle(node,name,value){if(node.style.getPropertyValue(name)!==value)node.style.setProperty(name,value);}
function pageTop(node){
 let top=node.getBoundingClientRect().top+window.scrollY;
 for(let parent=node.parentElement;parent&&parent!==document.body&&parent!==document.documentElement;parent=parent.parentElement)top+=parent.scrollTop;
 return top;
}
const fitStyle=`
.panel,.order-total{position:relative}
.panel.paused>.details,.panel.paused>.order-total{visibility:hidden}
.panel.paused>.empty{position:absolute;inset:0}
.side-notice{position:absolute;inset:0;padding:0 6px;display:flex;align-items:center;justify-content:space-between;pointer-events:none;font-size:clamp(17px,4.4cqw,26px);font-weight:900;line-height:1.2;color:white}
.side-notice>span{background:#b51c24;border-radius:6px;padding:4px 9px;white-space:nowrap}
.side-notice.checking>span{background:#83520b}
.panel.side-space .order-total{position:static}
.panel.side-space .side-notice{inset:0 -76px;padding:0;font-size:32px}
.panel.side-space .side-notice>span{writing-mode:vertical-rl;letter-spacing:3px;padding:16px 11px 13px;border-radius:10px}
@container(max-width:440px){
 .side-notice{padding:0 3px;font-size:16px}
 .side-notice>span{padding:4px}
 .side-notice>span i{display:none}
}
.side-notice i{font-style:normal}
:host(.viewport-fit) .panel{overflow:visible}
:host(.viewport-fit) .order-total{margin:8px 8px 0;padding:8px;gap:12px;flex-wrap:nowrap}
:host(.viewport-fit) .order-total small{font-size:22px}
:host(.viewport-fit) .order-total b{font-size:34px}
:host(.viewport-fit) .details{grid-template-columns:minmax(0,1fr) 260px}
:host(.viewport-fit) .details.no-remarks{grid-template-columns:minmax(0,1fr)}
:host(.viewport-fit) .items{grid-template-columns:repeat(var(--wxw-qc-columns,1),minmax(0,1fr));padding:8px;gap:8px}
:host(.viewport-fit) .item:not(:only-child){padding:8px}
:host(.viewport-fit) .photo{height:var(--wxw-qc-photo-height,420px);max-height:420px;aspect-ratio:auto}
:host(.viewport-fit) .spec{margin:6px 0;gap:18px;flex-wrap:nowrap}
:host(.viewport-fit) .size{font-size:60px}
:host(.viewport-fit) .size.unknown{font-size:22px}
:host(.viewport-fit) .quantity:not(.order-total){padding:6px 10px}
:host(.viewport-fit) .quantity:not(.order-total) b{font-size:28px}
:host(.viewport-fit) .name{font-size:24px}
:host(.viewport-fit) .props{margin-top:3px}
:host(.viewport-fit) .remarks{padding:8px 8px 8px 0;gap:10px;grid-template-columns:minmax(0,1fr)}
:host(.viewport-fit) .remark-box{padding:12px}
:host(.viewport-fit) .remark-label{font-size:17px;margin-bottom:6px}
:host(.viewport-fit) .remark-text{font-size:24px;line-height:1.4}
:host(.viewport-fit.short-view) .order-total{padding:6px}
:host(.viewport-fit.short-view) .order-total small{font-size:20px}
:host(.viewport-fit.short-view) .order-total b{font-size:30px}
:host(.viewport-fit.short-view) .size{font-size:48px}
:host(.viewport-fit.short-view) .size.unknown{font-size:20px}
:host(.viewport-fit.short-view) .name{font-size:21px}
:host(.viewport-fit.short-view) .quantity:not(.order-total) b{font-size:24px}
:host(.viewport-fit.short-view) .remark-text{font-size:20px}
:host(.viewport-fit.short-view) .remark-box{padding:10px}
@media(max-width:1000px){
 :host(.viewport-fit) .details{grid-template-columns:minmax(0,1fr)}
 :host(.viewport-fit) .remarks{padding:0 8px 8px;grid-template-columns:repeat(auto-fit,minmax(min(100%,220px),1fr))}
}
`;
function fitWorkspace(){
 if(!workspace||!host?.isConnected||!workspace.contains(host))return;
 const history=workspace.querySelector('.el-card__body>.listview');
 const historyPreview=Math.round(Math.min(144,Math.max(96,innerHeight*0.14)));
 host.classList.toggle('viewport-fit',true);
 host.classList.toggle('short-view',innerHeight<800);
 const count=shadow.querySelectorAll('.item').length;
 setStyle(bound,'--wxw-qc-native-count',String(bound.querySelectorAll(':scope>.right-center').length||1));
 const info=bound.parentElement.querySelector(':scope>.body-left');
 const infoHeight=info?.getBoundingClientRect().height||0;
 setStyle(bound,'--wxw-qc-info-height',infoHeight+'px');
 const notes=shadow.querySelectorAll('.remark-box').length;
 const columns=Math.min(count||1,innerWidth<700?1:3);
 setStyle(host,'--wxw-qc-columns',String(columns));
 const task=history?.previousElementSibling;
 const taskHeight=task&&!task.classList.contains('center-body')?task.getBoundingClientRect().height:0;
 // Leave room for the start of the history in the first viewport only.
 // The table itself retains its full natural height and scrolls with the page.
 const reserve=(history?Math.min(historyPreview,history.getBoundingClientRect().height)+taskHeight+28:20);
 const budget=Math.max(240,Math.floor(innerHeight-pageTop(host)-reserve));
 const titleHeight=bound.querySelector(':scope>.right-title')?.getBoundingClientRect().height||0;
 const key=JSON.stringify([lastKey,innerWidth,innerHeight,host.clientWidth,budget,count,notes,infoHeight,titleHeight]);
 if(key===fitKey)return;fitKey=key;
 const panel=shadow.querySelector('.panel');if(!panel)return;
 const rows=Math.max(1,Math.ceil(count/columns));
 // Measure text at its actual wrapping width, then give the remaining height to images.
 // Never clip notes or sizes to force a fit on an unusually small window.
 setStyle(host,'--wxw-qc-photo-height','420px');
 const textHeight=panel.getBoundingClientRect().height-420*rows;
 const photoHeight=Math.max(innerHeight<680?80:100,Math.min(420,Math.floor((budget-textHeight)/rows)));
 setStyle(host,'--wxw-qc-photo-height',photoHeight+'px');
 setStyle(bound,'--wxw-qc-native-height',Math.max(60,panel.getBoundingClientRect().height-infoHeight-titleHeight-12)+'px');
}
function mount(root){
 if(bound===root&&host?.isConnected)return;
 if(bound){bound.classList.remove('wxw-qc-layout');for(const name of ['--wxw-qc-native-height','--wxw-qc-info-height','--wxw-qc-native-count'])bound.style.removeProperty(name);}
 host?.remove();root.querySelector(':scope>#'+ID)?.remove();bound=root;host=document.createElement('section');host.id=ID;host.dataset.version='0.8.7';host.setAttribute('aria-label','质检放大');
 shadow=host.attachShadow({mode:'open'});const css=el('style');css.textContent=style+'.order-total{margin:12px 12px 0;padding:12px;display:flex;align-items:center;justify-content:center;gap:16px;flex-wrap:wrap}.order-total small{font-size:24px;font-weight:800;line-height:1.2}.order-total b{font-size:36px;font-weight:800;line-height:1.2}';shadow.append(css);
 css.textContent+=fitStyle;
 root.classList.add('wxw-qc-layout');root.append(host);lastKey='';renderedKey='';fitKey='';shownCodes=[];
}
const productKey=data=>JSON.stringify({order:data.order,total:data.total,items:data.items.map(({name,spec,qty,size})=>({name,spec,qty,size}))});
function drawRemarks(details,data){
 const remarks=el('aside','remarks');remarks.dataset.state=data.remarks.ready?'ready':'pending';
 for(const [field,label] of [['remark','备注'],['picking','拣货备注']]){
  const value=data.remarks[field];
  if(!data.remarks.ready||!value.trim())continue;
  const box=el('section','remark-box important');box.dataset.field=field;
  box.append(el('div','remark-label',label),el('div','remark-text',value));remarks.append(box);
 }
 details.classList.toggle('no-remarks',!remarks.childElementCount);
 if(remarks.childElementCount)remarks.setAttribute('aria-label','当前订单备注');
 else {remarks.hidden=true;remarks.setAttribute('aria-hidden','true');}
 const previous=details.querySelector(':scope>.remarks');
 if(previous)previous.replaceWith(remarks);else details.append(remarks);
}
function syncPhoto(slot,item){
 const url=item.pic||'';
 if(slot.dataset.url===url)return;
 slot.dataset.url=url;
 const placeholder=el('div','photo failed-image','SKU 图片暂未就绪，请核对原单');
 slot.replaceChildren(placeholder);
 if(!url)return;
 const img=el('img','photo');
 img.alt=item.name;
 img.referrerPolicy='no-referrer';
 const delays=[600,1800,4000];
 let attempt=0;
 const current=()=>slot.isConnected&&slot.dataset.url===url&&slot.firstChild===placeholder;
 img.onload=()=>{if(current())placeholder.replaceWith(img);};
 img.onerror=()=>{
  if(!current())return;
  if(attempt===delays.length){
   placeholder.textContent='SKU 图片暂未加载';
   const retry=el('button','','重新加载这张图');
   retry.type='button';
   retry.onclick=()=>{
    if(!current())return;
    attempt=0;
    placeholder.textContent='正在重新加载 SKU 图片…';
    img.src=url;
    scanInput()?.focus({preventScroll:true});
   };
   placeholder.append(retry);
   return;
  }
  placeholder.textContent='正在重新加载 SKU 图片…';
  setTimeout(()=>{if(current())img.src=url;},delays[attempt++]);
 };
 img.src=url;
}
function sideNotice(kind){
 const total=shadow.querySelector('.order-total');if(!total)return;
 const previous=total.querySelector('.side-notice');
 if(!kind){previous?.remove();return;}
 // Use the empty gutters only when both fit. On a crowded merged order,
 // anchor to the two ends of the existing total bar, never over a SKU.
 const box=host.getBoundingClientRect(),title=bound.querySelector(':scope>.right-title');
 const space=host.classList.contains('viewport-fit')&&box.height>=230&&title&&
  box.left-title.getBoundingClientRect().right>=80&&bound.getBoundingClientRect().right-box.right>=80;
 total.parentElement.classList.toggle('side-space',!!space);
 if(previous?.classList.contains(kind))return;
 const notice=el('div','side-notice '+kind);
 notice.setAttribute('role',kind==='duplicate'?'alert':'status');
 notice.setAttribute('aria-label',kind==='duplicate'?DUPLICATE_MESSAGE:'正在核对');
 const left=el('span'),right=el('span');
 if(kind==='duplicate'){
  left.append(el('i','','这单'),'重复',el('i','','了'));
  right.append('重复',el('i','','扫描了'));
 }else{
  for(const label of [left,right])label.append(el('i','','正在'),'核对');
 }
 notice.append(left,right);
 if(previous)previous.replaceWith(notice);else total.append(notice);
}
// A failure counter can precede the error toast. Keep the card nodes and
// their footprint while hiding unconfirmed data until the reason arrives.
function pauseCard(message){
 const panel=shadow.querySelector('.panel');
 if(!renderedKey){draw(null,message);return;}
 sideNotice(null);
 panel.classList.add('paused');
 const old=panel.querySelector('.empty');
 if(!old)panel.append(el('div','empty',message));
 else if(old.textContent!==message)old.textContent=message;
}
function scanCodes(data,acceptedCode){
 const ids=tokens(data.order);
 // The left column also contains country and carrier names. Trust only the
 // matched history waybill or a previously successful scan still on screen.
 if(data.remarks.ready||data.remarks.tracking){
  return data.remarks.tracking?[...ids,data.remarks.tracking]:ids;
 }
 const known=acceptedCode?[acceptedCode]:renderedKey===productKey(data)?shownCodes:[];
 // A merged shipment can repeat every order ID in the previous scan.
 const orderIds=known.length>1?new Set(ids):null;
 return ids.concat(known.filter(code=>!(orderIds?orderIds.has(code):ids.includes(code))&&data.codes.some(c=>c===code||c.endsWith(' '+code))));
}
function resumeCard(){
 const paused=shadow.querySelector('.panel.paused');
 if(paused){paused.classList.remove('paused');paused.querySelector('.empty')?.remove();}
}
function draw(data,message,acceptedCode){
 shownCodes=data?scanCodes(data,acceptedCode):[];
 resumeCard();
 const currentProductKey=data?productKey(data):'';
 const key=message||JSON.stringify({product:currentProductKey,photos:data.items.map(item=>item.pic),remarks:data.remarks});
 if(key===lastKey)return;lastKey=key;
 const hasRemarks=!!data?.remarks.ready&&[data.remarks.remark,data.remarks.picking].some(value=>value.trim());
 if(data)host.style.setProperty('--wxw-qc-width',String(Math.min(data.items.length,3)*480+Math.max(0,Math.min(data.items.length,3)-1)*14+(hasRemarks?300:0))+'px');
 const prev=shadow.querySelector('.panel');
 // Late notes must never tear down already rendered SKU cards or images.
 if(!message&&prev&&renderedKey===currentProductKey){prev.querySelectorAll('.sku-photo-slot').forEach((slot,i)=>syncPhoto(slot,data.items[i]));drawRemarks(prev.querySelector('.details'),data);return;}
 const panel=el('div','panel');
 if(message){
  const notice=el('div','empty'+(message===DUPLICATE_MESSAGE?' duplicate':''),message);
  if(message===DUPLICATE_MESSAGE){notice.setAttribute('role','alert');notice.style.cssText='font-size:clamp(32px,3.4vw,56px);font-weight:800;line-height:1.5;color:#bd2020;background:#fff0ef;padding:48px 24px;';}
  panel.append(notice);
 }
 else{
  const total=el('div','quantity order-total'+(data.total>=2?' alert':''));
  total.append(el('small','','本单合计'),el('b','','× '+data.total));panel.append(total);
  const list=el('div','items');
  data.items.forEach((item,i)=>{
   const card=el('article','item');if(data.items.length>1)card.append(el('div','props','商品 '+(i+1)+' / '+data.items.length+' · 请逐项核对'));
   const photo=el('div','sku-photo-slot');
   syncPhoto(photo,item);
   const spec=el('div','spec'),size=el('div','size'+(/^\d/.test(item.size)?'':' unknown'),item.size);
   if(/^\d/.test(item.size))size.append(el('small','','码'));
   const qty=el('div','quantity'+(item.qty>=2?' alert':''));qty.append(el('small','','应有数量'),el('b','','× '+item.qty));spec.append(size,qty);
   card.append(photo,spec,el('div','name',item.name),el('div','props',item.spec));list.append(card);
  });
  const details=el('div','details'+(data.items.length>1?' multiple':''));
  details.append(list);drawRemarks(details,data);panel.append(details);
 }
 if(prev)prev.replaceWith(panel);else shadow.append(panel);
 renderedKey=message?'':currentProductKey;
}
// Bound the delay: unrelated animations must not postpone rendering forever.
function schedule(){if(timer===null)timer=setTimeout(()=>{timer=null;update();},150);}
function detach(){
 clearTableMatch();
 host?.remove();bound?.classList.remove('wxw-qc-layout');
 bound?.style.removeProperty('--wxw-qc-native-height');fitKey='';
 bound?.style.removeProperty('--wxw-qc-info-height');bound?.style.removeProperty('--wxw-qc-native-count');
 host=null;shadow=null;bound=null;lastKey='';renderedKey='';candidate='';shownCodes=[];
}
function syncRoute(){
 const next=routeKey();
 if(next===activeRoute)return;
 observer?.disconnect();observer=null;
 clearTimeout(timer);timer=null;detach();clearWorkspace();pending=null;candidateTime=0;
 activeRoute=next;
 if(next){
  observer=new MutationObserver(records=>{
   if(records.some(r=>!host?.contains(r.target)))schedule();
  });
  observer.observe(document.body,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:['src','style','class']});
 }
}
function readDuplicateResult(){
 for(const {node,text} of duplicateNotices()){
  if(pending.previousNotices.get(node)===text)continue;
  pending.duplicate=true;
  // The site's toast usually contains a platform order ID, not the scanned
  // waybill. Merged shipments can report just one of their constituent IDs.
  const ids=text.match(/\bG\d+\b/gi)||[];
  const suffix=text.match(/已存在被扫描过的订单[\s:：]*([A-Za-z0-9_-]+)/);
  if(suffix)ids.push(suffix[1]);
  for(const id of ids)pending.orders.add(id);
 }
}
function update(){
 syncRoute();
 if(!activeRoute)return;
 syncWorkspace();
 try{
 const data=read();
 const root=data?.root||Array.from(document.querySelectorAll('.center-body>.body-right')).find(visible);
 if(!root){detach();return;}
 mount(root);
 setStyle(host,'--wxw-qc-rows',String(Array.from(root.querySelectorAll(':scope>.right-center')).filter(visible).length||1));
 let repeat=false;
 if(pending){
  const c=counters();
  // Cache only a new notice from this attempt; old alerts and order notes are not evidence.
  readDuplicateResult();
  const rapid=pending.previousScan&&c&&c.success>pending.previousScan.success;
  const matches=data&&pending.code&&scanCodes(data,rapid?pending.code:null).includes(pending.code);
  const sameCard=matches&&shownCodes.includes(pending.code)&&renderedKey===productKey(data);
  if(c&&pending.counter&&c.fail>pending.counter.fail){
   pending.ended=true;
   if(!pending.duplicate){
    const message='本次扫码失败，请核对原页面';
    if(sameCard)pauseCard(message);else draw(null,message);
    return;
   }
   if(!matches||(!sameCard&&!rapid)||[...pending.orders].some(id=>!tokens(data.order).includes(id))){
    draw(null,DUPLICATE_MESSAGE);return;
   }
   if(sameCard){draw(data);sideNotice('duplicate');return;}
   // First scan succeeded but the second identical scan arrived before paint.
   // Use the normal stability check only for this verified pair of attempts.
   repeat=true;
  }else if(!c||!pending.counter||c.success<=pending.counter.success){
   if(sameCard)sideNotice('checking');
   else if(!pending.code&&renderedKey)pauseCard(WAITING);
   else draw(null,WAITING);
   return;
  }
 }
 if(!repeat&&pending?.code&&data&&!data.codes.some(c=>c===pending.code||c.endsWith(' '+pending.code))){draw(null,'等待当前扫描码对应的订单，请核对原页面');return;}
 if(!data){candidate='';draw(null,'当前商品信息不完整，请核对原页面');return;}
 const sig=productKey(data);
 if(sig!==candidate){candidate=sig;candidateTime=Date.now();draw(null,'正在核对当前单…');schedule();return;}
 if(Date.now()-candidateTime<140){schedule();return;}
 draw(data,null,pending?.code);
 if(!repeat)pending=null;
 else pending.previousScan=null;
 sideNotice(repeat?'duplicate':null);
 }finally{fitWorkspace();}
}
function begin(code){
 syncRoute();
 if(!activeRoute)return;
 clearTableMatch();
 const previousScan=code&&pending?.code===code&&!pending.ended?pending.counter:null;
 pending={counter:counters(),code:code||null,previousScan,duplicate:false,orders:new Set(),previousNotices:new Map(duplicateNotices().map(({node,text})=>[node,text]))};
 candidate='';
 if(shadow){
  sideNotice(null);
  const input=scanInput()?.value.trim();
  if(code&&shownCodes.includes(code)){resumeCard();sideNotice('checking');}
  // Do not blank the picture for each keystroke of a scanner burst. A
  // partial code still waiting at the next update pauses the card.
  else if(code||!input||!shownCodes.some(value=>value.startsWith(input)))draw(null,WAITING);
 }
 schedule();
}
document.addEventListener('input',e=>{if(e.target.matches('input#scanInput,input[name="scanInput"]')&&e.target.value&&(!pending||pending.ended))begin();},true);
document.addEventListener('keydown',e=>{if(e.key==='Enter'&&e.target.matches('input#scanInput,input[name="scanInput"]'))begin(e.target.value.trim());},true);
document.addEventListener('click',e=>{const b=e.target.closest('button');if(b&&clean(b)==='扫描')begin(scanInput()?.value.trim());},true);
// pushState/replaceState do not emit popstate. A small route heartbeat handles
// SPA entry and recovers if the framework replaces the result subtree.
window.addEventListener('popstate',schedule);
window.addEventListener('pageshow',schedule);
window.addEventListener('resize',schedule);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)schedule();});
setInterval(()=>{syncRoute();if(activeRoute)schedule();},500);
schedule();
})();
