/* Aksi · Kamera Canvas
   Imou HLS yayınını mediabunny (WebCodecs) ile çözüp <canvas>'a çizer: canlı yayın ve kayıt oynatma.
   Ev paneli (akilli-ev) ve tekne paneli (Tekne-panel) bu dosyanın AYNI kopyasını kullanır; birinde değişirse öbürüne de kopyala.
   Kullanım: const k=KameraCanvas.ac({url,kap,canli:true,durum(tur,bilgi){},ciz(g,W,H){},hareket(bilgi){}});  k.dur();
   durum türleri: 'yukleniyor' | 'oynuyor' {w,h} | 'hata' {mesaj} | 'bitti'
   Not: Imou canlı yayını sürekli uzayan fMP4 HLS listesi; süre/ilk zaman taraması takılır, bu yüzden yalnız listedeki süreye bakılır. */
(()=>{
const MB='https://cdn.jsdelivr.net/npm/mediabunny@1.66.5/+esm';
let mbP=null;const mb=()=>mbP||(mbP=import(MB).catch(e=>{mbP=null;throw e}));
const ANAHTAR='aksi-kamera-canvas';
const oku=()=>{try{return JSON.parse(localStorage.getItem(ANAHTAR)||'{}')||{}}catch(e){return{}}};
const ayar=(k,d)=>{const j=oku();return k in j?j[k]:d};
const ayarla=(k,v)=>{const j=oku();j[k]=v;try{localStorage.setItem(ANAHTAR,JSON.stringify(j))}catch(e){}};
const destek=()=>typeof window.VideoDecoder==='function';
const bekle=ms=>new Promise(r=>setTimeout(r,ms));
const sinirli=(p,ms)=>Promise.race([p,bekle(ms).then(()=>null)]);
const GECE='brightness(1.75) contrast(1.18) saturate(.85)';
const zf=t=>{if(!isFinite(t)||t<0)t=0;const s=Math.floor(t%60),m=Math.floor(t/60)%60,h=Math.floor(t/3600),p=n=>String(n).padStart(2,'0');return(h?h+':'+p(m):m)+':'+p(s)};

let stil=false;
function stilEkle(){if(stil)return;stil=true;const s=document.createElement('style');s.textContent=`
.kc-bar{position:absolute;left:0;right:0;bottom:0;z-index:4;display:grid;gap:4px;padding:6px 8px 8px;background:linear-gradient(transparent,rgba(5,6,13,.85) 35%);pointer-events:auto;font:12px system-ui,sans-serif;color:#dfe3ff}
.kc-bar input[type=range]{width:100%;margin:0;accent-color:#4a63ff;height:22px}
.kc-row{display:flex;gap:6px;align-items:center;flex-wrap:wrap}
.kc-row button{min-width:38px;min-height:34px;padding:0 9px;border-radius:9px;border:1px solid rgba(140,148,201,.35);background:rgba(15,20,48,.8);color:#fff;font:inherit;font-weight:600}
.kc-row span{margin-left:auto;font-variant-numeric:tabular-nums;color:#8c94c9}
.kc-hk{position:absolute;z-index:3;border:2px solid #ff5a5a;border-radius:6px;pointer-events:none;box-shadow:0 0 0 2px rgba(0,0,0,.35)}`;document.head.appendChild(s)}

function ac(o){
  stilEkle();
  const kap=o.kap,cv=document.createElement('canvas');cv.className='kc-cv';cv.width=1280;cv.height=720;
  cv.style.cssText='position:absolute;inset:0;width:100%;height:100%;object-fit:'+(o.sigdir||'contain')+';max-width:100%;display:block;pointer-events:none;background:#000';
  kap.prepend(cv);const g=cv.getContext('2d');
  const S={konum:0,uzunluk:null,oynuyor:!o.canli?true:true,hiz:1,kareSn:1/15,w:0,h:0};
  let bitti=false,input=null,sink=null,son=null,gece=!!o.gece,har=!!o.hareketAc,sus=0,tur=0,ilk=false,bar=null,kutuEl=null;
  const durum=(t,b)=>{if(!bitti&&o.durum)try{o.durum(t,b||{})}catch(e){}};
  cv.style.filter=gece?GECE:'';

  /* ---- çizim ---- */
  function ciz(){if(bitti)return;const W=cv.width,H=cv.height;
    if(son)g.drawImage(son,0,0,W,H);else{g.fillStyle='#000';g.fillRect(0,0,W,H)}
    if(o.ciz)try{o.ciz(g,W,H)}catch(e){}}
  const tik=setInterval(ciz,1000);   /* görüntü dursa da üst bilgi (saat) güncel kalsın */

  /* ---- hareket algılama: 64×36 gri küçük kopya, kare farkı ---- */
  const HW=64,HH=36,hc=document.createElement('canvas');hc.width=HW;hc.height=HH;
  const hg=hc.getContext('2d',{willReadFrequently:true});let onceki=null,hSon=0,hBild=0;
  function hareketBak(){if(!har||!son)return;const n=performance.now();if(n-hSon<400)return;hSon=n;
    hg.drawImage(son,0,0,HW,HH);const d=hg.getImageData(0,0,HW,HH).data,gri=new Uint8Array(HW*HH);
    for(let i=0;i<gri.length;i++)gri[i]=(d[i*4]*77+d[i*4+1]*150+d[i*4+2]*29)>>8;
    if(onceki&&n>sus){let say=0,x0=HW,y0=HH,x1=-1,y1=-1;
      for(let y=4;y<HH;y++)for(let x=0;x<HW;x++){const i=y*HW+x;   /* üstteki 4 satır: kameranın tarih/saat yazısı */
        if(Math.abs(gri[i]-onceki[i])>28){say++;if(x<x0)x0=x;if(x>x1)x1=x;if(y<y0)y0=y;if(y>y1)y1=y}}
      const oran=say/(HW*(HH-4));
      if(oran>0.012&&oran<0.6){kutu([x0/HW,y0/HH,(x1+1)/HW,(y1+1)/HH]);
        if(n-hBild>4000){hBild=n;if(o.hareket)try{o.hareket({zaman:new Date(),oran})}catch(e){}}}}
    onceki=gri}
  let kutuT=0;
  function kutu(k){if(!kutuEl){kutuEl=document.createElement('div');kutuEl.className='kc-hk';kap.appendChild(kutuEl)}
    /* canvas kutuya 'contain' ile oturur: görünen görüntü alanını hesapla */
    const r=kap.getBoundingClientRect(),ar=cv.width/cv.height;let w=r.width,h=r.height,ox=0,oy=0;
    if((o.sigdir||'contain')==='contain'){if(w/h>ar){w=h*ar;ox=(r.width-w)/2}else{h=w/ar;oy=(r.height-h)/2}}
    Object.assign(kutuEl.style,{left:ox+k[0]*w+'px',top:oy+k[1]*h+'px',width:(k[2]-k[0])*w+'px',height:(k[3]-k[1])*h+'px',display:'block'});
    clearTimeout(kutuT);kutuT=setTimeout(()=>{if(kutuEl)kutuEl.style.display='none'},1200)}

  function kareGeldi(c,t){son=c;S.konum=t;
    if(!ilk){ilk=true;clearTimeout(bekci);cv.width=c.width;cv.height=c.height;S.w=c.width;S.h=c.height;durum('oynuyor',{w:c.width,h:c.height})}
    ciz();hareketBak();if(bar)barGuncel()}

  /* ---- akış: kareleri zamanına göre ver ---- */
  async function akit(bas,benim){
    let t0=null,w0=0,atla=0;
    for await(const f of sink.canvases(bas)){
      if(bitti||benim!==tur)return;
      while(!S.oynuyor){await bekle(80);if(bitti||benim!==tur)return;t0=null}
      if(t0===null){t0=f.timestamp;w0=performance.now()}
      let w=(f.timestamp-t0)*1000/S.hiz-(performance.now()-w0);
      if(w<-1500||w>8000){t0=f.timestamp;w0=performance.now();w=0}
      /* cihaz yetişemiyorsa geç kalan kareyi çizme: oynatma zaman çizgisinde kalır, canlı yayının gerisine düşüp kopmaz */
      else if(w<-60&&atla<8){atla++;continue}
      atla=0;
      if(w>0)await bekle(w);
      if(bitti||benim!==tur)return;
      kareGeldi(f.canvas,f.timestamp)}
    if(!bitti&&benim===tur){if(o.canli)throw new Error('Yayın kesildi');S.oynuyor=false;if(bar)barGuncel();durum('bitti')}}

  const bekci=setTimeout(()=>{if(!ilk&&!bitti)hata(new Error('Canvas 12 sn içinde görüntü vermedi'))},12000);
  let yenile=0,yenileT=0;
  function hata(e){if(bitti)return;
    /* canlıda görüntü bir kez geldiyse kısa kesintide yayını yeniden aç (en çok 3 kez / dk); olmazsa çağırana bildir */
    if(o.canli&&ilk){const n=performance.now();if(n-yenileT>60000)yenile=0;yenileT=n;
      if(++yenile<=3){tur++;try{input&&input.dispose()}catch(x){}input=null;sink=null;durum('yukleniyor');setTimeout(()=>{if(!bitti)basla().catch(hata)},1000);return}}
    durum('hata',{mesaj:e&&e.message||String(e)})}

  async function basla(){
    durum('yukleniyor');
    if(!destek())throw new Error('Bu tarayıcıda WebCodecs yok');
    const {Input,UrlSource,ALL_FORMATS,CanvasSink}=await mb();if(bitti)return;
    input=new Input({formats:ALL_FORMATS,source:new UrlSource(o.url,{getRetryDelay:n=>n<2?1:null})});
    const tr=await input.getPrimaryVideoTrack();if(bitti)return;if(!tr)throw new Error('Görüntü izi yok');
    if(!await tr.canDecode())throw new Error('Bu cihaz '+tr.codec+' çözemiyor');
    sink=new CanvasSink(tr,{poolSize:3});
    const meta=await sinirli(tr.getDurationFromMetadata({skipLiveWait:true}),5000);if(bitti)return;
    if(o.canli){akit(meta!=null&&meta>4?meta-4:undefined,++tur).catch(hata);return}
    /* kayıt */
    S.bas=(await sinirli(tr.getFirstTimestamp(),6000))??0;
    S.uzunluk=meta??(await sinirli(tr.computeDuration(),8000));
    const st=await sinirli(tr.computePacketStats(60),4000);if(st&&st.averagePacketRate>0)S.kareSn=1/st.averagePacketRate;
    barKur();git(S.bas)}

  /* ---- kayıt denetimleri ---- */
  function git(t){if(!sink)return;const lim=S.uzunluk?S.uzunluk-0.05:Infinity;t=Math.max(S.bas||0,Math.min(t,lim));S.konum=t;
    if(S.oynuyor)akit(t,++tur).catch(hata);else{tur++;tekKare(t)}}
  async function tekKare(t){const benim=tur;try{const w=await sink.getCanvas(t);if(w&&benim===tur&&!bitti)kareGeldi(w.canvas,w.timestamp)}catch(e){}}
  function oynat(b){S.oynuyor=b;if(b)git(S.konum);else tur++;barGuncel()}
  function kare(n){if(S.oynuyor){S.oynuyor=false;tur++}tekKare(S.konum+(n>0?S.kareSn*1.5:-S.kareSn*0.5));barGuncel()}
  function barKur(){bar=document.createElement('div');bar.className='kc-bar';
    bar.innerHTML=`<input type="range" min="0" max="1000" value="0" aria-label="Kayıt konumu"><div class="kc-row">
      <button type="button" data-k="oyn" aria-label="Oynat / duraklat">❚❚</button><button type="button" data-k="-10" aria-label="10 sn geri">−10</button>
      <button type="button" data-k="kg" aria-label="Bir kare geri">◀|</button><button type="button" data-k="ki" aria-label="Bir kare ileri">|▶</button>
      <button type="button" data-k="+10" aria-label="10 sn ileri">+10</button><button type="button" data-k="hiz" aria-label="Oynatma hızı">1×</button><span>0:00 / 0:00</span></div>`;
    ['pointerdown','pointerup','click','dblclick'].forEach(ev=>bar.addEventListener(ev,e=>e.stopPropagation()));
    const sl=bar.querySelector('input');let surukle=false;
    sl.addEventListener('input',()=>{surukle=true;const t=(S.bas||0)+sl.value/1000*(S.uzunluk-(S.bas||0));S.konum=t;barGuncel(true);if(!S.oynuyor){tur++;tekKare(t)}});
    sl.addEventListener('change',()=>{surukle=false;git((S.bas||0)+sl.value/1000*(S.uzunluk-(S.bas||0)))});
    bar.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;const k=b.dataset.k;
      if(k==='oyn')oynat(!S.oynuyor);else if(k==='kg')kare(-1);else if(k==='ki')kare(1);
      else if(k==='hiz'){S.hiz=S.hiz>=4?1:S.hiz*2;if(S.oynuyor)git(S.konum);barGuncel()}
      else git(S.konum+ +k)});
    S.surukle=()=>surukle;kap.appendChild(bar);barGuncel()}
  function barGuncel(kaydirma){if(!bar)return;const L=(S.uzunluk||0)-(S.bas||0),p=S.konum-(S.bas||0);
    if(!kaydirma&&!(S.surukle&&S.surukle())&&L>0)bar.querySelector('input').value=Math.round(Math.max(0,Math.min(1,p/L))*1000);
    bar.querySelector('[data-k=oyn]').textContent=S.oynuyor?'❚❚':'▶';bar.querySelector('[data-k=hiz]').textContent=S.hiz+'×';
    bar.querySelector('span').textContent=zf(p)+' / '+zf(L)}

  basla().catch(hata);
  return{
    canvas:cv,bilgi:S,
    gece(b){gece=!!b;cv.style.filter=gece?GECE:''},
    hareket(b){har=!!b;onceki=null;if(!har&&kutuEl)kutuEl.style.display='none'},
    sustur(ms){sus=performance.now()+(ms||2000);onceki=null},   /* kamera dönerken (PTZ) yanlış hareket sayılmasın */
    dur(){if(bitti)return;bitti=true;tur++;clearTimeout(bekci);clearInterval(tik);clearTimeout(kutuT);try{input&&input.dispose()}catch(e){}
      cv.remove();if(bar)bar.remove();if(kutuEl)kutuEl.remove();son=null}}
}
window.KameraCanvas={ac,ayar,ayarla,destek,GECE};
})();
