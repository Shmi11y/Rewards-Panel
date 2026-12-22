/*! liquid-glass https://github.com/bilalgursen/liquid-glass @ bd3f6213581817b8f376e4183882c1b5e5683b1c — MIT © 2026 Bilal Abdullah Gürşen (see LICENSE.txt). Bundled verbatim with a minimal React shim for 通通闪开. */
(()=>{var Kt={repo:"https://github.com/bilalgursen/liquid-glass",commit:"bd3f6213581817b8f376e4183882c1b5e5683b1c"};var jo=Symbol.for("ttsk.glass.element"),_n=Symbol.for("ttsk.glass.fragment");function Ko(t,e,n){return{$$typeof:jo,type:t,props:e??{},key:n??null}}function Zo(t){return!!t&&typeof t=="object"&&t.$$typeof===jo}var pn=null;function Jo(){if(!pn)throw new Error("Glass hooks can only run inside a mounted glass component");return pn}var sa=(t,e)=>!t||!e||t.length!==e.length||t.some((n,r)=>!Object.is(n,e[r]));function Yt(t){let e=Jo(),n=e.index++;return n in e.hooks||(e.hooks[n]={current:t}),e.hooks[n]}function ia(t,e,n){let r=Jo(),o=r.index++,s=r.hooks[o];(!s||sa(s.deps,n))&&r[t].push({slot:o,run:e,deps:n})}function gn(t,e){ia("passive",t,e)}function yo(t){for(let e of[t.layout,t.passive]){let n=e.splice(0);for(let r of n){let o=t.hooks[r.slot];o&&typeof o.cleanup=="function"&&o.cleanup()}for(let r of n)t.hooks[r.slot]={deps:r.deps,cleanup:r.run()}}}var la=new Set(["zIndex","opacity","flex","flexGrow","flexShrink","order","lineHeight","fontWeight","scale"]),Yo=new Set;function Qo(t){return t==null||typeof t=="boolean"?"":Array.isArray(t)?t.map(Qo).join(""):String(t)}function ua(t,e){for(let[n,r]of Object.entries(e))if(!(n==="children"||n==="ref"||r===void 0||r===null||r===!1))if(n==="style"&&typeof r=="object")for(let[o,s]of Object.entries(r)){if(s===void 0)continue;let l=typeof s=="number"&&!la.has(o)&&!o.startsWith("--")?`${s}px`:String(s);o.startsWith("--")?t.style.setProperty(o,l):t.style[o]=l}else n==="className"?t.setAttribute("class",String(r)):n.startsWith("on")&&typeof r=="function"?t.addEventListener(n.slice(2).toLowerCase(),r):t.setAttribute(n,r===!0?"true":String(r))}function Yn(t,e){if(t==null||typeof t=="boolean")return;if(Array.isArray(t)){for(let u of t)Yn(u,e);return}if(!Zo(t)){e.nodes.push(document.createTextNode(String(t)));return}let{type:n,props:r}=t;if(n===_n){Yn(r.children,e);return}if(typeof n=="function"){let u=er(n,r,()=>{});e.fibers.push(u.fiber),Yn(u.output,e);return}if(n==="style"&&typeof r.href=="string"&&"precedence"in r){if(!Yo.has(r.href)&&!document.head.querySelector(`style[data-href="${CSS.escape(r.href)}"]`)){Yo.add(r.href);let u=document.createElement("style");u.setAttribute("data-href",r.href),u.setAttribute("data-precedence",String(r.precedence)),u.textContent=Qo(r.children),document.head.appendChild(u)}return}let o=document.createElement(String(n));ua(o,r);let s={nodes:[],fibers:e.fibers};Yn(r.children,s);for(let u of s.nodes)o.appendChild(u);let l=r.ref;typeof l=="function"?l(o):l&&typeof l=="object"&&(l.current=o),e.nodes.push(o)}function er(t,e,n){let r={hooks:[],index:0,layout:[],passive:[],rerender:n},o=pn;pn=r;let s;try{s=t(e)}finally{pn=o}return{fiber:r,output:s}}function Mo(t,e,n){let r=e,o=!0,s=()=>{o&&d(r)},l=er(t,e,s);l.fiber.rerender=s;let u={nodes:[],fibers:[]};Yn(l.output,u);let i=n.firstChild;for(let f of u.nodes)n.insertBefore(f,i);for(let f of u.fibers)yo(f);yo(l.fiber);function d(f){if(!o)return;r=f;let m=l.fiber;m.index=0;let x=pn;pn=m;try{t(f)}finally{pn=x}yo(m)}return{nodes:u.nodes,update:d,unmount(){if(o){o=!1;for(let f of[l.fiber,...u.fibers])for(let m=f.hooks.length-1;m>=0;m--){let x=f.hooks[m];x&&typeof x=="object"&&"cleanup"in x&&typeof x.cleanup=="function"&&x.cleanup()}for(let f of u.nodes)f.parentNode?.removeChild(f)}}}}var jn=t=>!!t&&t!=="transparent"&&!/rgba\(.*,\s*0\)$/.test(t)&&!/\/\s*0\)$/.test(t);function bn(t,e){let n=[],r=0,o=0;for(let s=0;s<t.length;s++){let l=t[s];l==="("?r++:l===")"?r--:l===e&&r===0&&(n.push(t.slice(o,s)),o=s+1)}return n.push(t.slice(o)),n.map(s=>s.trim()).filter(Boolean)}var Kn=(t,e)=>t.endsWith("%")?e*parseFloat(t)/100:parseFloat(t)||0;function On(t,e){if(!t)return e/2;let n=/^calc\(([-\d.]+)% ([+-]) ([\d.]+)px\)$/.exec(t);return n?e*Number(n[1])/100+(n[2]==="-"?-1:1)*Number(n[3]):/^-?[\d.]/.test(t)?Kn(t,e):t==="left"||t==="top"?0:t==="right"||t==="bottom"?e:e/2}function Ro(t,e,n){let[r,o,s,l]=bn(t," ");return l?[r==="right"?e-On(o,e):On(o,e),s==="bottom"?n-On(l,n):On(l,n)]:((r==="top"||r==="bottom"||o==="left"||o==="right")&&([r,o]=[o,r]),[On(r,e),On(o,n)])}var tr=new WeakMap;function Wn(t,e=""){let n=tr.get(t);if(n&&n.key===e)return n.ok;let r=!1;try{let o=document.createElement("canvas");o.width=o.height=1;let s=o.getContext("2d",{willReadFrequently:!0});s&&(s.drawImage(t,0,0,1,1),s.getImageData(0,0,1,1),r=!0)}catch{}return tr.set(t,{key:e,ok:r}),r}var So=new WeakMap;function To(t,e){if(t.complete)return t.naturalWidth>0;if(!e)return!1;let n=So.get(t);if(!n){let r=n=new Set;So.set(t,r),t.addEventListener("load",()=>{So.delete(t),r.forEach(o=>o())},{once:!0})}return n.add(e),!1}var ca=t=>{try{let e=new URL(t,location.href);return e.protocol==="data:"||e.protocol==="blob:"||e.origin===location.origin}catch{return!1}},oo=new Map;function ur(t){let e=oo.get(t);return e||(oo.size>200&&oo.clear(),e=new Image,ca(t)||(e.crossOrigin="anonymous"),e.decoding="async",e.src=t,oo.set(t,e)),e}function nr(t,e,n,r,o,s,l){let u=l.objectFit,i=o.w,d=o.h;if(u!=="fill"){let T=Math.min(o.w/n,o.h/r),P=u==="cover"?Math.max(o.w/n,o.h/r):u==="none"?1:u==="scale-down"?Math.min(1,T):T;i=n*P,d=r*P}let[f,m]=Ro(l.objectPosition,o.w-i,o.h-d),x=s>0||i>o.w+.5||d>o.h+.5;x&&(t.save(),t.beginPath(),t.roundRect(o.x,o.y,o.w,o.h,s),t.clip()),t.drawImage(e,o.x+f,o.y+m,i,d),x&&t.restore()}var or=new WeakMap,rr=!1;function da(t,e,n,r,o,s){if(rr)return;let l=`${n}|${s}|${Math.round(r.w)}x${Math.round(r.h)}`,u=or.get(e);if(!u||u.key!==l){let i=e.cloneNode(!0),d=[e,...e.querySelectorAll("*")],f=[i,...i.querySelectorAll("*")];d.forEach((x,T)=>{let P=getComputedStyle(x),L=f[T];L.removeAttribute("class"),L.style.fill=P.fill,L.style.stroke=P.stroke,L.style.animation="none"}),i.setAttribute("xmlns","http://www.w3.org/2000/svg"),i.setAttribute("width",String(r.w)),i.setAttribute("height",String(r.h)),i.style.color=n;let m=new Image;m.src=`data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(i))}`,u={key:l,image:m},or.set(e,u)}To(u.image,o)&&(Wn(u.image)?t.drawImage(u.image,r.x,r.y,r.w,r.h):rr=!0)}function ar(t,e){let n=[];for(let r of t){let o=bn(r," "),s=[];for(;o.length&&/^-?[\d.]+(%|px)$/.test(o[o.length-1]);)s.unshift(o.pop());if(!o.length)continue;let l=o.join(" ").replace(/currentcolor/gi,e);s.length||n.push({color:l,at:null,px:!1});for(let u of s)n.push({color:l,at:parseFloat(u),px:u.endsWith("px")})}return n.length>1?n:null}function ha(t,e){let n=/^url\((['"]?)(.*)\1\)$/.exec(t);if(n)return{kind:"url",src:n[2]};let r=/^(repeating-)?(linear|radial)-gradient\(([\s\S]*)\)$/.exec(t);if(!r)return null;let o=!!r[1],s=bn(r[3],","),l=s[0]??"",u=l.replace(/\bin\s+[\w-]+(\s+\w+\s+hue)?/i,"").trim(),i=u===""&&l!=="";if(r[2]==="linear"){let P=Math.PI,L="",_=i;if(/^to\s/.test(u)){let S=/top/.test(u)?"t":/bottom/.test(u)?"b":"",y=/left/.test(u)?"l":/right/.test(u)?"r":"";S&&y?L=S+y:P={t:0,r:Math.PI/2,b:Math.PI,l:Math.PI*1.5}[S||y]??Math.PI,_=!0}else if(/^-?[\d.]+(deg|grad|rad|turn)$/.test(u)){let S=parseFloat(u);P=u.endsWith("turn")?S*Math.PI*2:u.endsWith("grad")?S*Math.PI/200:u.endsWith("rad")?S:S*Math.PI/180,_=!0}let B=ar(_?s.slice(1):s,e);return B&&{kind:"linear",repeating:o,stops:B,angle:P,corner:L}}let d=i||/^(circle|ellipse|closest-|farthest-|at\s|-?[\d.]+(px|%))/.test(u),[f="",m="center"]=d?u.split(/\s*\bat\s+/):[],x=f.match(/-?[\d.]+(px|%)/g)??[],T=ar(d?s.slice(1):s,e);return T&&{kind:"radial",repeating:o,stops:T,circle:/circle/.test(f)||x.length===1,extent:/(closest|farthest)-(side|corner)/.exec(f)?.[0]??"farthest-corner",size:x,at:m}}var ro=new Map;function fa(t){let e=t.backgroundImage,n=/currentcolor/i.test(e)?`${e}|${t.color}`:e,r=ro.get(n);return r||(ro.size>300&&ro.clear(),r=bn(e,",").map(o=>ha(o,t.color)),ro.set(n,r)),r}function sr(t){let e=/^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/.exec(t);if(e)return`rgba(${e[1]}, ${e[2]}, ${e[3]}, 0)`;let n=/^([a-z-]+\([^/)]+?)\s*(\/[^)]*)?\)$/.exec(t);return n?`${n[1]} / 0)`:t}function ir(t,e,n,r=1){let o=t.map(f=>f.at===null?null:f.px?f.at/Math.max(e,1e-6):f.at/100);o[0]===null&&(o[0]=0),o[o.length-1]===null&&(o[o.length-1]=1);for(let f=1;f<o.length;f++){if(o[f]===null){let m=f;for(;o[m]===null;)m++;let x=o[f-1],T=Math.max(o[m],x);for(let P=f;P<m;P++)o[P]=x+(T-x)*(P-f+1)/(m-f+1)}o[f]=Math.max(o[f],o[f-1])}let s=[];t.forEach((f,m)=>{let x=o[m],T=t[m-1],P=t[m+1],L=!jn(f.color),_=L&&!!T&&jn(T.color),B=L&&!!P&&jn(P.color);_&&s.push([x,sr(T.color)]),B&&s.push([x,sr(P.color)]),!_&&!B&&s.push([x,f.color])});let l=s[0][0],u=s[s.length-1][0],i=u-l;if(n&&i>1e-4){let f=Math.floor(-l/i),m=Math.ceil((r-l)/i)-f;if(m>200)return null;let x=s;s=[];for(let T=f;T<f+m;T++)for(let[P,L]of x)s.push([P+T*i,L]);l+=f*i,u=l+m*i}let d=Math.max(u-l,.02/Math.max(e,1e-6));return{from:l,to:l+d,stops:s.map(([f,m])=>[Math.min(1,Math.max(0,(f-l)/d)),m])}}function ma(t,e,n,r){if(e.kind==="linear"){let P=e.angle;if(e.corner){let Y=Math.atan2(r,n);P={tr:Y,br:Math.PI-Y,bl:Math.PI+Y,tl:-Y}[e.corner]??Y}let L=Math.sin(P),_=Math.cos(P),B=Math.abs(n*L)+Math.abs(r*_),S=ir(e.stops,B,e.repeating);if(!S)return;let y=Y=>n/2+L*B*(Y-.5),E=Y=>r/2-_*B*(Y-.5),p=t.createLinearGradient(y(S.from),E(S.from),y(S.to),E(S.to));for(let[Y,oe]of S.stops)p.addColorStop(Y,oe);t.fillStyle=p,t.fillRect(0,0,n,r);return}let[o,s]=Ro(e.at,n,r),l=[Math.abs(o),Math.abs(n-o)],u=[Math.abs(s),Math.abs(r-s)],i=e.extent.startsWith("closest")?Math.min:Math.max,d=i(...l),f=i(...u);if(e.size.length?(d=Kn(e.size[0],n),f=e.size[1]?Kn(e.size[1],r):d):e.circle?d=f=e.extent.endsWith("corner")?Math.hypot(d,f):i(d,f):e.extent.endsWith("corner")&&(d*=Math.SQRT2,f*=Math.SQRT2),d<.01||f<.01)return;let m=ir(e.stops,d,e.repeating,Math.hypot(Math.max(...l)/d,Math.max(...u)/f));if(!m)return;let x=Math.max(0,d*m.from),T=t.createRadialGradient(0,0,x,0,0,Math.max(d*m.to,x+.001));for(let[P,L]of m.stops)T.addColorStop(P,L);t.save(),t.translate(o,s),t.scale(1,f/d),t.fillStyle=T,t.fillRect(-o,-s*d/f,n,r*d/f),t.restore()}function pa(t,e,n,r,o){let s=fa(e),l=bn(e.backgroundSize,","),u=bn(e.backgroundPosition,","),i=bn(e.backgroundRepeat,",");for(let d=s.length-1;d>=0;d--){let f=s[d];if(!f)continue;let m=null,x=n.w,T=n.h;if(f.kind==="url"){if(m=ur(f.src),!To(m,o)||!Wn(m))continue;x=m.naturalWidth,T=m.naturalHeight}let P=l[d%l.length]??"auto";if(P==="cover"||P==="contain"){let N=(P==="cover"?Math.max:Math.min)(n.w/x,n.h/T);x*=N,T*=N}else{let[N="auto",D="auto"]=bn(P," "),me=x/T;N!=="auto"&&(x=Kn(N,n.w)),D!=="auto"&&(T=Kn(D,n.h)),m&&N!=="auto"&&D==="auto"&&(T=x/me),m&&N==="auto"&&D!=="auto"&&(x=T*me)}if(!(x>=.5&&T>=.5))continue;let[L,_]=Ro(u[d%u.length]??"0% 0%",n.w-x,n.h-T),B=i[d%i.length]??"repeat",[S,y=S]=B.split(" "),E=B!=="repeat-y"&&S!=="no-repeat",p=B!=="repeat-x"&&y!=="no-repeat",Y=n.x+L,oe=n.y+_,ee=E?Math.floor((r.x-Y)/x):0,re=E?Math.floor((r.x+r.w-Y-.01)/x):0,xe=p?Math.floor((r.y-oe)/T):0,Ge=p?Math.floor((r.y+r.h-oe-.01)/T):0;if(!((re-ee+1)*(Ge-xe+1)>400))try{for(let N=xe;N<=Ge;N++)for(let D=ee;D<=re;D++)t.save(),t.translate(Y+D*x,oe+N*T),m?t.drawImage(m,0,0,x,T):ma(t,f,x,T),t.restore()}catch{t.restore()}}}function ga(t,e,n,r,o,s,l,u){let i=e.textContent??"",d=i.replace(/\s+/g," ").trim();if(!d)return;u.selectNodeContents(e);let f=[...u.getClientRects()].filter(y=>y.width>.5);if(!f.some(l))return;let m=n.textTransform;m==="uppercase"?d=d.toLocaleUpperCase(s):m==="lowercase"?d=d.toLocaleLowerCase(s):m==="capitalize"&&(d=d.replace(/(^|\s)(\S)/g,(y,E,p)=>E+p.toUpperCase()));let x=n.direction==="rtl";t.font=`${n.fontStyle} ${n.fontWeight} ${n.fontSize} ${n.fontFamily}`,"letterSpacing"in t&&(t.letterSpacing=n.letterSpacing==="normal"?"0px":n.letterSpacing),t.direction=x?"rtl":"ltr",t.textAlign="left",t.fillStyle=n.color,t.textBaseline="alphabetic";let T=t.measureText("Hgİş"),P=T.fontBoundingBoxAscent,L=T.fontBoundingBoxDescent,_=t.measureText(" ").width,B=d.split(" "),S=0;f.forEach((y,E)=>{let p="";if(E===f.length-1)p=B.slice(S).join(" ");else for(;S<B.length;){let ee=p?`${p} ${B[S]}`:B[S];if(p&&t.measureText(ee).width>y.width+1)break;p=ee,S++}if(!p||!l(y))return;let Y=E===0&&!x&&/^\s/.test(i)&&y.width-t.measureText(p).width>_*.5?_:0,oe=y.top-o+(y.height-(P+L))/2+P;t.fillText(p,y.left-r+Y,oe)})}var dn;function ba(t,e,n,r){let o=t.getTransform(),s=o.a,l=o.d,u=Math.max(0,Math.floor(e.x*s+o.e)),i=Math.max(0,Math.floor(e.y*l+o.f)),d=Math.min(t.canvas.width,Math.ceil((e.x+e.w)*s+o.e))-u,f=Math.min(t.canvas.height,Math.ceil((e.y+e.h)*l+o.f))-i;if(d<1||f<1)return;let m=Math.ceil(r*s*3);dn??=document.createElement("canvas"),dn.width=d+2*m,dn.height=f+2*m;let x=dn.getContext("2d");x&&(x.imageSmoothingEnabled=!1,x.drawImage(t.canvas,u,i,d,f,m,m,d,f),x.drawImage(dn,m,m,1,f,0,m,m,f),x.drawImage(dn,m+d-1,m,1,f,m+d,m,m,f),x.drawImage(dn,0,m,d+2*m,1,0,0,d+2*m,m),x.drawImage(dn,0,m+f-1,d+2*m,1,0,m+f,d+2*m,m),t.save(),t.beginPath(),t.roundRect(e.x,e.y,e.w,e.h,n),t.clip(),t.setTransform(1,0,0,1,0,0),t.globalAlpha=1,t.clearRect(u,i,d,f),t.filter=`blur(${r*s}px)`,t.drawImage(dn,u-m,i-m),t.restore())}function xa(t,e){let n=t.position!=="static",r=(n||e)&&t.zIndex!=="auto"&&parseInt(t.zIndex,10)||0;return r?[r<0?0:3,r]:[n||t.opacity!=="1"||t.transform!=="none"||t.filter!=="none"||t.isolation==="isolate"||(t.backdropFilter||"none")!=="none"?2:1,0]}function wa(t,e){if(!t||t==="none")return null;let n=/^path\((?:[a-z-]+\s*,\s*)?["'](.*)["']\)$/s.exec(t);if(n){let L=new Path2D;return L.addPath(new Path2D(n[1]),new DOMMatrix().translate(e.x,e.y)),L}let r=/^inset\((.*)\)$/s.exec(t);if(!r)return null;let[o,s=""]=r[1].split(/\s+round\s+/),l=(L,_)=>L.endsWith("%")?parseFloat(L)/100*_:parseFloat(L)||0,u=o.trim().split(/\s+/),i=l(u[0],e.h),d=l(u[1]??u[0],e.w),f=l(u[2]??u[0],e.h),m=l(u[3]??u[1]??u[0],e.w),x=Math.max(0,e.w-m-d),T=Math.max(0,e.h-i-f),P=new Path2D;return P.roundRect(e.x+m,e.y+i,x,T,Math.min(s?l(s.trim().split(/\s+/)[0],Math.min(x,T)):0,x/2,T/2)),P}var va=["Top","Right","Bottom","Left"],Nn=(t,e)=>[2*t[0]-e[0],2*t[1]-e[1]],lr=t=>t.width<=0||t.height<=0||t.width<=1&&t.height<=1,Eo;function ya(t){if(Eo?.of===t)return Eo.is;let e;try{e=Intl.getCanonicalLocales(t)[0]}catch{}return Eo={of:t,is:e},e}function kn(t,e,n){let{origin:r,region:o,pinnedIn:s,skip:l,onStale:u,cacheKey:i=document.documentElement.className,found:d}=n,f=r.left,m=r.top,x=[],T=S=>!o||S.right>o.left&&S.left<o.right&&S.bottom>o.top&&S.top<o.bottom,P=ya(document.documentElement.lang),L=document.createRange(),_=(S,y,E=!1,p=getComputedStyle(S),Y)=>{if(l?.(S)||p.display==="none"||p.visibility==="hidden")return;let oe=y*Number(p.opacity);if(oe<.01)return;if(!E&&S!==e&&(p.position==="fixed"||p.position==="sticky")){x.push({element:S,opacity:y}),d?.pinned.push(S);return}let ee=()=>{let N=/flex|grid/.test(p.display),D=[];if(p.contentVisibility==="hidden")return;let me=S instanceof HTMLDetailsElement&&!S.open?S.querySelector(":scope > summary"):void 0;for(let $ of S.childNodes){if(me!==void 0&&$!==me)continue;if(!($ instanceof Element)){D.push({node:$,childStyle:null,layer:1,z:0});continue}let U=getComputedStyle($),H;if(U.position!=="fixed"&&U.position!=="sticky"&&U.display!=="contents"&&(H=$.getBoundingClientRect(),lr(H)||!T(H)))continue;let[J,q]=xa(U,N);D.push({node:$,childStyle:U,layer:J,z:q,rect:H})}D.sort(($,U)=>$.layer-U.layer||$.z-U.z);for(let{node:$,childStyle:U,rect:H}of D)U?_($,oe,!1,U,H):$.nodeType===Node.TEXT_NODE&&(t.globalAlpha=oe,ga(t,$,p,f,m,P,T,L))};if(p.display==="contents"){ee();return}let re=Y??S.getBoundingClientRect();if(lr(re)||!T(re))return;if(d){if(E)d.touched=!0;else if(!d.loose){let N=S.style;d.loose=p.animationName!=="none"||p.backgroundImage!=="none"&&p.backgroundAttachment.includes("fixed")||!!N&&!!(N.transform||N.translate||N.rotate||N.scale)}}let xe={x:re.left-f,y:re.top-m,w:re.width,h:re.height},Ge=wa(p.clipPath,xe);Ge&&(t.save(),t.clip(Ge));try{B(S,p,re,xe,oe,ee)}finally{Ge&&t.restore()}},B=(S,y,E,p,Y,oe)=>{let ee=Math.min(parseFloat(y.borderTopLeftRadius)||0,E.width/2,E.height/2),re=/blur\(([\d.]+)px\)/.exec(y.backdropFilter);re&&ba(t,p,ee,Number(re[1])),t.globalAlpha=Y;let xe=y.backgroundClip!=="text";if(xe&&jn(y.backgroundColor)&&(t.beginPath(),t.roundRect(p.x,p.y,p.w,p.h,ee),t.fillStyle=y.backgroundColor,t.fill()),xe&&y.backgroundImage!=="none"){let N={...p};o&&(N.x=Math.max(p.x,o.left-f),N.y=Math.max(p.y,o.top-m),N.w=Math.min(p.x+p.w,o.right-f)-N.x,N.h=Math.min(p.y+p.h,o.bottom-m)-N.y);let D=y.backgroundAttachment.includes("fixed")?{x:-f,y:-m,w:innerWidth,h:innerHeight}:p;t.save(),t.beginPath(),t.roundRect(p.x,p.y,p.w,p.h,ee),t.clip(),pa(t,y,D,N,u),t.restore()}if(y.borderWidth!=="0px"){let N=va.map(de=>({width:parseFloat(y[`border${de}Width`])||0,line:y[`border${de}Style`],color:y[`border${de}Color`]})),[D,me,$,U]=N.map(de=>de.width),H=N.every(de=>de.width===D&&de.line===N[0].line&&de.color===N[0].color),J=[[p.x,p.y],[p.x+p.w,p.y],[p.x+p.w,p.y+p.h],[p.x,p.y+p.h]],q=[[p.x+U,p.y+D],[p.x+p.w-me,p.y+D],[p.x+p.w-me,p.y+p.h-$],[p.x+U,p.y+p.h-$]];N.forEach(({width:de,line:Pe,color:_e},O)=>{if(!(!(de>0)||Pe==="none"||!jn(_e)||H&&O>0)){if(t.save(),t.beginPath(),H)t.roundRect(p.x+de/2,p.y+de/2,p.w-de,p.h-de,Math.max(0,ee-de/2));else{let[ae,Le,w,fe]=[J[O],J[(O+1)%4],q[(O+1)%4],q[O]];ee>0&&(t.roundRect(p.x,p.y,p.w,p.h,ee),t.clip(),t.beginPath());for(let[ke,Ae]of[Nn(ae,fe),Nn(Le,w),Nn(w,Le),Nn(fe,ae)])t.lineTo(ke,Ae);t.clip(),t.beginPath();let ve=[(ae[0]+fe[0])/2,(ae[1]+fe[1])/2],Fe=[(Le[0]+w[0])/2,(Le[1]+w[1])/2];t.moveTo(...Nn(ve,Fe)),t.lineTo(...Nn(Fe,ve))}t.lineWidth=de,t.strokeStyle=_e,t.setLineDash(Pe==="dashed"?[4,3]:[]),t.stroke(),t.restore()}})}if(S instanceof SVGSVGElement){da(t,S,y.color,p,u,i);return}if(S instanceof HTMLCanvasElement){S.width&&S.height&&Wn(S)&&t.drawImage(S,p.x,p.y,p.w,p.h);return}if(S instanceof HTMLImageElement){let N=S.currentSrc||S.src;if(!N)return;let D=S.complete&&S.naturalWidth&&Wn(S,N)?S:ur(N);To(D,u)&&Wn(D,N)&&nr(t,D,D.naturalWidth,D.naturalHeight,p,ee,y);return}if(S instanceof HTMLVideoElement){S.readyState>=2&&S.videoWidth&&Wn(S,S.currentSrc)&&nr(t,S,S.videoWidth,S.videoHeight,p,ee,y);return}let Ge=S!==e&&y.overflow!=="visible"&&S!==document.body&&S!==document.documentElement;Ge&&(t.save(),t.beginPath(),t.roundRect(p.x,p.y,p.w,p.h,ee),t.clip()),oe(),Ge&&t.restore()};_(e,1);for(let S=0;S<x.length;S++){if(s){let y=x[S].element.getBoundingClientRect();if(!(y.right>s.left&&y.left<s.right&&y.bottom>s.top&&y.top<s.bottom))continue}_(x[S].element,x[S].opacity,!0)}t.globalAlpha=1}function ao(t,e,n,r,o){kn(t,e,{...o,origin:n,region:{left:n.left-r,top:n.top-r,right:n.left+n.width+r,bottom:n.top+n.height+r}})}function St(t,e,{omega:n,zeta:r},o){let s=t.x-e;if(r>.9995){let i=t.v+n*s,d=Math.exp(-n*o);t.x=e+(s+i*o)*d,t.v=(t.v-n*i*o)*d}else{let i=n*Math.sqrt(1-r*r),d=(t.v+r*n*s)/i,f=Math.exp(-r*n*o),m=Math.cos(i*o),x=Math.sin(i*o),T=(s*m+d*x)*f;t.x=e+T,t.v=f*i*(d*m-s*x)-r*n*T}let l=Math.max(1,Math.abs(e)),u=Math.abs(t.x-e)<5e-4*l&&Math.abs(t.v)<.005*l;return u&&(t.x=e,t.v=0),!u}var Cn={amount:3.55,stack:3,select:.45,selectReach:1.6,selectSpread:1.2,selectLeave:.5,reach:1.65,spread:3,hold:.2,riseSpeed:60,fadeSpeed:5.5,spreadSpeed:5,cover:.9,coverUntil:.1,coverFadeSpeed:10,halo:.35},Ne={line:1,band:.7,depth:.58,fall:1,soft:1,gain:1.8,dim:.65,under:.08,underFull:.24,reach:.55,reachMin:24,reachMax:96,near:.25,mid:.35,far:.4,bounce:.6,tint:1},Co={...Cn,reach:.7,spread:.7,riseSpeed:24,coverUntil:.5},Ma={hold:.05,riseSpeed:90,fadeSpeed:11,spreadSpeed:10},cr={...Cn,stack:3.5,hold:.5},Ms={...Co,stack:cr.stack,hold:cr.hold},Pt={on:!0,strength:.3,strengthDark:.16,press:1,size:.9,sizeMin:36,sizeMax:180,rise:.24,riseBounce:.2,fade:.42},Ft={press:{omega:16,zeta:.6},hoverX:{omega:17,zeta:.42},hoverY:{omega:12,zeta:.34},dropletOut:{omega:5,zeta:.72},dropletIn:{omega:13,zeta:.7},budBody:{omega:9,zeta:.6},budOut:{omega:10.8,zeta:.75},budIn:{omega:31.46,zeta:1},slide:{omega:14,zeta:.75},drag:{omega:40,zeta:.999}},Xe={on:!0,smallUntil:72,smallReach:4,smallReachPerPx:.15,reach:3,reachPerPx:.04,reachMax:10,resistance:.55,follow:.18,followPerPx:5e-4,release:.5,releaseBounce:.42,stretch:.5,stretchPerSpeed:7e-5,stretchPerDrift:5e-5,smallStretchMax:.2,stretchMax:.12,driftIn:12,driftOut:10},sn={on:!0,reach:1.2,reachMin:2,reachMax:6,light:.07,lightFade:1};function Lo(t){return sn.on?Math.min(Math.max(sn.reach*t,sn.reachMin),Math.max(sn.reachMin,sn.reachMax)):0}var tn={wait:.117,lead:.05,stagger:.02,from:.5,seed:.35,grown:.55,grownStep:.05,overshoot:.06,softness:.26},ko=new WeakSet;var fr="default",Sa=new Set,mr=()=>fr;function pr(t){fr=t,typeof document<"u"&&(t==="quick"?document.documentElement.dataset.glassTempo="quick":delete document.documentElement.dataset.glassTempo),Sa.forEach(e=>e())}var gr=`[data-glass-tempo=quick]{--glass-swap-time:.25s;--glass-swap-ease:cubic-bezier(0.23,1,0.32,1);--glass-letter-time:.25s;--glass-letter-ease:cubic-bezier(0.23,1,0.32,1)}
[data-glass-tempo=default]{--glass-swap-time:.38s;--glass-swap-ease:cubic-bezier(.2,.8,.2,1);--glass-letter-time:.4s;--glass-letter-ease:ease-out}`;function dr(t,e,n=.55){return e>0?Math.sign(t)*e*(1-1/(Math.abs(t)*n/e+1)):0}var Ie=(t,e,n)=>t+(e-t)*n,z=(t,e=0,n=1)=>Math.max(e,Math.min(n,t)),en=(t,e,n)=>{let r=z((n-t)/(e-t));return r*r*(3-2*r)},Ln=(t,e,n)=>[Ie(t[0],e[0],n),Ie(t[1],e[1],n),Ie(t[2],e[2],n)],br=t=>`rgb(${Math.round(t[0]*255)} ${Math.round(t[1]*255)} ${Math.round(t[2]*255)})`,Ea=t=>!!t&&t!=="transparent"&&!/rgba\(.*,\s*0\)$/.test(t)&&!/\/\s*0\)$/.test(t);function xn(t){for(let e=t;e;e=e.parentElement){let n=getComputedStyle(e).backgroundColor;if(Ea(n))return n}return getComputedStyle(document.documentElement).colorScheme.includes("dark")?"black":"white"}var In=120,hr=["uDrops[0]","uDrops[1]","uDrops[2]","uDrops[3]"],Ra=`#version 300 es
in vec2 a;
void main() { gl_Position = vec4(a, 0.0, 1.0); }
`,Ta=`#version 300 es
precision highp float;
uniform vec2 uSize, uCenter, uHalf, uLightDir;
uniform float uUnit, uDevicePx, uRadius, uBevel, uBodyX, uBand, uFieldRadius;
// The body's four corners, where they differ (GlassLens.corners): top left, top right, bottom
// right, bottom left. uCorners is their radius, uFieldCorners the radius the bend follows at each
// (as uRadius and uFieldRadius, which all four equal on every other glass).
uniform vec4 uCorners, uFieldCorners;
uniform vec3 uDrop;
// More droplets (GlassLens.droplets), four at most: centre, radius, bridge softness.
uniform vec4 uDrops[4];
uniform float uDropCount;
uniform vec4 uBlob;
uniform vec2 uBlobShape, uBlobNeck, uBlobFade;
uniform float uRim, uCaustic, uInner, uTopRefl, uTopBase, uRimWidth, uFresnel;
uniform float uShadow, uShadowSoft, uShadowOffset, uShadowFlush;
uniform float uLightMix, uEdgeClear;
uniform vec3 uSurface, uColor, uBorder;
uniform float uBorderWidth, uBorderAlpha;
// An outline (GlassLens.outline): its colour and opacity, and its width.
uniform vec4 uOutline;
uniform float uOutlineWidth;
uniform sampler2D uBack, uFront;
uniform float uTextured, uRefract, uMag, uDisp, uBlurCenter, uBlurEdge, uBlurShift, uFrost, uFrostBlur, uFrostMix;
uniform float uFrostEdge, uSaturation, uBendCurve, uEdgeBand;
uniform vec2 uRadial;
uniform vec4 uBezel;
uniform float uBezelShine, uDomLabels;
uniform vec4 uGlow;
uniform vec2 uGlowHalo;
uniform float uGlowBlob;
uniform vec4 uLight;
uniform vec4 uBlobMat;
uniform vec4 uBlobLine;
uniform vec4 uBlobLook;
// The frost of large glass, worked out beforehand at a fraction of the size (FROST_PASS in the
// engine). uFrostPass.x: 0 = no such picture, the frost is worked out here as ever; 1 = this draw
// is that picture; 2 = this draw reads it. Then how many pixels one of its texels covers each
// way, and 1 / (that x the picture's size), to find a pixel in it.
uniform sampler2D uFrostPic;
uniform vec4 uFrostPass;
// How many halvings smaller the picture of the page was painted (BACK_SKIP in the engine): its
// mip levels are read that many lower.
uniform float uBackSkip;
uniform float uCssPx;
uniform sampler2D uAround;
uniform vec4 uAroundBox;
uniform float uAroundScale, uReach;
uniform vec4 uMirror, uSeen;
uniform vec2 uBounce;
uniform float uFall, uSoft;
uniform vec2 uUnder;
// The glass this one melts into (COHESION), up to four, in this glass's design units. uNear: centre
// (from the lens centre) and half size. uNearShape: corner radius, the radius its bend follows (as
// uFieldRadius), the bridge's softness, bevel. What the two share across the bridge: uNearTint
// (tint colour and how much of it covers clear glass, or the colour of tinted glass), uNearLine
// (rim line colour and opacity), uNearLook (bend, 1 = clear, rim line width, cursor light angle),
// uNearShade (shadow, its softness and offset, its design unit in this glass's), uNearMirror (as
// uMirror.z, uReach and uSoft, and how much it mirrors, × this glass's) and the light of a press,
// uNearGlow and uNearLight (as uGlow and uLight).
// uNearPair: 1 = that glass's canvas lies over this one's; how joined the two are (0 = apart, 1 =
// the bridge between them has some body: the light of a press on either fills both).
uniform float uNearCount;
uniform vec4 uNear[4], uNearShape[4], uNearTint[4], uNearLine[4], uNearLook[4], uNearShade[4], uNearMirror[4], uNearGlow[4], uNearLight[4];
uniform vec2 uNearPair[4];
// How far the light of a press runs into the glass it reaches before it has faded (× its half height).
uniform float uNearFade;
out vec4 outColor;

// design units -> texture uv (textures are uploaded flipped: top row at v = 1)
vec2 toUv(vec2 d) {
  vec2 q = d * uUnit;
  return clamp(vec2(q.x / uSize.x, 1.0 - q.y / uSize.y), vec2(0.0005), vec2(0.9995));
}
vec3 backdrop(vec2 st, float lod) {
  vec4 c = textureLod(uBack, st, max(lod - uBackSkip, 0.0));
  return c.rgb + (1.0 - c.a) * uSurface;
}
// What surrounds the glass (GlassLens.reflection), at a point of the canvas in design units and
// blurred over spread. Where the picture is empty, or there is none, it is the surface colour.
vec3 around(vec2 d, float spread) {
  vec2 st = clamp((d - uAroundBox.xy) / uAroundBox.zw, vec2(0.002), vec2(0.998));
  vec4 c = textureLod(uAround, vec2(st.x, 1.0 - st.y), log2(max(spread * uAroundScale, 1.0)));
  return c.rgb + (1.0 - c.a) * uSurface;
}
// Frosted glass: the backdrop under a gaussian blur of deviation sigma (design units),
// gathered from 32 taps on a golden-angle spiral out to 2.5 deviations. Each tap reads a
// mip about as wide as the gap between taps, so the frost stays smooth while the backdrop moves.
vec3 frosted(vec2 p, float sigma) {
  float lod = max(log2(sigma * 0.8 * uUnit) - 0.5, 0.0);
  vec3 sum = vec3(0.0);
  float total = 0.0;
  for (int i = 0; i < 32; i++) {
    float f = float(i) + 0.5;
    float r = sqrt(f / 32.0) * 2.5 * sigma;
    float a = f * 2.39996323;
    float w = exp(-0.5 * r * r / (sigma * sigma));
    sum += backdrop(toUv(p + r * vec2(cos(a), sin(a))), lod) * w;
    total += w;
  }
  return sum / total;
}
// The sharp bend: the backdrop at p pushed by bend, its colours split slightly.
vec3 bent(vec2 p, vec2 bend, float split, float lod) {
  return vec3(
    backdrop(toUv(p + bend * (1.0 + split)), lod).r,
    backdrop(toUv(p + bend), lod).g,
    backdrop(toUv(p + bend * (1.0 - split)), lod).b);
}
float roundRect(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}
// The body: a rounded box with a radius of its own in each corner. (The four distances agree
// where the quadrants meet: away from a corner, a rounded box does not depend on its radius.)
float bodyRect(vec2 p, vec4 r) {
  return roundRect(p, uHalf, p.x < 0.0 ? (p.y < 0.0 ? r.x : r.w) : (p.y < 0.0 ? r.y : r.z));
}
float melt(float a, float b, float k) {
  float h = clamp(0.5 + 0.5 * (a - b) / k, 0.0, 1.0);
  return mix(a, b, h) - k * h * (1.0 - h);
}
// The glass shape: a pill body, smoothly unioned with a separating droplet.
float bodyShape(vec2 p) {
  float body = bodyRect(p - vec2(uBodyX, 0.0), uCorners);
  if (uDrop.y > 0.0) {
    float d = length(p - vec2(uDrop.x, 0.0)) - uDrop.y;
    float k = max(uDrop.z, 1e-3);
    float h = clamp(0.5 + 0.5 * (d - body) / k, 0.0, 1.0);
    body = mix(d, body, h) - k * h * (1.0 - h);
  }
  // A row of droplets: each melts into the body and the droplets before it, so they leave as a chain.
  for (int i = 0; i < 4; i++) {
    if (float(i) >= uDropCount) break;
    body = melt(length(p - uDrops[i].xy) - uDrops[i].z, body, max(uDrops[i].w, 1e-3));
  }
  return body;
}
// ...and with the optional second box (uBlobShape.y = its bridge softness, 0 = none).
float blobSoft(vec2 p) {
  float k = uBlobShape.y;
  if (uBlobNeck.y > 0.0) {
    float n = (p.x - uBlobNeck.x) / uBlobNeck.y;
    // A peaked falloff: as the softness drops, the bridge thins into a thread before it breaks.
    k *= exp(0.2 - sqrt(n * n + 0.04));
  }
  // On a small body the bridge belongs to the side that faces the second box: towards the far
  // edge the softness fades out (uBlobFade: how much, and how far in), or it raises a ridge there.
  if (uBlobFade.x > 0.0) {
    float back = smoothstep(-uHalf.y, -uHalf.y + 2.0 * uHalf.y * max(uBlobFade.y, 0.01), p.y * sign(uBlob.y));
    k *= mix(1.0, back, uBlobFade.x);
  }
  return max(k, 1e-3);
}
// The glass's own shape: the body, its droplet and its blob.
float selfShape(vec2 p) {
  float s = bodyShape(p);
  if (uBlobShape.y <= 0.0) return s;
  return melt(roundRect(p - uBlob.xy, uBlob.zw, uBlobShape.x), s, blobSoft(p));
}
// A glass this one melts into (COHESION): a rounded box.
float nearBox(int i, vec2 p) {
  return roundRect(p - uNear[i].xy, uNear[i].zw, uNearShape[i].x);
}
// The shape: its own, melted into every glass within reach.
float shape(vec2 p) {
  float s = selfShape(p);
  for (int i = 0; i < 4; i++) {
    if (float(i) >= uNearCount) break;
    s = melt(nearBox(i, p), s, max(uNearShape[i].z, 1e-3));
  }
  return s;
}
// What casts the drop shadow: the body alone once a blob has a glass of its own.
float caster(vec2 p) {
  return uBlobShape.y > 0.0 && uBlobLine.z > 0.5 ? bodyShape(p) : shape(p);
}
// The body with corners at least as round as the bend is deep (see uBand in main).
float field(vec2 p) {
  float f = bodyRect(p - vec2(uBodyX, 0.0), uFieldCorners);
  if (uBlobShape.y > 0.0) f = melt(roundRect(p - uBlob.xy, uBlob.zw, uBlobShape.x), f, blobSoft(p));
  for (int i = 0; i < 4; i++) {
    if (float(i) >= uNearCount) break;
    f = melt(roundRect(p - uNear[i].xy, uNear[i].zw, uNearShape[i].y), f, max(uNearShape[i].z, 1e-3));
  }
  return f;
}
// The reference darkens linear colour; on sRGB values the same factor is k^(1/2.2).
float dim(float k) { return pow(clamp(k, 0.0, 1.0), 1.0 / 2.2); }
vec3 dim(vec3 k) { return pow(clamp(k, 0.0, 1.0), vec3(1.0 / 2.2)); }
float height(vec2 p, float bevel) {
  float t = pow(clamp(-shape(p) / bevel, 0.0, 1.0), 1.0 / 1.4);
  return sqrt(1.0 - (1.0 - t) * (1.0 - t));
}
// Radial bend (the SVG card's): towards the centre, strongest at the rim, fading over the
// half size. uRadial is the full bend per axis (design units); uEdgeBand / 0.35 = bendDepth.
float radialRatio(float d) {
  return clamp(1.0 - abs(d) / (min(uHalf.x, uHalf.y) * uEdgeBand / 0.35), 0.0, 1.0);
}
// d = shape(q): the caller has it already.
vec2 radialBend(vec2 q, float d) {
  vec2 c = q - vec2(uBodyX, 0.0);
  float k = pow(radialRatio(d), uBendCurve) * smoothstep(1.5 * uCssPx, -0.5 * uCssPx, d);
  return -c / max(length(c), 1e-4) * k * uRadial;
}
// Frost after the bend: every tap is bent on its own, and taps outside the glass are left
// out (the SVG filter saw nothing beyond the card), so the rim keeps its colour.
vec3 frostedRadial(vec2 q, float dq, float sigma) {
  float lod = max(log2(sigma * 0.8 * uUnit) - 0.5, 0.0);
  vec3 sum = vec3(0.0);
  float total = 0.0;
  for (int i = 0; i < 32; i++) {
    float f = float(i) + 0.5;
    float r = sqrt(f / 32.0) * 2.5 * sigma;
    float a = f * 2.39996323;
    vec2 t = q + r * vec2(cos(a), sin(a));
    // One shape per tap: it masks the tap and bends it.
    float dt = shape(t);
    float w = exp(-0.5 * r * r / (sigma * sigma)) * step(dt, 0.0);
    sum += backdrop(toUv(uCenter + t + radialBend(t, dt)), lod) * w;
    total += w;
  }
  return total > 1e-4 ? sum / total : backdrop(toUv(uCenter + q + radialBend(q, dq)), lod);
}
// How much of the frost this deep in the glass is read from the picture (0 = worked out here).
// Within four of the picture's texels of the rim it is worked out in full: it changes too fast
// there for a smaller picture. The picture fades in over the inner half of that band.
float frostDeep(float d) {
  if (uFrostPass.x < 1.5) return 0.0;
  float band = 4.0 * uFrostPass.y * uDevicePx;
  return 1.0 - smoothstep(-band, -0.5 * band, d);
}
vec3 frostPicture() {
  return texture(uFrostPic, gl_FragCoord.xy * uFrostPass.zw).rgb;
}

void main() {
  // The frost's own pass draws one texel for every uFrostPass.y pixels each way, and a little
  // past the rim, so that a pixel on the rim finds its neighbours in the picture.
  bool pre = uFrostPass.x > 0.5 && uFrostPass.x < 1.5;
  vec2 fc = pre ? gl_FragCoord.xy * uFrostPass.y : gl_FragCoord.xy;
  float frostReach = pre ? 1.0 + 2.0 * uFrostPass.y * uDevicePx : 1.0;
  vec2 px = vec2(fc.x, uSize.y - fc.y);
  vec2 local = px / uUnit - uCenter;
  float dist = shape(local);

  // Melted into other glass (COHESION), both canvases draw one body: each its own side of the line
  // where the two glasses are as near (side: how much nearer the nearest neighbour is here). What
  // the look depends on is shared across the bridge: a neighbour takes r / (1 + Σ r) of it, none
  // deep in this glass, half on that line, all of it deep in its own glass. Both canvases work out
  // the same values on the line, so it does not show. Without neighbours, each is this glass's own.
  float side = -1.0;
  float share = 1.0;
  float mine = dist;
  float nearTotal = 1.0;
  float nearT[4] = float[4](0.0, 0.0, 0.0, 0.0);
  float nearD[4] = float[4](0.0, 0.0, 0.0, 0.0);
  float scale = 1.0;
  float bevel = uBevel;
  float refract = uRefract;
  float blurShift = uBlurShift;
  float shadowAmount = uShadow;
  float shadowSoft = uShadowSoft;
  float shadowOffset = uShadowOffset;
  float ny = local.y / uHalf.y;
  float nx = (local.x - uBodyX) / uHalf.x;
  float ly = local.y;
  vec2 lightDir = uLightDir;
  vec3 lineColor = uBorder;
  float lineAlpha = step(1e-4, uBorderWidth) * uBorderAlpha;
  float lineWidth = uBorderWidth;
  vec3 mirrorShape = vec3(uMirror.z, uReach, uSoft);
  float glowNear = 0.0;
  float lightNear = 0.0;
  float ownLight = 1.0;
  if (uNearCount > 0.0) {
    mine = selfShape(local);
    float nearest = 1e9;
    float sumScale = 1.0;
    float sumBevel = uBevel;
    float sumRefract = uRefract;
    vec3 sumShadow = vec3(uShadow, uShadowSoft, uShadowOffset);
    vec3 sumPlace = vec3(ny, nx, ly);
    vec2 sumDir = uLightDir;
    vec3 sumLine = uBorder * lineAlpha;
    float sumAlpha = lineAlpha;
    float sumWidth = uBorderWidth * lineAlpha;
    vec3 sumMirror = mirrorShape;
    float apartAll = 0.0;
    float glowJoined = 0.0;
    float lightJoined = 0.0;
    for (int i = 0; i < 4; i++) {
      if (float(i) >= uNearCount) break;
      float d = nearBox(i, local);
      nearD[i] = d;
      nearest = min(nearest, d);
      // How far this point has gone over to the neighbour: 0 to 1 across the bridge's softness.
      float t = clamp(0.5 + (mine - d) / max(uNearShape[i].z, 1e-3), 0.0, 1.0);
      nearT[i] = t;
      float r = t / max(1.0 - t, 1e-4);
      nearTotal += r;
      vec4 n = uNear[i];
      sumScale += r * uNearShade[i].w;
      sumBevel += r * uNearShape[i].w;
      sumRefract += r * uNearLook[i].x;
      sumShadow += r * uNearShade[i].xyz;
      sumPlace += r * vec3((local.y - n.y) / n.w, (local.x - n.x) / n.z, local.y - n.y);
      sumDir += r * vec2(cos(uNearLook[i].w), sin(uNearLook[i].w));
      float a = uNearLine[i].w;
      sumLine += r * a * uNearLine[i].rgb;
      sumAlpha += r * a;
      sumWidth += r * a * uNearLook[i].z;
      sumMirror += r * uNearMirror[i].xyz;
      // The light of a press on either glass: shared like the rest while they are apart, and all of
      // it everywhere once they are joined, so it runs on through the whole body.
      // ...fading as it goes deeper into this glass from the line between them, as a reflection would.
      float join = uNearPair[i].y * exp(-max(d - mine, 0.0) / max(uHalf.y * uNearFade, 0.5));
      float apart = r * (1.0 - join);
      apartAll += apart;
      vec2 gd = (local - uNearGlow[i].xy) / max(uNearGlow[i].z, 1.0);
      float glow = uNearGlow[i].w * exp(-dot(gd, gd));
      float light = uNearLight[i].w * max(1.0 - length(local - uNearLight[i].xy) / max(uNearLight[i].z, 1e-3), 0.0);
      glowNear += apart * glow;
      lightNear += apart * light;
      glowJoined += join * glow;
      lightJoined += join * light;
    }
    side = mine - nearest;
    share = clamp(0.5 - side / (4.0 * uDevicePx), 0.0, 1.0);
    // Lengths built into the look (in design units) follow the shared design unit.
    scale = sumScale / nearTotal;
    bevel = sumBevel / nearTotal;
    refract = sumRefract / nearTotal;
    blurShift = uBlurShift + log2(max(scale, 1e-3));
    shadowAmount = sumShadow.x / nearTotal;
    shadowSoft = sumShadow.y / nearTotal;
    shadowOffset = sumShadow.z / nearTotal;
    ny = sumPlace.x / nearTotal;
    nx = sumPlace.y / nearTotal;
    ly = sumPlace.z / nearTotal;
    if (dot(sumDir, sumDir) > 1e-6) lightDir = normalize(sumDir);
    lineAlpha = sumAlpha / nearTotal;
    if (sumAlpha > 1e-4) {
      lineColor = sumLine / sumAlpha;
      lineWidth = sumWidth / sumAlpha;
    }
    mirrorShape = sumMirror / nearTotal;
    glowNear = glowNear / nearTotal + glowJoined;
    lightNear = lightNear / nearTotal + lightJoined;
    ownLight = 1.0 - apartAll / nearTotal;
  }

  // Drop shadow: tight + ambient, kept near the glass, faded before the canvas edge.
  float vFade = smoothstep(-0.1, 0.9, ny) * 0.92 + 0.08;
  // (uShadowFlush: the shadow is whole from the edge on, with no lighter band between it and the glass.)
  float outside = mix(smoothstep(-4.0 * scale, 14.0 * scale, dist), 1.0, uShadowFlush);
  float near = 1.0 - smoothstep(-6.0 * scale, shadowSoft, caster(local - vec2(0.0, shadowOffset)));
  float far = 1.0 - smoothstep(-10.0 * scale, shadowSoft * 1.5, caster(local - vec2(0.0, shadowOffset * 1.6)));
  float border = min(min(px.x, px.y), min(uSize.x - px.x, uSize.y - px.y));
  float sh = clamp((near + far) * shadowAmount * vFade * outside, 0.0, 0.85) * smoothstep(0.0, 14.0, border);
  vec4 outsideCol = vec4(0.0, 0.0, 0.0, 1.0 - dim(1.0 - sh));

  // Glow (see below): its strength here. It stays inside the glass unless a halo is asked for
  // (uGlowHalo: 1 = around the body, 2 = around the blob; and how much).
  float glowAt = 0.0;
  if (uGlow.w > 0.0) {
    vec2 gd = (local - uGlow.xy) / max(uGlow.z, 1.0);
    glowAt = uGlow.w * exp(-dot(gd, gd));
    if (uGlowHalo.x > 0.5) {
      // Past that edge it brightens the page the same way: the page's own colour at its
      // brightest, laid over just thick enough to lift the surface colour to L^(1 / (1 + halo)).
      float edgeDist = uGlowHalo.x > 1.5 ? roundRect(local - uBlob.xy, uBlob.zw, uBlobShape.x) : bodyRect(local - vec2(uBodyX, 0.0), uCorners);
      float halo = glowAt * uGlowHalo.y * exp(-max(edgeDist, 0.0) / 28.0) * smoothstep(0.0, 14.0, border);
      float pageL = max(dot(uSurface, vec3(0.2126, 0.7152, 0.0722)), 1e-4);
      float pageMax = max(max(uSurface.r, uSurface.g), uSurface.b);
      float cover = clamp((pow(pageL, 1.0 / (1.0 + halo)) / pageL - 1.0) * pageMax / max(1.0 - pageMax, 1e-3), 0.0, 1.0);
      outsideCol = vec4(uSurface / max(pageMax, 1e-3) * cover, cover + outsideCol.a * (1.0 - cover));
    }
  }

  // Outside the glass the shadow (and the halo) is the whole pixel: about half of every canvas
  // stops here, before the bevel, the bend and the light are worked out.
  float aa = max(fwidth(dist), 1e-4);
  float mask = 1.0 - smoothstep(-aa, aa, dist);
  // Past the line, the neighbour's own canvas draws the body: here only this glass's share of the
  // shadow the two cast together. Along the line the two canvases cross-fade over a few px: the
  // one beneath draws its glass a little past the line, and the one above fades in over it, so
  // what little the two pictures differ by (each blurs its own picture of the page) does not show
  // as a line. cover: how much of the glass this canvas draws here.
  float cover = 1.0;
  if (uNearCount > 0.0) {
    outsideCol *= share;
    float fade = 4.0 * uCssPx;
    for (int i = 0; i < 4; i++) {
      if (float(i) >= uNearCount) break;
      float s = mine - nearD[i];
      if (uNearPair[i].x > 0.5) cover *= step(s, fade + 2.0 * uDevicePx);
      else cover *= smoothstep(fade, -fade, s);
    }
    if (cover <= 0.0 && !pre) {
      outColor = outsideCol * (1.0 - mask);
      return;
    }
  }
  if (mask <= 0.0 && !pre) {
    outColor = outsideCol;
    return;
  }

  // The lighting belongs to the body. A melted blob takes none of it (no reflection, inner
  // shading, rim light or caustic): its face stays flat, and the light fades out where it begins.
  float lit = 1.0;
  if (uBlobShape.y > 0.0) lit = 1.0 - smoothstep(-2.0, 8.0, bodyRect(local - vec2(uBodyX, 0.0), uCorners));
  // A blob with a glass of its own: its tint, frost and bend take over where the light leaves.
  float own = (1.0 - lit) * uBlobLine.z;
  // Panel: transmit the in-app texture only in the rounded lip, so
  // labels stay sharp and the center shows the native material below.
  float clearCore = uDomLabels > 0.5 ? smoothstep(0.0, uBezel.x, -dist) : 0.0;
  float frostCover = mix(mix(uFrost, 1.0, clearCore), uBlobMat.x, own);
  float frostBlur = mix(uFrostBlur, uBlobMat.y, own);
  float bendCurve = mix(uBendCurve, uBlobMat.z, own);
  float edgeBand = mix(uEdgeBand, uBlobMat.w, own);

  // Surface normal from the bevel height field.
  float e = 1.25 * scale;
  float h = height(local, bevel);
  vec2 grad = vec2(height(local + vec2(e, 0.0), bevel) - h, height(local + vec2(0.0, e), bevel) - h) / e;
  vec3 normal = normalize(vec3(-grad * 42.0 * scale, 1.0));
  float depth = clamp(1.0 - h, 0.0, 1.0);
  float edge = 1.0 - smoothstep(0.0, bevel * edgeBand, -dist);
  vec2 dir = normalize(vec2(shape(local + vec2(e, 0.0)) - dist, shape(local + vec2(0.0, e)) - dist) + 1e-6);

  vec3 glass;
  if (uTextured > 0.5 && uBezel.x > 0.0) {
    // Bezel bend (Glisse's optics, MIT). uBezel: the bevel's width, the pull at the very edge
    // (design units), the zoom, and how far apart the colours are read along the pull.
    // The way in from the rim turns smoothly round each corner: that of a shape whose corners
    // are at least as round as the bevel is wide (the field; see uFieldRadius).
    float fd = field(local);
    vec2 way = normalize(vec2(field(local + vec2(e, 0.0)) - fd, field(local + vec2(0.0, e)) - fd) + 1e-6);
    float x = clamp(-dist / uBezel.x, 0.0, 1.0);
    float pull = uBezel.y * (1.0 - sqrt((2.0 - x) * x));
    if (uDomLabels > 0.5) {
      // Bend rays through a rounded optical interface (IOR 1.46).
      // Normalize the lateral shift to keep it inside the tab padding.
      float sinI = 1.0 - x;
      float cosI = sqrt(max(0.0, 1.0 - sinI * sinI));
      float sinT = sinI / 1.46;
      float cosT = sqrt(1.0 - sinT * sinT);
      float lateral = sinI - cosI * sinT / cosT;
      pull = uBezel.y * lateral * (1.0 - smoothstep(0.45, 1.0, x));
    }
    vec2 middle = uCenter + vec2(uBodyX, 0.0);
    vec2 base = middle + (local - vec2(uBodyX, 0.0)) / uBezel.z - way * pull;
    vec2 spread = way * pull * uBezel.w;
    // (Read apart by under a fifth of a device px, the colours are one reading.)
    bool split = dot(spread, spread) * uUnit * uUnit >= 0.04;
    if (frostBlur > 0.0 && dist < frostReach) {
      // Frosted: each colour gathers its own patch, where the weight of its readings lies.
      // (Deep in large glass it is read from the frost's own picture, as on every other bend.)
      float deep = frostDeep(dist);
      vec3 frost = deep > 0.0 ? frostPicture() : vec3(0.0);
      if (deep < 1.0) {
        vec3 here = split
          ? vec3(frosted(base + spread * 0.7778, frostBlur).r, frosted(base, frostBlur).g, frosted(base - spread * 0.7778, frostBlur).b)
          : frosted(base, frostBlur);
        frost = mix(here, frost, deep);
      }
      if (pre) {
        outColor = vec4(frost, 1.0);
        return;
      }
      glass = frost;
    } else if (split) {
      // Seven readings along the bend: red weighted to the far end, blue to the near, green
      // between, each as soft as the readings are apart, so the colours run into each other.
      float wide = max(log2(max(length(spread) * uUnit / 3.0, 1.0)), 0.0);
      vec3 a = backdrop(toUv(base + spread), wide);
      vec3 b = backdrop(toUv(base + spread * 0.6667), wide);
      vec3 c = backdrop(toUv(base + spread * 0.3333), wide);
      vec3 d = backdrop(toUv(base), wide);
      vec3 f = backdrop(toUv(base - spread * 0.3333), wide);
      vec3 g = backdrop(toUv(base - spread * 0.6667), wide);
      vec3 k = backdrop(toUv(base - spread), wide);
      glass = vec3(
        (a.r + b.r * 0.6667 + c.r * 0.3333) * 0.5,
        (b.g * 0.3333 + c.g * 0.6667 + d.g + f.g * 0.6667 + g.g * 0.3333) / 3.0,
        (f.b * 0.3333 + g.b * 0.6667 + k.b) * 0.5);
    } else {
      glass = backdrop(toUv(base), 0.0);
    }
    if (uSaturation != 1.0) glass = max(mix(vec3(dot(glass, vec3(0.2126, 0.7152, 0.0722))), glass, uSaturation), 0.0);
  } else if (uTextured > 0.5 && (uRadial.x > 0.0 || uRadial.y > 0.0)) {
    // Radial bend, then frost: the old SVG card's rim.
    float ratio = radialRatio(dist);
    float sharpLod = max(uBlurShift, 0.0);
    if (uFrostBlur > 0.0 && dist < frostReach) {
      float deep = frostDeep(dist);
      vec3 frost = deep > 0.0 ? frostPicture() : vec3(0.0);
      if (deep < 1.0) frost = mix(frostedRadial(local, dist, uFrostBlur * mix(1.0, uFrostEdge, pow(ratio, 1.3))), frost, deep);
      if (pre) {
        outColor = vec4(frost, 1.0);
        return;
      }
      glass = uFrostMix < 1.0 ? mix(bent(uCenter + local, radialBend(local, dist), uDisp * 0.35, sharpLod), frost, uFrostMix) : frost;
    } else {
      glass = bent(uCenter + local, radialBend(local, dist), uDisp * 0.35, sharpLod);
    }
    if (uSaturation != 1.0) glass = max(mix(vec3(dot(glass, vec3(0.2126, 0.7152, 0.0722))), glass, uSaturation), 0.0);
  } else if (uTextured > 0.5) {
    // Refraction: magnify the middle, bend inwards at the rim, split colours slightly.
    // A lens with square corners (uBand > 0) bends deeper than its corner radius. The
    // bend then follows a shape whose corners are at least that round: on the real
    // shape its direction would break along the diagonals. Mask and light keep the real shape.
    float bendEdge = edge;
    vec2 bendDir = dir;
    if (uBand > 0.0) {
      float fd = field(local);
      bendDir = normalize(vec2(field(local + vec2(e, 0.0)) - fd, field(local + vec2(0.0, e)) - fd) + 1e-6);
      bendEdge = 1.0 - smoothstep(0.0, uBand, -fd);
    }
    vec2 magnified = local / (uMag * h + 1.0);
    vec2 bend = -bendDir * refract * pow(bendEdge, bendCurve);
    float split = uDisp * 0.35 * (1.0 - own);
    float lod = max(mix(uBlurCenter, uBlurEdge, pow(bendEdge, 1.3)) + blurShift, 0.0);
    vec2 at = uCenter + magnified;
    if (frostBlur > 0.0 && dist < frostReach) {
      // Frosted (inside the glass only: outside, nothing of it shows). The frost hides the
      // colour split, so one bent point is enough; uFrostMix lets the sharp bend show through.
      float deep = frostDeep(dist);
      vec3 frost = deep > 0.0 ? frostPicture() : vec3(0.0);
      if (deep < 1.0) frost = mix(frosted(at + bend, frostBlur * mix(1.0, uFrostEdge, pow(bendEdge, 1.3))), frost, deep);
      if (pre) {
        outColor = vec4(frost, 1.0);
        return;
      }
      glass = uFrostMix < 1.0 ? mix(bent(at, bend, split, lod), frost, uFrostMix) : frost;
    } else {
      glass = bent(at, bend, split, lod);
    }
    // Vibrancy: what shows through, more (or less) saturated; a blob's own glass has its own.
    float vivid = mix(uSaturation, uBlobLook.w, own);
    if (vivid != 1.0) glass = max(mix(vec3(dot(glass, vec3(0.2126, 0.7152, 0.0722))), glass, vivid), 0.0);
  } else {
    // Tinted glass: its own colour in the middle, thinning towards the rim.
    glass = mix(uSurface, uColor, 1.0 - edge * uEdgeClear);
  }

  // (The frost's own pass ends here: where there is no frost, its picture is empty.)
  if (pre) {
    outColor = vec4(0.0);
    return;
  }

  // Top reflection.
  float top = ((1.0 - smoothstep(-0.05, 0.75, ny)) * (1.0 - nx * 0.12) * uTopRefl * 0.6 + uTopBase) * lit;
  vec3 topDim = dim(1.0 - vec3(1.0, 1.0, 0.72) * top);
  glass *= topDim;
  vec3 seenThrough = glass;

  // Frosted resting state: a still lens is the flat highlight colour.
  glass = mix(glass, mix(uColor, uBlobLook.rgb, own), frostCover * step(0.5, uTextured));
  // Melted into a neighbour (COHESION), the glass turns into that one's tint or colour across the
  // bridge. Clear glass beside tinted turns all the way by the line, for the tinted side cannot
  // draw what lies behind: that one keeps its own look, and the clear side meets it there.
  float mirrorShare = 1.0;
  if (uNearCount > 0.0) {
    vec3 sumLook = glass;
    float sumW = 1.0;
    float sumMirrors = 1.0;
    for (int i = 0; i < 4; i++) {
      if (float(i) >= uNearCount) break;
      bool clearNear = uNearLook[i].y > 0.5;
      float t = clearNear == (uTextured > 0.5) ? nearT[i] : (clearNear ? 0.0 : min(1.0, 2.0 * nearT[i]));
      float w = t / max(1.0 - t, 1e-4);
      vec3 look = clearNear ? mix(seenThrough, uNearTint[i].rgb, uNearTint[i].a) : mix(uSurface, uNearTint[i].rgb, 1.0 - edge * uEdgeClear) * topDim;
      sumLook += w * look;
      sumW += w;
      sumMirrors += w * uNearMirror[i].w;
    }
    glass = sumLook / sumW;
    // What it mirrors is shared the same way: towards tinted glass, which mirrors nothing, it fades
    // out. Each canvas mirrors its own picture of the surroundings, so the mirror fades out across
    // the bridge too, to nothing on the line: the middle of one body mirrors nothing anyway.
    mirrorShare = sumMirrors / sumW;
    for (int i = 0; i < 4; i++) {
      if (float(i) >= uNearCount) break;
      mirrorShare *= 1.0 - 4.0 * nearT[i] * (1.0 - nearT[i]);
    }
  }

  // Inner shading: just inside the rim, a wide band on the left, a deep ring.
  float up = clamp(-dir.y, 0.0, 1.0);
  float right = clamp(dir.x, 0.0, 1.0);
  float left = clamp(-dir.x, 0.0, 1.0);
  float down = clamp(dir.y, 0.0, 1.0);
  float inner = uInner * lit;
  float innerBand = smoothstep(bevel * -0.19, bevel * -0.024, dist);
  glass *= dim(1.0 - innerBand * (up + left * 0.6 + right * 0.3 + down * 0.15) * inner * 2.2);
  float deepBand = smoothstep(bevel * -0.73, bevel * -0.13, dist);
  glass *= dim(1.0 - deepBand * left * inner * 2.0);
  float hx = (dist + bevel * 0.45) / (bevel * 0.26);
  float ring = exp(-hx * hx);
  glass *= dim(1.0 - ring * (right * 0.9 + up * 0.5 + left * 0.4 + down * 0.3) * inner * 1.5);

  // Rim light + fresnel; leans a little towards the cursor when there is one.
  float fresnel = pow(clamp(1.0 - normal.z, 0.0, 1.0), 6.0);
  float rimW = max(uDevicePx * 1.1, scale) * uRimWidth;
  float rimLine = 1.0 - smoothstep(0.0, rimW * 1.6, abs(dist + rimW * 1.8));
  float fall = exp(-(ly / (30.0 * scale)) * (ly / (30.0 * scale)));
  float studio = right * right * fall * 0.9 + down * down * 0.2 + left * left * 0.55;
  float lightCos = dot(dir, lightDir);
  float facing = clamp(lightCos, 0.0, 1.0);
  float away = clamp(-lightCos, 0.0, 1.0);
  float aimed = facing * facing * 0.9 + away * away * 0.55;
  float lean = uLightMix * 0.4;
  float rimDir = mix(studio, aimed, lean);
  float front = mix(right, facing, lean);
  float back = mix(left, away, lean);
  // What this point of the glass mirrors. The bevel is a curved mirror: its very edge looks far
  // out, the way the rim faces there, and the look shortens with depth, down to nothing at the
  // band's inner end (uMirror.z). So a neighbour's picture is squeezed into the rim, deepest
  // where it is nearest and thinner as the rim turns away from it: a crescent on a round glass,
  // on a pill a band that tapers round the ends. Each point gathers a soft patch of the
  // surroundings (uSoft wide) at three places along its look, so the picture has no hard edge.
  // What the glass lies on is gathered the same way on the rim's inner side, as far in as the
  // look goes out (no further than the glass's shorter half): the mirror shows what differs from
  // that, so a picture the glass lies on is not taken for a neighbour. It counts once it differs
  // from the page's surface by more than a neighbour's colour can reach in through those soft
  // patches (uUnder: from where, and where in full): on a plain page it is the surface itself.
  float into = clamp(-dist / mirrorShape.x, 0.0, 1.0);
  float look = mirrorShape.y * (1.0 - into);
  vec2 rimAt = uCenter + local - dir * dist;
  vec2 across = vec2(-dir.y, dir.x) * mirrorShape.z * 0.7;
  bool mirrors = uMirror.x + uMirror.y > 0.0 && into < 1.0;
  float inside = min(uHalf.x, uHalf.y);
  vec3 seen = vec3(0.0);
  vec3 under = mirrors ? vec3(0.0) : uSurface;
  for (int i = 0; i < 3; i++) {
    float ahead = look * (0.4 + 0.3 * float(i));
    vec2 at = rimAt + dir * ahead;
    seen += (around(at, mirrorShape.z) * 0.4 + around(at + across, mirrorShape.z) * 0.3 + around(at - across, mirrorShape.z) * 0.3) * uSeen[i];
    if (mirrors) {
      vec2 below = rimAt - dir * min(ahead, inside);
      under += (around(below, mirrorShape.z) * 0.4 + around(below + across, mirrorShape.z) * 0.3 + around(below - across, mirrorShape.z) * 0.3) * uSeen[i];
    }
  }
  vec3 lies = abs(under - uSurface);
  under = mix(uSurface, under, smoothstep(uUnder.x, uUnder.y, max(max(lies.r, lies.g), lies.b)));
  // The light is white where it lands; the far side and the bottom are lit by what bounces back
  // from the surroundings, and take their colour (white from anything dark or grey).
  float seenMax = max(max(seen.r, seen.g), seen.b);
  vec3 bounce = mix(vec3(1.0), seen / max(seenMax, 1e-3), smoothstep(0.08, 0.5, seenMax) * uBounce.y);
  vec3 rimCol = mix(vec3(1.0), bounce, down * 0.6);
  rimCol = mix(rimCol, bounce * uBounce.x, back * 0.85);
  glass += rimCol * (rimLine * rimDir * uRim + fresnel * front * uFresnel * step(0.001, uRim)) * lit;

  // Reflection: the rim mirrors what differs from what the glass lies on (the page's surface, or
  // the picture under it). A neighbour of another colour shows on the rim that faces it; a darker
  // one dims it a little. What lies under the glass itself shows through it and is mirrored
  // nowhere: the tint covers the glass to its edge.
  // (uMirror: on the line, in the band inside it, that band's depth, the dimming. uSeen.w: the gain.)
  // much: how far what is seen differs from what is under; hue: that difference at full strength.
  vec3 differs = (seen - under) * uSeen.w;
  float much = max(max(abs(differs.r), abs(differs.g)), abs(differs.b));
  vec3 hue = differs / max(much, 1e-4);
  much = min(much, 1.0);
  // On the rim it is the rim light's own line, no thicker; the band begins inside that line.
  float band = pow(1.0 - into, uFall) * uMirror.y * smoothstep(0.0, rimW * 1.8, -dist);
  float mirror = min(lit * max(rimLine * uMirror.x, band), 1.0) * much * mirrorShare;
  // What it lacks of the colour under the glass is taken out of the glass; then the glass is
  // lifted towards the neighbour's colour: dark glass mirrors it on any page.
  glass *= 1.0 - max(-hue, 0.0) * mirror * uMirror.w;
  glass += max(clamp(under + hue, 0.0, 1.0) - glass, 0.0) * mirror;

  // Glow: light let in at one point, fading smoothly with distance. It brightens whatever glass
  // is near, evenly from the middle to the rim, a melted blob included (the halo is above),
  // unless the light is kept to the body (uGlowBlob: how much of it the blob takes).
  // Melted, the light of a press on a neighbour runs on into this side of the bridge.
  float glassL = max(dot(glass, vec3(0.2126, 0.7152, 0.0722)), 1e-4);
  float glowHere = glowAt * mix(uGlowBlob, 1.0, lit);
  if (uNearCount > 0.0) glowHere = glowHere * ownLight + glowNear;
  glass *= pow(glassL, 1.0 / (1.0 + glowHere)) / glassL;

  // Pointer light (LIGHT): white laid over the glass, strongest where the press landed and falling
  // off evenly to nothing at its radius. (uLight: its centre, its radius, how white.)
  float white = uLight.w > 0.0 ? uLight.w * max(1.0 - length(local - uLight.xy) / max(uLight.z, 1e-3), 0.0) : 0.0;
  if (uNearCount > 0.0) white = white * ownLight + lightNear;
  if (white > 0.0) glass = mix(glass, vec3(1.0), min(white, 1.0));

  // Caustic: warm light gathering inside the bottom edge.
  glass += vec3(1.0, 0.92, 0.86) * smoothstep(0.72, 0.98, depth) * down * uCaustic * lit;

  // Bordered body (outline buttons): a flat line just inside the edge.
  glass = mix(glass, lineColor, smoothstep(-lineWidth - aa, -lineWidth + aa, dist) * lineAlpha);
  // An outline on the very edge, over that line: what is left of the line shows just inside it.
  if (uOutlineWidth > 0.0) glass = mix(glass, uOutline.rgb, smoothstep(-uOutlineWidth - aa, -uOutlineWidth + aa, dist) * uOutline.a);
  // The light on a bezel's rim (Glisse's, as iOS draws it): a line brightest at the very edge
  // and gone 1.22px in, slightly bowed. A light from the upper left lights the left side and the
  // top, its echo the right side and the bottom; it fades out over the corners between and is a
  // little wider on the two it faces.
  if (uBezelShine > 0.0) {
    float toLight = abs(dir.x + dir.y);
    float along = max(-dist, 0.0) / (1.22 * uCssPx * sqrt(max(1.0, toLight)));
    if (along < 1.0) glass = mix(glass, vec3(1.0), uBezelShine * pow(min(1.0, toLight), 1.5) * (1.0 - pow(along, 1.5)));
  }
  // ...and the line of a blob with its own glass, in its own shade.
  glass = mix(glass, vec3(uBlobLine.w), smoothstep(-uBlobLine.x - aa, -uBlobLine.x + aa, dist) * uBlobLine.y * own);
  if (uDomLabels > 0.5) {
    // Premultiplied output. Preserve the plate through the lens as it travels.
    float t = clamp(-dist / uBezel.x, 0.0, 1.0);
    float facing = dot(dir, vec2(-0.61, -0.792));
    float glint = pow(abs(facing), 9.0);
    float skirting = exp(-pow(abs(t - 0.32) * 5.5, 2.0));
    glass *= 1.0 - skirting * (0.08 + 0.05 * facing);
    glass += vec3(0.92,0.97,1.0) * glint * (0.24 * (1.0 - smoothstep(0.0, 0.22, t))
             + 0.09 * smoothstep(0.35, 0.62, t) * (1.0 - smoothstep(0.62, 1.0, t)));
    float alpha = mix(0.89, 0.70 - 0.26 * (1.0 - uFrost), clearCore);
    outColor = mix(outsideCol, vec4(clamp(glass, 0.0, 1.0) * alpha, alpha), mask * cover);
    return;
  }
  vec4 col = mix(outsideCol, vec4(clamp(glass, 0.0, 1.0), 1.0), mask * cover);
  // Front layer (selected labels) sits on the frosted pill and fades as the lens clears.
  vec4 fg = texture(uFront, gl_FragCoord.xy / uSize) * mask * cover * uFrost * step(0.5, uTextured);
  outColor = fg + col * (1.0 - fg.a);
}
`;function ka(){let t=document.createElement("canvas"),e=t.getContext("webgl2",{alpha:!0,premultipliedAlpha:!0,antialias:!1});if(!e)return null;let n=(a,c)=>{let v=e.createShader(a);return v?(e.shaderSource(v,c),e.compileShader(v),v):null},r=n(e.VERTEX_SHADER,Ra),o=n(e.FRAGMENT_SHADER,Ta),s=e.createProgram();if(!r||!o||!s)return null;if(e.attachShader(s,r),e.attachShader(s,o),e.linkProgram(s),!e.getProgramParameter(s,e.LINK_STATUS)){for(let a of[r,o])e.getShaderParameter(a,e.COMPILE_STATUS)||console.warn("[liquid-glass] shader failed to compile",e.getShaderInfoLog(a));return null}e.useProgram(s),e.bindBuffer(e.ARRAY_BUFFER,e.createBuffer()),e.bufferData(e.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),e.STATIC_DRAW);let l=e.getAttribLocation(s,"a");e.enableVertexAttribArray(l),e.vertexAttribPointer(l,2,e.FLOAT,!1,0,0);let u=()=>{let a=document.createElement("canvas");return{canvas:a,ctx:a.getContext("2d")}},i=a=>{e.texParameteri(e.TEXTURE_2D,e.TEXTURE_WRAP_S,e.CLAMP_TO_EDGE),e.texParameteri(e.TEXTURE_2D,e.TEXTURE_WRAP_T,e.CLAMP_TO_EDGE),e.texParameteri(e.TEXTURE_2D,e.TEXTURE_MAG_FILTER,e.LINEAR),e.texParameteri(e.TEXTURE_2D,e.TEXTURE_MIN_FILTER,a?e.LINEAR_MIPMAP_LINEAR:e.LINEAR)},d=a=>{let c=e.createTexture();return e.bindTexture(e.TEXTURE_2D,c),e.texImage2D(e.TEXTURE_2D,0,e.RGBA,1,1,0,e.RGBA,e.UNSIGNED_BYTE,new Uint8Array(4)),i(a),a&&e.generateMipmap(e.TEXTURE_2D),c},f=u(),m=(a,c,v,g)=>{let h=c.width,b=c.height;if(!a.tex||a.w!==h||a.h!==b?(a.tex&&e.deleteTexture(a.tex),a.tex=e.createTexture(),e.bindTexture(e.TEXTURE_2D,a.tex),i(v),e.texStorage2D(e.TEXTURE_2D,v?Math.floor(Math.log2(Math.max(h,b)))+1:1,e.RGBA8,h,b),a.w=h,a.h=b,g=null):e.bindTexture(e.TEXTURE_2D,a.tex),g&&f.ctx){let M=Math.min(h,Math.max(f.canvas.width,g.w)),G=Math.min(b,Math.max(f.canvas.height,g.h));(f.canvas.width!==M||f.canvas.height!==G)&&(f.canvas.width=M,f.canvas.height=G),g={x:Math.min(g.x,h-M),y:Math.min(g.y,b-G),w:M,h:G};let F=f.ctx;F.globalCompositeOperation="copy",F.imageSmoothingEnabled=!1,F.drawImage(c,g.x,g.y,g.w,g.h,0,0,g.w,g.h),e.texSubImage2D(e.TEXTURE_2D,0,g.x,b-g.y-g.h,e.RGBA,e.UNSIGNED_BYTE,f.canvas)}else g=null,e.texSubImage2D(e.TEXTURE_2D,0,0,0,e.RGBA,e.UNSIGNED_BYTE,c);return v&&e.generateMipmap(e.TEXTURE_2D),g??null},x=u(),T=u();if(!x.ctx||!T.ctx)return null;let P=12,L=new Map,_=0,B=(a,c)=>{let v=u();return v.canvas.width=a,v.canvas.height=c,v},S=(a,c,v,g)=>{let h=`${a}x${c}|${v}x${g}`,b=L.get(h);if(!b){if(L.size>=P){let M="",G=1/0;for(let[X,k]of L)k.used<G&&([M,G]=[X,k.used]);let F=L.get(M);for(let X of F?[F.back,F.front]:[])X&&(X.canvas.width=X.canvas.height=0);L.delete(M)}L.set(h,b={back:B(a,c),front:null,used:0})}return v&&!b.front&&(b.front=B(v,g)),b.used=++_,b},y={most:2},E=(a,c)=>{let v=a.refraction;if(!v||a.blob?.material||z(v.blurMix??1)<1)return 0;let g=Math.max(0,v.blur??0)*Math.min(1,Math.max(.05,a.tune?.frostEdge??1))*c;return g>0?z(Math.floor(Math.log2(g*.8)-.5),0,y.most):0},p=new Map,Y=u();if(!Y.ctx)return null;let oe=[],ee=new Map,re=.5,xe=400,Ge=2e3,N=!1,D=!1,me={back:d(!0),front:d(!1)};e.activeTexture(e.TEXTURE3),e.bindTexture(e.TEXTURE_2D,me.front),e.activeTexture(e.TEXTURE0);let $=120;e.pixelStorei(e.UNPACK_FLIP_Y_WEBGL,!0),e.pixelStorei(e.UNPACK_PREMULTIPLY_ALPHA_WEBGL,!0),e.uniform1i(e.getUniformLocation(s,"uBack"),0),e.uniform1i(e.getUniformLocation(s,"uFront"),1),e.uniform1i(e.getUniformLocation(s,"uAround"),2);let U={area:15e4,sigma:5,texel:2.5,most:3};e.uniform1i(e.getUniformLocation(s,"uFrostPic"),3);let H=e.getUniformLocation(s,"uFrostPass"),J=0,q={tex:null,fbo:null,w:0,h:0,broken:!1},de=(a,c)=>{if(q.broken)return!1;if(q.tex&&q.w>=a&&q.h>=c)return!0;let v=Math.max(q.w,a),g=Math.max(q.h,c);return q.tex&&e.deleteTexture(q.tex),q.tex=e.createTexture(),e.activeTexture(e.TEXTURE3),e.bindTexture(e.TEXTURE_2D,q.tex),i(!1),e.texStorage2D(e.TEXTURE_2D,1,e.RGBA8,v,g),q.fbo??=e.createFramebuffer(),e.bindFramebuffer(e.FRAMEBUFFER,q.fbo),e.framebufferTexture2D(e.FRAMEBUFFER,e.COLOR_ATTACHMENT0,e.TEXTURE_2D,q.tex,0),q.broken=e.checkFramebufferStatus(e.FRAMEBUFFER)!==e.FRAMEBUFFER_COMPLETE,e.bindFramebuffer(e.FRAMEBUFFER,null),q.w=v,q.h=g,!q.broken},Pe=new Map,_e=a=>(Pe.has(a)||Pe.set(a,e.getUniformLocation(s,a)),Pe.get(a)??null),O=[],ae=[],Le=[],w=(a,c,v,g,h)=>{ae.push(a),Le.push(v===void 0?1:g===void 0?2:h===void 0?3:4),O.push(c,v??0,g??0,h??0)},fe=new Map,ve=()=>{for(let a=0;a<ae.length;a++){let c=a*4,v=O[c],g=O[c+1],h=O[c+2],b=O[c+3],M=fe.get(ae[a]);if(M&&M[0]===v&&M[1]===g&&M[2]===h&&M[3]===b)continue;M?[M[0],M[1],M[2],M[3]]=[v,g,h,b]:fe.set(ae[a],M=[v,g,h,b]);let G=_e(ae[a]);Le[a]===1?e.uniform1f(G,v):Le[a]===2?e.uniform2f(G,v,g):Le[a]===3?e.uniform3f(G,v,g,h):e.uniform4f(G,v,g,h,b)}},Fe=new WeakMap,ke=new Set,Ae=window.matchMedia("(prefers-reduced-motion: reduce)"),Ye=!1,et=document.createElement("canvas");et.width=et.height=1;let A=et.getContext("2d",{willReadFrequently:!0}),Et=/^(?:#[0-9a-f]{3,8}|(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\([^()]*\)|black|white|transparent)$/i,Ke=new Map,Rt=a=>{if(!A)return[1,1,1,1];let c=Et.test(a)&&!/currentcolor/i.test(a),v=c?Ke.get(a):void 0;if(v)return[v[0],v[1],v[2],v[3]];let g=document.createElement("span");g.style.color=a,document.body.appendChild(g);let h=getComputedStyle(g).color;g.remove(),A.clearRect(0,0,1,1),A.fillStyle=h,A.fillRect(0,0,1,1);let[b,M,G,F]=A.getImageData(0,0,1,1).data;return c&&(Ke.size>400&&Ke.clear(),Ke.set(a,[b/255,M/255,G/255,F/255])),[b/255,M/255,G/255,F/255]},we={x:0,y:0,active:!1,moved:!1,mix:0},Se={x:0,y:0,over:null,id:-1},Ee=new Map,We=!1,tt=a=>a.canvas.parentElement,zt=a=>!!a.blob&&Math.abs(Se.x-(a.sx-a.bodyX+a.blob.x))<=a.blob.hx&&Math.abs(Se.y-(a.sy+a.blob.y))<=a.blob.hy,gt=(a,c)=>{if((Math.abs(Se.x-c.sx)>c.hx||Math.abs(Se.y-c.sy)>c.hy)&&!zt(c))return!1;if(c.free)return!0;let v=tt(a);return!!v&&Se.over instanceof Node&&v.contains(Se.over)&&!v.matches(':disabled, [data-disabled], [aria-disabled="true"]')},Bt=a=>{let c=tt(a);for(let[v,g]of Ee){let h=tt(v);if(v!==a&&!g.free&&v.visible&&c&&h&&h!==c&&c.contains(h)&&gt(v,g))return!1}return!0},bt=(a,c,v)=>{let g=Ee.get(a);if(!g)return!1;let h=g.press||g.key,b=Pt.on&&h?Pt.press:0;if(v){let M=g.glow.x!==b;return g.glow.x=b,g.glow.v=0,M}return St(g.glow,b,h?{omega:2*Math.PI/Math.max(Pt.rise,.01),zeta:z(1-Pt.riseBounce,.05,1)}:{omega:2*Math.PI/Math.max(Pt.fade,.01),zeta:1},c)},at=":is([role=option],[role=menuitem],[data-glass-item],[data-glass-pick])",$e=new Map,C=(a,c=!1)=>{if(c)return{...C(a),...Ma};if(a<=0)return Cn;if(a>=1)return Co;let v={...Cn};for(let g of Object.keys(v))v[g]=Ie(Cn[g],Co[g],a);return v},V=(a,c,v,g,h,b=!1,M=!1)=>{let G=tt(a);if(!G)return null;let F=$e.get(a);F||$e.set(a,F={glow:{x:0,v:0},spread:{x:0,v:0},x:0,y:0,hold:0,level:0,small:0,height:0,by:-1,key:!1,choice:!1,halo:!1,brief:!1});let X=G.getBoundingClientRect();F.glow.x<.08&&(F.spread.x=F.spread.v=0),F.x=c===void 0?0:z(c-(X.left+X.width/2),-X.width/2,X.width/2),F.y=v===void 0?0:z(v-(X.top+X.height/2),-X.height/2,X.height/2),F.choice=!!g,F.halo=b,F.brief=M,F.height=(g??h??G).offsetHeight,F.small=g?0:1-en(2,2.4,(h??G).offsetWidth/Math.max(F.height,1));let k=C(F.small,F.brief);return F.level=Math.min(Math.max(F.glow.x,0)+(g?k.select:1),k.stack),F.hold=k.hold,ze(),F},I=(a,c,v)=>{let g=$e.get(a);if(!g)return!1;if(v){let X=g.glow.x!==0;return g.glow.x=g.glow.v=g.spread.x=g.spread.v=g.hold=0,X}let h=g.by!==-1||g.key||g.hold>0,b=g.hold>0;g.hold=Math.max(0,g.hold-c);let M=C(g.small,g.brief),G=St(g.glow,h?g.level:0,{omega:h?M.riseSpeed:M.fadeSpeed,zeta:1},c),F=St(g.spread,h||g.glow.x>.004?1:0,{omega:M.spreadSpeed,zeta:1},c);return b||G||F&&g.glow.x>.004},Z=a=>{let c=$e.get(a);if(!c||c.glow.x<=.004)return;let v=C(c.small,c.brief),g=Math.max(.5,a.grow??1),h=z(c.spread.x),b=c.choice?v.selectReach+v.selectSpread*h:v.reach+v.spread*h;return{x:c.x/g,y:c.y/g,r:c.height*b,amount:Math.max(0,c.glow.x)*v.amount,blob:1,halo:c.halo?{around:"body",amount:v.halo}:void 0}},le=new Map,Ue=a=>{let c=le.get(a);return c||le.set(a,c={x:{x:0,v:0},y:{x:0,v:0},by:null,driftX:0,driftY:0,own:null,moved:"",scaled:""}),c},ye=(a,c)=>{let v=a.getBoundingClientRect();return{x:v.left+v.width/2-c.x.x,y:v.top+v.height/2-c.y.x}},Ze=(a,c)=>{c.by=null,a.held=!1},st=(a,c,v)=>{let g=le.get(a);if(!g&&a.grow===void 0)return!1;let h=tt(a);if(!h)return!1;let b=g??Ue(a);b.by&&(a.pull!==!0||!Xe.on)&&Ze(a,b);let M=1,G=1,F=!1;if(v)b.x.x=b.x.v=b.y.x=b.y.v=b.driftX=b.driftY=0;else if(b.by||b.x.x!==0||b.y.x!==0||b.x.v!==0||b.y.v!==0||b.driftX!==0||b.driftY!==0){let Mt=Math.max(h.offsetWidth,1),xt=Math.max(h.offsetHeight,1),ot=Math.max(Mt,xt),ut=ot<=Xe.smallUntil,Ce=0,rt=0,ue=b.by;if(ue){let pe=ye(h,b),vt=ut?ue.nowX-ue.x-(pe.x-ue.cx):ue.nowX-z(ue.nowX,pe.x-Mt/2,pe.x+Mt/2),Re=ut?ue.nowY-ue.y-(pe.y-ue.cy):ue.nowY-z(ue.nowY,pe.y-xt/2,pe.y+xt/2),je=ut?Xe.smallReach+Xe.smallReachPerPx*ot:Math.min(Xe.reachMax,Xe.reach+Xe.reachPerPx*ot);Ce=dr(vt,je,Xe.resistance),rt=dr(Re,je,Xe.resistance),c>0&&(b.driftX+=((pe.x-ue.lastX)/c-b.driftX)*Math.min(1,c*Xe.driftIn),b.driftY+=((pe.y-ue.lastY)/c-b.driftY)*Math.min(1,c*Xe.driftIn)),ue.lastX=pe.x,ue.lastY=pe.y}else b.driftX=Math.abs(b.driftX)<1?0:b.driftX*Math.exp(-c*Xe.driftOut),b.driftY=Math.abs(b.driftY)<1?0:b.driftY*Math.exp(-c*Xe.driftOut);let ct=ue?{omega:2*Math.PI/(Xe.follow+Xe.followPerPx*ue.size),zeta:1}:{omega:2*Math.PI/Xe.release,zeta:1-Xe.releaseBounce},At=St(b.x,Ce,ct,c),dt=St(b.y,rt,ct,c),Dt=ut?Xe.smallStretchMax:Xe.stretchMax,ge=(pe,vt,Re)=>Math.min(Dt,Xe.stretch*Math.abs(pe.x)/vt+Xe.stretchPerSpeed*Math.abs(pe.v)+Xe.stretchPerDrift*Math.abs(Re)),Ht=ge(b.x,Mt,b.driftX),wt=ge(b.y,xt,b.driftY);M=(1+Ht)/Math.sqrt(1+wt),G=(1+wt)/Math.sqrt(1+Ht),F=!!ue||At||dt||b.driftX!==0||b.driftY!==0}let X=Math.abs(b.x.x)>.01||Math.abs(b.y.x)>.01,k=`${b.x.x.toFixed(3)}px`,ce=`${b.y.x.toFixed(3)}px`,ie=X?b.own?`calc(${b.own[0]} + ${k}) calc(${b.own[1]??"0px"} + ${ce})`:`${k} ${ce}`:"",j=a.grow??1,De=Math.abs(M-1)<1e-4&&Math.abs(G-1)<1e-4,nt=De?j===1?"":j.toFixed(4):`${(j*M).toFixed(5)} ${(j*G).toFixed(5)}`;(ie!==b.moved||nt!==b.scaled)&&(F=!0),ie!==b.moved&&(h.style.translate=b.moved=ie),nt!==b.scaled&&(h.style.scale=b.scaled=nt);let se=a.pulled??(a.pulled={x:0,y:0,sx:1,sy:1});return se.x=X?b.x.x:0,se.y=X?b.y.x:0,se.sx=De?1:M,se.sy=De?1:G,F},R=a=>{let c=we.x-a.screenX,v=we.y-a.screenY,g=Math.hypot(c,v),h=a.cursorLight?we.mix:0;return{aim:h>0&&g>.5?Math.round(Math.atan2(v,c)*(360/Math.PI))*Math.PI/360:-Math.PI/2,mix:h}},te=(a,c)=>{let v=Pt.on&&c.pointerLight!==!1?z(a.glow.x):0;if(v<=0)return null;let g=.2126*c.surface[0]+.7152*c.surface[1]+.0722*c.surface[2],h=a.onBlob&&a.blob?Math.max(a.blob.hx,a.blob.hy):Math.max(c.hx,c.hy),b=z(Pt.size*2*h,Pt.sizeMin,Math.max(Pt.sizeMin,Pt.sizeMax));return[a.x,a.y,b,v*z(Ie(Pt.strengthDark,Pt.strength,en(.25,.6,g)))]},K=4,be=Array.from({length:K},(a,c)=>["uNear","uNearShape","uNearTint","uNearLine","uNearLook","uNearShade","uNearMirror","uNearGlow","uNearLight"].map(v=>`${v}[${c}]`)),Be=Array.from({length:K},(a,c)=>`uNearPair[${c}]`),Me=be[0].length*4+2,he=a=>a.refraction?a.strength*Math.max(0,a.tune?.mirror??1)*z((1-a.refraction.frost)/.4):0,ne=a=>{let c=a.reflection?z(a.reflection.height*Ne.reach,Ne.reachMin,Math.max(Ne.reachMin,Ne.reachMax)):0;return{deep:Math.max(.01,Ne.depth)*Math.max(1,Math.min(a.hx,a.hy,c||1/0)),reach:he(a)>0&&a.reflection?c:0,soft:Math.max(0,Ne.soft)*c}},Q=new Map,Oe=new Set,Ct=!1,nn=(a,c)=>{let v=tt(a);if(!v||!c||c.width<2||c.height<2)return null;let g=c.scale&&c.scale>0?c.scale:1,h=Math.max(0,Math.min(c.radius,c.hx-.5,c.hy-.5)),b=c.refraction?(c.band??0)*c.unit:0;return{v:a,m:c,host:v,g,sx:c.screenX,sy:c.screenY,x:c.screenX+c.bodyX*g,y:c.screenY,hx:Math.max(c.hx,.5*c.unit)*g,hy:Math.max(c.hy,.5*c.unit)*g,r:h*g,fr:Math.min(Math.max(h,b),Math.max(0,Math.min(c.hx,c.hy)-.5))*g,rest:In*c.unit*g,du:c.unit*g}},on=(a,c,v,g,h)=>{let b=1/a.du,M=c.m,G=M.refraction,F=M.border?Math.max(0,M.borderWidth??1):0,X=M.border??M.color;h.push((c.x-a.sx)*b,(c.y-a.sy)*b,c.hx*b,c.hy*b),h.push(c.r*b,c.fr*b,Math.max(v*b,.001),Math.max(M.bevel,2)*c.du*b),h.push(M.color[0],M.color[1],M.color[2],G?z(G.frost):0),h.push(X[0],X[1],X[2],F>0?z(M.borderAlpha??1):0),h.push((G?.refract??0)*c.du*b,G?1:0,F*c.g*b,R(M).aim),h.push(M.shadow*M.strength,M.shadowSoftness*c.du*b,M.shadowOffset*c.du*b,c.du*b);let k=ne(M),ce=he(a.m);h.push(k.deep*c.g*b,k.reach*c.g*b,k.soft*c.g*b,ce>0?he(M)/ce:0);let ie=M.glow??Z(c.v);ie?h.push((c.sx+ie.x*c.g-a.sx)*b,(c.sy+ie.y*c.g-a.sy)*b,ie.r*c.g*b,Math.max(0,ie.amount)):h.push(0,0,1,0);let j=Ee.get(c.v),De=j?te(j,M):null;De?h.push((c.sx+De[0]*c.g-a.sx)*b,(c.sy+De[1]*c.g-a.sy)*b,De[2]*c.g*b,De[3]):h.push(0,0,1,0),h.push(a.host.compareDocumentPosition(c.host)&Node.DOCUMENT_POSITION_FOLLOWING?1:0,g)},Te=a=>{let c=[],v=new Set;for(let M of ke){if(M.button!==!0||!M.visible)continue;v.add(M);let G=a.get(M);G===void 0&&a.set(M,G=M.lens(!1));let F=nn(M,G);F&&c.push(F)}Oe=v;let g=new Set,h=new Set,b=new Set;for(let M of c){let G=[];for(let ie of c){if(ie===M||M.host.contains(ie.host)||ie.host.contains(M.host))continue;let j=Lo(Math.min(M.rest,ie.rest));if(j<=0)continue;let De=Math.max(Math.abs(ie.x-M.x)-M.hx-ie.hx,Math.abs(ie.y-M.y)-M.hy-ie.hy),nt=j*(1-en(.5,1,De/j));nt>.05&&G.push({b:ie,gap:De,k:nt,join:(1-en(j/4,j/2,De))*z(sn.light)})}G.sort((ie,j)=>ie.gap-j.gap);let F=[],X=[];for(let{b:ie,k:j,join:De}of G.slice(0,K))on(M,ie,j,De,F),X.push(ie.host);let k=Q.get(M.v);((k?.length??0)!==F.length||F.some((ie,j)=>ie!==k[j]))&&g.add(M.v),F.length?(Q.set(M.v,F),b.add(M.v)):Q.delete(M.v);let ce=M.v.near??[];(ce.length!==X.length||X.some(ie=>!ce.includes(ie)))&&(M.v.near=X.length?X:void 0,h.add(M.v))}for(let M of[...Q.keys()])b.has(M)||(Q.delete(M),g.add(M));return{changed:g,regrouped:h}},Lt={grain:32,most:.85},it=(a,c,v,g,h,b)=>{let M=c.refraction;if(!M?.part||b||(M.blur??0)>0||(M.radial??0)>0||M.bezel&&M.bezel.depth>0||M.magnify<=-1||c.blob||c.droplet&&c.droplet.r>0||c.droplets?.length||a.button===!0&&sn.on&&Q.get(a)?.length)return null;let G=c.unit,F=M.magnify>=0?1:1/(1+M.magnify),X=Math.max(c.hx,G/2)+2,k=Math.max(c.hy,G/2)+2,ce=Math.abs(M.refract)*(1+.35*Math.abs(M.dispersion))*G,ie=Math.max(M.blurCenter,M.blurEdge)+Math.log2(Math.max(G*v/2.27,.001)),j=2**(Math.ceil(Math.max(ie,0))+2)+4,De=(ot,ut,Ce)=>{let rt=Math.max(0,Math.floor(z(ot*v,0,Ce)-j)),ue=Math.min(Ce,Math.ceil(z(ut*v,0,Ce)+j)),ct=Math.min(Ce,Math.ceil((ue-rt)/Lt.grain)*Lt.grain);return[Math.max(0,Math.min(rt,Ce-ct)),ct]},[nt,se]=De(c.cx+Math.min(0,F*(c.bodyX-X))-ce,c.cx+Math.max(0,F*(c.bodyX+X))+ce,g),[Mt,xt]=De(c.cy-F*k-ce,c.cy+F*k+ce,h);return se*xt<Lt.most*g*h?{x:nt,y:Mt,w:se,h:xt}:null},lt=(a,c)=>!a||!!c&&a.x<=c.x&&a.y<=c.y&&a.x+a.w>=c.x+c.w&&a.y+a.h>=c.y+c.h,Tt={pad:3,most:.85},It=(a,c,v,g,h,b)=>{if(h||b||a.blob||a.droplet&&a.droplet.r>0||a.droplets?.length)return null;let M=a.unit,G=Math.max(a.hx/M,.5),F=Math.max(a.hy/M,.5),X=G,k=F,ce=F;if(a.shadow*a.strength>0){let ot=a.shadowSoftness,ut=a.shadowOffset;if(!(ot>0)||!Number.isFinite(ut))return null;X=G+1.5*ot,k=F+Math.max(0,ot-ut,1.5*ot-1.6*ut),ce=F+Math.max(0,ot+ut,1.5*ot+1.6*ut)}let ie=M*c,j=(a.cx+a.bodyX)/M,De=a.cy/M,nt=Math.max(0,Math.floor((j-X)*ie)-Tt.pad),se=Math.min(v,Math.ceil((j+X)*ie)+Tt.pad),Mt=Math.max(0,Math.floor((De-k)*ie)-Tt.pad),xt=Math.min(g,Math.ceil((De+ce)*ie)+Tt.pad);return se>nt&&xt>Mt&&(se-nt)*(xt-Mt)<Tt.most*v*g?{x:nt,y:Mt,w:se-nt,h:xt-Mt}:null},qt=(a,c,v,g)=>{let h=g!==void 0?g:a.lens(c),b=Fe.get(a);if(b||Fe.set(a,b={sent:[],box:""}),!h||h.width<2||h.height<2){a.ctx.clearRect(0,0,a.canvas.width,a.canvas.height),b.sent.length=0;return}let M=`${h.left}|${h.top}|${h.width}|${h.height}`;if(M!==b.box){b.box=M;let W=a.canvas.style;W.left=`${h.left}px`,W.top=`${h.top}px`,W.width=`${h.width}px`,W.height=`${h.height}px`}let G=Math.min(window.devicePixelRatio||1,2),F=Math.max(2,Math.round(h.width*G)),X=Math.max(2,Math.round(h.height*G));(a.canvas.width!==F||a.canvas.height!==X)&&(a.canvas.width=F,a.canvas.height=X,b.sent.length=0);let k=h.unit,ce=h.refraction,ie=!0,j,De,nt=!!ce&&ce.paint.length>1,se=E(h,G),Mt=ce?.part?it(a,h,G,F,X,se):null;if(ce){j=p.get(a),j||p.set(a,j={back:{tex:null,w:0,h:0},front:{tex:null,w:0,h:0},w:0,h:0,skip:0,at:0,held:null});let W=performance.now(),pt=j.w===F&&j.h===X&&j.skip===se,Qe=lt(j.held,Mt);if(ie=!v&&pt&&Qe&&W-j.at<$,!ie){let Je=se?Math.max(2,Math.ceil(F/2**se)):F,cn=se?Math.max(2,Math.ceil(X/2**se)):X,Nt=S(Je,cn,nt?F:0,nt?X:0);Nt.back.ctx.setTransform(1,0,0,1,0,0),Nt.back.ctx.clearRect(0,0,Je,cn),se?Nt.back.ctx.setTransform(Je/h.width,0,0,cn/h.height,0,0):Nt.back.ctx.setTransform(G,0,0,G,0,0),nt&&Nt.front&&(Nt.front.ctx.setTransform(1,0,0,1,0,0),Nt.front.ctx.clearRect(0,0,F,X),Nt.front.ctx.setTransform(G,0,0,G,0,0)),ie=ce.paint(Nt.back.ctx,(Nt.front??T).ctx)===!1&&pt&&Qe,ie||(De=Nt,j.w=F,j.h=X,j.skip=se,j.at=W)}}O.length=ae.length=Le.length=0;let xt=ce?z((1-ce.frost)/.4):0,ot=h.strength*Math.max(0,h.tune?.mirror??1)*xt,ut=ot>.001?h.reflection:void 0;if(c&&h.reflection&&!ut){let W=ee.get(a);W&&(W.due=!0)}let Ce;if(ut){let W=ee.get(a);W||ee.set(a,W={pic:{tex:null,w:0,h:0},w:0,h:0,at:0,left:0,top:0,reach:0,due:!0,timer:0,busy:!1});let pt=W,Qe=z(ut.height*Ne.reach,Ne.reachMin,Math.max(Ne.reachMin,Ne.reachMax)),Je=Math.max(2,Math.ceil((h.width+2*Qe)*re)),cn=Math.max(2,Math.ceil((h.height+2*Qe)*re)),Nt=performance.now();if((c||ut.live&&v||W.w!==Je||W.h!==cn||W.reach!==Qe)&&(W.due=!0),W.due&&W.w&&N&&!ut.live&&Nt-W.at<Ge)W.busy=!0;else if(W.due&&W.w&&Nt-W.at<xe)W.timer||(W.timer=window.setTimeout(()=>{pt.timer=0,ee.get(a)===pt&&(a.repaint=!0,ze())},xe-(Nt-W.at)));else if(W.due){W.due=!1,(Y.canvas.width!==Je||Y.canvas.height!==cn)&&(Y.canvas.width=Je,Y.canvas.height=cn);let no=Y.ctx;no.setTransform(1,0,0,1,0,0),no.clearRect(0,0,Je,cn),no.setTransform(re,0,0,re,Qe*re,Qe*re),ut.paint(no,Qe),Ce=W,W.w=Je,W.h=cn,W.at=Nt,W.left=h.left,W.top=h.top,W.reach=Qe,oe.push(W),ie=!1}w("uAroundBox",(W.left-h.left-W.reach)/k,(W.top-h.top-W.reach)/k,W.w/re/k,W.h/re/k),w("uAroundScale",re*k),w("uReach",Qe/k)}else w("uAroundBox",0,0,1,1),w("uAroundScale",1),w("uReach",0);w("uTextured",ce?1:0),w("uRefract",ce?.refract??0),w("uMag",ce?.magnify??0),w("uDisp",ce?.dispersion??0),w("uBlurCenter",ce?.blurCenter??0),w("uBlurEdge",ce?.blurEdge??0),w("uBlurShift",Math.log2(Math.max(k*G/2.27,.001))),w("uFrost",ce?.frost??0),w("uBackSkip",se),w("uFrostBlur",Math.max(0,ce?.blur??0)/k),w("uFrostMix",z(ce?.blurMix??1));let rt=Math.max(0,ce?.radial??0);w("uRadial",rt*window.innerWidth/k,rt*window.innerHeight/k);let ue=ce?.bezel&&ce.bezel.depth>0?ce.bezel:void 0;w("uBezel",ue?ue.depth/k:0,ue?ue.bend/k:0,ue?z(ue.zoom??1,.25,8):1,ue?Math.max(0,ue.split??0):0),w("uBezelShine",ue?z(ue.shine??0):0),w("uDomLabels",ue?.domLabels?1:0),w("uCssPx",1/k),w("uSize",F,X),w("uUnit",k*G),w("uDevicePx",1/(k*G)),w("uCenter",h.cx/k,h.cy/k),w("uHalf",Math.max(h.hx/k,.5),Math.max(h.hy/k,.5));let ct=Math.max(0,Math.min(h.radius,h.hx-.5,h.hy-.5)/k);w("uRadius",ct);let At=ce?ue?ue.depth/k:h.band??0:0;w("uBand",At);let dt=W=>Math.min(Math.max(W,At),Math.max(0,(Math.min(h.hx,h.hy)-.5)/k));w("uFieldRadius",dt(ct));let[Dt,ge,Ht,wt]=h.corners?h.corners.map(W=>Math.max(0,Math.min(W,h.hx-.5,h.hy-.5)/k)):[ct,ct,ct,ct];w("uCorners",Dt,ge,Ht,wt),w("uFieldCorners",dt(Dt),dt(ge),dt(Ht),dt(wt)),w("uBodyX",h.bodyX/k),w("uDrop",(h.droplet?.x??0)/k,(h.droplet?.r??0)/k,(h.droplet?.k??0)/k);let pe=h.droplets,vt=pe?Math.min(hr.length,pe.length):0;w("uDropCount",vt);for(let W=0;W<vt;W++)w(hr[W],pe[W].x/k,pe[W].y/k,pe[W].r/k,pe[W].k/k);let Re=h.blob;w("uBlob",(Re?.x??0)/k,(Re?.y??0)/k,(Re?.hx??0)/k,(Re?.hy??0)/k),w("uBlobShape",(Re?.r??0)/k,(Re?.k??0)/k),w("uBlobNeck",(Re?.neck?.x??0)/k,(Re?.neck?.w??0)/k),w("uBlobFade",Re?.fade?.amount??0,Re?.fade?.reach??.5);let je=Re?.material;w("uBlobMat",z(je?.frost??0),Math.max(0,je?.blur??0)/k,Math.max(.05,je?.bendCurve??1.6),.35*Math.max(.05,je?.bendDepth??1)),w("uBlobLine",Math.max(0,je?.borderWidth??0)/k,z(je?.borderAlpha??0),je?1:0,z(je?.borderShade??1));let ht=je?.color??h.color;w("uBlobLook",ht[0],ht[1],ht[2],Math.max(0,je?.saturation??h.tune?.saturation??1)),w("uBevel",Math.max(h.bevel,2));let qe=h.tune??{};w("uRim",.55*h.strength*(qe.rim??1)),w("uCaustic",.08*h.strength*(qe.caustic??1)),w("uInner",.1*h.strength*(qe.inner??1)),w("uTopRefl",.3*h.strength*(qe.reflection??1)),w("uTopBase",.02*h.strength*(qe.reflection??1)),w("uRimWidth",Math.max(.05,qe.rimWidth??1)),w("uFresnel",.02*(qe.fresnel??1));let ft=h.reflection?z(h.reflection.height*Ne.reach,Ne.reachMin,Math.max(Ne.reachMin,Ne.reachMax)):0,Vn=Math.max(.01,Ne.depth)*Math.max(1,Math.min(h.hx,h.hy,ft||1/0))/k;w("uMirror",z(Ne.line)*ot,Ne.band*ot,Vn,z(Ne.dim)),w("uSoft",Math.max(0,Ne.soft)*ft/k);let un=Math.max(Ne.near+Ne.mid+Ne.far,.001);w("uSeen",Ne.near/un,Ne.mid/un,Ne.far/un,Math.max(0,Ne.gain)),w("uBounce",Math.max(0,Ne.bounce),z(Ne.tint)*xt),w("uFall",Math.max(.05,Ne.fall)),w("uUnder",Math.max(0,Ne.under),Math.max(Ne.under+.001,Ne.underFull)),w("uBendCurve",Math.max(.05,qe.bendCurve??1.6)),w("uEdgeBand",.35*Math.max(.05,qe.bendDepth??1)),w("uSaturation",Math.max(0,qe.saturation??1)),w("uFrostEdge",Math.max(.05,qe.frostEdge??1)),w("uShadow",h.shadow*h.strength),w("uShadowSoft",h.shadowSoftness),w("uShadowOffset",h.shadowOffset),w("uShadowFlush",h.shadowFlush?1:0),w("uSurface",...h.surface),w("uColor",...h.color),w("uEdgeClear",h.edgeClear),w("uBorder",...h.border??h.color);let fn=h.outline&&h.outline.alpha>0?Math.max(0,h.outline.width):0;w("uBorderWidth",h.border?(Math.max(0,h.borderWidth??1)+fn)/k:0),w("uOutline",...h.outline?.color??h.color,fn?z(h.outline.alpha):0),w("uOutlineWidth",fn/k),w("uBorderAlpha",z(h.borderAlpha??1));let{aim:Sn,mix:to}=R(h);w("uLightDir",Math.cos(Sn),Math.sin(Sn)),w("uLightMix",to);let Xt=h.glow??Z(a);w("uGlow",(Xt?.x??0)/k,(Xt?.y??0)/k,(Xt?.r??0)/k,Math.max(0,Xt?.amount??0)),w("uGlowHalo",Xt?.halo?Xt.halo.around==="blob"&&Re?2:1:0,z(Xt?.halo?.amount??0)),w("uGlowBlob",z(Xt?.blob??1));let He=Ee.get(a),an=h.lightOf&&h.lightOf!==a?Ee.get(h.lightOf):void 0;if(an)He={...an,x:an.x+an.sx-an.bodyX-h.screenX,y:an.y+an.sy-h.screenY};else if(Pt.on&&h.pointerLight!==!1){if(!He){let pt=tt(a);He={glow:{x:0,v:0},x:0,y:0,press:!1,key:!1,free:!!pt&&getComputedStyle(pt).pointerEvents==="none",sx:0,sy:0,hx:0,hy:0,bodyX:0,blob:null,onBlob:!1},Ee.set(a,He)}He.sx=h.screenX+h.bodyX,He.sy=h.screenY,He.hx=h.hx,He.hy=h.hy,He.bodyX=h.bodyX,He.blob=Re?{x:Re.x,y:Re.y,hx:Re.hx,hy:Re.hy}:null;let W=He.press||Se.id!==-1&&gt(a,He)&&Bt(a);W!==He.press&&(We=!0,W&&(He.x=Se.x-h.screenX,He.y=Se.y-h.screenY,He.onBlob=zt(He)&&(Math.abs(Se.x-He.sx)>He.hx||Math.abs(Se.y-He.sy)>He.hy))),He.press=W}let mn=He?te(He,h):null;mn?w("uLight",mn[0]/k,mn[1]/k,mn[2]/k,mn[3]):w("uLight",0,0,1,0);let Qt=a.button===!0&&sn.on?Q.get(a):void 0,En=Qt?Math.min(K,Qt.length/Me):0;w("uNearCount",En),En&&w("uNearFade",Math.max(.01,sn.lightFade));for(let W=0;W<En;W++){let pt=be[W];for(let Qe=0;Qe<pt.length;Qe++){let Je=W*Me+Qe*4;w(pt[Qe],Qt[Je],Qt[Je+1],Qt[Je+2],Qt[Je+3])}w(Be[W],Qt[W*Me+Me-2],Qt[W*Me+Me-1])}if(ie&&b.sent.length===O.length&&O.every((W,pt)=>W===b.sent[pt]))return;b.sent=O.slice(),(t.width<F||t.height<X)&&(t.width=Math.max(t.width,F),t.height=Math.max(t.height,X)),e.viewport(0,0,F,X),e.activeTexture(e.TEXTURE0),j&&De?j.held=m(j.back,De.back.canvas,!0,Mt):e.bindTexture(e.TEXTURE_2D,j?.back.tex??me.back),e.activeTexture(e.TEXTURE1),j&&De?.front&&nt?m(j.front,De.front.canvas,!1):e.bindTexture(e.TEXTURE_2D,nt&&j?.front.tex||me.front),e.activeTexture(e.TEXTURE2),Ce?m(Ce.pic,Y.canvas,!0):e.bindTexture(e.TEXTURE_2D,ut&&ee.get(a)?.pic.tex||me.back),ve();let kt=ce&&!Re?.material?Math.max(0,ce.blur??0)*Math.min(1,Math.max(.05,qe.frostEdge??1))*G:0,mt=kt>=U.sigma&&4*h.hx*h.hy*G*G>=U.area?Math.min(U.most,Math.floor(kt/U.texel)):0,Rn=mt>=2?Math.ceil(F/mt)+1:0,Tn=mt>=2?Math.ceil(X/mt)+1:0;if(mt>=2&&de(Rn,Tn)){let W=1/(mt*q.w),pt=1/(mt*q.h);e.activeTexture(e.TEXTURE3),e.bindTexture(e.TEXTURE_2D,me.front),e.bindFramebuffer(e.FRAMEBUFFER,q.fbo),e.invalidateFramebuffer(e.FRAMEBUFFER,[e.COLOR_ATTACHMENT0]),e.viewport(0,0,Rn,Tn),e.uniform4f(H,1,mt,W,pt),e.drawArrays(e.TRIANGLES,0,3),e.bindFramebuffer(e.FRAMEBUFFER,null),e.viewport(0,0,F,X),e.bindTexture(e.TEXTURE_2D,q.tex),e.uniform4f(H,2,mt,W,pt),J=2}else J&&(e.uniform4f(H,0,1,0,0),J=0);let Gt=It(h,G,F,X,En,!!Xt?.halo);Gt&&(e.enable(e.SCISSOR_TEST),e.scissor(Gt.x,X-Gt.y-Gt.h,Gt.w,Gt.h)),e.drawArrays(e.TRIANGLES,0,3),a.ctx.clearRect(0,0,F,X),Gt?(e.disable(e.SCISSOR_TEST),a.ctx.drawImage(t,Gt.x,t.height-X+Gt.y,Gt.w,Gt.h,Gt.x,Gt.y,Gt.w,Gt.h)):a.ctx.drawImage(t,0,t.height-X,F,X,0,0,F,X),a.drawn?.()},Jt=new Set,rn=a=>{let c=!1;for(let v of[...Jt])v(a)?c=!0:Jt.delete(v);return c},Ut=!1,ln=0,Vt=a=>{let c=ln?Math.min((a-ln)/1e3,.03333333333333333):.016666666666666666;ln=a,Ut=rn(c),Ut?requestAnimationFrame(Vt):ln=0},vn=()=>{Ut||!Jt.size||(Ut=!0,requestAnimationFrame(Vt))},_t=0,Ot=0,yn=a=>{if(_t=0,Ye)return;let c=Ot?Math.min((a-Ot)/1e3,1/30):1/60;Ot=a;let v=Ae.matches,g=we.active&&!v?1:0,h=we.mix;we.mix+=(g-we.mix)*Math.min(1,c*6),Math.abs(we.mix-g)<.002&&(we.mix=g);let b=we.moved||we.mix!==h;we.moved=!1;let M=we.mix!==g;N=D||M,rn(c)&&(M=N=!0);let G=sn.on;if(!G&&Q.size){for(let k of Q.keys())k.near=void 0,k.dirty=!0;Q.clear()}let F=[],X=Ct;Ct=!1;for(let k of ke){let ce=k.step(c,v),ie=st(k,c,v),j=ce||ie,De=bt(k,c,v),nt=I(k,c,v),se=De||nt;(j||se)&&(M=N=!0);let Mt=G&&k.button===!0;if(Mt&&k.visible!==Oe.has(k)&&(X=!0),!k.visible)continue;let xt=k.repaint===!0;if(j||se||k.dirty||xt||b){let ot=k.dirty;k.dirty=!1,k.repaint=!1,Mt?F.push({v:k,refresh:ot,repaint:j||ot||xt}):qt(k,ot,j||ot||xt)}}if(G&&(F.length||X)){let k=new Map;for(let j of F)k.set(j.v,j.v.lens(j.refresh));let{changed:ce,regrouped:ie}=Te(k);for(let j of F)qt(j.v,j.refresh,j.repaint||ie.has(j.v),k.get(j.v));for(let j of ce)j.visible&&!F.some(De=>De.v===j)&&qt(j,!1,ie.has(j),k.get(j))}if(We&&(M=!0),We=!1,M)for(let k of oe)k.busy=!0;if(oe.length=0,D=M,M)ze();else{_t||(Ot=0);let k=!1;for(let[ce,ie]of ee)ie.busy&&(ie.busy=!1,ie.due=!0,ie.at=0,ce.repaint=!0,k=!0);k&&ze()}},ze=()=>{!_t&&!Ye&&(_t=requestAnimationFrame(yn))},yt=()=>{for(let a of ke)a.dirty=!0;ze()};window.addEventListener("pointermove",a=>{a.pointerType==="mouse"&&(we.x=a.clientX,we.y=a.clientY,we.active=!0,we.moved=!0,ze())},{passive:!0}),document.documentElement.addEventListener("pointerleave",()=>{we.active=!1,we.moved=!0,ze()}),window.addEventListener("pointerdown",a=>{if(!Xe.on||a.button!==0||Ae.matches||!(a.target instanceof Node)||ko.has(a))return;let c=null,v=null;for(let b of ke){let M=tt(b);if(!(b.pull!==!0||!M||!M.contains(a.target)||M.matches(':disabled, [data-disabled], [aria-disabled="true"]'))){if(le.get(b)?.by)return;(!v||v.contains(M))&&(c=b,v=M)}}if(!c||!v)return;let g=Ue(c);if(!g.moved){let b=getComputedStyle(v).translate;g.own=!b||b==="none"?null:b.split(" ")}let h=ye(v,g);g.by={id:a.pointerId,x:a.clientX,y:a.clientY,nowX:a.clientX,nowY:a.clientY,cx:h.x,cy:h.y,lastX:h.x,lastY:h.y,size:Math.max(v.offsetWidth,v.offsetHeight)},g.driftX=g.driftY=0,c.held=!0,ze()},{passive:!0,capture:!0}),window.addEventListener("pointermove",a=>{for(let c of le.values())c.by?.id===a.pointerId&&(c.by.nowX=a.clientX,c.by.nowY=a.clientY,ze())},{passive:!0,capture:!0});let qn=a=>{for(let[c,v]of le)v.by?.id===a.pointerId&&(Ze(c,v),ze())};window.addEventListener("pointerup",qn,{passive:!0,capture:!0}),window.addEventListener("pointercancel",qn,{passive:!0,capture:!0});let Dn=()=>{we.moved=!0,ze()};window.addEventListener("pointermove",a=>{!Pt.on||a.pointerId!==Se.id||(Se.x=a.clientX,Se.y=a.clientY,Se.over=a.target,Dn())},{passive:!0,capture:!0}),window.addEventListener("pointerdown",a=>{!Pt.on||a.button!==0||ko.has(a)||(Se.x=a.clientX,Se.y=a.clientY,Se.over=a.target,Se.id=a.pointerId,Dn())},{passive:!0,capture:!0});let eo=a=>{if(a.pointerId===Se.id){Se.id=-1;for(let c of Ee.values())c.press=!1;Dn()}};window.addEventListener("pointerup",eo,{passive:!0,capture:!0}),window.addEventListener("pointercancel",eo,{passive:!0,capture:!0}),window.addEventListener("pointerdown",a=>{if(a.button!==0||ko.has(a)||!(a.target instanceof Node))return;let c=a.target instanceof Element?a.target.closest(at):null,v=c&&!c.matches('[data-disabled], [aria-disabled="true"]')?c:null,g=null,h=null;for(let M of ke){let G=tt(M);!G||G.matches(':disabled, [data-disabled], [aria-disabled="true"]')||(M.button===!0?!(M.pressArea??G).contains(a.target):!v||M.choices===!1||!M.visible||!G.contains(v))||(!h||h.contains(G))&&(g=M,h=G)}let b=g&&V(g,a.clientX,a.clientY,g.button===!0?void 0:v??void 0);b&&(b.by=a.pointerId)},{passive:!0,capture:!0});let Gn=a=>{for(let c of $e.values())c.by===a.pointerId&&(c.by=-1,ze())};window.addEventListener("pointerup",Gn,{passive:!0,capture:!0}),window.addEventListener("pointercancel",Gn,{passive:!0,capture:!0});let zn=a=>{if(a.key!==" "&&a.key!=="Enter")return;let c=a.type==="keydown";if(c&&a.repeat)return;if(!c){for(let G of $e.values())G.key=!1;return ze()}let v=document.activeElement;if(!v)return;let g=v.closest(at),h=g&&!g.matches('[data-disabled], [aria-disabled="true"]')?g:null,b=null,M=null;for(let G of ke){let F=tt(G);if(!(!F||F.matches(':disabled, [data-disabled], [aria-disabled="true"]')))if(G.button===!0){if(!v.contains(G.canvas))continue;let X=V(G);X&&(X.key=!0)}else h&&G.choices!==!1&&G.visible&&F.contains(h)&&(!M||M.contains(F))&&(b=G,M=F)}if(b&&h){let G=h.getBoundingClientRect(),F=V(b,G.left+G.width/2,G.top+G.height/2,h);F&&(F.key=!0)}ze()};window.addEventListener("keydown",zn,!0),window.addEventListener("keyup",zn,!0),window.addEventListener("focusout",()=>{for(let a of $e.values())a.key=!1;ze()},!0);let Mn=a=>{if(a.key!==" "&&a.key!=="Enter")return;let c=a.type==="keydown";if(c&&(!Pt.on||a.repeat))return;let v=document.activeElement;for(let[g,h]of Ee){let b=c&&!h.free&&!!v&&v.contains(g.canvas);b&&!h.key&&!h.press&&(h.x=h.bodyX,h.y=0),h.key=b}ze()};return window.addEventListener("keydown",Mn,!0),window.addEventListener("keyup",Mn,!0),window.addEventListener("focusout",()=>{for(let a of Ee.values())a.key=!1;ze()},!0),new MutationObserver(yt).observe(document.documentElement,{attributes:!0,attributeFilter:["class","data-theme","style"]}),new MutationObserver(yt).observe(document.body,{attributes:!0,attributeFilter:["data-theme"],subtree:!0}),window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change",yt),window.addEventListener("resize",yt,{passive:!0}),t.addEventListener("webglcontextlost",()=>{Ye=!0;for(let a of ke)a.lost(),a.ctx.clearRect(0,0,a.canvas.width,a.canvas.height);for(let[a,c]of le){let v=tt(a);a.held=!1,v&&c.moved&&(v.style.translate=""),v&&c.scaled&&(v.style.scale="")}le.clear(),vn(),so=void 0}),{add:a=>{ke.add(a),Ct=!0,ze()},remove:a=>{ke.delete(a),Ee.delete(a),$e.delete(a),a.button===!0&&(Ct=!0,ze()),Q.delete(a),Oe.delete(a),a.near=void 0;let c=le.get(a);if(c){le.delete(a),a.held=!1;let h=tt(a);h&&c.moved&&(h.style.translate=""),h&&c.scaled&&(h.style.scale="")}let v=ee.get(a);v&&(ee.delete(a),clearTimeout(v.timer),e.deleteTexture(v.pic.tex));let g=p.get(a);g&&(p.delete(a),e.deleteTexture(g.back.tex),e.deleteTexture(g.front.tex))},wake:ze,light:(a,c)=>{a.button===!0||c?.press?V(a,void 0,void 0,void 0,c?.on,c?.press===!0&&a.button!==!0,c?.brief):V(a,void 0,void 0,c?.on??tt(a)??void 0,void 0,!1,c?.brief)},lit:a=>($e.get(a)?.glow.x??0)>.004||(Ee.get(a)?.glow.x??0)>.004,drive:a=>(Jt.add(a),Ye?vn():ze(),()=>{Jt.delete(a)}),resolveColor:Rt}}var so;function $t(){return typeof window>"u"?null:(so===void 0&&(so=ka()),so)}function wn(t,e,n){return Ko(t,e,n)}var io=wn;var xr=1.08,Ca=1.04,wr=.08,La=6,Aa=.25,Bo=new WeakMap,Sr=t=>Bo.get(t)?.(),vr=.16,yr=.15,lo={x:24,y:20},Zn={amount:.5,in:30,out:5,even:4,back:12},uo={after:120,apart:50},Mr=0,Er=0;function Pa(t,e){let n=()=>{let r=Math.max(Mr,Er+uo.after)-performance.now();if(r>0)return t(window.setTimeout(n,r));Mr=performance.now()+uo.apart,t(0),e()};t(window.setTimeout(n,uo.after))}var Ao=24,Po=128,Do=`
${gr}
/* Layered, so a utility class on the host (absolute, fixed) still wins over relative. */
@layer components{:where([data-glass-host]){position:relative;isolation:isolate}}
/* Unlayered on purpose: once the glass draws, it must beat the host's own fill utilities. */
/* No grey flash on a tap: the glass answers the press itself. */
[data-glass-host],[data-glass-anchor]{-webkit-tap-highlight-color:transparent}
[data-glass-host][data-glass-ready]{background:transparent!important;border-color:transparent!important;box-shadow:none!important;-webkit-backdrop-filter:none!important;backdrop-filter:none!important}
@keyframes glass-marquee{to{transform:translateX(-50%)}}
[data-glass-marquee]{animation:glass-marquee var(--glass-marquee-duration,5s) linear infinite}
/* Swapped labels and icons rise from a soft blur; a check draws itself in. */
@keyframes glass-in{from{opacity:0;filter:blur(3px);transform:translateY(4px)}}
[data-glass-in]{animation:glass-in var(--glass-swap-time,.38s) var(--glass-swap-ease,cubic-bezier(.2,.8,.2,1)) both}
/* What a button says changes letter by letter, each letter out of a blur and the dark (GlassSwap). */
@keyframes glass-letter{from{opacity:0;filter:blur(10px) brightness(0)}}
[data-glass-letter]{animation:glass-letter var(--glass-letter-time,.4s) var(--glass-letter-ease,ease-out) both;animation-delay:calc(var(--glass-c,0) * .01s)}
@keyframes glass-draw{from{stroke-dashoffset:25}}
[data-glass-draw]{stroke-dasharray:25;animation:glass-draw .42s cubic-bezier(.65,0,.35,1) .12s both}
@keyframes glass-spin{to{transform:rotate(1turn)}}
[data-glass-spin]{animation:glass-spin .8s linear infinite}
[data-glass-ready] [data-glass-fallback]{visibility:hidden}
/* A hidden fallback stops moving too. Its marquee ran on unseen, on the main thread, and made the browser work out the page's layers again on every frame of anything else on the page. */
[data-glass-ready] [data-glass-fallback] [data-glass-marquee]{animation:none}
/* Reduced motion keeps what is not movement: a swap fades, a spinner breathes instead of turning. */
@keyframes glass-fade{from{opacity:0}}
@keyframes glass-breathe{50%{opacity:.35}}
@media (prefers-reduced-motion:reduce){[data-glass-marquee],[data-glass-draw]{animation:none}[data-glass-in],[data-glass-letter]{animation:glass-fade .15s ease-out both}[data-glass-spin]{animation:glass-breathe 1.6s ease-in-out infinite}}
`;var Fo=new WeakSet;function Rr(t){let e=$t();if(!e||Fo.has(t))return;Fo.add(t);let n=new Map,r=0;e.drive(o=>{let s=!1,l=t.querySelectorAll("[data-glass-host]");for(let u of t.matches("[data-glass-host]")?[t,...l]:l){let i=u.getBoundingClientRect(),d=`${i.left.toFixed(2)}|${i.top.toFixed(2)}|${i.width.toFixed(2)}|${i.height.toFixed(2)}`;d!==n.get(u)&&(n.set(u,d),u.dispatchEvent(new Event("glass-measure")),s=!0)}return r=s?0:r+o,r<.25&&t.isConnected?!0:(Fo.delete(t),!1)})}function Go(){return wn("style",{href:"liquid-glass",precedence:"default",children:Do})}function Tr({material:t="clear",droplet:e="none",tint:n=.6,blur:r=0,backdrop:o,live:s=!1,slack:l=0,except:u,trigger:i,disabled:d=!1,swell:f=!0,pulse:m,pulseHold:x,pull:T=!0,restHeight:P,optics:L}){let _=Yt(null),B=Yt(e);B.current=e;let S=Math.max(0,typeof l=="number"?l:l.x??0),y=Math.max(0,typeof l=="number"?l:l.y??0),E=typeof l=="object"&&!!l.fixedWidth,p=Yt({tint:n,blur:r,optics:L,restHeight:P});p.current={tint:n,blur:r,optics:L,restHeight:P};let Y=Yt(null);gn(()=>Y.current?.(),[e,n,r,L,P]);let oe=Yt(null),ee=Yt(x);ee.current=x;let re=Yt(null),xe=Yt(e);gn(()=>{let N=xe.current;xe.current=e,N!==e&&N!=="none"&&e!=="none"&&re.current?.()},[e]);let Ge=Yt(m);return gn(()=>{Object.is(Ge.current,m)||(Ge.current=m,oe.current?.())},[m]),gn(()=>{let N=_.current,D=N?.parentElement,me=N?.getContext("2d"),$=d?null:$t();if(!N||!D||!me||!$)return;let U=t==="clear",H=0,J=0,q=!1,de=null,Pe=null,_e=[1,1,1],O=[[1,1,1],[1,1,1]],ae=null,Le=1,w=null,fe=!1,ve=1,Fe=!1,ke=!1,Ae=!1,Ye=!1,et=!1,A={canvas:document.createElement("canvas"),ctx:null,key:"",at:0,stale:!0,fill:"",size:"",lx:0,ly:0,sx:0,sy:0,pinned:[],painted:[],pins:[],rigid:!1,ex:0,ey:0,a:1,d:1,e:0,f:0,box:{left:0,top:0,right:0,bottom:0},read:"",scrolled:!1,timer:0,near:void 0},Et={x:0,v:0},Ke={x:0,v:0},Rt={x:0,v:0},we={x:1,v:0},Se={x:0,v:0},Ee=[],We=[],tt=(Te,Lt,it,lt)=>{let Tt=`${Lt.toFixed(1)}|${it.toFixed(3)}|${lt.toFixed(3)}`;if(We[Te]===Tt)return;We[Te]=Tt;let It=Ee[Te].el.style;It.setProperty("--glass-drop-x",`${Lt.toFixed(1)}px`),It.setProperty("--glass-drop-size",it.toFixed(3)),It.setProperty("--glass-drop-out",lt.toFixed(3))},zt=0,gt=0,Bt=[],bt=0,at=0,$e=0,C=!1,V=()=>{C=!1,Ye?(Ke.v+=lo.x,Rt.v+=lo.y):$e=vr},I=0,Z=0,le="",Ue="",ye="",Ze=Te=>{le!==Te&&(le=Te,Te?D.style.setProperty("--glass-bend",Te):D.style.removeProperty("--glass-bend"))},st=()=>1+2*La/Math.max(H,1),R={canvas:N,ctx:me,dirty:!0,visible:!1,button:f,pull:T&&f,grow:1,step:(Te,Lt)=>{if(Lt){Et.x=Ke.x=Rt.x=Et.v=Ke.v=Rt.v=0,Se.x=q&&B.current==="apart"?1:0,Se.v=0;for(let ze of Bt)ze.x=Se.x,ze.v=0;return bt=Se.x?0:1,Z=Ye?1:0,at=$e=I=0,C=!1,Ze(""),we.x=1,R.grow=1,ve!==1&&(R.dirty=!0),ve=1,!1}let it=at>0;at=Math.max(0,at-Te);let lt=$e>0;$e=Math.max(0,$e-Te);let Tt=Ye||it||lt?1:0,It=Ae||f&&R.held===!0||it,qt=It?Math.min(xr,st()):Tt?Math.min(Ca,st()):1,Jt=St(Et,It?1:0,Ft.press,Te),rn=St(Ke,Tt,Ft.hoverX,Te),Ut=St(Rt,Tt,Ft.hoverY,Te),ln=St(we,qt,Ft.press,Te),Vt=B.current==="apart"&&R.visible&&!Ae,vn=Ee.length>0,_t=q?St(Se,Vt?1:0,vn?Vt?Ft.budBody:Ft.budIn:Vt?Ft.dropletOut:Ft.dropletIn,Te):!1;gt=vn&&Vt?gt+Te:0;for(let ze=0;ze<Ee.length;ze++){let yt=Vt&&gt>=tn.wait+(ze?tn.lead+(ze-1)*tn.stagger:0);(St(Bt[ze]??={x:0,v:0},yt?1:0,yt?Ft.budOut:Ft.budIn,Te)||Vt&&!yt)&&(_t=!0)}bt=z(bt+(Vt?-1:1)*Te*12),C&&(Vt||Se.x<yr)&&V(),I=z(I+((it?1:0)-I)*Math.min(1,Te*(it?Zn.in:Zn.out))),!it&&I<.004&&(I=0),Z=z(Z+(Tt-Z)*Math.min(1,Te*(Tt>Z?Zn.even:Zn.back)));let Ot=I*Zn.amount*2*wr;Ze(I?`${(1+Ot*(Ke.x-Z)*J/Math.max(H,1)).toFixed(4)} ${(1+Ot*(Rt.x-Z)).toFixed(4)}`:""),R.grow=we.x;let yn=1-ve>.004;return ve=yn?ve+(1-ve)*Math.min(1,Te*14):1,Jt||rn||Ut||ln||_t||it||lt||C||I>0||yn||U&&s&&R.visible},lens:Te=>{if(Te){H=D.offsetWidth,J=D.offsetHeight;let Ce=getComputedStyle(D),rt=ge=>ge.endsWith("%")?Math.min(H,J)*parseFloat(ge)/100:parseFloat(ge)||0,ue=rt(Ce.borderTopLeftRadius);de=ue>=Math.min(H,J)/2-.5?null:ue;let ct=[ue,rt(Ce.borderTopRightRadius),rt(Ce.borderBottomRightRadius),rt(Ce.borderBottomLeftRadius)];Pe=de!==null&&ct.some(ge=>Math.abs(ge-ue)>.01)?ct:null;let At=q,dt=B.current==="none"?[]:[...D.children].filter(ge=>ge.hasAttribute("data-glass-drop"));q=dt.length>0,Ee=dt.length>1?dt.map(ge=>({x:ge.offsetLeft+D.clientLeft+ge.offsetWidth/2-H/2,y:ge.offsetTop+D.clientTop+ge.offsetHeight/2-J/2,r:ge.offsetWidth/2,el:ge})).sort((ge,Ht)=>ge.x-Ht.x).slice(0,4):[],We.length=0,zt=Ee.length?Math.max(0,H/2-(Ee[0].x-Ee[0].r-Math.max(0,Ee[1].x-Ee[1].r-Ee[0].x-Ee[0].r))):0,q!==At&&$.wake();let Dt=$.resolveColor(xn(D.parentElement));if(_e=[Dt[0],Dt[1],Dt[2]],U){let ge=p.current.optics,Ht=.2126*_e[0]+.7152*_e[1]+.0722*_e[2],wt=ge?.tintColor||getComputedStyle(D).getPropertyValue("--glass-tint").trim()||(Ht>.5?"":ge?.dark?.tintColor??""),pe=wt?$.resolveColor(wt):null,vt=pe?[pe[0],pe[1],pe[2]]:Ht>.5?[1,1,1]:[0,0,0],Re=.2126*vt[0]+.7152*vt[1]+.0722*vt[2]>.5?"light":"dark";D.dataset.glassTone!==Re&&(D.dataset.glassTone=Re),fe=Re==="dark",O=[vt,vt];let je=fe?{...ge,...ge?.dark}:ge,ht=je?.borderColor&&(je.borderAlpha??0)>0?$.resolveColor(je.borderColor):null;ae=ht?[[ht[0],ht[1],ht[2]],[ht[0],ht[1],ht[2]]]:null,Le=ht?z((je?.borderAlpha??0)*ht[3]):1;let qe=(je?.outlineAlpha??0)>0?$.resolveColor(je?.outlineColor||"#000000"):null;w=qe?{color:[qe[0],qe[1],qe[2]],alpha:z((je?.outlineAlpha??0)*qe[3])}:null,ve=1,ke=!0}else{let ge="glassReady"in D.dataset,Ht=D.style.transition;D.style.transition="none",ge&&delete D.dataset.glassReady;let wt=getComputedStyle(D),pe=$.resolveColor(wt.backgroundColor),vt=wt.borderTopStyle==="solid"&&parseFloat(wt.borderTopWidth)||0,Re=$.resolveColor(wt.borderTopColor),je=wt.backgroundImage!=="none"||wt.borderTopStyle!=="solid"&&wt.borderTopStyle!=="none";ge&&(D.dataset.glassReady="",getComputedStyle(D).backgroundColor),D.style.transition=Ht;let ht=Ln(_e,[pe[0],pe[1],pe[2]],pe[3]),qe=vt>0&&Re[3]>.02?Ln(ht,[Re[0],Re[1],Re[2]],Re[3]):null;Fe=je||pe[3]<.02&&!qe;let ft=ke?Ln(O[0],O[1],ve):ht,Vn=ke&&ae?Ln(ae[0],ae[1],ve):qe??ht,un=ke&&(ft.some((fn,Sn)=>Math.abs(fn-ht[Sn])>.004)||!!ae!=!!qe);O=[ft,ht],ae=qe?[Vn,qe]:null,ve=un?0:1,ke=!0,un&&$.wake()}}if(H<2||J<2)return null;if(Fe)return et&&(et=!1,delete D.dataset.glassReady),null;let Lt=z(Et.x,-.12,1.15),it=Math.max(.5,we.x),lt=Ie(1,Math.min(xr,st()),Lt)/it,Tt=J*wr/it,It=Ee.length>0,qt=q?z(Se.x,0,It?1.2:1.06):0,Jt=It?zt*qt:J*(1+Aa)*qt,rn=Math.max(1,p.current.restHeight??J),Ut=J/2*lt+Tt*Rt.x,ln=(H/2-J/2)*lt+Tt*Ie(Ke.x-Rt.x,Ke.x*.5,en(0,.15,qt)),Vt=It?Math.ceil((Ee[Ee.length-1].x-(H/2-zt))*tn.overshoot)+2:0,vn=Math.max(H/2*lt+Tt*Ke.x,!It&&qt>.001?ln+Ut:0),_t=R.pulled?.sx??1,Ot=R.pulled?.sy??1,yn=_t===1&&Ot===1?0:Math.max(H,J)<=Xe.smallUntil?Xe.smallStretchMax:Xe.stretchMax,ze=f?Math.ceil(Lo(J)/4)+3:0,yt=p.current.optics,qn=(yt?.shadow??1)>0,Dn=(f?34:34*.6)*Math.max(.05,yt?.shadowSoftness??1)*1.5,eo=((f?22:22*.5)*Math.max(0,yt?.shadowOffset??1)*1.6+Dn)/In,Gn=qn&&(yt?.shadowSoftness??1)>1?Math.ceil(rn*Dn/In)+8:0,zn=yt?.bendMode!=="bezel"?0:yt.bendDepth===void 0?Math.min(.3*Math.min(H,J),36):z(yt.bendDepth)*Math.min(H,J)/2,Mn=zn>0?{depth:zn,bend:(yt?.refraction??2)*.5*zn,zoom:yt?.zoom,split:.2*Math.max(0,yt?.dispersion??.6),shine:yt?.rimShine}:void 0,a=Mn&&Mn.bend<0?Math.ceil(-Mn.bend)+2:0,c=Math.max(8,Math.ceil(vn*(1+yn)-H/2+2),ze,Vt,Gn,a),v=Math.max(10,Math.ceil(Ut*(1+yn)-J/2+2),ze,Math.ceil(Gn/3),a),g=Math.max(qn?Math.round(rn*Math.max(.8,eo+.08)+4)+(Gn?8:0):v,a),h=v+(S>0||y>0?(Ao-(Math.ceil(J)+v+g)%Ao)%Ao:0),b=S>0&&!E?(Po-(Math.ceil(H)+2*c)%Po)%Po:0,M=`${c+H/2}px ${h+J/2}px`,G=_t===1&&Ot===1?"":`${(1/_t).toFixed(6)} ${(1/Ot).toFixed(6)}`;(G!==Ue||G&&M!==ye)&&(N.style.transformOrigin=ye=M,N.style.scale=Ue=G);let F=D.getBoundingClientRect(),X=z(Et.x),k=rn/In,ce=Ie(In*.42,62,X),ie=de===null?999:de*(Ut/(J/2)),j=Pe?Pe.map(Ce=>Ce*(Ut/(J/2))):void 0,{tint:De,blur:nt,optics:se}=p.current,Mt=Math.max(z(se?.light??1,0,3),1e-4),xt=J*.34*Ot*en(0,.15,qt)*(1-en(.8,1,qt)),ot=Math.hypot(Ut*Ot,Jt*lt*_t/2)-Ut*Ot,ut=It?Ee.flatMap((Ce,rt)=>{let ue=Math.min(Bt[rt]?.x??0,1+tn.overshoot),ct=Ie(tn.seed,1,en(0,Math.min(1,tn.grown+rt*tn.grownStep),ue)),At=Ie(Ie(Ee[0].x,Ce.x,z(tn.from)),Ce.x,ue);if(tt(rt,At-Ce.x,ct,z(ue)),ue<=.001)return[];let dt=rn*tn.softness*en(0,.15,ue)*(1-en(.8,1,ue));return[{x:At,y:Ce.y,r:Ce.r*ct,k:dt*(1-.6*bt)}]}):void 0;return{left:-c-D.clientLeft,top:-h-D.clientTop,width:H+2*c+b,height:J+h+g,unit:k,cx:c+H/2,cy:h+J/2,hx:((H/2-Jt/2)*lt+Tt*Ke.x)*_t,hy:Ut*Ot,radius:ie,corners:j,bodyX:-Jt/2*lt*_t,droplets:ut,droplet:!It&&qt>.001?{x:ln*_t,r:Ut*Ot,k:Ie(xt,Math.min(xt,4*ot),bt)}:void 0,bevel:(de===null?ce:Math.min(ce,ie/k*1.2))*Math.max(.05,se?.bevel??1),band:de===null||q?void 0:ce*.35*Math.max(.05,se?.bendDepth??1),shadow:.12*Ie(.55,1,X)*Math.max(0,se?.shadow??1)/Mt,shadowSoftness:34*Ie(.6,1,X)*Math.max(.05,se?.shadowSoftness??1),shadowOffset:22*Ie(.5,1,X)*Math.max(0,se?.shadowOffset??1),shadowFlush:se?.shadowFlush,strength:Mt,tune:se&&{rim:se.rim,rimWidth:se.rimWidth,fresnel:se.fresnel,inner:se.inner,reflection:se.reflection,caustic:se.caustic,mirror:se.mirror,bendCurve:se.bendCurve,bendDepth:se.bendDepth,saturation:se.saturation,frostEdge:se.frostEdge},color:Ln(O[0],O[1],ve),border:ae?Ln(ae[0],ae[1],ve):void 0,borderAlpha:U?Le:void 0,borderWidth:U?se?.borderWidth:void 0,outline:U&&w?{...w,width:Math.max(0,se?.outlineWidth??1)}:void 0,surface:_e,edgeClear:.2,cursorLight:se?.cursorLight??!0,pointerLight:!0,reflection:U?{height:rn,live:s,paint:(Ce,rt)=>{let ue=D.getBoundingClientRect(),ct={left:ue.left+(ue.width-H)/2-c,top:ue.top+(ue.height-J)/2-h,width:H+2*c+b,height:J+h+g};ao(Ce,(o?D.closest(o):null)??document.body,ct,rt,{skip:At=>At===D||At.hasAttribute("data-glass-skip")||!!u&&At.matches(u),onStale:K})}}:void 0,refraction:U?{paint:Ce=>{Ce.translate(c,h);let rt=br(_e),ue=rt!==A.fill;A.fill=rt,Ce.fillStyle=rt,Ce.fillRect(-c,-h,H+2*c+b,J+h+g);let ct=(o?D.closest(o):null)??document.body,At=D.getBoundingClientRect(),dt=At.left+(At.width-H)/2,Dt=At.top+(At.height-J)/2,ge=Ce.canvas,Ht=`${ge.width}:${ge.height}:${Math.round(dt*2)}:${Math.round(Dt*2)}:${Math.round(scrollX)}:${Math.round(scrollY)}`,wt=performance.now();A.ctx||(A.ctx=A.canvas.getContext("2d"));let pe={left:dt-c,top:Dt-h,right:dt+H+c,bottom:Dt+J+g},vt=dt-A.lx+scrollX-A.sx,Re=Dt-A.ly+scrollY-A.sy,je=A.pinned.filter(kt=>{let mt=kt.getBoundingClientRect();return mt.width>0&&mt.height>0&&mt.right>pe.left&&mt.left<pe.right&&mt.bottom>pe.top&&mt.top<pe.bottom}),ht=scrollX===A.sx&&scrollY===A.sy?je.every(kt=>A.painted.includes(kt)):A.rigid&&!je.length&&!A.pins.some(kt=>kt.right>vt-c&&kt.left<vt+H+c&&kt.bottom>Re-h&&kt.top<Re+J+g),qe=!s&&ht&&A.size===`${ge.width}:${ge.height}`&&Math.abs(vt)<.05&&Math.abs(Re)<.05,ft=Ce.getTransform(),Vn=Ht!==A.key,un=!s&&A.ex+A.ey>0&&ht&&ft.a===A.a&&ft.d===A.d&&vt-c>A.box.left-.05&&Re-h>A.box.top-.05&&vt+H+c<A.box.right+.05&&Re+J+g<A.box.bottom+.05,fn=A.scrolled;A.scrolled=!1,A.near!==R.near&&(A.near=R.near,A.stale=!0);let Sn=wt-A.at>(s?12:120),to=qe&&fn,Xt=!!A.ctx&&(A.stale||(un?ue:Vn&&!qe||Sn&&!to));if(clearTimeout(A.timer),A.timer=0,A.ctx&&Xt){A.stale=!1,A.key=Ht,A.at=wt,A.size=`${ge.width}:${ge.height}`,A.lx=dt,A.ly=Dt,A.sx=scrollX,A.sy=scrollY;let kt=s?0:S,mt=s?0:y,Rn=Math.round(kt*ft.a),Tn=Math.round(mt*ft.d);A.ex=Rn,A.ey=Tn,A.a=ft.a,A.d=ft.d,A.e=ft.e,A.f=ft.f,A.box={left:-c-kt,top:-h-mt,right:H+c+kt,bottom:J+g+mt};let Gt={left:pe.left-kt,top:pe.top-mt,right:pe.right+kt,bottom:pe.bottom+mt};(A.canvas.width!==ge.width+2*Rn||A.canvas.height!==ge.height+2*Tn)&&(A.canvas.width=ge.width+2*Rn,A.canvas.height=ge.height+2*Tn);let W=A.ctx;W.setTransform(1,0,0,1,0,0),W.clearRect(0,0,A.canvas.width,A.canvas.height),W.setTransform(ft.a,ft.b,ft.c,ft.d,ft.e+Rn,ft.f+Tn);let pt={pinned:[],touched:!1,loose:!1};kn(W,ct,{origin:{left:dt,top:Dt},region:Gt,pinnedIn:pe,skip:Qe=>Qe===D||Qe.hasAttribute("data-glass-skip")||!!R.near?.includes(Qe)||!!u&&Qe.matches(u),onStale:()=>{A.stale=!0,R.dirty=!0,$.wake()},found:pt}),A.pinned=pt.pinned,A.rigid=!pt.loose,A.painted=[],A.pins=[];for(let Qe of pt.touched?pt.pinned:[]){let Je=Qe.getBoundingClientRect();Je.width>0&&Je.height>0&&Je.right>pe.left&&Je.left<pe.right&&Je.bottom>pe.top&&Je.top<pe.bottom&&(A.painted.push(Qe),A.pins.push({left:Je.left-dt,top:Je.top-Dt,right:Je.right-dt,bottom:Je.bottom-Dt}))}}Ce.save(),Ce.setTransform(1,0,0,1,0,0);let He=un&&!Xt,an=He?-Math.round(A.ex+A.a*vt+A.e-ft.e):-A.ex,mn=He?-Math.round(A.ey+A.d*Re+A.f-ft.f):-A.ey;Ce.drawImage(A.canvas,an,mn),Ce.restore(),(He?!qe||!fn&&wt-A.at>uo.after:to&&Sn&&!Xt)&&Pa(kt=>A.timer=kt,()=>{A.stale=!0,R.repaint=!0,$.wake()});let Qt=`${ge.width}:${ge.height}:${an}:${mn}`,En=Qt!==A.read;return A.read=Qt,He&&En&&(Er=wt),Xt||ue||En},refract:Ie(44,37,X)*Math.max(0,se?.refraction??1),magnify:Math.max(0,se?.magnify??0),dispersion:Math.max(0,se?.dispersion??.12),blurCenter:Math.max(0,se?.clearBlur??.35),blurEdge:Math.max(0,se?.clearBlurEdge??2.2),frost:z(fe?se?.dark?.tint??De:De),blur:nt,blurMix:se?.frostMix,radial:se?.bendMode==="radial"?.065*Math.max(0,se?.refraction??1):void 0,bezel:Mn}:void 0,screenX:F.left+F.width/2,screenY:F.top+F.height/2,scale:F.width/Math.max(H*_t,.001)}},drawn:()=>{et||(et=!0,D.dataset.glassReady="")},lost:()=>{delete D.dataset.glassReady,R.grow=1}},te=()=>D.matches(":disabled, [aria-disabled='true']"),K=()=>{R.dirty=!0,$.wake()};Y.current=K,re.current=()=>{!f||D.matches(":disabled")||(q&&B.current==="merged"&&Se.x>=yr?C=!0:V(),K())},oe.current=()=>{!f||D.matches(":disabled")||(Ye&&(Ke.v+=lo.x,Rt.v+=lo.y),at=Math.max(0,ee.current??vr),$.light(R),K())},Bo.set(D,()=>{$.light(R),K()});let be=()=>Bo.delete(D),Be=()=>{!f||te()||(Ae=!0,$.wake())},Me=()=>{Ae=!1,$.wake()},he=Te=>{!f||Te.pointerType!=="mouse"||te()||(Ye=!0,K())},ne=()=>{Ae=!1,Ye=!1,K()},Q=(i?D.closest(i):null)??D;Q!==D&&(R.pressArea=Q),Q.addEventListener("pointerdown",Be),Q.addEventListener("pointerup",Me),Q.addEventListener("pointercancel",Me),Q.addEventListener("pointerenter",he),Q.addEventListener("pointerleave",ne);let Oe=new IntersectionObserver(([Te])=>{R.visible=Te.isIntersecting,K()});Oe.observe(D);let Ct=new ResizeObserver(K);Ct.observe(D),D.addEventListener("glass-measure",K);let nn=new MutationObserver(K);nn.observe(D,{childList:!0,attributes:!0,attributeFilter:["class","disabled","aria-pressed","aria-checked","aria-selected","aria-expanded","data-state"]});let on=Te=>{let Lt=Te.target instanceof Element?Te.target:null;if(!Lt)A.scrolled=!0;else if(Lt.contains(D))A.stale=!0;else{let it=Lt.getBoundingClientRect(),lt=N.getBoundingClientRect();if(!(it.right>lt.left&&it.left<lt.right&&it.bottom>lt.top&&it.top<lt.bottom))return}R.repaint=!0,$.wake()};return U&&addEventListener("scroll",on,{passive:!0,capture:!0}),$.add(R),()=>{$.remove(R),clearTimeout(A.timer),me.clearRect(0,0,N.width,N.height),Oe.disconnect(),Ct.disconnect(),D.removeEventListener("glass-measure",K),nn.disconnect(),removeEventListener("scroll",on,{capture:!0}),Q.removeEventListener("pointerdown",Be),Q.removeEventListener("pointerup",Me),Q.removeEventListener("pointercancel",Me),Q.removeEventListener("pointerenter",he),Q.removeEventListener("pointerleave",ne),delete D.dataset.glassReady,delete D.dataset.glassTone,D.style.removeProperty("--glass-bend");for(let Te of Ee)for(let Lt of["--glass-drop-x","--glass-drop-size","--glass-drop-out"])Te.el.style.removeProperty(Lt);N.style.scale="",Y.current=null,oe.current=null,re.current=null,be()}},[t,o,s,S,y,E,u,i,d,f,T]),io(_n,{children:[wn(Go,{}),wn("canvas",{ref:_,"aria-hidden":!0,style:{position:"absolute",zIndex:-1,maxWidth:"none",pointerEvents:"none",width:0,height:0}})]})}var zo=80,co=zo*1.35/120,Fa=.12,Ba=.35,Da=100,Ga=80;function kr(t,e,n){let r=getComputedStyle(t).borderTopLeftRadius;return r.endsWith("%")?Math.min(e,n)*parseFloat(r)/100:parseFloat(r)||0}var Cr=new WeakMap;function Lr(t,e,n,r,o,s,l,u){let i=Cr.get(e);i||Cr.set(e,i=new Map);let d=i.get(n);if(!d){let f=e.cloneNode(!0);f.removeAttribute("class"),f.setAttribute("xmlns","http://www.w3.org/2000/svg"),f.setAttribute("width",String(s)),f.setAttribute("height",String(l)),f.style.color=n,d=new Image,d.onload=u,d.src=`data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(f))}`,i.set(n,d)}d.complete&&d.naturalWidth&&t.drawImage(d,r,o,s,l)}var Ar=t=>!!t&&t!=="transparent"&&!/rgba\(.*,\s*0\)$/.test(t)&&!/\/\s*0\)$/.test(t);function za(t,e,n,r,o,s){let l=n.getBoundingClientRect(),u;try{u=Intl.getCanonicalLocales(document.documentElement.lang)[0]}catch{}let i=d=>{if(d instanceof HTMLCanvasElement||d.hasAttribute("data-glass-highlight"))return;let f=getComputedStyle(d);if(f.display==="none"||f.visibility==="hidden")return;let m=d.getBoundingClientRect(),x=m.left-l.left,T=m.top-l.top;if(d instanceof SVGSVGElement){if(m.width<1||m.height<1)return;Lr(t,d,o(f.color),x,T,m.width,m.height,s),Lr(e,d,r,x,T,m.width,m.height,s);return}if(f.display!=="contents"&&m.width>1&&m.height>1){let P=Math.min(parseFloat(f.borderTopLeftRadius)||0,m.width/2,m.height/2);Ar(f.backgroundColor)&&(t.beginPath(),t.roundRect(x,T,m.width,m.height,P),t.fillStyle=f.backgroundColor,t.fill());let L=parseFloat(f.borderTopWidth)||0;L>0&&f.borderTopStyle!=="none"&&Ar(f.borderTopColor)&&(t.beginPath(),t.roundRect(x+L/2,T+L/2,m.width-L,m.height-L,Math.max(0,P-L/2)),t.lineWidth=L,t.strokeStyle=f.borderTopColor,t.stroke())}for(let P of d.childNodes)if(P instanceof Element)i(P);else if(P.nodeType===Node.TEXT_NODE&&P.textContent?.trim()){let L=document.createRange();L.selectNodeContents(P);let _=L.getBoundingClientRect();if(_.width<1)continue;let B=P.textContent.trim(),S=f.textTransform==="uppercase"?B.toLocaleUpperCase(u):f.textTransform==="lowercase"?B.toLocaleLowerCase(u):B;for(let[y,E]of[[t,o(f.color)],[e,r]]){y.font=`${f.fontStyle} ${f.fontWeight} ${f.fontSize} ${f.fontFamily}`,y.letterSpacing=f.letterSpacing==="normal"?"0px":f.letterSpacing,y.textAlign="left",y.textBaseline="alphabetic";let p=y.measureText(S);y.fillStyle=E,y.fillText(S,_.left-l.left,_.top-l.top+(_.height-p.fontBoundingBoxAscent-p.fontBoundingBoxDescent)/2+p.fontBoundingBoxAscent)}}};i(n)}// Panel: use the same spring for vertical and horizontal selections.
const panelTravel={omega:21,zeta:.83},panelLift={omega:26,zeta:.76};
function Pr({value:t,orientation:e,disabled:n=!1}){let r=Yt(null),o=Yt(null);return gn(()=>{// Keep the previous location visible while the first GPU frame is prepared.
let hold;
function releaseHold(){hold?.cancel();hold=null}
function holdOrigin(from,to){
  releaseHold();
  const el=l.querySelector("[data-glass-highlight]");
  if(!el || !to.w || !to.h || !el.animate) return;
  const offset="translate("+(from.x-to.x)+"px,"+(from.y-to.y)+"px) scale("+(from.w/to.w)+","+(from.h/to.h)+")";
  hold=el.animate([{transform:offset},{transform:offset}],{duration:550});
}
let s=r.current,l=s?.parentElement,u=s?.getContext("2d"),i=n?null:$t();if(!s||!l||!u||!i)return;let d=window.matchMedia("(prefers-reduced-motion: reduce)"),f=null,m=!1,x=!1,T=!1,P=-1,L=!1,_=null,B=null,S=!1,y=!1,E=0,p=0,Y=null,oe=[0,0,0],ee=[1,1,1],re="white",xe=[1,1,1],Ge=C=>{let[V,I,Z]=C.map(le=>le<=.04045?le/12.92:((le+.055)/1.055)**2.4);return .2126*V+.7152*I+.0722*Z},N=C=>{let V=i.resolveColor(C),I=Ge([0,1,2].map(le=>Ie(xe[le],V[le],V[3]))),Z=Ge(xe);return(Math.max(I,Z)+.05)/(Math.min(I,Z)+.05)},D=C=>N(re)>=N(C)?re:C,me={x:0,v:0},$={x:0,v:0},U={x:0,v:0},H={x:0,v:0},J={x:0,v:0},q={x:0,v:0},de={x:1,v:0},Pe=C=>{me.x=C.x,$.x=C.y,U.x=C.w,H.x=C.h,J.x=C.r??Math.min(C.w,C.h)/2,me.v=$.v=U.v=H.v=J.v=0},_e=()=>[...l.querySelectorAll('[role="radio"], [role="tab"]')].map(C=>{let V=l.getBoundingClientRect(),I=C.getBoundingClientRect();return{el:C,x:I.left-V.left+I.width/2,y:I.top-V.top+I.height/2,w:I.width,h:I.height}}),O=C=>C.length>=2&&Math.min(...C.map(V=>V.x+V.w/2))>Math.max(...C.map(V=>V.x-V.w/2))&&Math.max(...C.map(V=>V.y))-Math.min(...C.map(V=>V.y))>.5,ae=()=>{if(e==="vertical"||e==="horizontal")x=e==="vertical";else{let C=l.getAttribute("aria-orientation")??l.getAttribute("data-orientation");x=C==="vertical"||C==="horizontal"?C==="vertical":O(_e())}l.style.touchAction=x?"pan-x":"pan-y"},Le=(C,V,I,Z,le)=>{if(x){let ye=I.map(Ze=>Ze.y);return{x:Z.x,y:z(V,Math.min(...ye),Math.max(...ye)),w:Z.w,h:Z.h,r:le}}let Ue=I.map(ye=>ye.x);return{x:z(C,Math.min(...Ue),Math.max(...Ue)),y:Z.y,w:Z.w,h:Z.h,r:le}},w=(C,V,I=_e())=>{let Z=x&&O(I),le=null,Ue=1/0;for(let ye of I){let Ze=x?Math.abs(ye.y-V)+(Z?0:Math.max(0,Math.abs(ye.x-C)-ye.w/2)*4):Math.abs(ye.x-C)+Math.abs(ye.y-V)*4;Ze<Ue&&(Ue=Ze,le=ye)}return le},fe=()=>{releaseHold();m=!1,q.x=q.v=0,S=y=!1,de.x=1,de.v=0,Y?.cancel(),Y=null,f&&Pe(f),delete l.dataset.glassMoving,delete l.dataset.glassTraveling,ke.dirty=!0,setTimeout(()=>{let C=l.querySelector("[data-glass-highlight]")?.parentElement;!m&&C&&(re=getComputedStyle(C).color)},400)},Fe=()=>{m||!f||(Pe(f),m=!0)},ke={canvas:s,ctx:u,dirty:!1,visible:!1,step:(C,V)=>{if(!m||!f)return!1;if(V)return fe(),!1;let I=f,Z=_!==null||B!==null;if(Z){let he=_e(),ne=_??me.x,Q=B??$.x,Oe=w(ne,Q,he);Oe&&he.length&&(I=Le(ne,Q,he,Oe,f.r))}else S&&(I={x:me.x,y:$.x,w:U.x,h:H.x,r:f.r});let le=Z?Ft.drag:panelTravel,Ue=St(me,I.x,le,C),ye=St($,I.y,le,C),Ze=St(U,I.w,le,C),st=St(H,I.h,le,C),R=I.r!==null&&St(J,I.r,le,C),te=!Z&&Math.hypot(me.x-I.x,$.x-I.y)>(x?f.h:f.w)*.06;let K=T||te||S;!K||y?delete l.dataset.glassTraveling:"glassMoving"in l.dataset&&(l.dataset.glassTraveling="");let be=St(q,K?1:0,panelLift,C),Be=St(de,y?0:1,Ft.press,C);if(y&&de.x<.02)return fe(),!1;let Me=Ue||ye||Ze||st||be||R||Be;return!Me&&!T&&!S&&!i.lit(ke)&&fe(),Me},lens:()=>{if(!m||!f)return null;let C=z(de.x,0,1.15);if(C<.02)return null;let V=z(q.x,-.12,1.15),I=z(q.x),Z=1-I,le=16,Ue=Math.max(f.h,H.x),ye=Math.round(Ue*.3+6),Ze=Math.round(Ue*1.1+8),st=l.getBoundingClientRect(),R=H.x/zo*C,// Stretch in the direction of motion, never past the outside of the track.
speed=Math.min(1,Math.abs(x?$.v:me.v)/Math.max(1,(x?H.x:U.x)*10)),
stretch=speed*.145, lift=V*.085,
te=1+lift+(x?stretch:-stretch*.35),
K=Math.min(U.x/2*(1+lift+(x?-stretch*.35:stretch))*C,Math.max(1,me.x-1),Math.max(1,st.width-me.x-1)),
be=Math.min(H.x/2*te*C,Math.max(1,$.x-1),Math.max(1,st.height-$.x-1)),
Be=Ie(zo*.42,62*co,I),Me=f.r===null,he=Me?999:Math.min(J.x*te*C,K,be);return{left:-le,top:-ye,width:l.offsetWidth+2*le,height:l.offsetHeight+ye+Ze,unit:R,cx:le+me.x,cy:ye+$.x,hx:K,hy:be,radius:he,bodyX:0,bevel:Me?Be:Math.min(Be,he/R*1.2),band:Me?void 0:Be*.35,shadow:.12*Ie(.55,1,I),shadowSoftness:34*co*Ie(.6,1,I),shadowOffset:22*co*Ie(.5,1,I),strength:I,color:oe,surface:ee,edgeClear:0,refraction:{paint:(ne,Q)=>{ne.translate(le,ye),Q.translate(le,ye),za(ne,Q,l,re,D,()=>{ke.dirty=!0,i.wake()})},// CSS pixels, bounded by the radius for small segmented controls.
bezel:{domLabels:true,depth:Math.min(8,be*.42),bend:1.1+5.2*I,zoom:1,split:.018*I,shine:.08+.24*I},
frost:1-.53*I},cursorLight:!0,pointerLight:!0,reflection:{height:Ue,paint:(ne,Q)=>{ao(ne,document.body,{left:st.left-le,top:st.top-ye,width:l.offsetWidth+2*le,height:l.offsetHeight+ye+Ze},Q,{skip:Oe=>Oe===s||Oe.hasAttribute("data-glass-skip"),onStale:()=>{ke.dirty=!0,i.wake()}})}},screenX:st.left+me.x,screenY:st.top+$.x}},drawn:()=>{releaseHold();!m||"glassMoving"in l.dataset||(l.dataset.glassMoving="",l.dataset.glassTraveling="")},lost:()=>{clearTimeout(E),clearTimeout(p),T=!1,P=-1,_=B=null,fe()}},Ae=()=>{let C=l.querySelector("[data-glass-highlight]"),V=C?.parentElement;if(!C||!V)return null;let I=l.getBoundingClientRect(),Z=V.getBoundingClientRect();if(Z.width<2||Z.height<2)return null;let le=i.resolveColor(getComputedStyle(C).backgroundColor);oe=[le[0],le[1],le[2]];// Transparent WebViews report a black or white root rather than native acrylic.
let Ue=i.resolveColor(getComputedStyle(l).getPropertyValue("--lens-base").trim()||xn(l.parentElement));ee=[Ue[0],Ue[1],Ue[2]];let ye=i.resolveColor(getComputedStyle(l).backgroundColor);xe=[Ie(Ue[0],ye[0],ye[3]),Ie(Ue[1],ye[1],ye[3]),Ie(Ue[2],ye[2],ye[3])];let Ze=getComputedStyle(V);m||(re=Ze.color);let st=kr(C,Z.width,Z.height);(Ze.overflowX!=="visible"||Ze.overflowY!=="visible")&&(st=Math.max(st,kr(V,Z.width,Z.height)));let R=Z.width,te=Z.height;return{x:Z.left-I.left+R/2,y:Z.top-I.top+te/2,w:R,h:te,r:st>=Math.min(R,te)/2-.5?null:st}},Ye=C=>{let V=re,I=f,Z=Ae();if(!(Z&&I&&Math.abs(Z.x-I.x)<.5&&Math.abs(Z.y-I.y)<.5&&Math.abs(Z.w-I.w)<.5&&Math.abs(Z.h-I.h)<.5&&Z.r===I.r)){if(S&&(S=y=!1,clearTimeout(p),Y?.cancel(),Y=null),!C||L||!Z||!I||!ke.visible||d.matches){f=Z,m&&!T&&fe();return}if(!m)holdOrigin(I,Z);re=V,Fe(),f=Z,i.wake()}};o.current=Ye,Ye(!1);let et=0,A=0,Et=!1,Ke=C=>C.clientX-l.getBoundingClientRect().left,Rt=C=>C.clientY-l.getBoundingClientRect().top,we=()=>{if(E=0,!T||m||!f||!ke.visible)return;let C=_e();if(!C.length)return;let V=_??et,I=B??A,Z=w(V,I,C);if(!Z)return;Pe(Le(V,I,C,Z,f.r)),de.x=de.v=0,q.x=1,q.v=0,S=m=!0,_=V,B=I;let le=l.querySelector("[data-glass-highlight]");Y=le?.animate([{opacity:getComputedStyle(le).opacity},{opacity:0}],{duration:140,easing:"ease-out",fill:"both"})??null,i.wake()},Se=()=>{p=0,!(!S||T)&&(y=!0,Y?.reverse(),i.wake())},Ee=C=>{if(C.pointerId!==P)return;let V=Ke(C),I=Rt(C);!Et&&Math.abs(x?I-A:V-et)<4||(Et=!0,x?B=I:_=V,E&&(clearTimeout(E),we()),i.wake())},We=C=>{if(C.pointerId===P){if(P=-1,removeEventListener("pointermove",Ee),removeEventListener("pointerup",We),removeEventListener("pointercancel",We),clearTimeout(E),E=0,T=!1,Et&&(_!==null||B!==null)&&C.type==="pointerup"){let V=w(_??me.x,B??$.x);V&&!V.el.querySelector("[data-glass-highlight]")?(V.el.dispatchEvent(new MouseEvent("mousedown",{bubbles:!0,cancelable:!0,button:0})),V.el.click()):S=!1}S&&(C.type==="pointercancel"?Se():p=window.setTimeout(Se,Ga)),_=B=null,i.wake()}},tt=C=>{if(L=!1,C.button!==0||P!==-1||d.matches||!f||!ke.visible)return;let V=C.target instanceof Element?C.target.closest('[role="radio"], [role="tab"]'):null;if(!V)return;clearTimeout(E),clearTimeout(p),y&&fe(),ae(),T=!0,P=C.pointerId,Et=!1,et=Ke(C),A=Rt(C),!m&&!V.querySelector("[data-glass-highlight]")&&!V.matches(':disabled, [aria-disabled="true"], [data-disabled]')?E=window.setTimeout(we,Da):Fe(),addEventListener("pointermove",Ee),addEventListener("pointerup",We),addEventListener("pointercancel",We),i.wake()},zt=()=>{L=!0},gt=C=>{P!==-1&&C.preventDefault()};l.addEventListener("pointerdown",tt),l.addEventListener("keydown",zt,{capture:!0}),l.addEventListener("dragstart",gt);let Bt=l.style.touchAction;ae();let bt=new MutationObserver(()=>ae());bt.observe(l,{attributes:!0,attributeFilter:["aria-orientation","data-orientation"]});let at=new IntersectionObserver(([C])=>{ke.visible=C.isIntersecting});at.observe(l);let $e=new ResizeObserver(()=>{ae(),m||Ye(!1)});return $e.observe(l),i.add(ke),()=>{i.remove(ke),u.clearRect(0,0,s.width,s.height),at.disconnect(),$e.disconnect(),bt.disconnect(),l.removeEventListener("pointerdown",tt),l.removeEventListener("keydown",zt,{capture:!0}),l.removeEventListener("dragstart",gt),removeEventListener("pointermove",Ee),removeEventListener("pointerup",We),removeEventListener("pointercancel",We),clearTimeout(E),clearTimeout(p),Y?.cancel(),l.style.touchAction=Bt,o.current=null,delete l.dataset.glassMoving,delete l.dataset.glassTraveling;releaseHold()}},[n,e]),gn(()=>{o.current?.(!0)},[t]),io(_n,{children:[wn(Go,{}),wn("canvas",{ref:r,"aria-hidden":!0,style:{position:"absolute",zIndex:0,maxWidth:"none",pointerEvents:"none",width:0,height:0}})]})}var Ve={span:420,reach:1.15,in:360,release:220,run:1100,ramp:140,ringIn:120,peek:.08,tight:28,pull:.16,falloff:.45,haze:16,crest:22,trough:8,wake:14,split:2},_a=120,Oa=`#version 300 es
in vec2 aPos;
out vec2 vUV;
void main() {
  vUV = aPos * 0.5 + 0.5;
  vUV.y = 1.0 - vUV.y;
  gl_Position = vec4(aPos, 0.0, 1.0);
}`,Na=`#version 300 es
precision highp float;
in vec2 vUV;
out vec4 outColor;
uniform sampler2D uPage;
uniform vec2  uRes;     // the field, CSS px
uniform float uDpr;
uniform vec2  uO;       // the point, CSS px from the field's top left
uniform float uSpan;    // the length the lean is measured by, CSS px
uniform float uReach;   // where the field ends, CSS px from the point
uniform float uScale;   // 0..1, how hard the page moves, by the span
uniform float uGather;  // 0..1, pull towards the point (a lean its caller drives: up to 2)
uniform float uHaze;    // 0..1, how much the gather softens
uniform float uFront;   // the crest, CSS px from the point
uniform float uWidth;   // crest half-width, CSS px
uniform float uRing;    // 0..1, ripple strength (fades as it travels)
uniform vec2  uLean;    // the pull at the point, and the share of the span it fades over
uniform vec4  uWave;    // the haze, the crest, the trough and the wake, CSS px
uniform float uSplit;   // how far apart the colours are read at the crest, CSS px
uniform vec4  uKeep;    // what is left as it is: its centre and its half size, CSS px (no size: nothing is)
uniform float uKeepR;   // its corner radius, CSS px

vec4 page(vec2 p, float lod) {
  return textureLod(uPage, clamp(p / uRes, vec2(0.0), vec2(1.0)), lod);
}

vec4 soft(vec2 p, float r) {
  if (r < 0.4) return page(p, 0.0);
  float lod = max(0.0, log2(r * uDpr / 5.0));
  vec4 acc = page(p, lod);
  for (int i = 1; i < 16; i++) {
    float fi = float(i);
    float a = fi * 2.39996;
    acc += page(p + vec2(cos(a), sin(a)) * sqrt(fi / 16.0) * r, lod);
  }
  return acc / 16.0;
}

void main() {
  vec2 px = vUV * uRes;
  vec2 d = px - uO;
  float dist = length(d);
  vec2 dir = dist > 0.001 ? d / dist : vec2(0.0);
  // The field ends where nothing is moved any more: past it the page itself shows.
  float within = 1.0 - smoothstep(0.6 * uReach, uReach, dist);

  // Gather: read further out near the point, so the page there is drawn in towards it. The
  // softening rings it: the point is where something is about to stand, and the blur comes in around it.
  float near = exp(-dist / (uLean.y * uSpan));
  vec2 move = d * uGather * uLean.x * near;
  float blur = uHaze * uWave.x * uScale * near * near * smoothstep(48.0, 48.0 + 0.22 * uSpan, dist);

  // The crest pushes the page on as it passes and a weaker trough behind it pulls back, so the
  // surface ripples and springs flat. It runs out of the point, every way alike.
  float u = (dist - uFront) / uWidth;
  float crest = exp(-u * u);
  float trough = exp(-pow((u + 2.6) / 1.4, 2.0));
  move -= dir * (crest * uWave.y - trough * uWave.z) * uRing * uScale;
  // Heaviest just behind the crest, easing out ahead of it and over a longer run behind.
  blur += uWave.w * uScale * uRing * exp(-pow((u * 0.5 + 0.2) / 0.9, 2.0));

  move *= within;
  blur *= within;

  // The picture shows only where it differs from the page under it.
  float shown = smoothstep(0.2, 1.2, length(move) + blur);
  // What was pressed is left as it is, live: the page leans in around it.
  if (uKeep.z > 0.0) {
    vec2 q = abs(px - uKeep.xy) - uKeep.zw + uKeepR;
    shown *= smoothstep(-0.5, 0.5, length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - uKeepR);
  }
  // Where it does not show, the picture is not read at all. (Only this: the lines above stay as
  // they are written. Keeping the ripple's own lines for when a ripple runs would spare three
  // exponentials a pixel, and the compiler then rounds one value in two million another way.)
  if (shown <= 0.0) {
    outColor = vec4(0.0);
    return;
  }

  vec2 sp = px + move;
  vec4 col = soft(sp, blur);

  // A hairline of colour either side of the crest, as soft as the page around it.
  float split = crest * uRing * uSplit * uScale * within;
  if (split > 0.3) {
    float lod = max(0.0, log2(blur * uDpr / 5.0));
    col.r = page(sp + dir * split, lod).r;
    col.b = page(sp - dir * split, lod).b;
  }

  outColor = vec4(col.rgb * shown, shown);
}`,ho=.19;function Wa(t,e,n,r){let o=u=>u*t*Math.exp(-u/n)+e*Math.exp(-2*u/n);if(t*n/Math.E+e*Math.exp(-96/n)<ho)return 0;if(o(r)>=ho)return r;let s=Math.min(n,r);if(o(s)<ho)return s;let l=r;for(let u=0;u<24;u++){let i=(s+l)/2;o(i)>=ho?s=i:l=i}return l}var Un;function Br(){if(Un!==void 0)return Un;Un=null;let t=document.createElement("canvas"),e=t.getContext("webgl2",{alpha:!0,premultipliedAlpha:!0,antialias:!1}),n=document.createElement("canvas"),r=n.getContext("2d");if(!e||!r)return null;let o=(f,m)=>{let x=e.createShader(f);return x?(e.shaderSource(x,m),e.compileShader(x),x):null},s=o(e.VERTEX_SHADER,Oa),l=o(e.FRAGMENT_SHADER,Na),u=e.createProgram();if(!s||!l||!u)return null;if(e.attachShader(u,s),e.attachShader(u,l),e.linkProgram(u),!e.getProgramParameter(u,e.LINK_STATUS)){for(let f of[s,l])e.getShaderParameter(f,e.COMPILE_STATUS)||console.warn("[liquid-glass] gather shader failed to compile",e.getShaderInfoLog(f));return null}e.useProgram(u),e.bindBuffer(e.ARRAY_BUFFER,e.createBuffer()),e.bufferData(e.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),e.STATIC_DRAW);let i=e.getAttribLocation(u,"aPos");e.enableVertexAttribArray(i),e.vertexAttribPointer(i,2,e.FLOAT,!1,0,0),e.uniform1i(e.getUniformLocation(u,"uPage"),0);let d={};for(let f of["uRes","uDpr","uO","uSpan","uReach","uScale","uGather","uHaze","uFront","uWidth","uRing","uLean","uWave","uSplit","uKeep","uKeepR"])d[f]=e.getUniformLocation(u,f);return t.setAttribute("aria-hidden","true"),t.setAttribute("data-glass-skip",""),t.setAttribute("data-glass-gather",""),t.style.cssText="position:fixed;z-index:2147482999;pointer-events:none;margin:0",t.addEventListener("webglcontextlost",()=>{An?.end(),Un=null}),Un={canvas:t,gl:e,at:d,tex:null,tw:0,th:0,picture:n,ctx:r},Un}var An=null,_o=t=>t*t*(3-2*t);function Oo(t,e,n,r){if(!No())return null;let o=$t(),s=Br();if(!o||!s)return null;let{canvas:l,gl:u,at:i,picture:d,ctx:f}=s,m=Math.max(120,e.span??Ve.span),x=m*Ve.reach,T=Math.max(0,Math.floor(t.x-x)),P=Math.max(0,Math.ceil(e.above??0),Math.floor(t.y-x)),L=Math.min(innerWidth,Math.ceil(t.x+x)),_=Math.min(innerHeight,Math.ceil(t.y+x)),B=L-T,S=_-P;if(B<8||S<8)return null;let y=Math.min(2,devicePixelRatio||1),E=An?.gather??0;An?.end();let p=w=>w.hasAttribute("data-glass-skip")||!!e.skip?.(w),Y=!1,oe=()=>{Y=!1,f.setTransform(y,0,0,y,0,0),f.fillStyle=xn(document.body),f.fillRect(0,0,B,S),kn(f,document.body,{origin:{left:T,top:P},region:{left:T,top:P,right:L,bottom:_},skip:p,onStale:()=>{Y=!0}}),u.texSubImage2D(u.TEXTURE_2D,0,0,0,u.RGBA,u.UNSIGNED_BYTE,d),u.generateMipmap(u.TEXTURE_2D)},ee=()=>document.getAnimations().some(w=>{if(w.playState!=="running")return!1;let fe=w.effect?.target;if(!fe)return!1;for(let Fe=fe;Fe;Fe=Fe.parentElement)if(p(Fe))return!1;let ve=fe.getBoundingClientRect();return ve.width>0&&ve.height>0&&ve.right>T&&ve.left<L&&ve.bottom>P&&ve.top<_});d.width=Math.round(B*y),d.height=Math.round(S*y),l.width=d.width,l.height=d.height,l.style.left=`${T}px`,l.style.top=`${P}px`,l.style.width=`${B}px`,l.style.height=`${S}px`,u.viewport(0,0,l.width,l.height),u.activeTexture(u.TEXTURE0),!s.tex||s.tw!==d.width||s.th!==d.height?(s.tex&&u.deleteTexture(s.tex),s.tex=u.createTexture(),u.bindTexture(u.TEXTURE_2D,s.tex),u.texParameteri(u.TEXTURE_2D,u.TEXTURE_WRAP_S,u.CLAMP_TO_EDGE),u.texParameteri(u.TEXTURE_2D,u.TEXTURE_WRAP_T,u.CLAMP_TO_EDGE),u.texParameteri(u.TEXTURE_2D,u.TEXTURE_MAG_FILTER,u.LINEAR),u.texParameteri(u.TEXTURE_2D,u.TEXTURE_MIN_FILTER,u.LINEAR_MIPMAP_LINEAR),u.texStorage2D(u.TEXTURE_2D,Math.floor(Math.log2(Math.max(d.width,d.height)))+1,u.RGBA8,d.width,d.height),s.tw=d.width,s.th=d.height):u.bindTexture(u.TEXTURE_2D,s.tex),oe();let re=performance.now(),xe=z(m/600,.25,1),Ge=.5*x/Math.sqrt(Ve.tight);u.uniform2f(i.uRes,B,S),u.uniform1f(i.uDpr,y),u.uniform2f(i.uO,t.x-T,t.y-P),u.uniform1f(i.uSpan,m),u.uniform1f(i.uReach,x),u.uniform1f(i.uScale,xe),u.uniform1f(i.uWidth,Ge);let N=Ve.pull,D=Ve.falloff*m,me=(e.haze??Ve.haze)*xe;u.uniform2f(i.uLean,N,Ve.falloff),u.uniform4f(i.uWave,e.haze??Ve.haze,Ve.crest,Ve.trough,Ve.wake),u.uniform1f(i.uSplit,Ve.split);let $=e.keep&&parseFloat(getComputedStyle(e.keep).borderTopLeftRadius)||0,U="",H=()=>{let w=e.keep?.getBoundingClientRect(),fe=w?`${w.left},${w.top},${w.width},${w.height}`:"";!w||fe===U||(U=fe,u.uniform4f(i.uKeep,w.left+w.width/2-T,w.top+w.height/2-P,w.width/2,w.height/2),u.uniform1f(i.uKeepR,Math.min(w.width/2,w.height/2,$)))};u.uniform4f(i.uKeep,0,0,0,0),u.uniform1f(i.uKeepR,0),H();let J=performance.now(),q=!1,de=()=>{},Pe=()=>{q||(q=!0,de(),removeEventListener("scroll",_e,{capture:!0}),removeEventListener("resize",Pe),l.remove(),An===O&&(An=null))},_e=()=>{r?.()||Pe()},O={end:Pe,gather:E};An=O;let ae=!0,Le=()=>{if(q)return!1;let w=performance.now();r?.()||(Y?oe():w-re>=_a&&(re=w,ee()&&oe())),e.keep?.isConnected&&!r?.()&&H();let fe=n(w-J,E,x);if(!fe)return Pe(),!1;O.gather=fe.gather;let ve=fe.ring>0?x:Wa(Math.abs(fe.gather)*N,Math.abs(fe.haze)*me,D,x);if(ve<=0)return ae||(ae=!0,u.clearColor(0,0,0,0),u.clear(u.COLOR_BUFFER_BIT)),!0;ae=!1,u.uniform1f(i.uGather,fe.gather),u.uniform1f(i.uHaze,fe.haze),u.uniform1f(i.uFront,fe.front),u.uniform1f(i.uRing,fe.ring),u.clearColor(0,0,0,0),u.clear(u.COLOR_BUFFER_BIT);let Fe=Math.max(0,Math.floor((t.x-T-ve-1)*y)),ke=Math.min(l.width,Math.ceil((t.x-T+ve+1)*y)),Ae=Math.max(0,Math.floor((t.y-P-ve-1)*y)),Ye=Math.min(l.height,Math.ceil((t.y-P+ve+1)*y)),et=ke-Fe<l.width||Ye-Ae<l.height;return et&&(u.enable(u.SCISSOR_TEST),u.scissor(Fe,l.height-Ye,Math.max(0,ke-Fe),Math.max(0,Ye-Ae))),u.drawArrays(u.TRIANGLES,0,3),et&&u.disable(u.SCISSOR_TEST),!0};return addEventListener("scroll",_e,{capture:!0,passive:!0}),addEventListener("resize",Pe),u.clearColor(0,0,0,0),u.clear(u.COLOR_BUFFER_BIT),document.body.appendChild(l),de=o.drive(Le),{end:Pe,canvas:l}}function No(){return typeof window>"u"||document.hidden||matchMedia("(prefers-reduced-motion: reduce)").matches?!1:!!$t()&&!!Br()}function Dr(t,e={}){let n=1,r=Oo(t,e,(o,s,l)=>{if(o<Ve.in){let x=o/Ve.in;return n=s+(1-s)*_o(x)*x,{gather:n,haze:n,front:0,ring:0}}let u=o-Ve.in,i=z(u/Ve.run);if(i>=1)return null;let d=n*Math.max(0,1-u/Ve.release)**2,f=(Ve.peek+(1-Ve.peek)*(1-(1-i)**2.4))*l,m=(1-i)**1.2*_o(z(u/Ve.ramp))*_o(z(u/Ve.ringIn));return{gather:d,haze:d,front:f,ring:m}});return r&&r.end}function Gr(t,e={}){An||Oo(t,e,()=>null)?.end()}var Fr=2;function zr(t,e={}){let n=0,r=0,o=0,s=0,l=!1,u=Oo(t,e,(i,d,f)=>({gather:n,haze:r,front:o*f,ring:s}),()=>l);return u&&{lean:(i,d=i)=>{n=z(i,0,Fr),r=z(d)},ripple:(i,d)=>{o=z(i),s=z(d,0,Fr)},still:()=>{l=!0},end:u.end,canvas:u.canvas}}var _r={colorful:{colors:[[255,201,21],[126,196,255],[180,40,230],[235,100,160],[255,176,122],[154,160,255],[127,217,238]],ahead:[255,122,182],behind:[90,190,255]},green:{colors:[[53,186,0],[140,235,90],[0,196,110],[190,250,130],[40,160,60],[110,225,160],[90,210,40]],ahead:[196,255,120],behind:[0,150,70]},ocean:{colors:[[40,120,255],[90,200,255],[20,80,200],[120,230,240],[60,150,255],[150,180,255],[0,180,220]],ahead:[150,230,255],behind:[30,70,220]},sunset:{colors:[[255,140,60],[255,90,120],[255,200,80],[240,70,90],[255,170,120],[220,90,200],[255,120,80]],ahead:[255,220,120],behind:[200,60,160]},mono:{colors:[[240,240,245],[200,205,215],[255,255,255],[170,175,190],[225,228,235],[190,195,205],[245,245,250]],ahead:[255,255,255],behind:[160,165,180]}};function Wr(t){let e={type:t,anticipation:.5,travel:2.28,launchGap:0,linger:-.35,rimFade:3.03,returnSpeed:1.45,pull:24,inhale:56,gatherGlow:.33,gatherDots:1,amplitude:34,lensWidth:150,aberration:.78,swell:22,blur:18,blurAhead:90,blurBehind:240,lead:130,tail:300,strength:.92,rimWidth:14,rimUnevenness:1,rimStrength:.82,rimSoftness:343,cornerRadius:62,rimPulse:.6,hairlineWidth:1.5,hairlineOpacity:.9,hairlineWhite:.95,hairlineLinger:.47,hairlineFade:3,orientation:.5,particleCount:64,particleSize:1.8,particleReach:150,particleFlight:30,particleGap:24,particleLife:2.19,particleSpread:1,palette:_r.colorful};return t!=="center"?e:{...e,anticipation:.25,travel:3.43,rimFade:2.51,hairlineLinger:.96,strength:.6,rimStrength:.6,aberration:0,gatherGlow:0,gatherDots:0,particleCount:89,particleLife:3.93,particleSpread:.64,palette:_r.green,cornerRadius:48,pull:14.4,inhale:33.6,amplitude:20.4,lensWidth:90,swell:13.2,blur:10.8,blurAhead:54,blurBehind:144,lead:78,tail:180,rimSoftness:205.8,particleReach:90,particleFlight:18,particleGap:11}}function Io(t){return t.anticipation+Math.max(t.travel*.6,t.linger+t.rimFade,t.linger+t.hairlineLinger+t.hairlineFade,t.particleLife)}function Uo(t,e,n,r){let o=(s,l,u)=>{let i=1-s;return 3*i*i*s*l+3*i*s*s*u+s*s*s};return s=>{if(s<=0)return 0;if(s>=1)return 1;let l=0,u=1;for(let i=0;i<24;i++){let d=(l+u)/2;o(d,t,n)<s?l=d:u=d}return o((l+u)/2,e,r)}}var Ir=Uo(.22,1,.36,1),Jn=[.22,1,.36,1],Or=Ir;function Ia(t){let e=t.easeX1??.22,n=t.easeY1??1,r=t.easeX2??.36,o=t.easeY2??1;return e===.22&&n===1&&r===.36&&o===1?Ir:((e!==Jn[0]||n!==Jn[1]||r!==Jn[2]||o!==Jn[3])&&(Jn=[e,n,r,o],Or=Uo(Math.min(Math.max(e,0),1),n,Math.min(Math.max(r,0),1),o)),Or)}var Nr=Uo(.42,0,.58,1),Wt=(t,e,n)=>{let r=Math.min(Math.max((n-t)/(e-t),0),1);return r*r*(3-2*r)};function Ho(){return{ox:0,oy:0,tilt:0,spine:0,radius:0,moved:0,squash:1,time:0,energy:0,swell:0,width:0,height:0,gravity:0,glow:0,clearRadius:0,hairClearRadius:0,rim:0,sparkle:0,flying:0,launched:!1,hasCleared:!1,ring:!1,sideways:!1,hold:0}}var Hn=60,Ua=1.4,Ha=.22,Xa=.5,$a=100,qa=.45,Va=.2,Ya=.55;function Ur(t,e,n,r,o,s,l){let u=Io(o),i=Math.min(Math.max(t,0),1)*u,d=i-o.anticipation,f=Wt(0,Math.max(o.anticipation,.001),i),m=Math.min(Math.max(d/o.travel,0),1),x=Ia(o)(m),T=o.type==="center",P=o.type==="horizontal",L=T?1:Ua,_=e.x+e.w/2,B=e.y+e.h/2,S=Math.min(e.w,e.h)/2,y=P?e.h:e.w,E=T?0:Math.max(0,y/2-S),p=P?Math.PI/2:0,Y=Math.cos(p),oe=Math.sin(p),ee=0;if(!T&&s){let Le=P?s.y-B:s.x-_;ee=Math.min(Math.max(Le/Math.max(y/2,1),-1),1)}let re=ee*y/2*o.orientation,xe=ee*o.orientation*qa,Ge=p+xe,N=Wt(0,.45,x),D=Math.cos(Ge),me=Math.sin(Ge),$=0;for(let Le=0;Le<4;Le++){let w=(Le&1?n:0)-_-re*Y,fe=(Le&2?r:0)-B-re*oe;$=Math.max($,Math.hypot((D*w+me*fe)*L,-me*w+D*fe))}let U=$+(o.swell+Hn)*L,H=1-Wt(Va,Ya,m),J=S+Math.max(o.launchGap,0),q=d<0?J+o.inhale*(1-f):J+(U+$a-J)*x,de=Math.min(Xa*Math.max(o.gatherGlow,0),1),Pe=S-o.rimSoftness,_e=$+(o.rimSoftness+o.swell)*L,O=l??Ho(),ae=Wt(0,.1,x);return O.ox=_+re*ae*Y,O.oy=B+re*ae*oe,O.tilt=p+xe*ae,O.spine=E*(1-N),O.radius=q,O.moved=x,O.squash=1+(L-1)*Wt(0,.5,x),O.time=i,O.energy=Wt(0,.05,m)*H,O.swell=o.swell*Wt(0,.3,x),O.width=n,O.height=r,O.gravity=o.pull*f*(1-Wt(0,Ha,d)),O.glow=d<0?de*f:(de+(1-de)*Wt(0,.07,m))*H,O.clearRadius=Pe+(_e-Pe)*Nr((d-o.linger)/Math.max(o.rimFade,.01)),O.hairClearRadius=Pe+(_e-Pe)*Nr((d-o.linger-o.hairlineLinger)/Math.max(o.hairlineFade,.01)),O.rim=o.rimStrength*Wt(0,.1,m)*(1-Wt(.9,1,i/u)),O.sparkle=Wt(0,Math.max(o.anticipation,.001)*.35,i),O.flying=Math.max(d,0),O.launched=d>0,O.hasCleared=q>U,O.ring=T,O.sideways=P,O.hold=T?S:0,O}var Pn=7,ja=new Float32Array(Pn*3),Wo=(t,e,n)=>{let r=Math.sin(t*e+n)*43758.5453;return r-Math.floor(r)};function Hr(t,e,n,r,o){let s=Math.max(e/2-r,0),l=Math.max(n/2-r,0),u=4*(s+l+.5*Math.PI*r),i=ja;for(let d=0;d<Pn;d++){let f=Wo(d,12.9898,1.3),m=Wo(d,78.233,4.1),x=Wo(d,39.425,2.7),T=u*(d+.35*f)/Pn+t*(-22+44*m)*(1+2*o),P=u/Pn*(.2+.25*x),L=(.25+.3*o)*Math.sin(t*(1.1+1.2*f)*(1+o)+d*2.4);i[d*3]=T,i[d*3+1]=P,i[d*3+2]=(.2+2.6*m)*(1+L)}return i}var Ka=.22,Za=.3,fo=(t,e,n)=>{let r=Math.sin(t*12.9898+e*78.233+n*37.719)*43758.5453;return r-Math.floor(r)};function Xr(t){let e=[];for(let n=0;n<Math.round(t.particleCount);n++){let r=n+1,o=l=>r*l%1,s=o(.5497004779);e.push({index:r,column:(o(.7548776662)*2-1)*.92,heading:o(.7548776662)*2*Math.PI,pace:.35+.72*Math.sqrt(o(.8191725134)),drift:15+50*o(.6710436067),sway:3+11*o(.4142135624),swayRate:2.5+3.5*o(.7320508076),twinkleRate:8+12*o(.2360679775),phase:o(.6180339887)*2*Math.PI,life:t.particleLife*(.4+.6*o(.6457513111)),size:t.particleSize*(.55+.45*s*s),brightness:.3+.7*o(.6055512755),hop:.16+.14*o(.1231056256),hopOffset:o(.472135955)})}return e}function $r(t,e,n,r,o={x:0,y:0,a:0}){let s=.5+.5*Math.sin(e.time*t.twinkleRate+t.phase),l=t.brightness*(.7+.3*s),u=Math.min(Math.max(r.particleSpread,0),1),i=n.x+n.w/2,d=n.y+n.h/2;if(!e.launched){let y=e.time/t.hop+t.hopOffset,E=Math.floor(y),p=y-E,Y=Wt(0,.25,p)*(1-Wt(.55,1,p)),oe=1-Wt(r.anticipation*.75,r.anticipation,e.time),ee=e.sparkle*Y*oe*l*r.gatherDots;if(e.ring){let O=fo(t.index,E,1)*2*Math.PI,ae=Math.min(n.w,n.h)/2+r.particleGap+r.particleFlight,w=ae+Math.max(r.particleReach-ae,0)*fo(t.index,E,2)-r.particleFlight*p*p;return o.x=i+Math.cos(O)*w,o.y=d+Math.sin(O)*w,o.a=ee,o}let re=(e.sideways?n.h:n.w)/2,xe=(e.sideways?n.w:n.h)/2,Ge=(fo(t.index,E,1)*2-1)*(re+24),N=r.particleGap+r.particleFlight,D=N+Math.max(r.particleReach-N,0)*fo(t.index,E,2),me=Math.min(n.w,n.h)/2,$=xe+D,U=Math.min(Math.max(Ge,-re+me),re-me),H=e.sideways?i+$:i+Ge,J=e.sideways?d+Ge:d-$,q=(e.sideways?i+xe:i+U)-H,de=(e.sideways?d+U:d-xe)-J,Pe=Math.max(Math.hypot(q,de),1),_e=r.particleFlight*p*p;return o.x=H+q/Pe*_e,o.y=J+de/Pe*_e,o.a=ee,o}let m=(1-Wt(t.life*.55,t.life,e.flying))*l,x=t.sway*Math.sin(t.swayRate*e.flying+t.phase)*Math.min(e.flying/.25,1);if(e.ring){let y=Math.min(n.w,n.h)/2,E=y+((e.radius-y)*t.pace+t.drift*e.flying)*u,p=Math.cos(t.heading),Y=Math.sin(t.heading);return o.x=e.ox+p*E-Y*x,o.y=e.oy+Y*E+p*x,o.a=m,o}let T=Math.min(n.w,n.h)/2,P=1+Ka*e.moved*t.pace*u,L=t.column*(e.sideways?n.h:n.w)/2*P+x,_=(T+(e.radius-T)*t.pace*u)*(1-Za*t.column*t.column)+t.drift*e.flying*u,B=Math.cos(e.tilt),S=Math.sin(e.tilt);return o.x=e.ox+B*L+S*_,o.y=e.oy+S*L-B*_,o.a=m,o}function mo(t){let e=i=>{let d=i/255;return d<=.04045?d/12.92:Math.pow((d+.055)/1.055,2.4)},[n,r,o]=[e(t[0]),e(t[1]),e(t[2])],s=Math.cbrt(.4122214708*n+.5363325363*r+.0514459929*o),l=Math.cbrt(.2119034982*n+.6806995451*r+.1073969566*o),u=Math.cbrt(.0883024619*n+.2817188376*r+.6299787005*o);return[.2104542553*s+.793617785*l-.0040720468*u,1.9779984951*s-2.428592205*l+.4505937099*u,.0259040371*s+.7827717662*l-.808675766*u]}var Xo=`#version 300 es
in vec2 aPos;
out vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}`,Ja=`#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uTex;
uniform vec2 uStep;
uniform float uSigma;
out vec4 outColor;
void main() {
  float r = ceil(uSigma * 3.0);
  vec4 acc = vec4(0.0);
  float wsum = 0.0;
  for (float i = -48.0; i <= 48.0; i += 1.0) {
    if (abs(i) > r) continue;
    float w = exp(-0.5 * i * i / (uSigma * uSigma));
    acc += texture(uTex, vUv + uStep * i) * w;
    wsum += w;
  }
  outColor = acc / wsum;
}`,Qa=`#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uTex;
uniform float uLod;
out vec4 outColor;
void main() { outColor = textureLod(uTex, vUv, uLod); }`,es=`#version 300 es
precision highp float;
uniform vec2 uSize;
uniform vec2 uPx;
uniform float uF[19];
uniform sampler2D uC0;
uniform sampler2D uC1;
uniform sampler2D uC2;
uniform sampler2D uR0;
uniform sampler2D uR1;
uniform sampler2D uR2;
uniform int uContent;
uniform int uRevealed;
uniform int uLens;
uniform int uLive;
uniform int uSame;
uniform int uRound;
uniform float uFloor;
uniform float uRelease;
uniform float uAmplitude;
uniform float uLensWidth;
uniform float uAberration;
uniform float uBlur;
uniform float uBlurAhead;
uniform float uBlurBehind;
uniform float uNear;
uniform vec3 uPal[9];
uniform int uPalCount;
uniform vec3 uAhead;
uniform vec3 uBehind;
uniform float uLead;
uniform float uTail;
uniform float uStrength;
uniform float uRimWidth;
uniform float uRimSoftness;
uniform float uCorner;
uniform float uUneven;
uniform float uPulse;
uniform float uHairW;
uniform float uHairO;
uniform float uHairWhite;
uniform vec3 uLumps[${Pn}];
out vec4 outColor;

const float coverZone = ${Hn.toFixed(1)};
const float PI = 3.14159265;

struct Field { float d; vec2 n; vec2 q; vec2 raw; float g; };

float heldAt(vec2 p) {
  if (uF[16] <= 0.0) return 1.0;
  return smoothstep(uF[16] * 0.9, uF[16] * 1.8, length(p - vec2(uF[0], uF[1])));
}

Field fieldAt(vec2 p) {
  vec2 raw = p - vec2(uF[0], uF[1]);
  float cs = cos(uF[14]), sn = sin(uF[14]);
  vec2 q = vec2(cs * raw.x + sn * raw.y, -sn * raw.x + cs * raw.y);
  float spine = uF[2], radius = uF[3], squash = uF[4], time = uF[5], swell = uF[7];
  float mx = q.x * squash;
  vec2 v = vec2(max(abs(mx) - spine, 0.0), q.y);
  float l = max(length(v), 1e-3);
  vec2 grad = vec2(v.x * sign(q.x) * squash, v.y) / l;
  float g = max(length(grad), 1e-3);
  float bend;
  if (uF[15] > 0.5) {
    float a = atan(q.y, q.x);
    bend = 0.62 * sin(2.0 * a + time * 1.1) + 0.38 * sin(3.0 * a - time * 1.5 + 1.7);
  } else {
    float s = mx * 0.0058;
    bend = 0.62 * sin(s + time * 1.1) + 0.38 * sin(s * 2.1 - time * 1.5 + 1.7);
  }
  vec2 n = grad / g;
  Field o;
  o.d = (l - radius) / g + swell * bend;
  o.n = vec2(cs * n.x - sn * n.y, sn * n.x + cs * n.y);
  o.q = q;
  o.raw = raw;
  o.g = g;
  return o;
}

/* The progressive blur, as the stacked blurred copies: near over sharp, far
   over that, each taking over where the last ends.

   Every read names its level. These calls sit inside branches that differ
   from one pixel to the next, where the derivatives a plain texture() picks
   its mip level from are undefined: along each branch's boundary it would
   read a far smaller level, and draw the boundary as a thin dotted line. */
vec3 side(sampler2D a, sampler2D b, sampler2D c, vec2 s, float tn, float tf) {
  vec2 uv = clamp(s, vec2(0.5), uSize - 0.5) / uSize;
  vec3 col = textureLod(a, uv, 0.0).rgb;
  if (tn > 0.0) col = mix(col, textureLod(b, uv, 0.0).rgb, tn);
  if (tf > 0.0) col = mix(col, textureLod(c, uv, 0.0).rgb, tf);
  return col;
}

const vec3 spectrum[5] = vec3[5](
  vec3(0.571, 0.0, 0.0), vec3(0.343, 0.206, 0.0), vec3(0.086, 0.588, 0.086), vec3(0.0, 0.206, 0.343), vec3(0.0, 0.0, 0.571)
);

vec3 lensed(int which, vec2 s, vec2 split, float tn, float tf) {
  if (dot(split, split) < 0.0625) {
    return which == 0 ? side(uC0, uC1, uC2, s, tn, tf) : side(uR0, uR1, uR2, s, tn, tf);
  }
  vec3 o = vec3(0.0);
  for (int i = 0; i < 5; i++) {
    float along = float(i) / 4.0 * 2.0 - 1.0;
    vec3 c = which == 0 ? side(uC0, uC1, uC2, s + split * along, tn, tf) : side(uR0, uR1, uR2, s + split * along, tn, tf);
    o += c * spectrum[i];
  }
  return o;
}

float continuousRectSDF(vec2 p, vec2 halfSize, float radius) {
  float a = min(radius * 1.528665, min(halfSize.x, halfSize.y));
  vec2 q = abs(p) - (halfSize - a);
  if (q.x <= 0.0 || q.y <= 0.0) return max(abs(p.x) - halfSize.x, abs(p.y) - halfSize.y);
  const float n = 3.26;
  vec2 u = q / a;
  float norm = pow(pow(u.x, n) + pow(u.y, n), 1.0 / n);
  vec2 gg = pow(u / max(norm, 1e-4), vec2(n - 1.0));
  return (norm - 1.0) * a / max(length(gg), 1e-3);
}

/* The area's edge: the continuous corners of an iOS screen, or the circular
   ones CSS draws. */
float edgeSDF(vec2 p, vec2 halfSize, float radius) {
  if (uRound == 0) return continuousRectSDF(p, halfSize, radius);
  float r = min(radius, min(halfSize.x, halfSize.y));
  vec2 q = abs(p) - (halfSize - r);
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

vec2 perimeterAt(vec2 p, vec2 halfSize, float r) {
  float ex = max(halfSize.x - r, 0.0);
  float ey = max(halfSize.y - r, 0.0);
  float arc = 0.5 * PI * r;
  float P = 4.0 * (ex + ey + arc);
  float ax = abs(p.x), ay = abs(p.y);
  if (ax > ex && ay > ey) {
    vec2 v = p - vec2(sign(p.x) * ex, sign(p.y) * ey);
    float a, base;
    if (p.x >= 0.0 && p.y < 0.0) { a = atan(v.x, -v.y); base = ex; }
    else if (p.x >= 0.0) { a = atan(v.y, v.x); base = ex + arc + 2.0 * ey; }
    else if (p.y >= 0.0) { a = atan(-v.x, v.y); base = 3.0 * ex + 2.0 * arc + 2.0 * ey; }
    else { a = atan(-v.y, -v.x); base = 3.0 * ex + 3.0 * arc + 4.0 * ey; }
    return vec2(base + r * clamp(a, 0.0, 0.5 * PI), P);
  }
  bool sideHit = ax > ex ? true : (ay > ey ? false : (halfSize.x - ax) < (halfSize.y - ay));
  if (sideHit) return vec2(p.x >= 0.0 ? ex + arc + (p.y + ey) : 3.0 * ex + 3.0 * arc + 2.0 * ey + (ey - p.y), P);
  return vec2(p.y < 0.0 ? (p.x >= 0.0 ? p.x : P + p.x) : ex + 2.0 * arc + 2.0 * ey + (ex - p.x), P);
}

float rimThickness(float s, float P) {
  float t = 0.08;
  for (int i = 0; i < ${Pn}; i++) {
    float ds = s - uLumps[i].x;
    ds -= P * floor(ds / P + 0.5);
    float k = ds / uLumps[i].y;
    t += uLumps[i].z * exp(-k * k);
  }
  return t / 1.0498;
}

float dither(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))) - 0.5; }

vec3 paletteAt(float u) {
  float x = fract(u) * float(uPalCount);
  int i = min(int(x), uPalCount - 1);
  int j = i + 1 == uPalCount ? 0 : i + 1;
  float m = fract(x);
  m = m * m * (3.0 - 2.0 * m);
  return mix(uPal[i], uPal[j], m);
}

vec3 oklabToSRGB(vec3 c) {
  float l = c.x + 0.3963377774 * c.y + 0.2158037573 * c.z;
  float m = c.x - 0.1055613458 * c.y - 0.0638541728 * c.z;
  float s = c.x - 0.0894841775 * c.y - 1.2914855480 * c.z;
  l = l * l * l; m = m * m * m; s = s * s * s;
  vec3 lin = clamp(vec3(
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s
  ), 0.0, 1.0);
  return mix(12.92 * lin, 1.055 * pow(lin, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), lin));
}

void main() {
  vec2 p = vec2(gl_FragCoord.x, uPx.y - gl_FragCoord.y) * (uSize.x / uPx.x);

  if (uLive == 0) {
    outColor = vec4(uRevealed == 1 ? textureLod(uR0, p / uSize, 0.0).rgb : textureLod(uC0, p / uSize, 0.0).rgb, 1.0);
    return;
  }

  Field w = fieldAt(p);
  float energy = uF[6], gravity = uF[10];
  float held = heldAt(p);

  // ─── The two screens, through the swell (waveLens) ───
  vec2 s = p;
  vec2 split = vec2(0.0);
  if (uLens == 1) {
    float u = w.d / (uLensWidth * (w.d > 0.0 ? 0.85 : 1.5));
    float lift = exp(-u * u);
    float r = max(length(w.raw), 1.0);
    vec2 swollen = w.n * energy * uAmplitude * lift * held;
    vec2 inward = w.raw / r;
    s = p - swollen + inward * gravity * exp(-r / 900.0) * held;
    split = (swollen - inward * gravity * exp(-r / 240.0) * held) * uAberration;
  }
  // The progressive blur, read where the pixel is (waveBlurMask).
  float bu = w.d / (w.d > 0.0 ? uBlurAhead : uBlurBehind);
  float radius = energy * uBlur * exp(-bu * bu) * held;
  float tn = clamp(radius / max(uNear, 1e-3), 0.0, 1.0);
  tn = tn * tn * (3.0 - 2.0 * tn);
  float tf = clamp((radius - uNear) / max(uBlur - uNear, 1e-3), 0.0, 1.0);
  tf = tf * tf * (3.0 - 2.0 * tf);

  float cover = 1.0;
  if (uContent == 1 && uF[17] > 0.5) cover = smoothstep(-coverZone, coverZone, w.d);
  if (uContent == 0) cover = 0.0;

  // How much of this pixel the canvas owns. All of it when opaque; over a
  // page, only what the wave changes: where the lens moves, splits or blurs
  // the screen, and where the revealed screen has taken over from the
  // content the page is still showing. Each reaches 1 well before its
  // effect can be seen, so the hand-over to the page has no seam.
  float own = uFloor;
  if (own < 1.0) {
    float moved = max(smoothstep(0.03, 0.4, length(s - p)), smoothstep(0.03, 0.4, length(split)));
    own = max(own, max(moved, smoothstep(0.0, 0.6, radius)));
    // (Ours, for a whole page: behind the front the page itself is the revealed screen already, so
    // the canvas lets go of it uRelease points behind the front. 0: it keeps all of it, as the package does.)
    float kept = uRelease > 0.0 ? smoothstep(-uRelease - 40.0, -uRelease, w.d) : 1.0;
    if (uSame == 0 && uContent == 1) own = max(own, (1.0 - smoothstep(0.9, 1.0, cover)) * kept);
  }

  vec3 col = vec3(0.0);
  if (own > 0.0) {
    if (uSame == 1) {
      col = lensed(0, s, split, tn, tf);
    } else {
      bool showRevealed = uRevealed == 1 && w.d <= coverZone + 6.0 && cover < 1.0;
      if (showRevealed) col = lensed(1, s, split, tn, tf);
      if (cover > 0.0) col = mix(col, lensed(0, s, split, tn, tf), cover);
    }
  }

  // ─── The colour (waveBand) ───
  float d = w.d, time = uF[5], glow = uF[11], rim = uF[13];
  vec2 c = p - uSize * 0.5;
  float inset = max(-edgeSDF(c, uSize * 0.5, uCorner), 0.0);
  bool nearEdge = rim > 0.0 && inset < max(uRimWidth * 2.2 * (1.0 + 1.9 * uUneven), uHairW * 0.5 + 0.75);
  if (glow <= 0.0 && !nearEdge) {
    outColor = vec4((col + dither(gl_FragCoord.xy) / 255.0) * own, own);
    return;
  }
  bool ring = uF[15] > 0.5;
  float turn = atan(w.q.y, w.q.x);
  float along = w.q.x * 0.0068;
  float lobes = ring
    ? 0.5 + 0.5 * sin(2.0 * turn + time * 1.4) * cos(turn - time * 0.7 + 1.2)
    : 0.5 + 0.5 * sin(along * 1.3 + time * 1.4) * cos(along * 0.6 - time * 0.7 + 1.2);
  float bandA = 0.0;
  if (glow > 0.0 && d < uLead) {
    if (d >= 0.0) {
      float k = 1.0 - d / uLead;
      bandA = k * k * k * (k * (k * 6.0 - 15.0) + 10.0);
    } else {
      bandA = pow(1.0 - clamp(-d / (uTail * mix(0.6, 1.3, lobes)), 0.0, 1.0), 2.3);
    }
    bandA *= glow * uStrength * mix(0.6, 1.0, exp(-inset / 140.0)) * held;
  }
  float aroundA = atan(c.y / uSize.y, c.x / uSize.x);
  float rimA = 0.0;
  float hairA = 0.0;
  float shimmer = 0.5;
  if (nearEdge) {
    vec2 edge = perimeterAt(c, uSize * 0.5, uCorner);
    float thickness = 1.0;
    if (uUneven > 0.0) thickness = max(1.0 + (rimThickness(edge.x, edge.y) - 1.0) * uUneven, 0.04);
    float hk = inset / (uRimWidth * thickness);
    float hug = exp(-hk * hk);
    float reached = 1.0 - smoothstep(-uLead * 0.7, uLead * 0.5, d);
    float kept = smoothstep(-uRimSoftness, uRimSoftness, d + (uF[3] - uF[12]) / w.g);
    shimmer = 0.5 + 0.5 * sin(time * 3.4 - edge.x / edge.y * 4.0 * PI);
    rimA = hug * reached * kept * rim * mix(1.0, 0.7 + 0.3 * shimmer, uPulse);
    if (uHairW > 0.0) {
      float line = 1.0 - smoothstep(uHairW * 0.5, uHairW * 0.5 + 0.75, inset);
      float hairKept = smoothstep(-uRimSoftness, uRimSoftness, d + (uF[3] - uF[18]) / w.g);
      hairA = line * reached * hairKept * rim * uHairO
        * mix(0.5, 1.0, smoothstep(0.1, 1.5, thickness))
        * mix(1.0, 0.55 + 0.45 * shimmer, uPulse);
    }
  }
  float a = 1.0 - (1.0 - bandA) * (1.0 - rimA);
  float total = 1.0 - (1.0 - a) * (1.0 - hairA);
  if (total <= 0.0005) {
    outColor = vec4((col + dither(gl_FragCoord.xy) / 255.0) * own, own);
    return;
  }
  float flow = 0.62 + (ring ? turn / (2.0 * PI) : along * 0.2) + time * 0.13 + d * 0.0015 + (ring ? 0.0 : 0.05 * sin(w.q.y * 0.009 + time));
  vec3 lab = paletteAt(flow);
  lab = mix(lab, uAhead, 0.5 * exp(-pow((d - 30.0) / 50.0, 2.0)));
  lab = mix(lab, uBehind, 0.5 * exp(-pow((d + 84.0) / 72.0, 2.0)));
  lab.yz *= 1.22;
  lab = mix(lab, vec3(0.99, 0.0, 0.0), 0.7 * exp(-pow((d + 8.0) / 26.0, 2.0)));
  vec3 rimLab = paletteAt(aroundA / (2.0 * PI) + time * (0.12 + 0.25 * uPulse) + inset * 0.0012);
  rimLab.yz *= 1.1;
  lab = mix(lab, rimLab, rimA / (rimA + bandA + 1e-4));
  vec3 rgb = oklabToSRGB(lab);
  if (hairA > 0.0) {
    vec3 hair = mix(oklabToSRGB(rimLab), vec3(1.0), uHairWhite * (0.5 + 0.5 * shimmer));
    rgb = (rgb * a * (1.0 - hairA) + hair * hairA) / total;
  }
  float noise = dither(gl_FragCoord.xy) * 2.0 / 255.0;
  // The colour over the screens, as the band view over the transition —
  // premultiplied, so it lies as well over the page where the canvas is clear.
  float over = clamp(total + noise, 0.0, 1.0);
  outColor = vec4(col * own * (1.0 - over) + clamp(rgb + noise, 0.0, 1.0) * over, 1.0 - (1.0 - own) * (1.0 - over));
}`,ts=`#version 300 es
in vec3 aDot;
uniform vec2 uSize;
uniform float uPoint;
out float vA;
void main() {
  vec2 clip = vec2(aDot.x / uSize.x * 2.0 - 1.0, 1.0 - aDot.y / uSize.y * 2.0);
  gl_Position = vec4(clip, 0.0, 1.0);
  gl_PointSize = uPoint;
  vA = aDot.z;
}`,ns=`#version 300 es
precision highp float;
in float vA;
uniform float uScale;
uniform float uPoint;
out vec4 outColor;
void main() {
  float a = fract(vA);
  float size = floor(vA) / 10.0;
  float r = length(gl_PointCoord - 0.5) * uPoint;
  float edge = size * uScale * 0.5;
  float cov = clamp(edge - r + 0.5, 0.0, 1.0);
  outColor = vec4(vec3(1.0) * a * cov, a * cov);
}`;function qr(t,e,n){let r=t.createShader(e);if(t.shaderSource(r,n),t.compileShader(r),!t.getShaderParameter(r,t.COMPILE_STATUS))throw new Error(`${e===t.VERTEX_SHADER?"vertex":"fragment"} shader: ${t.isContextLost()?"context lost":t.getShaderInfoLog(r)}`);return r}function po(t,e,n){let r=t.createProgram();if(t.attachShader(r,qr(t,t.VERTEX_SHADER,e)),t.attachShader(r,qr(t,t.FRAGMENT_SHADER,n)),t.bindAttribLocation(r,0,"aPos"),t.bindAttribLocation(r,0,"aDot"),t.linkProgram(r),!t.getProgramParameter(r,t.LINK_STATUS))throw new Error(t.getProgramInfoLog(r)||"link");let o=new Map;return{p:r,loc:l=>(o.has(l)||o.set(l,t.getUniformLocation(r,l)),o.get(l))}}var os=["uC0","uC1","uC2","uR0","uR1","uR2"],Fn=7;function Vr(t){let e=t;return{w:e.naturalWidth||e.videoWidth||e.displayWidth||e.width||1,h:e.naturalHeight||e.videoHeight||e.displayHeight||e.height||1}}var go=class{constructor(e,n={}){this.canvas=e;this.alpha=!!n.alpha;let r=e.getContext("webgl2",{antialias:!1,premultipliedAlpha:!0,alpha:this.alpha,depth:!1,stencil:!1,preserveDrawingBuffer:!1});if(this.ok=!!r,this.gl=r,!r){this.quad=this.dots=null,this.main=this.blur=this.copy=this.dot=null;return}this.main=po(r,Xo,es),this.blur=po(r,Xo,Ja),this.copy=po(r,Xo,Qa),this.dot=po(r,ts,ns),this.quad=r.createBuffer(),r.bindBuffer(r.ARRAY_BUFFER,this.quad),r.bufferData(r.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,1,1]),r.STATIC_DRAW),this.dots=r.createBuffer()}canvas;gl;quad;dots;main;blur;copy;dot;screens={content:null,revealed:null};blank=null;sizePt={w:1,h:1};farBlur=-1;field=new Float32Array(19);dotsSize=0;pal=new Float32Array(27);palKey=null;ahead=new Float32Array(3);behind=new Float32Array(3);alpha;ok;get lost(){return!this.ok||this.gl.isContextLost()}get maxTextureSize(){return this.ok?this.gl.getParameter(this.gl.MAX_TEXTURE_SIZE):0}has(e){return!!this.screens[e]}texture(e,n,r,o=!1){let s=this.gl,l=s.createTexture();return s.bindTexture(s.TEXTURE_2D,l),s.pixelStorei(s.UNPACK_PREMULTIPLY_ALPHA_WEBGL,!1),r?s.texImage2D(s.TEXTURE_2D,0,s.RGBA,s.RGBA,s.UNSIGNED_BYTE,r):s.texImage2D(s.TEXTURE_2D,0,s.RGBA,e,n,0,s.RGBA,s.UNSIGNED_BYTE,null),s.texParameteri(s.TEXTURE_2D,s.TEXTURE_MIN_FILTER,o?s.LINEAR_MIPMAP_LINEAR:s.LINEAR),s.texParameteri(s.TEXTURE_2D,s.TEXTURE_MAG_FILTER,s.LINEAR),s.texParameteri(s.TEXTURE_2D,s.TEXTURE_WRAP_S,s.CLAMP_TO_EDGE),s.texParameteri(s.TEXTURE_2D,s.TEXTURE_WRAP_T,s.CLAMP_TO_EDGE),o&&s.generateMipmap(s.TEXTURE_2D),l}target(e,n){let r=this.gl,o=this.texture(e,n),s=r.createFramebuffer();return r.bindFramebuffer(r.FRAMEBUFFER,s),r.framebufferTexture2D(r.FRAMEBUFFER,r.COLOR_ATTACHMENT0,r.TEXTURE_2D,o,0),{tex:o,fb:s,w:e,h:n}}drop(e){e&&(this.gl.deleteTexture(e.tex),this.gl.deleteFramebuffer(e.fb))}quadDraw(e){let n=this.gl;n.useProgram(e.p),n.bindBuffer(n.ARRAY_BUFFER,this.quad),n.enableVertexAttribArray(0),n.vertexAttribPointer(0,2,n.FLOAT,!1,0,0),n.drawArrays(n.TRIANGLE_STRIP,0,4)}blurred(e,n,r,o,s){let l=this.gl,u=n/this.sizePt.w,i=o*u,d=Math.max(1,Math.round(i/5)),f=Math.max(1,Math.round(n/d)),m=Math.max(1,Math.round(r/d)),x=s;(!x||x.w!==f||x.h!==m)&&(this.drop(x),x=this.target(f,m));let T=this.scratch(f,m);l.viewport(0,0,f,m),l.bindFramebuffer(l.FRAMEBUFFER,x.fb),l.activeTexture(l.TEXTURE0),l.bindTexture(l.TEXTURE_2D,e),l.useProgram(this.copy.p),l.uniform1i(this.copy.loc("uTex"),0),l.uniform1f(this.copy.loc("uLod"),Math.log2(d)),this.quadDraw(this.copy);let P=i/d;return l.useProgram(this.blur.p),l.uniform1i(this.blur.loc("uTex"),0),l.uniform1f(this.blur.loc("uSigma"),Math.max(P,.01)),l.bindFramebuffer(l.FRAMEBUFFER,T.fb),l.bindTexture(l.TEXTURE_2D,x.tex),l.uniform2f(this.blur.loc("uStep"),1/f,0),this.quadDraw(this.blur),l.bindFramebuffer(l.FRAMEBUFFER,x.fb),l.bindTexture(l.TEXTURE_2D,T.tex),l.uniform2f(this.blur.loc("uStep"),0,1/m),this.quadDraw(this.blur),l.bindFramebuffer(l.FRAMEBUFFER,null),x}scratches=new Map;scratch(e,n){let r=`${e}x${n}`,o=this.scratches.get(r);return o||(o=this.target(e,n),this.scratches.set(r,o)),o}setScreen(e,n,r,o,s="content"){if(!this.ok)return;let l=this.gl,{w:u,h:i}=Vr(e);this.sizePt.w=n,this.sizePt.h=r;let d=this.screens[s];d&&(d.w!==u||d.h!==i)&&(this.dropScreen(d),d=null),d?(l.bindTexture(l.TEXTURE_2D,d.sharp),l.pixelStorei(l.UNPACK_PREMULTIPLY_ALPHA_WEBGL,!1),l.texImage2D(l.TEXTURE_2D,0,l.RGBA,l.RGBA,l.UNSIGNED_BYTE,e),l.generateMipmap(l.TEXTURE_2D)):d={sharp:this.texture(u,i,e,!0),near:null,far:null,w:u,h:i},d.near=this.blurred(d.sharp,d.w,d.h,Fn,d.near),d.far=this.blurred(d.sharp,d.w,d.h,Math.max(o,Fn),d.far),this.screens[s]=d,this.farBlur=o}setSize(e,n){this.sizePt.w=Math.max(e,1),this.sizePt.h=Math.max(n,1)}clearScreen(e){this.ok&&(this.dropScreen(this.screens[e]),this.screens[e]=null)}dropScreen(e){e&&(this.gl.deleteTexture(e.sharp),this.drop(e.near),this.drop(e.far))}patchScreen(e,n,r,o){if(!this.ok)return;let s=this.screens[e];if(!s)return;let{w:l,h:u}=Vr(n);if(r<0||o<0||r+l>s.w||o+u>s.h)return;let i=this.gl;i.bindTexture(i.TEXTURE_2D,s.sharp),i.pixelStorei(i.UNPACK_PREMULTIPLY_ALPHA_WEBGL,!1),i.texSubImage2D(i.TEXTURE_2D,0,r,o,i.RGBA,i.UNSIGNED_BYTE,n),i.generateMipmap(i.TEXTURE_2D)}reblur(e){if(!this.ok)return;let n=this.screens[e];n&&(n.near=this.blurred(n.sharp,n.w,n.h,Fn,n.near),n.far=this.blurred(n.sharp,n.w,n.h,Math.max(this.farBlur,Fn),n.far))}setBlur(e){if(!(!this.ok||e===this.farBlur)){this.farBlur=e;for(let n of[this.screens.content,this.screens.revealed])n&&(n.far=this.blurred(n.sharp,n.w,n.h,Math.max(e,Fn),n.far))}}clear(){if(!this.ok)return;let e=this.gl;e.bindFramebuffer(e.FRAMEBUFFER,null),e.viewport(0,0,this.canvas.width,this.canvas.height),e.clearColor(0,0,0,0),e.clear(e.COLOR_BUFFER_BIT)}blankTexture(){if(!this.blank){let e=this.gl;this.blank=e.createTexture(),e.bindTexture(e.TEXTURE_2D,this.blank),e.texImage2D(e.TEXTURE_2D,0,e.RGBA,1,1,0,e.RGBA,e.UNSIGNED_BYTE,new Uint8Array(4)),e.texParameteri(e.TEXTURE_2D,e.TEXTURE_MIN_FILTER,e.NEAREST),e.texParameteri(e.TEXTURE_2D,e.TEXTURE_MAG_FILTER,e.NEAREST)}return this.blank}render(e,n,r,o,s={}){if(!this.ok)return;let l=this.screens.content;if(!l&&!this.alpha)return;if(!e&&this.alpha){this.clear();return}let u=s.same?l:this.screens.revealed??l,i=this.gl,d=this.canvas.width,f=this.canvas.height;i.bindFramebuffer(i.FRAMEBUFFER,null),i.viewport(0,0,d,f),i.disable(i.BLEND);let m=this.main;i.useProgram(m.p);let x=l?null:this.blankTexture();for(let E=0;E<6;E++){let p=E<3?l:u,Y=p?E%3===0?p.sharp:E%3===1?p.near.tex:p.far.tex:x;i.activeTexture(i.TEXTURE0+E),i.bindTexture(i.TEXTURE_2D,Y),i.uniform1i(m.loc(os[E]),E)}i.uniform2f(m.loc("uSize"),this.sizePt.w,this.sizePt.h),i.uniform2f(m.loc("uPx"),d,f);let T=!!e;if(i.uniform1i(m.loc("uLive"),T?1:0),!e){i.uniform1i(m.loc("uRevealed"),0),this.quadDraw(m);return}let P=l?Math.min(Math.max(s.gain??1,0),1):0,L=e.energy*P,_=e.gravity*P,B=this.field;B[0]=e.ox,B[1]=e.oy,B[2]=e.spine,B[3]=e.radius,B[4]=e.squash,B[5]=e.time,B[6]=L,B[7]=e.swell,B[8]=e.width,B[9]=e.height,B[10]=_,B[11]=e.glow,B[12]=e.clearRadius,B[13]=e.rim,B[14]=e.tilt,B[15]=e.ring?1:0,B[16]=e.hold,B[17]=e.launched?1:0,B[18]=e.hairClearRadius,i.uniform1fv(m.loc("uF"),B);let S=L>0;i.uniform1i(m.loc("uContent"),e.hasCleared?0:1),i.uniform1i(m.loc("uRevealed"),e.launched?1:0),i.uniform1i(m.loc("uLens"),S||_>0?1:0),i.uniform1i(m.loc("uSame"),s.same||u===l?1:0),i.uniform1i(m.loc("uRound"),s.round?1:0),i.uniform1f(m.loc("uFloor"),Math.min(Math.max(s.floor??(this.alpha?0:1),0),1)),i.uniform1f(m.loc("uRelease"),Math.max(s.release??0,0)),i.uniform1f(m.loc("uAmplitude"),n.amplitude),i.uniform1f(m.loc("uLensWidth"),n.lensWidth),i.uniform1f(m.loc("uAberration"),n.aberration),i.uniform1f(m.loc("uBlur"),S?Math.max(n.blur,Fn):0),i.uniform1f(m.loc("uBlurAhead"),n.blurAhead),i.uniform1f(m.loc("uBlurBehind"),n.blurBehind),i.uniform1f(m.loc("uNear"),Fn);let y=Math.min(n.palette.colors.length,9);if(this.palKey!==n.palette){this.palKey=n.palette;for(let E=0;E<y;E++)this.pal.set(mo(n.palette.colors[E]),E*3);this.ahead.set(mo(n.palette.ahead)),this.behind.set(mo(n.palette.behind))}if(i.uniform3fv(m.loc("uPal"),this.pal),i.uniform1i(m.loc("uPalCount"),Math.max(y,1)),i.uniform3fv(m.loc("uAhead"),this.ahead),i.uniform3fv(m.loc("uBehind"),this.behind),i.uniform1f(m.loc("uLead"),n.lead),i.uniform1f(m.loc("uTail"),n.tail),i.uniform1f(m.loc("uStrength"),n.strength),i.uniform1f(m.loc("uRimWidth"),n.rimWidth),i.uniform1f(m.loc("uRimSoftness"),n.rimSoftness),i.uniform1f(m.loc("uCorner"),n.cornerRadius),i.uniform1f(m.loc("uUneven"),n.rimUnevenness),i.uniform1f(m.loc("uPulse"),n.rimPulse),i.uniform1f(m.loc("uHairW"),n.hairlineWidth),i.uniform1f(m.loc("uHairO"),n.hairlineOpacity),i.uniform1f(m.loc("uHairWhite"),n.hairlineWhite),i.uniform3fv(m.loc("uLumps"),r),this.quadDraw(m),o&&o.count>0){let E=this.dot;i.enable(i.BLEND),i.blendFunc(i.ONE,i.ONE_MINUS_SRC_ALPHA),i.useProgram(E.p),i.uniform2f(E.loc("uSize"),this.sizePt.w,this.sizePt.h);let p=d/this.sizePt.w;i.uniform1f(E.loc("uScale"),p),i.uniform1f(E.loc("uPoint"),Math.ceil((n.particleSize+1)*p)+2),i.bindBuffer(i.ARRAY_BUFFER,this.dots),this.dotsSize<o.data.length&&(i.bufferData(i.ARRAY_BUFFER,o.data.byteLength,i.DYNAMIC_DRAW),this.dotsSize=o.data.length),i.bufferSubData(i.ARRAY_BUFFER,0,o.data,0,o.count*3),i.enableVertexAttribArray(0),i.vertexAttribPointer(0,3,i.FLOAT,!1,0,0),i.drawArrays(i.POINTS,0,o.count),i.disable(i.BLEND)}}prime(e,n,r,o,s={}){if(!this.ok)return;let l=this.gl;l.enable(l.SCISSOR_TEST),l.scissor(0,0,1,1),this.render(e,n,r,o,s),l.disable(l.SCISSOR_TEST),this.clear()}dispose(){if(!this.ok)return;let e=this.gl;this.dropScreen(this.screens.content),this.dropScreen(this.screens.revealed),this.screens={content:null,revealed:null},this.blank&&e.deleteTexture(this.blank),this.blank=null;for(let n of this.scratches.values())this.drop(n);this.scratches.clear();for(let n of[this.main,this.blur,this.copy,this.dot])e.deleteProgram(n.p);e.deleteBuffer(this.quad),e.deleteBuffer(this.dots)}};var rs=["top","bottom","left","right","center"],jt={look:"wave",wave:{},letGo:240,from:"top",colors:null,edge:0,tones:1,soft:0,dusk:0,wake:600,line:30,dots:.5,linger:.5,drag:.2,dragCurve:3,dragHaze:1,warm:3e3,gather:1500,hold:1.35,strike:1.8,sink:0,beat:0,snap:700,ripple:1,rippleRun:900,release:1200,run:1700,ramp:140,peek:.08,tight:15,curve:.4,alpha:1.1,brightness:1.8,dim:1.8,swell:.3,palette:{a:[.3868,.4775,.9051],b:[.3987,.2431,.0931],c:[.5,.5,.5],d:[.4333,.0268,.7671]}},as=`
html[data-sweep] { view-transition-name: root !important; }
html[data-sweep] [data-sweep-unnamed] { view-transition-name: none !important; }
html[data-sweep] [data-glass-gather] { view-transition-name: sweep-lean !important; }
html[data-sweep] [data-sweep-band] { view-transition-name: sweep-band !important; }
html[data-sweep] [data-sweep-kept] { view-transition-name: sweep-keep !important; }
@keyframes sweep-hold { from { opacity: 1; } to { opacity: 1; } }
html[data-sweep]::view-transition { pointer-events: none; }
html[data-sweep]::view-transition-group(*) { animation: sweep-hold 86400s linear both; }
html[data-sweep]::view-transition-image-pair(*) { isolation: auto; }
html[data-sweep]::view-transition-old(*),
html[data-sweep]::view-transition-new(*) { animation: none; mix-blend-mode: normal; opacity: 1; }
html[data-sweep]::view-transition-old(root) { z-index: 2; }
html[data-sweep]::view-transition-new(root) { z-index: 1; }
html[data-sweep]::view-transition-group(sweep-lean) { z-index: 2147483645; }
html[data-sweep]::view-transition-group(sweep-band) { z-index: 2147483646; }
html[data-sweep]::view-transition-group(sweep-keep) { z-index: 2147483647; }
html[data-sweep]::view-transition-old(sweep-lean),
html[data-sweep]::view-transition-old(sweep-band),
html[data-sweep]::view-transition-old(sweep-keep) { display: none; }
html[data-sweep]::view-transition-old(sweep-keep):only-child { display: block; }
`,Yr=200,xo=["pointerdown","wheel","keydown"],ss=`
attribute vec2 a;
void main() { gl_Position = vec4(a, 0.0, 1.0); }`,is=`
precision mediump float;
uniform vec2  uRes;
uniform float uTime;
uniform float uProgress;    // 0..1 along the travel
uniform float uAlpha;
uniform float uTight;
uniform vec2  uTravel;      // where the crest starts and ends, in screens from the side it leaves
uniform float uFrom;        // 0 top, 1 bottom, 2 left, 3 right, 4 a ring from uOrigin
uniform vec2  uOrigin;      // where the ring opens, in pixels from the top left corner
uniform float uEdge;        // how far in from the edges its colour is left, in pixels (0: none)
uniform float uWake;        // how long the wake behind the front is, in pixels (0: a crest)
uniform float uLine;        // how thick the pale line at the front is, in pixels
uniform float uDots;        // how many specks of light the wake carries, 0..1
uniform float uDpr;
uniform float uLinger;      // how far past an edge the front is when its colour has gone, in screens
uniform vec4  uUnder;       // what a ring comes out from under: its centre and half size, in pixels (no size: nothing)
uniform float uUnderR;      // its corner radius, in pixels
uniform float uUnderA;      // 0..1, how much of it is still kept clear of the band
uniform float uDusk;        // 0..1, how much the page away from uOrigin darkens (while it leans in)
uniform float uTones;       // how far the colours run across the band and along it
uniform float uStops;       // 1: four colours of its own, 0: the palette
uniform vec3  uC0;
uniform vec3  uC1;
uniform vec3  uC2;
uniform vec3  uC3;
uniform float uHue;
uniform float uBrightness;
uniform float uSwell;
uniform float uCurve;       // how far the ends trail the middle, in screen heights
uniform float uCenter;      // where the curve centres, 0..1 across
uniform vec3  uPalA;
uniform vec3  uPalB;
uniform vec3  uPalC;
uniform vec3  uPalD;

#define PI 3.14159265359

vec3 pal(float t) {
  if (uStops < 0.5) return uPalA + uPalB * cos(2.0 * PI * (uPalC * t + uPalD));
  // Four colours in a ring, each run into the next.
  float f = fract(t) * 4.0;
  float k = smoothstep(0.0, 1.0, fract(f));
  if (f < 1.0) return mix(uC0, uC1, k);
  if (f < 2.0) return mix(uC1, uC2, k);
  if (f < 3.0) return mix(uC2, uC3, k);
  return mix(uC3, uC0, k);
}

// The page under the band darkens a little while it leans in, least at the point it leans towards.
vec4 dusked(vec4 c) {
  if (uDusk <= 0.0) return c;
  vec2 at = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);
  float near = exp(-distance(at, uOrigin) / (0.45 * min(uRes.x, uRes.y)));
  return vec4(c.rgb, c.a + (1.0 - c.a) * uDusk * (1.0 - near));
}

void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  vec2 s = vec2(uv.x, 1.0 - uv.y);   // from the top left corner
  // What a ring comes out from under is left clear: the band is drawn around it, not over it.
  float clear = 1.0;
  if (uUnder.z > 0.0) {
    vec2 q = abs(s * uRes - uUnder.xy) - uUnder.zw + uUnderR;
    float edge = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - uUnderR;
    clear = mix(1.0, smoothstep(-0.5 * uDpr, 0.5 * uDpr, edge), uUnderA);
  }
  float pos = uTravel.x + uProgress * (uTravel.y - uTravel.x);
  float cross = s.x;
  float unit = uRes.y;   // what d is measured in, in pixels
  float d;
  if (uFrom > 3.5) {
    // A ring: how far out from where it opened, in screen heights.
    d = distance(s * uRes, uOrigin) / uRes.y - pos;
  } else {
    // A band: away from the side it leaves, down the screen from the top.
    bool sideways = uFrom > 1.5;
    float axis = sideways ? s.x : s.y;
    if (sideways) cross = s.y;
    if (mod(uFrom, 2.0) > 0.5) axis = 1.0 - axis;
    float shape = sideways ? uRes.x / uRes.y : uRes.y / uRes.x;
    if (sideways) unit = uRes.x;

    // The ends trail the middle on a parabola.
    float c = (cross - uCenter) / 0.5;
    float cc = clamp(c, -1.0, 1.0);
    d = axis - pos + uCurve * cc * cc;
    // Measured square to the band, not along its travel: its slanted ends would come out thinner.
    // Past the end of the curve (a band centred on something near a side of the screen runs
    // straight from there on) the measure is let go over a quarter of the screen, not at once:
    // the band would change its width along a line.
    float bend = 2.0 * uCurve * cc / 0.5 * (1.0 - smoothstep(1.0, 1.5, abs(c))) * shape;
    d /= sqrt(1.0 + bend * bend);
  }
  if (uWake > 0.5 && uStops > 0.5) {
    // A front with a wake. From the front back: a pale line, the light colour, the vivid one,
    // then the deep one thinning out; ahead of it, a faint dark haze.
    float far = d * unit;
    vec2 at = s * uRes;
    float turn = uFrom > 3.5 ? atan(at.y - uOrigin.y, at.x - uOrigin.x) / (2.0 * PI) : cross;
    float uneven = 1.0 + uTones * (sin(turn * 2.0 * PI * 3.0 + uTime * 0.6) * 0.18 + sin(turn * 2.0 * PI * 7.0 - uTime * 0.4) * 0.08);
    float b = max(-far, 0.0) / (uWake * uneven);
    float a = max(far, 0.0) / (uWake * 0.3);
    vec3 wakeCol = b < 0.07 ? mix(uC3, uC2, b / 0.07) : b < 0.22 ? mix(uC2, uC1, (b - 0.07) / 0.15) : mix(uC1, uC0, clamp((b - 0.22) / 0.4, 0.0, 1.0));
    float wakeA = step(far, 0.0) * min(0.9 * exp(-b * 4.5) + 0.35 * (1.0 - smoothstep(0.35, 1.0, b)), 1.0);
    float hazeA = step(0.0, far) * 0.45 * exp(-a * a * 1.6);
    vec3 rgb = uC0 * 0.45 * hazeA + wakeCol * wakeA;
    float alpha = hazeA + wakeA;

    // Specks of light in the wake, each in a cell of its own, coming and going.
    vec2 cell = floor(at / (16.0 * uDpr));
    float h = fract(sin(dot(cell, vec2(127.1, 311.7))) * 43758.5453);
    vec2 spot = (cell + 0.2 + 0.6 * vec2(fract(h * 17.0), fract(h * 71.0))) * 16.0 * uDpr;
    float speck = step(1.0 - uDots * 0.35, h) * (1.0 - smoothstep(0.5 * uDpr, 1.5 * uDpr, distance(at, spot)));
    speck *= (0.5 + 0.5 * sin(uTime * 3.0 + h * 40.0)) * step(far, 0.0) * (1.0 - smoothstep(0.1, 1.0, b));
    rgb = rgb * (1.0 - speck) + vec3(speck);
    alpha = alpha * (1.0 - speck) + speck;

    // The colour it leaves on the edges of the screen: pale as it arrives, then vivid, then deep, then gone.
    float behindIt = max(-d, 0.0);
    float inset = min(min(at.x, uRes.x - at.x), min(at.y, uRes.y - at.y)) / max(uEdge, 1.0);
    float age = clamp(behindIt / uLinger, 0.0, 1.0);
    vec3 rimCol = age < 0.12 ? mix(uC3, uC2, age / 0.12) : age < 0.4 ? mix(uC2, uC1, (age - 0.12) / 0.28) : mix(uC1, uC0, (age - 0.4) / 0.6);
    rimCol = mix(rimCol, uC0, clamp(inset * 0.6, 0.0, 1.0));
    float rimA = exp(-inset * inset) * smoothstep(0.0, 0.04, behindIt) * (1.0 - smoothstep(0.55, 1.0, age)) * step(0.5, uEdge);
    rgb = rgb * (1.0 - rimA) + rimCol * rimA;
    alpha = alpha * (1.0 - rimA) + rimA;

    // The line at the front, over all of it.
    float line = 0.85 * exp(-far * far / (uLine * uLine));
    rgb = rgb * (1.0 - line) + mix(uC3, vec3(1.0), 0.6) * line;
    alpha = alpha * (1.0 - line) + line;

    float k = min(uAlpha, 1.0);
    gl_FragColor = dusked(vec4(rgb * uBrightness * k, alpha * k) * clear);
    return;
  }

  float band = exp(-d * d * uTight);

  // The slope of the crest, as if it stood up from the page: the colours turn with it.
  float slope = -2.0 * d * uTight * band;
  vec3 N = normalize(vec3(0.0, -slope * 0.18, 1.0));

  // A short, faint wake behind the crest, and a halo while it is mid-screen.
  float behind = max(-d, 0.0);
  float trail = smoothstep(0.0, 0.08, behind) * (1.0 - smoothstep(0.12, 0.65, behind)) * 0.10;
  float halo = exp(-d * d * 2.5) * 0.05 * 4.0 * uProgress * (1.0 - uProgress);
  // The colour it leaves on the edges of the screen, where it has passed.
  vec2 px = s * uRes;
  float inset = min(min(px.x, uRes.x - px.x), min(px.y, uRes.y - px.y)) / max(uEdge, 1.0);
  float rim = exp(-inset * inset) * smoothstep(0.0, 0.12, behind) * step(0.5, uEdge);
  float intensity = clamp(max(band, trail) + halo * (1.0 - band) + rim, 0.0, 1.0);

  float ripple = sin(cross * 12.0 + uv.y * 3.0 + uTime * 0.40) * 0.015;
  float t = N.y * 0.08 + uv.y * 0.90 + cross * 0.16 + ripple + uHue + uTime * 0.04;
  // Several tones at once: the colours run across the band, front to back, and drift along it.
  float along = uFrom > 3.5 ? atan(s.y * uRes.y - uOrigin.y, s.x * uRes.x - uOrigin.x) / (2.0 * PI) : cross;
  t += uTones * (d * 2.4 + sin(along * 2.0 * PI * 2.0 + uTime * 0.30) * 0.14 + sin(along * 2.0 * PI * 5.0 - uTime * 0.22) * 0.06);
  // Neighbouring hues run into one another instead of standing in lanes (less so with tones on: they would run into one).
  float near = mix(0.18, 0.05, clamp(uTones, 0.0, 1.0));
  vec3 col = (pal(t) * 0.50 + pal(t - near) * 0.25 + pal(t + near) * 0.25) * uBrightness;

  vec3 H = normalize(normalize(vec3(0.35, 0.55, 0.9)) + vec3(0.0, 0.0, 1.0));
  float fresnel = pow(1.0 - clamp(N.z, 0.0, 1.0), 3.0);
  float spec = pow(clamp(dot(N, H), 0.0, 1.0), 80.0);

  // Weaker as it comes on and as it leaves the screen.
  float entry = mix(0.2, 1.0, 4.0 * uProgress * (1.0 - uProgress));
  float bodyA = intensity * uAlpha * entry;
  float high = band * uAlpha * entry * uSwell;
  vec3 emit = (col * fresnel * 0.55 + vec3(spec) * 1.1) * high;
  gl_FragColor = dusked(vec4(col * bodyA + emit, min(bodyA + (fresnel * 0.4 + spec * 0.9) * high, 1.0)) * clear);
}`,Xn;function jr(){if(Xn!==void 0)return Xn;Xn=null;let t=document.createElement("canvas"),e=t.getContext("webgl",{alpha:!0,antialias:!1,premultipliedAlpha:!0});if(!e)return null;let n=(i,d)=>{let f=e.createShader(i);return f?(e.shaderSource(f,d),e.compileShader(f),f):null},r=n(e.VERTEX_SHADER,ss),o=n(e.FRAGMENT_SHADER,is),s=e.createProgram();if(!r||!o||!s)return null;if(e.attachShader(s,r),e.attachShader(s,o),e.linkProgram(s),!e.getProgramParameter(s,e.LINK_STATUS))return console.warn("[sweep] the band shader failed to compile",e.getShaderInfoLog(o)),null;e.useProgram(s),e.bindBuffer(e.ARRAY_BUFFER,e.createBuffer()),e.bufferData(e.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,1,1]),e.STATIC_DRAW);let l=e.getAttribLocation(s,"a");e.enableVertexAttribArray(l),e.vertexAttribPointer(l,2,e.FLOAT,!1,0,0);let u={};for(let i of["uRes","uTime","uProgress","uAlpha","uTight","uTravel","uHue","uBrightness","uSwell","uCurve","uCenter","uFrom","uOrigin","uEdge","uWake","uLine","uDots","uDpr","uLinger","uUnder","uUnderR","uUnderA","uDusk","uTones","uStops","uC0","uC1","uC2","uC3","uPalA","uPalB","uPalC","uPalD"])u[i]=e.getUniformLocation(s,i);return t.setAttribute("aria-hidden","true"),t.setAttribute("data-glass-skip",""),t.setAttribute("data-sweep-band",""),t.style.cssText="position:fixed;left:0;top:0;z-index:2147483000;pointer-events:none;margin:0",t.addEventListener("webglcontextlost",()=>{t.remove(),Xn=void 0}),Kr(),Xn={canvas:t,gl:e,at:u,hue:Math.random()*.4,born:performance.now()},Xn}function Kr(){if(document.querySelector("style[data-sweep-css]"))return;let t=document.createElement("style");t.setAttribute("data-sweep-css",""),t.textContent=as,document.head.appendChild(t)}function wo(t){let e=document.createTreeWalker(document.documentElement,NodeFilter.SHOW_ELEMENT),n=e.nextNode();for(;n;){let r=!0;if(!t.has(n)&&!n.hasAttribute("data-glass-gather")&&!n.hasAttribute("data-sweep-band")){let o=getComputedStyle(n),s=o.getPropertyValue("view-transition-name");s&&s!=="none"&&(n.setAttribute("data-sweep-unnamed",""),t.add(n)),r=o.display!=="none"}n=r?e.nextNode():ls(e)}}function ls(t){do if(t.nextSibling())return t.currentNode;while(t.parentNode());return null}function Zr(t){for(let e of t)e.removeAttribute("data-sweep-unnamed");t.clear()}var Qn,us=393*852,cs=9e6,ds={anticipation:0,pull:0,inhale:0,gatherGlow:0,gatherDots:0};function Jr(){if(Qn!==void 0)return Qn;Qn=null;let t=document.createElement("canvas"),e=new go(t,{alpha:!0});if(!e.ok)return null;t.setAttribute("aria-hidden","true"),t.setAttribute("data-glass-skip",""),t.setAttribute("data-sweep-band",""),t.style.cssText="position:fixed;left:0;top:0;z-index:2147483000;pointer-events:none;margin:0";let n=()=>{let o=document.createElement("canvas");return o.setAttribute("aria-hidden","true"),o.setAttribute("data-glass-skip",""),o.style.cssText="position:fixed;left:0;top:0;width:0;height:0;visibility:hidden;pointer-events:none",o},r={canvas:t,renderer:e,pictures:[n(),n()],cut:null};t.addEventListener("webglcontextlost",()=>{t.remove();for(let o of r.pictures)o.remove();Qn=void 0}),Kr();try{let o=document.createElement("style");o.setAttribute("data-sweep-cut",""),document.head.appendChild(o);let s=o.sheet;s&&(s.insertRule("html[data-sweep]::view-transition-old(root) {}",0),s.insertRule("html[data-sweep]::view-transition-new(sweep-lean) {}",1),r.cut=[s.cssRules[0],s.cssRules[1]])}catch{}return Qn=r,r}var hs=t=>{let[e,n,r]=ea(t);return[e*255,n*255,r*255]},bo=(t,e,n)=>[t[0]+(e[0]-t[0])*n,t[1]+(e[1]-t[1])*n,t[2]+(e[2]-t[2])*n];function fs(t,e){if(t){let[r,o,s,l]=[0,1,2,3].map(u=>hs(t[u%t.length]));return{colors:[o,s,r,l,o,bo(s,l,.5),bo(o,r,.5)],ahead:l,behind:r}}let n=r=>[0,1,2].map(o=>z(e.a[o]+e.b[o]*Math.cos(2*Math.PI*(e.c[o]*r+e.d[o])))*255);return{colors:[0,1,2,3,4,5,6].map(r=>n(r/7)),ahead:bo(n(.2),[255,255,255],.45),behind:bo(n(.7),[0,0,0],.3)}}function ms({point:t,keep:e,under:n,span:r,above:o,work:s,change:l,S:u,from:i,colors:d,taken:f,engine:m,w:x}){hn=!0;let T=e instanceof HTMLElement?e:null,P=T?.contains(document.activeElement)?document.activeElement:null;T&&(T.inert=!0);let L=()=>{!T||!T.inert||(T.inert=!1,P?.isConnected&&document.activeElement===document.body&&P.focus({preventScroll:!0}))},{canvas:_,renderer:B,pictures:S}=x,y=document.documentElement,E=innerWidth,p=innerHeight,Y=f?.lean.canvas.isConnected?f:null,oe=Y?Y.lean:qo(t,r,e,o),ee=Y?.gather??0,re=Y?.haze??0,xe=na(e,t,u.sink,ee),Ge=()=>u.beat>0?$n(u.beat):void 0,N=i==="center",D=N?"center":i==="left"||i==="right"?"horizontal":"vertical",me=i==="right",$=i==="top",U=z(Math.sqrt(E*p/us),.6,2.2),H=E/U,J=p/U,q=Wr(D),de=q;for(let[R,te]of Object.entries({...ds,...u.wave}))typeof te=="number"&&Number.isFinite(te)&&(de[R]=te);q.palette=fs(d,u.palette),q.cornerRadius=0,q.hairlineWidth/=Math.sqrt(U),q.particleSize/=Math.sqrt(U);let Pe=Io(q),_e=Xr(q),O={data:new Float32Array(_e.length*3),count:0},ae=Ho(),Le={x:0,y:0,a:0},w=N&&n?.isConnected?n.getBoundingClientRect():null,fe=me?E-t.x:t.x,ve=$?p-t.y:t.y,Fe;if(N)Fe=w&&w.width>0?{x:w.left,y:w.top,w:w.width,h:w.height}:{x:fe-29*U,y:ve-29*U,w:58*U,h:58*U};else if(D==="horizontal"){let R=Math.min(p*.5,240*U);Fe={x:-20*U,y:ve-R/2,w:40*U,h:R}}else{let R=Math.min(E-48*U,345*U);Fe={x:fe-R/2,y:p-20*U,w:R,h:40*U}}let ke={x:Fe.x/U,y:Fe.y/U,w:Fe.w/U,h:Fe.h/U},Ae=Math.min(2,devicePixelRatio||1,Math.sqrt(cs/(E*p))),Ye=Math.max(1,Math.round(E*Ae)),et=Math.max(1,Math.round(p*Ae)),A=R=>R.hasAttribute("data-glass-skip")||R===e,Et=(R,te)=>{let K=S[R];K.isConnected||document.body.appendChild(K),(K.width!==Ye||K.height!==et)&&(K.width=Ye,K.height=et);let be=K.getContext("2d");return be?(be.setTransform(me?-Ae:Ae,0,0,$?-Ae:Ae,me?Ye:0,$?et:0),be.globalAlpha=1,be.fillStyle=xn(document.body),be.fillRect(0,0,E,p),kn(be,document.body,{origin:{left:0,top:0},region:{left:0,top:0,right:E,bottom:p},skip:A}),B.setScreen(K,H,J,q.blur,te),!0):!1};_.width=Ye,_.height=et,_.style.width=`${E}px`,_.style.height=`${p}px`,_.style.transform=me||$?`scale(${me?-1:1}, ${$?-1:1})`:"",B.clear();let Ke=(R=0,te=0)=>{let K=ae.radius-Hn;if(K<=0)return"none";let be=[],Be=(ne,Q)=>be.push(`${(ne-R).toFixed(1)}px ${(Q-te).toFixed(1)}px`);for(let[ne,Q]of[[-.02,-.02],[1.02,-.02],[1.02,1.02],[-.02,1.02],[-.02,-.02]])Be(ne*E,Q*p);let Me=Math.cos(ae.tilt),he=Math.sin(ae.tilt);for(let ne=0;ne<=56;ne++){let Q=ne/56*Math.PI*2,Oe=((Math.cos(Q)>=0?ae.spine:-ae.spine)+K*Math.cos(Q))/ae.squash,Ct=K*Math.sin(Q),nn=(ae.ox+Me*Oe-he*Ct)*U,on=(ae.oy+he*Oe+Me*Ct)*U;Be(me?E-nn:nn,$?p-on:on)}return`polygon(evenodd, ${be.join(", ")})`},Rt=Hn+q.swell+12,we="waiting",Se=performance.now(),Ee=0,We=0,tt=0,zt=1,gt={gather:ee,haze:re},Bt=!1,bt=null,at=null,$e=new Set,C=()=>{for(let R of x.cut??[])R.style.clipPath=""},V=()=>{let R=!!bt&&!ae.hasCleared;bt?.skipTransition(),oe?.end(),oe=null,L(),R&&Bt&&(Bt=!1,Et(1,"content"))},I=R=>{V(),R instanceof PointerEvent&&R.isPrimary&&R.button===0&&ta(R)},Z=()=>{bt=null,at?.cancel(),at=null,C();for(let R of xo)removeEventListener(R,I,!0);y.removeAttribute("data-sweep"),Zr($e),e?.removeAttribute("data-sweep-kept"),we==="run"&&V()},le=()=>{tt=performance.now(),zt=gt.gather,we="run"},Ue=R=>R.catch(()=>{}).then(()=>{V(),Bt=!1,Et(0,"content"),requestAnimationFrame(le)}),ye=()=>{we="turn",oe?.still(),Et(0,"content"),document.body.appendChild(_),wo($e),y.setAttribute("data-sweep",""),w&&e?.setAttribute("data-sweep-kept","");let R=Promise.resolve(),te=!1,K=document.startViewTransition(async()=>{R=Promise.resolve().then(l),te=!await Promise.race([R.then(()=>!0,()=>!0),$n(Yr).then(()=>!1)]),te||(Bt=Et(1,"revealed"),wo($e))});bt=K,K.finished.catch(()=>{}).then(Z),K.ready.then(()=>{if(te){K.skipTransition(),Ue(R);return}if(w)try{at=y.animate({opacity:[1,0]},{duration:1e3,fill:"both",easing:"linear",pseudoElement:"::view-transition-old(sweep-keep)"}),at.pause()}catch{}for(let be of xo)addEventListener(be,I,{capture:!0,passive:!0});le()},()=>{Ue(R)})},Ze=()=>{oe?.end(),oe=null,xe.end(),bt?.skipTransition(),C(),B.lost||B.clear(),_.remove(),hn=!1,L()};Promise.all([s,$n(u.gather)]).then(Ge).then(()=>{Ee=performance.now(),We=gt.gather,we="snap"},Ze);let st=w?Math.max(...[w.left,w.right].flatMap(R=>[w.top,w.bottom].map(te=>Math.hypot(R-(w.left+w.width/2),te-(w.top+w.height/2))))):0;return m.drive(()=>{if(!hn)return!1;let R=performance.now(),{gather:te,haze:K}=gt;if(we==="waiting"||we==="snap"){let be=z((R-Se)/(u.gather+u.beat));if(te=ee+Math.max(0,u.hold-ee)*Zt(be)*be,K=re,we==="snap"){let Be=Math.max(u.strike,We),Me=Be>0?u.snap*(1-We/Be):0,he=Me>0?z((R-Ee)/Me):1;if(te=We+(Be-We)*Qr(he),K=re+(1-re)*Zt(he),he>=1)return gt={gather:te,haze:K},oe?.lean(te,K),xe.to(te),ye(),!0}}else if(we==="run"){if(B.lost)return Ze(),!1;let be=R-tt,Be=z(be/(Pe*1e3)),Me=Math.max(0,1-be/Math.max(1,u.letGo))**2;if(te=zt*Me,K=Math.min(1,zt)*Me,Be>=1)return Ze(),!1;if(Ur(Be,ke,H,J,q,null,ae),bt){if(ae.hasCleared)V();else if(x.cut){x.cut[0].style.clipPath=Ke();let ne=oe?.canvas.getBoundingClientRect();x.cut[1].style.clipPath=ne?Ke(ne.left,ne.top):""}at&&(at.currentTime=Zt(z((ae.radius*U-st-24)/(.3*p)))*1e3)}let he=0;for(let ne of _e)$r(ne,ae,ke,q,Le),!(Le.a<=.002)&&(O.data[he*3]=Le.x,O.data[he*3+1]=Le.y,O.data[he*3+2]=Math.floor(ne.size*10)+Math.min(Le.a,.999),he++);O.count=he,B.setSize(H,J),B.setBlur(q.blur),B.render(ae,q,Hr(Be*Pe,H,J,0,q.rimPulse),O,{floor:0,gain:1,round:!0,same:!Bt,release:Bt?Rt:0})}return gt={gather:te,haze:K},oe?.lean(te,K),xe.to(te),!0}),!0}var Zt=t=>t*t*(3-2*t),Qr=t=>1-(1-t)**3,ea=t=>{let e=t.replace("#",""),n=parseInt(e.length===3?e.replace(/./g,"$&$&"):e,16)||0;return[(n>>16)/255,(n>>8&255)/255,(n&255)/255]},$n=t=>new Promise(e=>setTimeout(e,t));function ta(t){let e=o=>{if(r(),o.target!==document.documentElement)return;let s=document.elementFromPoint(t.clientX,t.clientY);!(s instanceof HTMLElement)||s===document.documentElement||(o.stopImmediatePropagation(),s.closest("a[href], button, input, select, textarea, summary, [tabindex]")?.focus({preventScroll:!0}),s.click())},n=setTimeout(()=>r(),1500),r=()=>{clearTimeout(n),removeEventListener("click",e,!0)};addEventListener("click",e,!0)}function ps({zone:t,along:e,lag:n,center:r,sideways:o,far:s}){let i=n+t,d=Math.ceil((i+t+1.5*e)/4),f=d*4,m=document.createElement("canvas");m.width=o?d:96,m.height=o?96:d;let x=m.getContext("2d");if(!x)return null;let T=x.createImageData(m.width,m.height);for(let _=0;_<96;_++){let B=z(((_+.5)/96-r)/.5,-1,1),S=i-n*B*B;for(let y=0;y<d;y++){let E=z(((y+.5)*4-S+t)/(2*t)),p=s?d-1-y:y;T.data[(o?_*m.width+p:p*m.width+_)*4+3]=Math.round(255*E*E*(3-2*E))}}x.putImageData(T,0,0);let P=m.toDataURL("image/png"),L=new Image;return L.src=P,L.decode?.().catch(()=>{}),{url:P,length:f,crest:i,read:L}}var hn=!1,$o=()=>typeof document<"u"&&!document.hidden&&typeof document.startViewTransition=="function"&&!matchMedia("(prefers-reduced-motion: reduce)").matches,qo=(t,e,n,r)=>zr(t,{span:e??Math.min(innerWidth,innerHeight),keep:n,above:r,skip:n&&(o=>o===n)});function na(t,e,n,r){let o=n>0&&t instanceof HTMLElement?t:null;if(!o)return{to:u=>{},end:()=>{}};let s=o.getBoundingClientRect(),l={origin:o.style.transformOrigin,transform:o.style.transform};return o.style.transformOrigin=`${e.x-s.left}px ${e.y-s.top}px`,{to:u=>{o.style.transform=`scale(${(1/(1+n*Ve.pull*Math.max(0,u-r))).toFixed(4)})`},end:()=>{o.style.transformOrigin=l.origin,o.style.transform=l.transform}}}var Bn=null;function oa({at:t,keep:e,under:n=e,span:r,above:o,tune:s,work:l,change:u,...i}){let d={...jt,...s},f=i.from??d.from,m=i.colors!==void 0?i.colors:d.colors,x=Bn;Bn=null;let T=$o()&&!hn?$t():null,P=T&&d.look==="wave"?Jr():null;if(T&&P)return ms({point:t,keep:e,under:n,span:r,above:o,work:l,change:u,S:d,from:f,colors:m?.length?m:null,taken:x,engine:T,w:P});let L=T&&jr();if(!T||!L)return x?.lean.end(),!1;hn=!0;let _=e instanceof HTMLElement?e:null,B=_?.contains(document.activeElement)?document.activeElement:null;_&&(_.inert=!0);let{canvas:S,gl:y,at:E}=L,p=document.documentElement,Y=innerWidth,oe=innerHeight,ee=Math.min(2,devicePixelRatio||1),re=x?.lean.canvas.isConnected?x:null,xe=re?re.lean:qo(t,r,e,o),Ge=re?.gather??0,N=re?.haze??0,D=na(e,t,d.sink,Ge),me=()=>d.beat>0?$n(d.beat):void 0,$=m?.length?m:null,U=f==="center",H=f==="left"||f==="right",J=f==="bottom"||f==="right",q=d.wake>0&&!!$,de=Math.max(.2,d.linger),Pe=q?de:Math.max(.2,Math.sqrt(4.6/d.tight)),_e=Math.hypot(Math.max(t.x,Y-t.x),Math.max(t.y,oe-t.y))/oe,O=U?{start:0,end:_e+Pe}:{start:-.2,end:1+Pe+d.curve},ae=z(H?t.y/oe:t.x/Y),Le=(R,te)=>{let K=J?1-te:te;return H?[K*Y,R*oe]:[R*Y,K*oe]},w=(R,te=0,K=0)=>{let be=O.start+(O.end-O.start)*R,Be=[],Me=(he,ne)=>Be.push(`${(he-te).toFixed(1)}px ${(ne-K).toFixed(1)}px`);if(U){let he=[[-.02,-.02],[1.02,-.02],[1.02,1.02],[-.02,1.02],[-.02,-.02]];for(let[ne,Q]of he)Me(ne*Y,Q*oe);for(let ne=0;ne<=48;ne++){let Q=ne/48*Math.PI*2;Me(t.x+Math.cos(Q)*be*oe,t.y+Math.sin(Q)*be*oe)}return`polygon(evenodd, ${Be.join(", ")})`}for(let he=0;he<=32;he++){let ne=-.02+1.04*he/32,Q=z((ne-ae)/.5,-1,1);Me(...Le(ne,be-d.curve*Q*Q))}return Me(...Le(1.02,be+3)),Me(...Le(-.02,be+3)),`polygon(${Be.join(", ")})`},fe=H?Y:oe,ve=U?0:Math.max(0,d.soft)*.5*fe/Math.sqrt(d.tight),Fe=ve>0?ps({zone:ve,along:fe,lag:d.curve*fe,center:ae,sideways:H,far:J}):null,ke=((U?_e:1+d.curve+ve/fe)-O.start)/(O.end-O.start);S.width=Math.round(Y*ee),S.height=Math.round(oe*ee),S.style.width=`${Y}px`,S.style.height=`${oe}px`,y.viewport(0,0,S.width,S.height),y.uniform2f(E.uRes,S.width,S.height),y.uniform1f(E.uTight,d.tight),y.uniform2f(E.uTravel,O.start,O.end),y.uniform1f(E.uHue,L.hue),y.uniform1f(E.uBrightness,p.getAttribute("data-theme")==="dark"?d.dim:d.brightness),y.uniform1f(E.uSwell,d.swell),y.uniform1f(E.uCurve,d.curve),y.uniform1f(E.uCenter,ae),y.uniform1f(E.uFrom,rs.indexOf(f)),y.uniform2f(E.uOrigin,t.x*ee,t.y*ee),y.uniform1f(E.uEdge,d.edge*ee),y.uniform1f(E.uTones,d.tones),y.uniform1f(E.uWake,d.wake*ee),y.uniform1f(E.uLine,Math.max(.5,d.line)*ee),y.uniform1f(E.uDots,d.dots),y.uniform1f(E.uDpr,ee),y.uniform1f(E.uLinger,de);let Ae=U&&n?n.getBoundingClientRect():null,Ye=()=>{let R=n?.isConnected?n.getBoundingClientRect():null;if(!n||!R||R.width<=0)return;let te=Math.min(R.width/2,R.height/2,parseFloat(getComputedStyle(n).borderTopLeftRadius)||0);y.uniform4f(E.uUnder,(R.left+R.width/2)*ee,(R.top+R.height/2)*ee,R.width/2*ee,R.height/2*ee),y.uniform1f(E.uUnderR,te*ee)};y.uniform4f(E.uUnder,0,0,0,0),Ae&&Ye();let et=Ae?Math.max(Math.hypot(Ae.left-t.x,Ae.top-t.y),Math.hypot(Ae.right-t.x,Ae.top-t.y),Math.hypot(Ae.left-t.x,Ae.bottom-t.y),Math.hypot(Ae.right-t.x,Ae.bottom-t.y)):0,A=[(et+24)/(O.end*oe),(et+24)/(O.end*oe)+.3/O.end].map(R=>z(R,0,.98)),Et=R=>1-Zt(z((R-A[0])/Math.max(.001,A[1]-A[0])));if(y.uniform1f(E.uStops,$?1:0),$)for(let R=0;R<4;R++)y.uniform3f(E[`uC${R}`],...ea($[R%$.length]));let{a:Ke,b:Rt,c:we,d:Se}=d.palette;y.uniform3f(E.uPalA,Ke[0],Ke[1],Ke[2]),y.uniform3f(E.uPalB,Rt[0],Rt[1],Rt[2]),y.uniform3f(E.uPalC,we[0],we[1],we[2]),y.uniform3f(E.uPalD,Se[0],Se[1],Se[2]),y.clearColor(0,0,0,0),y.clear(y.COLOR_BUFFER_BIT),document.body.appendChild(S);let Ee=d.hold>=d.strike,We="waiting",tt=performance.now(),zt=0,gt=0,Bt=0,bt=1,at=1,$e={gather:Ge,haze:N,progress:0,strength:0},C=null,V=[],I=new Set,Z=()=>{C?.skipTransition(),xe?.end(),xe=null},le=R=>{Z(),R instanceof PointerEvent&&R.isPrimary&&R.button===0&&ta(R)},Ue=()=>{C=null;for(let R of V)R.cancel();V=[];for(let R of xo)removeEventListener(R,le,!0);p.removeAttribute("data-sweep"),Zr(I),e?.removeAttribute("data-sweep-kept"),We==="run"&&Z()},ye=()=>{Bt=performance.now(),bt=$e.strength,at=$e.gather,We="run"},Ze=()=>{We="turn",xe?.still(),wo(I),p.setAttribute("data-sweep",""),Ae&&e?.setAttribute("data-sweep-kept","");let R=Promise.resolve(),te=!1,K=document.startViewTransition(async()=>{R=Promise.resolve().then(u),te=!await Promise.race([R.then(()=>!0,()=>!0),$n(Yr).then(()=>!1)]),te||wo(I)});C=K,K.finished.catch(()=>{}).then(Ue),K.ready.then(()=>{if(te){K.skipTransition(),R.catch(()=>{}).then(()=>{Z(),requestAnimationFrame(ye)});return}let be=(ne,Q=0,Oe=0)=>{try{let Ct=p.animate({clipPath:[w(0,Q,Oe),w(1,Q,Oe)]},{duration:1e3,fill:"both",easing:"linear",pseudoElement:ne});Ct.pause(),V.push(Ct)}catch{}},Be=(ne,Q=0,Oe=0)=>{if(!Fe)return!1;try{let Ct=Lt=>{let it=(O.start+(O.end-O.start)*Lt)*fe-Fe.crest,lt=J?fe-it-Fe.length:it;return H?`${(lt-Q).toFixed(1)}px ${-Oe}px`:`${-Q}px ${(lt-Oe).toFixed(1)}px`},nn=H?`${Fe.length}px ${oe}px`:`${Y}px ${Fe.length}px`,on=`url("${Fe.url}")`,Te=p.animate({maskImage:[on,on],maskSize:[nn,nn],maskRepeat:["no-repeat","no-repeat"],maskPosition:[Ct(0),Ct(1)]},{duration:1e3,fill:"both",easing:"linear",pseudoElement:ne});return Te.pause(),V.push(Te),!0}catch{return!1}},Me=(ne,Q=0,Oe=0)=>{Be(ne,Q,Oe)||be(ne,Q,Oe)};Me("::view-transition-old(root)");let he=xe?.canvas.getBoundingClientRect();if(he&&Me("::view-transition-new(sweep-lean)",he.left,he.top),Ae)try{let ne=p.animate({opacity:[1,1,0,0],offset:[0,A[0],A[1],1]},{duration:1e3,fill:"both",easing:"linear",pseudoElement:"::view-transition-old(sweep-keep)"});ne.pause(),V.push(ne)}catch{}for(let ne of xo)addEventListener(ne,le,{capture:!0,passive:!0});ye()},()=>R.catch(()=>{}).then(()=>{Z(),ye()}))},st=()=>{xe?.end(),xe=null,D.end(),C?.skipTransition(),S.remove(),hn=!1,_&&(_.inert=!1,B?.isConnected&&document.activeElement===document.body&&B.focus({preventScroll:!0}))};return Promise.all([l,$n(d.gather)]).then(me).then(()=>{zt=performance.now(),gt=$e.gather,We="snap"},st),T.drive(()=>{if(!hn)return!1;let R=performance.now(),{gather:te,haze:K,progress:be,strength:Be}=$e,Me={along:0,ring:0};if(We==="waiting"||We==="snap"){let he=z((R-tt)/(d.gather+d.beat));if(te=Ge+Math.max(0,d.hold-Ge)*Zt(he)*he,K=Ee?Math.max(N,Math.min(1,te)):N,Be=(Ee?1:.55)*Zt(he),be=d.peek*Zt(he),We==="snap"){let ne=Math.max(d.strike,gt),Q=ne>0?d.snap*(1-gt/ne):0,Oe=Q>0?z((R-zt)/Q):1;te=gt+(ne-gt)*Qr(Oe),K=N+(1-N)*Zt(Oe),Be=Math.max(Be,Zt(Oe)),Oe>=1&&Ze()}}else if(We==="run"){let he=R-Bt,ne=z(he/d.run),Q=Math.max(0,1-he/d.release)**2;te=at*Q,K=Math.min(1,at)*Q;let Oe=d.rippleRun>0?z(he/d.rippleRun):1;Me={along:Ve.peek+(1-Ve.peek)*(1-(1-Oe)**2.4),ring:d.ripple*(1-Oe)**1.2*Zt(z(he/d.ramp))},be=d.peek+(1-d.peek)*(1-(1-ne)**2.4),Be=(q?1-Zt(z((ne-.7)/.3)):(1-ne)**1.2)*(bt+(1-bt)*Zt(z(he/d.ramp)));for(let Ct of V)Ct.currentTime=z(be)*1e3;if(C&&be>=ke&&Z(),ne>=1)return st(),!1}return $e={gather:te,haze:K,progress:be,strength:Be},xe?.lean(te,K),D.to(te),xe?.ripple(Me.along,Me.ring),y.uniform1f(E.uTime,(R-L.born)/1e3),y.uniform1f(E.uProgress,be),y.uniform1f(E.uAlpha,z(Be*d.alpha,0,1.5)),y.uniform1f(E.uUnderA,We==="run"?Et(be):1),y.uniform1f(E.uDusk,z(d.dusk)*z(te)),Ae&&Ye(),y.clear(y.COLOR_BUFFER_BIT),y.drawArrays(y.TRIANGLE_STRIP,0,4),!0}),!0}function vo(t,e=jt.from){let n=t.getBoundingClientRect(),r=e==="center"&&t.matches('[role="slider"]'),o={x:r?n.right-n.height/2:n.left+n.width/2,y:n.top+n.height/2},s=0;for(let f of document.querySelectorAll("[data-sweep-above]"))s=Math.max(s,f.getBoundingClientRect().bottom);let l=s<o.y?s:0,u=e==="top"?{x:o.x,y:l}:e==="bottom"?{x:o.x,y:innerHeight}:e==="left"?{x:0,y:o.y}:e==="right"?{x:innerWidth,y:o.y}:o,i=e==="center"&&s<o.y?(o.y-s)/Ve.reach:1/0,d=r&&t.querySelector('[data-glass-slide="disc"]')||t;return{at:u,keep:t.closest("[data-sweep-keep]")??t,under:d,span:Math.min(innerWidth,innerHeight,i),above:l,from:e}}function Vo(t,e=jt.from){if(typeof window>"u")return()=>{};let n=0,r=0,o=!1,s=[()=>{if(!t?.isConnected)return;let{at:i,keep:d,span:f,above:m}=vo(t,e);Gr(i,{span:f??Math.min(innerWidth,innerHeight),keep:d,above:m,skip:d&&(x=>x===d)})},()=>{jt.look==="wave"&&Jr()?null:jr()}],l=()=>{if(o)return;let i=!hn&&!Bn&&$o()&&$t()?s.shift():void 0;if(i){try{i()}catch{}s.length&&u()}},u=()=>{typeof requestIdleCallback=="function"?r=requestIdleCallback(l,{timeout:2e3}):n=window.setTimeout(l,120)};return u(),()=>{o=!0,window.clearTimeout(n),r&&typeof cancelIdleCallback=="function"&&cancelIdleCallback(r)}}function ra(t,e=jt.from){let n=!1,r=!1,o=null,s=()=>{},l=()=>{},u=typeof window<"u"&&jt.warm>0?window.setTimeout(()=>{l=Vo(t,e)},jt.warm):0,i=()=>{window.clearTimeout(u),l()},d=()=>{o&&Bn===o&&(Bn=null,o.lean.end()),o=null},f=()=>{if(o&&Bn!==o)o=null;else{let L=z(Number(t.getAttribute("aria-valuenow"))/100||0);if(!o&&L>0&&jt.drag>0){let{at:_,keep:B,span:S,above:y}=vo(t,e),E=qo(_,S,B,y);E?o=Bn={lean:E,gather:0,haze:0}:n=!1}if(o&&(L<=0&&!n||!o.lean.canvas.isConnected)&&(d(),n=!1),o){let _=L**Math.max(.05,jt.dragCurve);return o.gather=jt.drag*_,o.haze=jt.dragHaze*_,o.lean.lean(o.gather,o.haze),!0}if(n)return!0}return r=!1},m=()=>{if(n=!0,i(),r||!$o()||hn)return;let L=$t();L&&(r=!0,s=L.drive(f))},x=()=>{n=!1},T=["pointerdown","keydown"],P=["pointerup","pointercancel","keyup","blur"];for(let L of T)t.addEventListener(L,m);for(let L of P)t.addEventListener(L,x);return()=>{for(let L of T)t.removeEventListener(L,m);for(let L of P)t.removeEventListener(L,x);i(),s(),d()}}var gs={upstream:Kt,mountLayer:(t,e)=>Mo(Tr,e,t),mountLens:(t,e)=>Mo(Pr,e,t),getGlassEngine:$t,setGlassTempo:pr,glassTempo:mr,followGlass:Rr,lightGlass:Sr,sweepPage:oa,sweepFrom:vo,warmSweep:Vo,pullPage:ra,gatherPage:Dr,canGather:No,GATHER:Ve,SWEEP:jt,GLASS_CSS:Do,GLOW:Cn,LIGHT:Pt,PULL:Xe,SPRINGS:Ft};window.LiquidGlassKit=gs;})();
