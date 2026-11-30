(function(){
'use strict';
const $=id=>document.getElementById(id), canvas=$('preview'),ctx=canvas.getContext('2d',{willReadFrequently:true});
const state={source:null,mask:null,originalMask:null,result:null,view:'result',brush:null,undo:[],drawing:false,loading:false,maskRevision:0,renderRevision:0};
window.demoState=state;
const defaults={colors:5,simplify:75,texture:22,edge:20,saturation:22,seed:19};
const presets={reference:defaults,flat:{...defaults,texture:0,edge:0},bold:{...defaults,colors:5,simplify:86,texture:55,edge:48}};
let loadedToken=0;
function status(message,error=false){$('status').textContent=message;$('status').classList.toggle('error',error);}
const adjustableOptions = ['colors', 'simplify', 'saturation', 'texture', 'edge'];
function getOptions() {
 const options = {seed: defaults.seed};
 for (const key of adjustableOptions) options[key] = Number($(key).value);
 return options;
}
function updateOptionLabel(key) {
 const value = $(key).value;
 $(key + 'Value').value = key === 'saturation' ? '+' + value + '%' : value;
 if (key === 'saturation') $(key).setAttribute('aria-valuetext', '增强 ' + value + '%');
}
function setOptions(options) {
 for (const key of adjustableOptions) {
  $(key).value = options[key];
  updateOptionLabel(key);
 }
}
function makeCanvas(data){const c=document.createElement('canvas');c.width=data.width;c.height=data.height;c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(data.data),data.width,data.height),0,0);return c;}
function copyData(d){return new ImageData(new Uint8ClampedArray(d.data),d.width,d.height);}
function markDirty(){state.renderRevision++;$('download').disabled=true;if(state.source)status('设置已改变，请点击「生成手绘色块」更新结果。');}
function view(v){state.view=v;state.brush=null;canvas.classList.remove('brush');for(const b of document.querySelectorAll('[data-view]'))b.classList.toggle('active',b.dataset.view===v);$('paint').classList.remove('active');$('erase').classList.remove('active');draw();}
function draw(){
 if(!state.source)return;
 canvas.width=state.source.width;canvas.height=state.source.height;
 const result=state.result;
 ctx.putImageData(state.source,0,0);
 if(state.view==='result'&&result)ctx.putImageData(result.imageData,0,0);
 if(state.view==='flat'&&result)ctx.putImageData(result.flatImageData,0,0);
 if(state.view==='mask'&&state.mask){const overlay=copyData(state.source);for(let i=0;i<overlay.data.length;i+=4)if(state.mask.data[i]>127){overlay.data[i]=Math.round(overlay.data[i]*.52+57*.48);overlay.data[i+1]=Math.round(overlay.data[i+1]*.52+164*.48);overlay.data[i+2]=Math.round(overlay.data[i+2]*.52+119*.48);}ctx.putImageData(overlay,0,0);}
 if(state.view==='compare'&&result){const x=Math.round(canvas.width*+$('compare').value/100);ctx.putImageData(result.imageData,0,0,x,0,canvas.width-x,canvas.height);ctx.strokeStyle='#fff';ctx.lineWidth=Math.max(2,canvas.width/420);ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x,canvas.height);ctx.stroke();}
 $('compareControl').hidden=state.view!=='compare';$('compareLabel').hidden=state.view!=='compare';
}
function loadImage(url){return new Promise((resolve,reject)=>{const im=new Image();im.onload=()=>resolve(im);im.onerror=()=>reject(new Error('图片无法读取，请选择 PNG、JPEG 或 WebP。'));im.src=url;});}
function readImage(im,w=im.naturalWidth,h=im.naturalHeight){const c=document.createElement('canvas');c.width=w;c.height=h;const x=c.getContext('2d',{willReadFrequently:true});x.imageSmoothingEnabled=false;x.drawImage(im,0,0,w,h);return x.getImageData(0,0,w,h);}
function normalizeMask(d){let count=0;for(let i=0;i<d.data.length;i+=4){const v=d.data[i+3]>127&&(d.data[i]+d.data[i+1]+d.data[i+2])/3>127?255:0;d.data[i]=d.data[i+1]=d.data[i+2]=v;d.data[i+3]=255;if(v)count++;}return count;}
function prepare(source,mask,label){
 $('emptyState').hidden=true;state.source=source;state.mask=mask;state.originalMask=mask?copyData(mask):null;state.result=null;state.undo=[];state.maskRevision++;$('undo').disabled=true;$('download').disabled=true;state.sourceName=label;$('dimensions').textContent=source.width+' × '+source.height;view('original');
 $('inputInfo').textContent=label+' · '+(mask?'原图与 mask 已就绪':'请导入 mask，或在「修补处理范围」手动涂画');status(mask?'图片已就绪，点击生成即可查看效果。':'已导入原图，请继续导入对应的路人 mask。');
}
async function loadSample(index){if(state.loading)return;const token=++loadedToken;try{const sample=window.DEMO_SAMPLES[index];const [im,mask]=await Promise.all([loadImage(sample.image),loadImage(sample.mask)]);if(token!==loadedToken)return;prepare(readImage(im),readImage(mask),sample.name);document.querySelectorAll('[data-sample]').forEach(b=>b.classList.toggle('active',+b.dataset.sample===index));$('notice').textContent=sample.note;await render();}catch(e){status(e.message,true);}}
async function render(){
 if(state.loading)return;if(!state.source){status('请先导入原图。',true);return;}if(!state.mask){status('请先导入 mask，或手动涂画要处理的区域。',true);return;}
 const n=normalizeMask(state.mask);if(!n){status('当前 mask 没有白色区域，请导入或涂画处理范围。',true);return;}
 state.loading=true;setDisabled(true);$('busy').hidden=false;status('正在生成…');
 await new Promise(r=>setTimeout(r,60));
 try{const opts=getOptions();const t=performance.now();const result=window.PasserbyEngine.render(state.source,state.mask,opts);state.result=result;state.lastOptions=opts;state.lastDuration=performance.now()-t;state.completedRevision=state.renderRevision;view('result');$('timing').textContent=(state.lastDuration/1000).toFixed(2)+' s';$('palette').replaceChildren();
 const colors=result.stats.palette||result.stats.palettes?.flat()||[];for(const c of colors.slice(0,16)){const sw=document.createElement('i');const rgb=Array.isArray(c)?c:c.rgb;sw.style.background=rgb?'rgb('+rgb.slice(0,3).join(',')+')':(typeof c==='string'?c:'#64715a');sw.title=sw.style.background;$('palette').appendChild(sw);}
 status('已生成 · 处理范围 '+(n/(state.source.width*state.source.height)*100).toFixed(1)+'% · 可切换前后对比');$('download').disabled=false;
 }catch(e){status('生成失败：'+e.message,true);console.error(e);}finally{state.loading=false;$('busy').hidden=true;setDisabled(false);$('download').disabled=!state.result||state.completedRevision!==state.renderRevision;}
}
function setDisabled(b){document.querySelectorAll('aside button,aside input').forEach(el=>el.disabled=b);$('undo').disabled=b||!state.undo.length;$('download').disabled=b||!state.result;}
function save(data,name){const c=makeCanvas(data);c.toBlob(blob=>{if(!blob){status('导出失败，请重试。',true);return;}const a=document.createElement('a');const url=URL.createObjectURL(blob);a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),3000);},'image/png');}
async function importFile(file,kind){if(!file)return;const url=URL.createObjectURL(file);const token=++loadedToken;try{const im=await loadImage(url);if(token!==loadedToken)return;if(kind==='photo'){
 let w=im.naturalWidth,h=im.naturalHeight;const max=3200;if(Math.max(w,h)>max){const s=max/Math.max(w,h);w=Math.round(w*s);h=Math.round(h*s);}prepare(readImage(im,w,h),null,file.name);document.querySelectorAll('[data-sample]').forEach(b=>b.classList.remove('active'));$('notice').textContent='处理效果遵循 mask；请检查五官、手脚和人物间空隙是否正确覆盖。'+(w!==im.naturalWidth?'此大图已缩至长边 3200px，导出为当前处理尺寸。':'');
 }else{if(!state.source)throw new Error('请先导入原图，再导入 mask。');const w=state.source.width,h=state.source.height;if(Math.abs(im.naturalWidth/im.naturalHeight-w/h)>.01)throw new Error('mask 与原图比例不同，请使用同一裁切和方向的 mask。');const d=readImage(im,w,h);const n=normalizeMask(d);if(!n)throw new Error('mask 没有白色处理区域，请检查黑白是否相反。');state.mask=d;state.originalMask=copyData(d);state.undo=[];$('undo').disabled=true;state.maskRevision++;state.result=null;markDirty();view('mask');$('inputInfo').textContent=file.name+' · '+(w===im.naturalWidth&&h===im.naturalHeight?'尺寸匹配':'已按相同比例对齐至 '+w+' × '+h);status('mask 已导入，绿色显示处理范围。点击生成查看效果。');}
 }catch(e){status(e.message,true);}finally{URL.revokeObjectURL(url);}}
function enableBrush(mode){if(!state.source)return;if(!state.mask){const d=new ImageData(state.source.width,state.source.height);for(let i=3;i<d.data.length;i+=4)d.data[i]=255;state.mask=d;}view('mask');state.brush=mode;canvas.classList.add('brush');$(mode).classList.add('active');status(mode==='paint'?'在画面上涂画需要变成色块的区域。':'在画面上擦除不应处理的区域。');}
function point(e){const r=canvas.getBoundingClientRect();return{x:(e.clientX-r.left)*canvas.width/r.width,y:(e.clientY-r.top)*canvas.height/r.height};}
function dab(p){const w=canvas.width,h=canvas.height,r=+$('brushSize').value*w/1080/2,v=state.brush==='paint'?255:0;const x0=Math.max(0,Math.floor(p.x-r)),x1=Math.min(w-1,Math.ceil(p.x+r)),y0=Math.max(0,Math.floor(p.y-r)),y1=Math.min(h-1,Math.ceil(p.y+r));for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++)if((x-p.x)**2+(y-p.y)**2<=r*r){const i=(y*w+x)*4;state.mask.data[i]=state.mask.data[i+1]=state.mask.data[i+2]=v;}}
canvas.addEventListener('pointerdown',e=>{if(!state.brush||state.loading)return;e.preventDefault();state.undo.push(new Uint8ClampedArray(state.mask.data));if(state.undo.length>8)state.undo.shift();$('undo').disabled=false;state.drawing=true;state.lastPoint=point(e);dab(state.lastPoint);canvas.setPointerCapture(e.pointerId);draw();});
canvas.addEventListener('pointermove',e=>{if(!state.drawing)return;const p=point(e),last=state.lastPoint,dist=Math.hypot(p.x-last.x,p.y-last.y),step=Math.max(1,+$('brushSize').value*canvas.width/1080/5),n=Math.ceil(dist/step);for(let i=1;i<=n;i++)dab({x:last.x+(p.x-last.x)*i/n,y:last.y+(p.y-last.y)*i/n});state.lastPoint=p;draw();});
function endDraw(){if(!state.drawing)return;state.drawing=false;state.maskRevision++;markDirty();}
canvas.addEventListener('pointerup',endDraw);canvas.addEventListener('pointercancel',endDraw);
$('undo').onclick=()=>{const prev=state.undo.pop();if(!prev)return;state.mask.data.set(prev);$('undo').disabled=!state.undo.length;state.maskRevision++;markDirty();draw();};
$('paint').onclick=()=>enableBrush('paint');$('erase').onclick=()=>enableBrush('erase');$('saveMask').onclick=()=>state.mask?save(state.mask,'路人画布-mask.png'):status('尚未载入 mask。',true);
document.querySelectorAll('[data-sample]').forEach(b=>b.onclick=()=>loadSample(+b.dataset.sample));document.querySelectorAll('[data-view]').forEach(b=>b.onclick=()=>view(b.dataset.view));
document.querySelectorAll('[data-preset]').forEach(b=>b.onclick=()=>{setOptions(presets[b.dataset.preset]);document.querySelectorAll('[data-preset]').forEach(x=>x.classList.toggle('active',x===b));markDirty();});
for (const key of adjustableOptions) {
 $(key).oninput = () => {
  updateOptionLabel(key);
  document.querySelectorAll('[data-preset]').forEach(button => button.classList.remove('active'));
  markDirty();
 };
}
$('brushSize').oninput=()=>{$('brushSizeValue').value=$('brushSize').value;};$('compare').oninput=draw;$('reset').onclick=()=>{setOptions(defaults);document.querySelectorAll('[data-preset]').forEach(b=>b.classList.toggle('active',b.dataset.preset==='reference'));markDirty();};$('render').onclick=render;
$('download').onclick=()=>{if(state.result)save(state.result.imageData,'路人画布-'+(state.sourceName||'效果').replace(/\.[^.]+$/,'')+'.png');};
$('photoFile').onchange=e=>{importFile(e.target.files[0],'photo');e.target.value='';};$('maskFile').onchange=e=>{importFile(e.target.files[0],'mask');e.target.value='';};
window.DEMO_SAMPLES=window.DEMO_SAMPLES||[];
for(let i=0;i<window.DEMO_SAMPLES.length;i++)if($('thumb'+i))$('thumb'+i).src=window.DEMO_SAMPLES[i].image;
window.demoAPI={render,loadSample,draw,getOptions,importFile,view};
if(window.DEMO_SAMPLES.length)loadSample(0);else{document.querySelector('.samples').hidden=true;status('导入一张原图和对应的路人 mask，开始制作。');$('notice').textContent='请导入原图与对应的路人 mask。白色区域生成色块，黑色区域保留原图；图片只在当前浏览器中处理。';}
})();
