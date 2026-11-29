import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {makeWorker} from '../worker/index.mjs';

const source=await readFile(new URL('../dist/index.html',import.meta.url),'utf8');
const worker=makeWorker(source);
const html=await (await worker.fetch(new Request('https://example.test/'),{GLOBAL_COVERAGE:'true'})).text();
test('international homepage and all guided examples use global wording, California fallback stays intact',async()=>{
  assert.match(html,/Explore the world, your way/);
  const prompts=Array.from(html.matchAll(/class="action" data-prompt="([^"]+)"/g),m=>m[1]);
  assert.deepEqual(prompts,[
    'Where in California can I go downhill skiing and trail running on the same trip in March?',
    'Where around Lake Biwa in Japan can I combine hiking and road cycling for an unforgettable autumn adventure?',
    'Where in France can I kitesurf in spring as an intermediate rider?'
  ]);
  assert.match(html,/Find a unique adventure/);
  assert.match(html,/Lisbon, Portugal/);
  assert.doesNotMatch(html.split('<script type=')[0],/Chamonix|Thanksgiving|Queenstown|Santa Cruz/);
  const fallback=await (await worker.fetch(new Request('https://example.test/'),{})).text();
  assert.match(fallback,/Explore California, your way/);
});

test('global UI renders international pins, safely escapes names, and allows selecting a destination',async()=>{
  const nodes=new Map();
  const node=id=>{if(!nodes.has(id))nodes.set(id,{value:'',innerHTML:'',textContent:'',classList:{toggle(){},add(){},remove(){}},querySelectorAll:()=>[],setAttribute(){},scrollIntoView(){},focus(){},reset(){}});return nodes.get(id)};
  const sandbox={document:{documentElement:{dataset:{globalCoverage:'true'}},getElementById:node,querySelectorAll:()=>[]},window:{scrollTo(){}},Intl,console};
  vm.createContext(sandbox);
  const script=html.match(/<script type="module">([\s\S]*?)<\/script>/)[1];
  vm.runInContext(script,sandbox);
  vm.runInContext("activeSet=[{name:'Chamonix <test>',lat:45.9237,lon:6.8694},{name:'Queenstown',lat:-45.0312,lon:168.6626},{name:'No location',lat:null,lon:null}];globalMapDraw()",sandbox);
  assert.match(node('map').innerHTML,/aria-label="Chamonix &lt;test&gt;"/);
  assert.match(node('map').innerHTML,/aria-label="Queenstown"/);
  assert.doesNotMatch(node('map').innerHTML,/NaN|Infinity|data-index="2"/);
  vm.runInContext('select(1)',sandbox);
  assert.match(node('legend').textContent,/Queenstown/);
  assert.match(node('map').innerHTML,/class="pin active" data-index="1"/);
  vm.runInContext('select(2)',sandbox);
  assert.match(node('legend').textContent,/no verified coordinates/);
});

test('global composer forwards destination and exact transfer limit, then renders cards and route evidence',async()=>{
  const nodes=new Map();
  const node=id=>{if(!nodes.has(id))nodes.set(id,{value:'',innerHTML:'',textContent:'',classList:{toggle(){},add(){},remove(){}},querySelectorAll:()=>[],setAttribute(){},scrollIntoView(){},focus(){},reset(){}});return nodes.get(id)};
  let posted;
  const sandbox={document:{documentElement:{dataset:{globalCoverage:'true'}},getElementById:node,querySelectorAll:()=>[]},window:{scrollTo(){}},Intl,console,
    fetch:async(url,options)=>{assert.equal(url,'/api/plan');posted=JSON.parse(options.body);return {ok:true,json:async()=>({status:'results',message:'Explore two areas.',candidates:[{id:'a',name:'Chamonix',geography:'Haute-Savoie, France',sports:['trail running'],lat:45.92,lon:6.86,desc:'Trail area',check:'Check local conditions',sourceUrl:'https://example.test/chamonix'}],trace:[],metrics:{toolCalls:3},routeEvidence:[{from_candidate_id:'a',to_candidate_id:'b',data:{status:'estimate_available',durationSeconds:600,source:'Mapbox Directions'},comparison:'within_limit'}],weatherEvidence:[]})}}};
  vm.createContext(sandbox);
  vm.runInContext(html.match(/<script type="module">([\s\S]*?)<\/script>/)[1],sandbox);
  node('maxTransferMinutes').value='60';
  node('origin').value='Chamonix, France';
  await vm.runInContext("submit('Trail running in Chamonix')",sandbox);
  assert.equal(posted.preferences.maxTransferMinutes,60);
  assert.equal(posted.preferences.origin,'Chamonix, France');
  assert.match(node('cards').innerHTML,/Haute-Savoie, France/);
  assert.match(node('trace').innerHTML,/Mapbox Directions/);
  assert.match(node('map').innerHTML,/aria-label="Chamonix"/);
});

test('REG-MAP-001: when all three coordinates fail, UI renders map-only approximate markers or a clear failure message',()=>{
 const nodes=new Map();
 const node=id=>{if(!nodes.has(id))nodes.set(id,{value:'',innerHTML:'',textContent:'',classList:{toggle(){},add(){},remove(){}},querySelectorAll:()=>[],setAttribute(){},removeAttribute(){},scrollIntoView(){},focus(){},reset(){}});return nodes.get(id)};
 const sandbox={document:{documentElement:{dataset:{globalCoverage:'true'}},getElementById:node,querySelectorAll:()=>[]},window:{scrollTo(){}},Intl,console};
 vm.createContext(sandbox);
 vm.runInContext(html.match(/<script type="module">([\s\S]*?)<\/script>/)[1],sandbox);
 vm.runInContext("activeSet=['A','B','C'].map(name=>({name,lat:null,lon:null}));globalMapDraw()",sandbox);
 assert.match(node('mapNote').textContent,/No pin is invented/);
 vm.runInContext("displayMap={image:'data:image/png;base64,iVBORw==',markers:[0,1,2].map(index=>({index,marker:1,label:'Otago',precision:'region'}))};globalMapDraw();select(2)",sandbox);
 assert.equal(node('staticMap').hidden,false);assert.equal(node('map').hidden,true);
 assert.match(node('mapNote').textContent,/shares pin 1/);assert.match(node('legend').textContent,/C · approximate region, not exact activity site/);
 node('staticMap').onerror();
 assert.equal(node('staticMap').hidden,true);assert.equal(node('map').hidden,false);
 assert.match(node('mapNote').textContent,/No pin is invented/);
 vm.runInContext("activeSet=[];globalMapDraw()",sandbox);
 assert.match(node('map').innerHTML,/ADVENTURE ATLAS/);
 assert.equal((node('map').innerHTML.match(/class="atlas-sport"/g)||[]).length,6);
 assert.match(node('legend').textContent,/inspiration only/);
});

test('advisor card uses destination-prefilled lodging search links and French labels; ignores unsafe model URL',()=>{
 const nodes=new Map();
 const node=id=>{if(!nodes.has(id))nodes.set(id,{value:'',innerHTML:'',textContent:'',classList:{toggle(){},add(){},remove(){}},querySelectorAll:()=>[],setAttribute(){},scrollIntoView(){},focus(){},reset(){}});return nodes.get(id)};
 const sandbox={document:{documentElement:{dataset:{globalCoverage:'true'}},getElementById:node,querySelectorAll:()=>[]},window:{scrollTo(){}},Intl,URL,console};
 vm.createContext(sandbox);
 vm.runInContext(html.match(/<script type="module">([\s\S]*?)<\/script>/)[1],sandbox);
 const output=vm.runInContext(`advisorContent({name:'Hakuba resort',countryCode:'JP',region:'Nagano',desc:'Expert ski',advisor:{experiences:[{title:'Steep <test>',detail:'Details'}],extras:[{title:'Onsen',detail:'Optional'}],planning:[{title:'Access',detail:'Check'}],stayBase:{title:'Hakuba',detail:'Base'},bookingLinks:[{provider:'Booking.com',url:'https://www.booking.com/city/jp/hakuba-mura.html'},{provider:'Expedia',url:'javascript:alert(1)'}]}},true)`,sandbox);
 assert.match(output,/Pourquoi cette destination/);assert.match(output,/Steep &lt;test&gt;/);assert.match(output,/Prolongez l’aventure/);assert.match(output,/Où séjourner/);assert.match(output,/booking\.com\/searchresults\.html\?ss=Hakuba%2C%20Nagano%2C%20Japan/);assert.match(output,/expedia\.com\/Hotel-Search\?destination=Hakuba%2C%20Nagano%2C%20Japan/);assert.match(output,/tarifs et disponibilités non vérifiés/);assert.doesNotMatch(output,/javascript:/);
 const fallback=vm.runInContext("advisorContent({name:'Chamonix',countryCode:'FR',desc:'Ski',advisor:{bookingLinks:[]}},false)",sandbox);
 assert.match(fallback,/ss=Chamonix%2C%20France/);
 assert.match(fallback,/destination=Chamonix%2C%20France/);
 const special=vm.runInContext(`advisorContent({name:'R&D <test>',countryCode:'FR',desc:'Hiking'},false)`,sandbox);
 assert.match(special,/R%26D%20%3Ctest%3E%2C%20France/);
 assert.match(special,/R&amp;D &lt;test&gt;/);
 assert.doesNotMatch(special,/checkin|checkout|aid=|affiliate/);
});

test('each guided homepage button invokes the exact corresponding live-eval prompt',async()=>{
 const data=JSON.parse(await readFile(new URL('../evals/global-coverage-v1.json',import.meta.url),'utf8'));
 const prompts=Array.from(html.matchAll(/class="action" data-prompt="([^"]+)"/g),m=>m[1]);
 assert.deepEqual(prompts,['GLOBAL-045','GLOBAL-046','GLOBAL-047'].map(id=>data.find(c=>c.id===id).query));
 const nodes=new Map();const buttons=prompts.map(prompt=>({dataset:{prompt}}));const posted=[];
 const node=id=>{if(!nodes.has(id))nodes.set(id,{value:'',innerHTML:'',textContent:'',classList:{toggle(){},add(){},remove(){}},querySelectorAll:()=>[],setAttribute(){},scrollIntoView(){},focus(){},reset(){}});return nodes.get(id)};
 const sandbox={document:{documentElement:{dataset:{globalCoverage:'true'}},getElementById:node,querySelectorAll:s=>s==='[data-prompt]'?buttons:[]},window:{scrollTo(){}},Intl,URL,console,fetch:async(url,options)=>{posted.push(JSON.parse(options.body).query);return {ok:true,json:async()=>({status:'results',message:'Synthetic success',candidates:[],trace:[],metrics:{toolCalls:1}})}}};
 vm.createContext(sandbox);vm.runInContext(html.match(/<script type="module">([\s\S]*?)<\/script>/)[1],sandbox);
 for(let i=0;i<buttons.length;i++){buttons[i].onclick();await new Promise(resolve=>setImmediate(resolve));assert.equal(node('query').value,prompts[i]);}
 assert.deepEqual(posted,prompts);
});

test('loading artwork adapts to sport, remains until response, respects reduced motion and clears on failure',async()=>{
 const nodes=new Map();
 const node=id=>{if(!nodes.has(id))nodes.set(id,{value:'',innerHTML:'',textContent:'',classList:{toggle(){},add(){},remove(){}},querySelectorAll:()=>[],setAttribute(){},scrollIntoView(){},focus(){},reset(){}});return nodes.get(id)};
 let finish;
 const sandbox={document:{documentElement:{dataset:{globalCoverage:'true'}},getElementById:node,querySelectorAll:()=>[]},window:{scrollTo(){}},Intl,URL,console,fetch:()=>new Promise(r=>{finish=r})};
 vm.createContext(sandbox);vm.runInContext(html.match(/<script type="module">([\s\S]*?)<\/script>/)[1],sandbox);
 for(const [query,theme] of [['Ski in Japan','ski'],['Kitesurf in France','kite'],['Hiking in Peru','route']]){
  const pending=vm.runInContext('submit('+JSON.stringify(query)+')',sandbox);
  assert.match(node('cards').innerHTML,new RegExp('motion-'+theme));
  assert.match(node('cards').innerHTML,/role="status"/);
  assert.match(node('map').innerHTML,/atlas-sport/);
  finish({ok:false,json:async()=>({error:'Test network failure'})});
  await pending;
  assert.doesNotMatch(node('cards').innerHTML,/adventure-loading/);
  assert.match(node('cards').innerHTML,/No sourced matches/);
 }
 assert.match(html,/prefers-reduced-motion:reduce/);
 assert.match(html,/map-viewport>\[hidden\]/);
});

test('REG-MAP-003: clicking destination cards switches Mapbox highlighted pin, preserving map and uncertainty',()=>{
 const nodes=new Map();
 const node=id=>{if(!nodes.has(id))nodes.set(id,{value:'',innerHTML:'',textContent:'',classList:{toggle(){},add(){},remove(){}},querySelectorAll:()=>[],setAttribute(){},removeAttribute(){},scrollIntoView(){},focus(){},reset(){}});return nodes.get(id)};
 const cards=[0,1,2].map(()=>({active:false,attrs:{},classList:{toggle(name,active){this.owner.active=active}},setAttribute(k,v){this.attrs[k]=v}}));
 cards.forEach(c=>c.classList.owner=c);
 const sandbox={document:{documentElement:{dataset:{globalCoverage:'true'}},getElementById:node,querySelectorAll:s=>s==='.destination'?cards:[]},window:{scrollTo(){}},Intl,console};
 vm.createContext(sandbox);
 vm.runInContext(html.match(/<script type="module">([\s\S]*?)<\/script>/)[1],sandbox);
 vm.runInContext(`activeSet=['A','B','Unmapped'].map(name=>({name,lat:null,lon:null}));displayMap={image:'data:image/png;base64,AAAA',selectedImages:{1:'data:image/png;base64,BBBB',2:'data:image/png;base64,CCCC'},markers:[{index:0,marker:1,label:'A',precision:'region'},{index:1,marker:2,label:'B',precision:'locality'}]};select(0)`,sandbox);
 assert.equal(node('staticMap').src,'data:image/png;base64,BBBB');
 assert.equal(cards[0].attrs['aria-current'],'true');
 vm.runInContext('select(1)',sandbox);
 assert.equal(node('staticMap').src,'data:image/png;base64,CCCC');
 assert.equal(cards[0].active,false);assert.equal(cards[1].active,true);
 assert.equal(cards[1].attrs['aria-current'],'true');
 assert.match(node('mapCaption').textContent,/pin 2 selected/);
 assert.match(node('legend').textContent,/nearby town, not exact activity site/);
 assert.equal(node('map').hidden,true);assert.equal(node('staticMap').hidden,false);
 vm.runInContext('select(2)',sandbox);
 assert.equal(node('staticMap').src,'data:image/png;base64,AAAA');
 assert.match(node('mapCaption').textContent,/no map location/);
 vm.runInContext('select(0)',sandbox);
 node('staticMap').onerror(); // map variant error: keep the neutral Mapbox map
 assert.equal(node('staticMap').src,'data:image/png;base64,AAAA');
 assert.match(node('mapCaption').textContent,/highlight unavailable/);
 assert.equal(node('staticMap').hidden,false);
});
