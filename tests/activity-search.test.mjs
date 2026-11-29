import test from 'node:test';
import assert from 'node:assert/strict';
import {parseActivitySearch,createActivitySearch} from '../integrations/activity-search.mjs';
import {createHarness} from '../dist/harness.mjs';
const sport='Trail running';
const intent={sports:[sport]};
const url='https://parks.example.test/trail';
const row={name:'Test trail',state:'California',sports:[sport],description:'Synthetic example in a test',source_url:url,lat:null,lon:null,check:'Verify access'};
const payload=rows=>({status:'completed',output:[{type:'web_search_call',status:'completed',action:{sources:[{url}]}},{type:'message',content:[{type:'output_text',text:JSON.stringify({candidates:rows})}]}]});
test('requires a completed real search and exact HTTPS source from provider',()=>{
 assert.equal(parseActivitySearch(payload([row]),intent).status,'candidates_found');
 assert.equal(parseActivitySearch(payload([{...row,source_url:'https://fake.test'}]),intent).status,'no_candidates');
 assert.equal(parseActivitySearch(payload([{...row,state:'Nevada'}]),intent).status,'no_candidates');
 assert.equal(parseActivitySearch({status:'completed',output:payload([row]).output.slice(1)},intent).status,'unavailable');
 assert.equal(parseActivitySearch(payload([{...row,sports:['Surf']}]),intent).status,'no_candidates');
 assert.equal(parseActivitySearch(payload([row,row]),intent).candidates.length,1);
 assert.equal(parseActivitySearch(payload([row]),intent).candidates[0].lat,null);
});
test('search uses native required web tool, never sends API key in body',async()=>{
 let body;
 const tool=createActivitySearch({apiKey:'test-secret',model:'test-model',fetchFn:async(u,req)=>{body=JSON.parse(req.body);return new Response(JSON.stringify(payload([row])))}});
 assert.equal((await tool(intent)).candidates.length,1);
 assert.equal(body.tool_choice,'required');assert.deepEqual(body.tools,[{type:'web_search'}]);assert.ok(!JSON.stringify(body).includes('test-secret'));
});
const raw={destination:'Sea Ranch',destinationScope:'specific',sports:[sport],skillBySport:[],dateStatus:'unspecified'};
test('live harness replaces fixtures, uses exact normalized destination, keeps source URLs, discloses default',async()=>{
 const model={extractIntent:async()=>raw,next:async({events,toolDefinitions})=>{
 assert.ok(toolDefinitions.some(t=>t.name==='search_activity_locations'));assert.ok(!toolDefinitions.some(t=>t.name==='find_candidates'));
 return events.length?{type:'final',status:'results',message:'Exploratory match.',candidate_ids:['web-0']}:{type:'tool',name:'search_activity_locations',args:{}}
 }};
 const res=await createHarness({model,fixtures:{},activitySearchTool:async i=>{assert.equal(i.destination,'Sea Ranch');return parseActivitySearch(payload([row]),i)}}).run({query:'I want to run at SeaRanch'});
 assert.equal(res.status,'results');assert.equal(res.candidates[0].sourceUrl,url);assert.equal(res.candidates[0].verified,false);assert.match(res.message,/intermediate/);
});
test('unknown candidate ID cannot become a result even when web search fails',async()=>{
 const model={extractIntent:async()=>raw,next:async({events})=>events.length?{type:'final',status:'results',message:'Made up',candidate_ids:['web-0']}:{type:'tool',name:'search_activity_locations',args:{}}};
 const res=await createHarness({model,fixtures:{},activitySearchTool:async()=>({status:'unavailable',candidates:[]})}).run({query:'Sea Ranch run'});
 assert.equal(res.status,'insufficient');assert.deepEqual(res.candidates,[]);
});
test('ordinary discovery preserves sourced leads even if final conditions cannot be verified',async()=>{
 const model={extractIntent:async()=>raw,next:async({events})=>events.length?{type:'final',status:'insufficient',message:'Access is not verified.',candidate_ids:[]}:{type:'tool',name:'search_activity_locations',args:{}}};
 const res=await createHarness({model,fixtures:{},activitySearchTool:async i=>parseActivitySearch(payload([row]),i)}).run({query:'Sea Ranch run'});
 assert.equal(res.status,'results');assert.equal(res.candidates.length,1);assert.match(res.message,/not a confirmed itinerary/);
});
test('weather request for discovered location without sourced coordinates returns unavailable safely',async()=>{
 const model={extractIntent:async()=>({...raw,dateStatus:'resolved',startDate:'2026-11-27',endDate:'2026-11-28'}),next:async({events})=>events.length===0?{type:'tool',name:'search_activity_locations',args:{}}:events.length===2?{type:'tool',name:'get_weather_forecast',args:{candidate_id:'web-0'}}:{type:'final',status:'results',message:'Provisional.',candidate_ids:['web-0']}};
 const res=await createHarness({model,fixtures:{},activitySearchTool:async i=>parseActivitySearch(payload([row]),i),weatherTool:async()=>{throw Error('Must not call NOAA with null coordinates')},clock:()=>new Date('2026-11-26T20:00:00Z')}).run({query:'Sea Ranch run'});
 assert.equal(res.status,'results');assert.equal(res.weatherEvidence[0].data.status,'unavailable');
});
test('discovery receives explicit transfer limit',async()=>{
 let body;const tool=createActivitySearch({apiKey:'test-secret',model:'test-model',fetchFn:async(u,req)=>{body=JSON.parse(req.body);return Response.json(payload([row]))}});
 await tool({...intent,maxTransferMinutes:60});
 assert.equal(JSON.parse(body.input).maxTransferMinutes,60);
 assert.match(body.instructions,/BOTH requested sports/);
});
test('failed mandatory transfer offers separate exploratory leads, never accepted results',async()=>{
 const model={extractIntent:async()=>({...raw,maxTransferMinutes:60}),next:async({events})=>events.length?{type:'final',status:'insufficient',message:'Transfer unverified',candidate_ids:[]}:{type:'tool',name:'search_activity_locations',args:{}}};
 const res=await createHarness({model,fixtures:{},activitySearchTool:async i=>parseActivitySearch(payload([row]),i)}).run({query:'Run with max transfer 60 minutes'});
 assert.equal(res.status,'insufficient');assert.deepEqual(res.candidates,[]);assert.equal(res.exploratoryCandidates.length,1);assert.match(res.message,/travel limit has not been verified/);
});
test('transfer evidence must link returned sites and cover requested sports',async()=>{
 const spots=[{...row,name:'Ski venue',sports:['Ski / snowboard'],lat:39,lon:-120},{...row,name:'Trail A',lat:39.1,lon:-120},{...row,name:'Trail B',lat:39.2,lon:-120}];
 for(const testCase of [{ids:['web-0','web-1'],seconds:1800,expected:'results'},{ids:['web-0','web-2'],seconds:1800,expected:'insufficient'},{ids:['web-0','web-1'],seconds:3600,expected:'insufficient'},{ids:['web-0','web-1'],seconds:3600,expected:'results',query:'Ski and run with maximum 60 minutes transfer'}]){
  const model={extractIntent:async()=>({...raw,sports:['Ski / snowboard',sport],maxTransferMinutes:60}),next:async({events})=>events.length===0?{type:'tool',name:'search_activity_locations',args:{}}:events.length===2?{type:'tool',name:'get_drive_estimate',args:{from_candidate_id:'web-0',to_candidate_id:'web-1'}}:{type:'final',status:'results',message:'Provisional.',candidate_ids:testCase.ids}};
  const res=await createHarness({model,fixtures:{},activitySearchTool:async i=>parseActivitySearch(payload(spots),i),routeTool:async()=>({status:'estimate_available',durationSeconds:testCase.seconds,distanceMeters:10000})}).run({query:testCase.query||'Ski and run less than 60 minutes apart'});
  assert.equal(res.status,testCase.expected);if(testCase.expected==='insufficient')assert.equal(res.exploratoryCandidates.length,3);
 }
});

test('advisor sections retain only observed sources, preserve requested sports and sanitize booking redirects',()=>{
 const booking='https://www.booking.com/city/jp/hakuba-mura.html?aid=123';
 const wrongCountry='https://www.booking.com/city/fr/chamonix.html';
 const expedia='https://www.expedia.com/All-Hakuba-Hotels.d602177.Travel-Guide-City-All-Hotels';
 const malicious='https://www.booking.com.evil.test/city/jp/hakuba-mura.html';
 const item={title:'Example steep terrain',detail:'Synthetic evidence-supported detail',source_url:url};
 const invalid={...item,source_url:'https://made-up.test'};
 const data=payload([{...row,country_code:'JP',region:'Nagano',advisor:{experiences:[item,invalid],extras:[{...item,title:'Optional winter activity'}],planning:[item],stay_base:item,booking_links:[booking,wrongCountry,malicious,expedia,'https://www.booking.com/city/jp/guessed.html'].map(source_url=>({source_url}))}}]);
 data.output[0].action.sources.push(...[booking,wrongCountry,expedia,malicious].map(url=>({url})));
 const c=parseActivitySearch(data,{...intent,globalCoverage:true,countryCode:'JP'}).candidates[0];
 assert.deepEqual(c.sports,[sport]);assert.equal(c.advisor.experiences.length,1);
 assert.equal(c.advisor.extras.length,1);assert.equal(c.advisor.stayBase.sourceUrl,url);
 assert.deepEqual(c.advisor.bookingLinks.map(x=>x.url),[booking.split('?')[0],expedia]);
 assert.equal(c.verified,false);
});
test('missing advisor enriched fields do not invent experiences or local booking links',()=>{
 const c=parseActivitySearch(payload([row]),intent).candidates[0];
 assert.deepEqual(c.advisor,{experiences:[],extras:[],planning:[],stayBase:null,bookingLinks:[]});
});
test('REG-DISCOVERY-001: empty results expose bounded diagnostic reasons without raw response text',()=>{
 const malformed=payload([row]);malformed.output[1].content[0].text='private invalid JSON';
 assert.equal(parseActivitySearch(malformed,intent).reason,'invalid_json');
 assert.equal(parseActivitySearch(payload([]),intent).reason,'empty_candidates');
 assert.equal(parseActivitySearch(payload([{...row,source_url:'https://unobserved.test'}]),intent).reason,'all_candidates_rejected');
 assert.equal(parseActivitySearch({...payload([row]),status:'incomplete'},intent).reason,'provider_incomplete');
 assert.equal(parseActivitySearch(payload([row]),intent).reason,'accepted_candidates');
});
test('guided search recovers malformed JSON once, without relaxing source checks',async()=>{
 const broken=payload([row]);broken.output[1].content[0].text='not JSON';
 let attempts=0;const tool=createActivitySearch({apiKey:'test',model:'test',fetchFn:async(_u,req)=>{attempts++;const body=JSON.parse(req.body);if(attempts===2)assert.match(body.instructions,/previous output was invalid/);return Response.json(attempts===1?broken:payload([row]))}});
 const result=await tool(intent);
 assert.equal(attempts,2);assert.equal(result.attempts,2);assert.equal(result.firstReason,'invalid_json');assert.equal(result.status,'candidates_found');
});
test('malformed output retry capped, authentication and grounding failures never retried',async()=>{
 for(const [response,count] of [[()=>Response.json({status:'incomplete'}),2],[()=>new Response('{}',{status:401}),1],[()=>Response.json(payload([{...row,source_url:'https://unobserved.test'}])),1]]){
  let calls=0;const tool=createActivitySearch({apiKey:'test',model:'test',fetchFn:async()=>{calls++;return response()}});const result=await tool(intent);assert.equal(calls,count);assert.equal(result.candidates.length,0);
 }
});
