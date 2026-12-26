import { run } from './archive.js';
import { cut, decode, png } from './cut.js';

const $ = selector => document.querySelector(selector);
const modes = $('#modes'), types = $('#types'), shelf = $('#shelf');
const plus = $('header > button'), panel = $('#panel'), studio = $('#studio');
const kinds = ['Outer','Top','Bottom','Shoes','Acc'];
const fields = ['브랜드 이름','제품 이름','컬러','사이트 링크'];
const all = store => run([store], 'readonly', (db,next) => next(db[store].getAll()));
const put = (store,row) => run([store], 'readwrite', (db,next) => next(db[store].put(row)));
let mode = 'Fit', kind = '', revision = 0;
function action(label, callback) {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = label;
  b.onclick = callback;
  return b;
}
function tabs(container, labels, choose) {
  for (const label of labels) {
    const b = action('', () => { choose(label); refresh(); });
    const span = document.createElement('span');
    span.textContent = label;
    b.append(span);
    container.append(b);
  }
}
tabs(modes,['Fit','Item'], value => { mode=value; kind=''; });
tabs(types,kinds,value => { kind=value; });
function clear(el) {
  for (const img of el.querySelectorAll('img')) URL.revokeObjectURL(img.src);
  el.replaceChildren();
}
function preview(blob) {
  const img = new Image();
  img.loading = 'lazy';
  img.src = URL.createObjectURL(blob);
  img.draggable = false;
  return img;
}
export function closet(active) {
  ++revision;
  modes.hidden = shelf.hidden = types.hidden = !active;
  plus.disabled = !active;
  clear(shelf);
  if (active) { mode='Fit'; kind=''; refresh(); }
}
async function refresh() {
  const token = ++revision;
  const fit = mode === 'Fit';
  types.hidden = fit;
  for (const b of [...modes.children,...types.children]) {
    b.setAttribute('aria-pressed', String([mode,kind].includes(b.textContent)));
  }
  clear(shelf);
  const rows = await all(fit ? 'fits' : 'items');
  if (token !== revision) return;
  for (const row of rows.reverse()) {
    if (!fit && kind && row.kind !== kind) continue;
    if (fit) {
      const b = action('', () => edit(row));
      b.className = 'fit';
      b.setAttribute('aria-label','Fit '+row.id);
      b.append(preview(row.image));
      shelf.append(b);
    } else {
      const tile = document.createElement('article');
      const b = action('', () => details(row));
      b.className = 'more';
      b.setAttribute('aria-label','제품 정보');
      b.innerHTML = '<span>⋮</span>';
      tile.append(preview(row.image), b);
      shelf.append(tile);
    }
  }
}

function dismiss() {
  clear(panel);
  panel.hidden = true;
}
function openPanel() {
  clear(panel);
  panel.hidden = false;
  panel.scrollTop = 0;
  const bar = document.createElement('div');
  bar.className = 'tools';
  bar.append(action('×',dismiss));
  panel.append(bar);
  return bar;
}
function link(value) {
  if (!value) return '';
  try {
    const url = new URL(/^[a-z]+:/i.test(value) ? value : 'https://' + value);
    return ['http:','https:'].includes(url.protocol) ? url.href : '';
  } catch { return ''; }
}
function details(row) {
  openPanel().append(action('정보 수정',()=>form(row)));
  panel.append(preview(row.image));
  fields.forEach((label,i)=>{
    const p = document.createElement('p');
    p.textContent = label + '  ';
    if (i===3 && row.values[i]) {
      const a = document.createElement('a');
      a.href = link(row.values[i]);
      a.textContent = row.values[i];
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      p.append(a);
    } else p.append(row.values[i]);
    panel.append(p);
  });
}
function form(row, original) {
  const bar = openPanel();
  const img = preview(row.image);
  panel.append(img);
  const toggle = document.createElement('input');
  toggle.type = 'checkbox';
  toggle.checked = true;
  if (original && original !== row.image) {
    const label = document.createElement('label');
    label.append(toggle,' 배경 제거');
    panel.append(label);
    toggle.onchange = () => {
      URL.revokeObjectURL(img.src);
      img.src = URL.createObjectURL(toggle.checked ? row.image : original);
    };
  }
  const select = document.createElement('select');
  for (const name of kinds) select.add(new Option(name,name));
  select.value = row.kind;
  panel.append(select);
  const inputs = fields.map((name,i)=>{
    const label = document.createElement('label');
    const input = document.createElement('input');
    input.value = row.values[i] || '';
    if (i===3) input.inputMode='url';
    label.append(name,input);
    panel.append(label);
    return input;
  });
  const save = action('저장',async()=>{
    const values = inputs.map(el=>el.value.trim());
    if (values[3] && !link(values[3])) {
      inputs[3].setCustomValidity('사이트 링크를 확인해 주세요.');
      inputs[3].reportValidity();
      inputs[3].oninput = () => inputs[3].setCustomValidity('');
      return;
    }
    save.disabled=true;
    try {
      const item = {...row, values, kind:select.value, image:toggle.checked ? row.image : original};
      item.id = await put('items',item);
      kind = item.kind;
      refresh();
      if (row.id) details(item); else dismiss();
    } catch { alert('저장할 수 없습니다.'); }
    finally { save.disabled=false; }
  });
  bar.append(save);
}
const picker = document.createElement('input');
picker.type='file';
picker.accept='image/*';
picker.onchange = async()=>{
  const file=picker.files[0], token=revision;
  if (!file) return;
  try {
    const image=await cut(file);
    if (token===revision) form({image,kind:kind || kinds[0],values:[]},file);
  } catch { alert('이미지를 열 수 없습니다.'); }
};
plus.onclick=()=>{
  if (mode==='Fit') edit({layers:[]});
  else { picker.value=''; picker.click(); }
};

const canvas=$('canvas'), ctx=canvas.getContext('2d'), tray=$('#tray');
const palette=getComputedStyle(document.documentElement).getPropertyValue('--palette').trim();
let fit, layers, active;
const images=new Map(), points=new Map();
function draw() {
  ctx.fillStyle=palette;
  ctx.fillRect(0,0,canvas.width,canvas.height);
  for (const layer of layers) {
    const image=images.get(layer.id);
    if (!image) continue;
    ctx.save();
    ctx.translate(layer.x,layer.y);
    ctx.rotate(layer.angle);
    ctx.drawImage(image,-layer.w/2,-layer.h/2,layer.w,layer.h);
    ctx.restore();
  }
  $('#remove').disabled=!active;
  $('#save').disabled=$('#export').disabled=!layers.length;
}
let generation=0;
async function load(id,blob,token) {
  if (!images.has(id)) {
    const image=await decode(blob);
    if (generation===token) images.set(id,image);
  }
}
async function edit(row) {
  const token=++generation;
  const items=await all('items');
  if (token!==generation || shelf.hidden || mode!=='Fit') return;
  fit=row;
  layers=row.layers.map(layer=>({...layer}));
  active=null;
  await Promise.all(layers.map(l=>load(l.id,items.find(i=>i.id===l.id).image,token)));
  if (token!==generation || shelf.hidden || mode!=='Fit') return;
  studio.hidden=false;
  draw();
  for (const item of items.reverse()) {
    const b=action('',()=>{});
    b.append(preview(item.image));
    b.setAttribute('aria-label',item.values[1] || item.kind);
    b.onpointerdown=e=>{
      b.setPointerCapture(e.pointerId);
      const start=e.clientY;
      const initial=tray.scrollTop;
      const edge=canvas.getBoundingClientRect().bottom;
      let ghost;
      function cancel() {
        ghost?.remove();
        b.onpointermove=b.onpointerup=b.onpointercancel=null;
      }
      b.onpointercancel=cancel;
      b.onpointermove=ev=>{
        if (ev.clientY<=edge) {
          if (!ghost) {
            ghost=b.firstChild.cloneNode();
            ghost.className='drag';
            ghost.loading='eager';
            studio.append(ghost);
          }
          ghost.style.left=ev.clientX+'px';
          ghost.style.top=ev.clientY+'px';
          tray.scrollTop=initial;
        } else {
          ghost?.remove();
          ghost=null;
          tray.scrollTop=initial+start-ev.clientY;
        }
      };
      b.onpointerup=async ev=>{
        cancel();
        const rect=canvas.getBoundingClientRect();
        const drag=ev.clientY<=rect.bottom;
        if (!drag && Math.abs(ev.clientY-start)>8) return;
        await load(item.id,item.image,token);
        if (generation!==token) return;
        const image=images.get(item.id);
        const scale=520/Math.max(image.width,image.height);
        const pos=drag ? locationOnBoard(ev) : {x:540,y:810};
        active={id:item.id,...pos,w:image.width*scale,h:image.height*scale,angle:0};
        layers.push(active);
        bound();
        draw();
      };
    };
    tray.append(b);
  }
}
function finish() {
  ++generation;
  points.clear();
  clear(tray);
  images.clear();
  studio.hidden=true;
}
$('#exit').onclick=finish;
$('#remove').onclick=()=>{
  layers=layers.filter(layer=>layer!==active);
  active=null;
  draw();
};
$('#save').onclick=async()=>{
  const token=generation;
  const record={...fit,layers:layers.map(layer=>({...layer}))};
  $('#save').disabled=true;
  try {
    record.image=await png(canvas);
    if (token!==generation) return;
    fit.id=await put('fits',record);
    if (token===generation) { finish(); refresh(); }
  } catch { alert('저장할 수 없습니다.'); draw(); }
};
$('#export').onclick=async()=>{
  const file=new File([await png(canvas)],'Fit.png',{type:'image/png'});
  const bar=openPanel();
  const output=preview(file);
  output.className='output';
  panel.append(output);
  const data={files:[file]};
  bar.append(action('이미지 저장',async()=>{
    if (navigator.canShare?.(data)) {
      try { await navigator.share(data); return; }
      catch(e) { if (e.name==='AbortError') return; }
    }
    const a=document.createElement('a');
    a.href=output.src;
    a.download=file.name;
    a.click();
  }));
};

function locationOnBoard(e) {
  const rect=canvas.getBoundingClientRect();
  return {x:(e.clientX-rect.left)*1080/rect.width,y:(e.clientY-rect.top)*1620/rect.height};
}
function bound() {
  active.x=Math.max(0,Math.min(1080,active.x));
  active.y=Math.max(0,Math.min(1620,active.y));
}
const pixel=document.createElement('canvas');
pixel.width=pixel.height=1;
const sample=pixel.getContext('2d',{willReadFrequently:true});
function hit(layer,p) {
  const dx=p.x-layer.x,dy=p.y-layer.y;
  const c=Math.cos(layer.angle),s=Math.sin(layer.angle);
  const u=(dx*c+dy*s)/layer.w+.5, v=(dy*c-dx*s)/layer.h+.5;
  if (u<0 || u>=1 || v<0 || v>=1) return false;
  const img=images.get(layer.id);
  sample.clearRect(0,0,1,1);
  sample.drawImage(img,Math.floor(u*img.width),Math.floor(v*img.height),1,1,0,0,1,1);
  return sample.getImageData(0,0,1,1).data[3]>10;
}
function pose() {
  const [a,b=a]=points.values();
  return {x:(a.x+b.x)/2,y:(a.y+b.y)/2,
    length:Math.hypot(a.x-b.x,a.y-b.y)||1,angle:Math.atan2(b.y-a.y,b.x-a.x)};
}
canvas.onpointerdown=e=>{
  if (points.size>=2) return;
  const p=locationOnBoard(e);
  if (!points.size) {
    active=[...layers].reverse().find(l=>hit(l,p));
    if (active) {
      layers.splice(layers.indexOf(active),1);
      layers.push(active);
    }
    draw();
  }
  if (!active) return;
  canvas.setPointerCapture(e.pointerId);
  points.set(e.pointerId,p);
};
canvas.onpointermove=e=>{
  if (!active || !points.has(e.pointerId)) return;
  const before=pose();
  points.set(e.pointerId,locationOnBoard(e));
  const after=pose();
  const size=Math.max(active.w,active.h);
  const ratio=Math.min(3000/size,Math.max(60/size,after.length/before.length));
  const turn=after.angle-before.angle;
  const dx=active.x-before.x, dy=active.y-before.y;
  active.x=after.x+ratio*(dx*Math.cos(turn)-dy*Math.sin(turn));
  active.y=after.y+ratio*(dx*Math.sin(turn)+dy*Math.cos(turn));
  active.w*=ratio;
  active.h*=ratio;
  active.angle+=turn;
  bound();
  draw();
};
canvas.onlostpointercapture=canvas.onpointerup=canvas.onpointercancel=e=>points.delete(e.pointerId);
