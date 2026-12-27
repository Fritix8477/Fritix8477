'use strict';
// GitHub Actions : aucun module externe et aucune donnée de dépôt privé.
const { execFileSync } = require('node:child_process');

function api(path, method = 'GET', body) {
  const cmd = ['api', '--method', method, '-H', 'Accept: application/vnd.github+json', path];
  if (body) cmd.push('--input', '-');
  return JSON.parse(execFileSync('gh', cmd, {
    input: body ? JSON.stringify(body) : undefined, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024
  }));
}

function pages(path) {
  const rows = [];
  for (let i = 1; ; i++) {
    const list = api(path + (path.includes('?') ? '&' : '?') + 'per_page=100&page=' + i);
    if (!Array.isArray(list)) throw Error('Réponse incomplète.');
    rows.push(...list);
    if (list.length < 100) return rows;
  }
}

function collect(login, now) {
  const latest = now.toISOString().slice(0, 10);
  const year = latest.slice(0, 4);
  const account = api('users/' + login);
  const repos = pages('users/' + login + '/repos?type=owner')
    .filter(r => !r.fork && !r.private && r.owner.id === account.id);
  if (!repos.length) throw Error('Liste des dépôts vide, conservation des visuels en ligne.');
  const d = { latest, months: Array(12).fill(0), total: 0, repWith: 0,
    repoTotal: repos.length, languages: Object.create(null) };
  for (const repo of repos) {
    if (repo.language) d.languages[repo.language] = (d.languages[repo.language] || 0) + 1;
    if (repo.size === 0) continue;
    const url = 'repos/' + repo.full_name + '/commits?author=' + login +
      '&since=' + year + '-01-01T00:00:00Z&until=' + now.toISOString();
    const seen = new Set();
    for (const c of pages(url)) {
      if (c.author?.id !== account.id || seen.has(c.sha)) continue;
      const date = new Date(c.commit.author.date).toISOString();
      if (date.slice(0,4) !== year || date > now.toISOString()) continue;
      seen.add(c.sha);
      d.months[Number(date.slice(5,7)) - 1]++;
      d.total++;
    }
    if (seen.size) d.repWith++;
  }
  return d;
}

// Le workflow ne modifie que les deux images de la branche des statistiques.
function publish(repo, charts) {
  const base = 'repos/' + repo + '/git/';
  const branch = 'profile-stats';
  const ref = api(base + 'ref/heads/' + branch);
  const old = api(base + 'commits/' + ref.object.sha);
  const files = api(base + 'trees/' + old.tree.sha).tree;
  const tree = Object.entries(charts).map(([path, content]) => ({path, mode:'100644', type:'blob', content}));
  if (files.length !== 2 || !files.every(x => Object.hasOwn(charts, x.path) && x.type === 'blob')) {
    throw Error('Branche de statistiques inattendue.');
  }
  const next = api(base + 'trees', 'POST', {base_tree: old.tree.sha, tree});
  if (next.sha === old.tree.sha) return console.log('Graphiques déjà à jour.');
  const commit = api(base + 'commits', 'POST', {
    message: 'Actualiser les graphiques du profil', tree: next.sha, parents: [old.sha]
  });
  const result = api(base + 'refs/heads/' + branch, 'PATCH', {sha: commit.sha, force: false});
  if (result.object.sha !== commit.sha) throw Error('Publication non confirmée.');
  console.log('Visuels publiés : ' + result.object.sha);
}

// Rendu adaptatif pour le README et sa version mobile.
const rnd=n=>Number(n.toFixed(2)),safe=x=>String(x).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const base='#0d1516',hair='#253537',white='#eff8f5',muted='#a3bab8',mint='#55efb1',blue='#71c8ff';
const tag=(t,a,s='')=>'<'+t+' '+Object.entries(a).map(([k,v])=>k+'="'+safe(v)+'"').join(' ')+(s?'>'+s+'</'+t+'>':'/>');
const rc=(x,y,w,h,rx,fill,stroke='none',op=1)=>tag('rect',{x,y,width:w,height:h,rx,fill,stroke,opacity:op});
const circle=(x,y,r,f,s='none',sw=1,o=1)=>tag('circle',{cx:x,cy:y,r,fill:f,stroke:s,'stroke-width':sw,opacity:o});
const stroke=(d,c,w=1,o=1,extra={})=>tag('path',{d,stroke:c,'stroke-width':w,opacity:o,fill:'none','stroke-linecap':'round','stroke-linejoin':'round',...extra});
const line=(x,y,X,Y,c=hair,w=1,o=1,extra={})=>stroke('M'+x+' '+y+' L'+X+' '+Y,c,w,o,extra);
const group=(tr,s)=>'<g transform="'+tr+'">'+s+'</g>';
const mono="'SFMono-Regular',Consolas,'Liberation Mono',monospace";
const txt=(x,y,s,size=18,color=white,b=500,pos="start",spacing=0,font="Inter, 'Segoe UI', Helvetica, Arial, sans-serif")=>tag("text",{x,y,'text-anchor':pos,'font-family':font,'font-size':size,'letter-spacing':spacing,'font-weight':b,fill:color},safe(s));
const svg=(w,h,description,parts)=>'<svg xmlns="http://www.w3.org/2000/svg" width="'+w+'" height="'+h+'" viewBox="0 0 '+w+' '+h+'" role="img" aria-label="'+safe(description)+'"><title>'+safe(description)+'</title>'+parts.join('\n')+'</svg>\n';
const basePanel=(w,h)=>rc(1,1,w-2,h-2,17,'#0e1719','#283b3c');
function render(d){
const charts = {};
function wrapSvg(name,w,h,alt,parts){charts[name+'.svg']=svg(w,h,alt,parts);}
const w=504,h=326,gap=16;
const year=d.latest.slice(0,4),palette={JavaScript:'#f6dc52',CSS:'#ba8df6',HTML:'#fc754c',Lua:'#8d97ff',TypeScript:'#5aabff',Luau:'#3db6ff'};
const items=Object.entries(d.languages).sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0]));
const langs=items.length<=6?items:items.slice(0,5).concat([["Autres",items.slice(5).reduce((n,[k,v])=>n+v,0)]]);
const month=Number(d.latest.slice(5,7))-1;
const known=langs.reduce((n,[k,v])=>n+v,0);
function activity(){
 const f=[basePanel(w,h),txt(25,41,'Commits publics cumulés',21,white,650,'start',-.48),txt(476,40,d.latest.split('-').reverse().join('/'),16,muted,500,'end')];
 const count=d.total;
 f.push(txt(25,100,count,count<1000?47:35,mint,700,'start',-1.6),txt(32+String(count).length*(count<1000?29:22),97,count===1?'commit':'commits',18,white,500),txt(477,97,d.repWith+(d.repWith===1?' dépôt actif':' dépôts actifs'),17,muted,500,'end'));
 const step=Math.max(1,Math.ceil(count/(count>40?20:4))*(count>40?5:1)),mid=4*step;
 const X=i=>rnd(57+414*i/11),Y=n=>rnd(268-135*n/mid);
 for(let i=0;i<5;i++){
  const y=Y(i*step);
  f.push(line(55,y,478,y,'#729492',1,.29,{'stroke-dasharray':i?'3 5':'none'}),txt(45,y+5,step*i,step*i>999?12:15,muted,500,'end'));
 }
 let sum=0;
 const pts=d.months.slice(0,month+1).map((v,i)=>[X(i),Y(sum+=v)]);
 if(sum!==count||pts.length!==month+1)throw Error('totaux');
 let curve='M'+pts[0].join(' ');
 // Interpolation monotone : aucun sommet artificiel entre deux relevés.
 const slope=pts.map(([x,y],i)=>{if(!i||i===month)return 0;let a=y-pts[i-1][1],b=pts[i+1][1]-y;return a*b<=0?0:2*a*b/(a+b)});
 for(let i=1;i<pts.length;i++){
  let [x,y]=pts[i-1],[u,v]=pts[i],dx=(u-x)/3;
  curve+=' C'+[x+dx,y+slope[i-1]/3,u-dx,v-slope[i]/3,u,v].map(rnd).join(' ');
 }
 f.push('<defs><linearGradient id="area" x1="0%" x2="0%" y1="0%" y2="100%"><stop stop-color="#4ef4b2" stop-opacity=".45"/><stop offset="1" stop-color="#4ef4b2" stop-opacity=".025"/></linearGradient></defs>',tag('path',{d:curve+' L'+X(month)+' 268 L57 268 Z',fill:'url(#area)'}),stroke(curve,mint,3.8));
 let labs='JFMAMJJASOND'.split('');
 labs.forEach((v,i)=>{const x=X(i);
    f.push(txt(x,301,labs[i],16,i===month?mint:muted,550,'middle'));
    if(i>month)return;
    const y=pts[i][1];
    if(i===month)f.push(circle(x,y,11,mint,'none',0,.15));
    f.push(circle(x,y,i===month?5.9:3.7,mint,'#102322',1.8))
 });
 return f.join('\n')
}
function chart(){
 let f=[basePanel(w,h),txt(25,41,'Langage principal par dépôt',21,white,650,'start',-.5),txt(25,72,known+(known===1?' dépôt public sur ':' dépôts publics sur ')+d.repoTotal+' avec un langage identifié',16,muted,500)];
 let x=124,y=195,r=75,angle=-Math.PI/2;
 const dot=a=>[rnd(x+r*Math.cos(a)),rnd(y+r*Math.sin(a))].join(' ');
 langs.forEach(([k,num],i)=>{
   let a=angle+.026,b=angle+num*2*Math.PI/known-.026;
   f.push(stroke('M'+dot(a)+' A'+r+' '+r+' 0 '+(b-a>Math.PI?1:0)+' 1 '+dot(b),palette[k]||['#76dfbc','#f9d55e','#f59fa1','#ca90f2','#75baf6','#9db2b6'][i],23,1,{'stroke-linecap':'butt'}));
   angle=b+.026;
   let y0=114+i*32;
   f.push(circle(261,y0,5.6,palette[k]||['#76dfbc','#f9d55e','#f59fa1','#ca90f2','#75baf6','#9db2b6'][i]),txt(278,y0+6,k.length>19?k.slice(0,18)+"…":k,k.length>16?14:17,white,500),txt(469,y0+6,num,18,white,650,'end'));
 });
 f.push(txt(x,y+3,known,40,white,700,'middle',-1),txt(x,y+25,known===1?'dépôt':'dépôts',16,muted,500,'middle'));
 return f.join('\n')
}
for(let phone of [false,true]){
 let alt=d.total+' commits publics cumulés en '+year+' · Nombre de dépôts par langage principal : '+langs.map(([k,n])=>k+' ('+n+')').join(', ');
 let a=activity(),b=chart();
 wrapSvg(phone?'github-mobile':'github',phone?w:2*w+gap,phone?2*h+gap:h,alt,[a,group('translate('+(phone?'0 '+(h+gap):(w+gap)+' 0')+')',b)])
}
 return charts;
}

if (require.main === module) {
  const repo = process.env.GITHUB_REPOSITORY;
  if (!repo || repo.split('/').length !== 2 || repo.split('/')[0] !== repo.split('/')[1]) {
    throw Error('Ce programme est réservé au dépôt de profil.');
  }
  const numbers = collect(repo.split('/')[0], new Date());
  console.log(numbers.total + ' commits ; ' + numbers.repoTotal + ' dépôts publics.');
  publish(repo, render(numbers));
}

module.exports = { collect, render, publish };
