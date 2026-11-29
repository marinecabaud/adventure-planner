import test from 'node:test';
import assert from 'node:assert/strict';
import {createMapboxFallbackMap} from '../integrations/mapbox-map-fallback.mjs';
const point=(name,country,region,lat,lon,type='region')=>({geometry:{type:'Point',coordinates:[lon,lat]},properties:{name,feature_type:type,context:{country:{country_code:country},region:{name:region}}}});
test('REG-MAP-001: three sourced cards without pins get a labeled fallback map, not fabricated activity coordinates',async()=>{
 const calls=[];
 const candidates=['Trail A','Trail B','Trail C'].map(name=>({name,countryCode:'NZ',region:'Otago',lat:null,lon:null}));
 const fn=createMapboxFallbackMap({token:'mock-token',fetchFn:async raw=>{
  const url=new URL(raw);calls.push(url);
  if(url.pathname.includes('/static/'))return new Response(new Uint8Array([137,80,78,71]),{headers:{'content-type':'image/png'}});
  const q=url.searchParams.get('q');
  return Response.json({features:q==='Otago'?[point('Otago','NZ','Otago',-45.5,169.2)]:[]});
 }});
 const r=await fn(candidates);
 assert.equal(r.markers.length,3);assert.ok(r.markers.every(m=>m.precision==='region'&&m.marker===1));
 assert.ok(r.image.startsWith('data:image/png;base64,'));
 assert.match(calls.at(-1).pathname,/mapbox\/light-v11\/static\/.*\/430x350@2x$/);
 assert.equal(calls.filter(x=>x.searchParams.get('q')==='Otago').length,1);
 assert.ok(!JSON.stringify(r).includes('mock-token'));assert.ok(!JSON.stringify(r).includes('169.2'));
 assert.ok(candidates.every(c=>c.lat===null&&c.lon===null));
});
test('rejects wrong-country, unrelated, ambiguous and invalid coordinates; never fabricates a pin',async()=>{
 for(const features of [[point('Otago','AU','Otago',-45.5,169.2)],[point('Auckland','NZ','Auckland',-36,174)],[point('Otago','NZ','Otago',-45,169),point('Otago','NZ','Otago',-39,175)],[point('Otago','NZ','Otago',99,169)]]){
  const f=createMapboxFallbackMap({token:'mock-token',fetchFn:async()=>Response.json({features})});
  assert.equal(await f([{name:'Trail',countryCode:'NZ',region:'Otago',lat:null,lon:null}]),null);
 }
});
test('does not call Mapbox if all candidates already have coordinates or no token exists',async()=>{
 const fail=async()=>{throw Error('Unexpected provider request')};
 assert.equal(await createMapboxFallbackMap({token:'mock',fetchFn:fail})([{lat:1,lon:2}]),null);
 assert.equal(await createMapboxFallbackMap({fetchFn:fail})([{lat:null,lon:null}]),null);
});

test('hosted result attaches fallback map after harness, preserving null route/weather coordinates',async()=>{
 const {makeWorker}=await import('../worker/index.mjs');
 const candidates=['A','B','C'].map((name,i)=>({id:'web-'+i,name,countryCode:'NZ',region:'Otago',geography:'Otago, NZ',sports:['Hiking'],sourceUrl:'https://example.test/hike',lat:null,lon:null,evidence:'web_discovery'}));
 const app=makeWorker('',{
  modelFactory:()=>({extractIntent:async()=>({destination:'Otago',destinationScope:'specific',countryCode:'NZ',sports:['Hiking'],skillBySport:[],dateStatus:'seasonal',dateIntent:'seasonal'}),next:async({events})=>events.length?{type:'final',status:'results',message:'Sourced leads',candidate_ids:candidates.map(c=>c.id)}:{type:'tool',name:'search_activity_locations',args:{}}}),
  activitySearchFactory:()=>async()=>({status:'candidates_found',candidates}),
  geocodeTool:async()=>({coordinateEvidence:{status:'no_match'}}),
  mapboxMapFactory:({token})=>async cards=>{assert.equal(token,'mock-map');assert.equal(cards.length,3);return {image:'data:image/png;base64,iVBORw==',markers:[{index:0,marker:1,label:'Otago',precision:'region'}]}}
 });
 const r=await app.fetch(new Request('https://example.test/api/plan',{method:'POST',headers:{'content-type':'application/json','oai-authenticated-user-id':'test-owner'},body:JSON.stringify({query:'Hiking in Otago'})}),{GLOBAL_COVERAGE:'true',OPENAI_API_KEY:'mock-key',MAPBOX_ACCESS_TOKEN:'mock-map'});
 assert.equal(r.status,200);const result=await r.json();
 assert.equal(result.candidates.length,3);assert.equal(result.metrics.geocodedCandidates,0);assert.equal(result.displayMap.markers.length,1);assert.ok(result.candidates.every(c=>c.lat===null&&c.lon===null));
 assert.ok(!JSON.stringify(result).includes('mock-map'));
});

test('REG-MAP-002: prefecture fallback is not confused with a same-name Japanese city',async()=>{
 const requests=[];
 const f=createMapboxFallbackMap({token:'mock-token',fetchFn:async raw=>{
  const u=new URL(raw);requests.push(u);
  if(u.pathname.includes('/static/'))return new Response(new Uint8Array([137,80,78,71]),{headers:{'content-type':'image/png'}});
  if(u.searchParams.get('q')==='Nagano Prefecture')return Response.json({features:[point('Nagano','JP','Nagano',36.6,138.19,'place'),point('Nagano','JP','Nagano',36.13,138.04,'region')]});
  return Response.json({features:[]});
 }});
 const r=await f([{name:'Unmapped Japanese resort',region:'Nagano Prefecture',countryCode:'JP',lat:null,lon:null}]);
 assert.equal(r.markers[0].precision,'region');
 const lookup=requests.find(u=>u.searchParams.get('q')==='Nagano Prefecture');
 assert.equal(lookup.searchParams.get('types'),'region,district');
 assert.equal(lookup.searchParams.get('language'),'en');
 assert.match(requests.at(-1).pathname,/138\.04000,36\.13000/);
});
test('source-backed locality fallback is labelled map-only and never promoted to precise coordinates',async()=>{
 const f=createMapboxFallbackMap({token:'mock-token',fetchFn:async raw=>{
  const u=new URL(raw);
  if(u.pathname.includes('/static/'))return new Response(new Uint8Array([137,80,78,71]),{headers:{'content-type':'image/png'}});
  return Response.json({features:u.searchParams.get('q')==='Hakuba, Nagano'?[point('Hakuba','JP','Nagano',36.7,137.85,'place')]:[]});
 }});
 const c={name:'Unmapped ski resort',mapLocality:'Hakuba',region:'Nagano',countryCode:'JP',lat:null,lon:null};
 const r=await f([c]);assert.equal(r.markers[0].label,'Hakuba');assert.equal(r.markers[0].precision,'locality');assert.equal(c.lat,null);
});

test('map selection renders one variant per distinct Mapbox pin, with identical extent and no coordinates exposed',async()=>{
 const calls=[];
 const f=createMapboxFallbackMap({token:'mock-token',fetchFn:async raw=>{
  const u=new URL(raw);
  if(u.pathname.includes('/static/')){
   calls.push(u);
   // Distinguish the neutral image and each highlighted marker in the mocked response.
   const active=u.pathname.match(/pin-s-(\d+)\+9c3059/);
   return new Response(new Uint8Array([137,80,78,71,Number(active?.[1]||0)]),{headers:{'content-type':'image/png'}});
  }
  const q=u.searchParams.get('q');
  return Response.json({features:q==='Otago'?[point('Otago','NZ','Otago',-45.5,169.2)]:q==='Canterbury'?[point('Canterbury','NZ','Canterbury',-43.5,171.2)]:[]});
 }});
 const result=await f(['Otago','Canterbury','Otago'].map((region,i)=>({name:'Trail '+i,countryCode:'NZ',region,lat:null,lon:null})));
 assert.equal(calls.length,3);
 assert.deepEqual(result.markers.map(m=>m.marker),[1,2,1]);
 assert.deepEqual(Object.keys(result.selectedImages),['1','2']);
 assert.notEqual(result.selectedImages[1],result.selectedImages[2]);
 assert.notEqual(result.image,result.selectedImages[1]);
 assert.ok(calls.every(u=>u.pathname.endsWith('/auto/430x350@2x')&&u.searchParams.get('padding')==='45'));
 assert.ok(!JSON.stringify(result).includes('169.2')&&!JSON.stringify(result).includes('mock-token'));
});
test('a failed selected-image request leaves the neutral map and other selected states usable',async()=>{
 const f=createMapboxFallbackMap({token:'mock-token',fetchFn:async raw=>{
  const u=new URL(raw);
  if(u.pathname.includes('/static/'))return u.pathname.includes('pin-s-1+9c3059')?new Response('',{status:503}):new Response(new Uint8Array([137,80,78,71]),{headers:{'content-type':'image/png'}});
  return Response.json({features:u.searchParams.get('q')==='Otago'?[point('Otago','NZ','Otago',-45.5,169.2)]:[]});
 }});
 const result=await f([{name:'Trail',countryCode:'NZ',region:'Otago',lat:null,lon:null}]);
 assert.ok(result.image.startsWith('data:image/png;base64,'));
 assert.deepEqual(result.selectedImages,{});
});
