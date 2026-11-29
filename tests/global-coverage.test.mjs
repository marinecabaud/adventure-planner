import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeIntent,referenceDateAt,globalIntentSchema,validGlobalCoordinates} from '../dist/intent.mjs';
import {parseActivitySearch,createActivitySearch} from '../integrations/activity-search.mjs';
import {createHarness} from '../dist/harness.mjs';
import {parseGeocodingResponse,createGeocoder} from '../integrations/geocoding-api.mjs';
import {getGlobalWeatherForecast} from '../integrations/global-weather-api.mjs';
import {createGlobalRouter} from '../integrations/global-routing-api.mjs';
import {makeWorker} from '../worker/index.mjs';
import {readFile} from 'node:fs/promises';
const now=new Date('2026-11-27T20:00:00Z');
const raw={destination:'Queenstown, New Zealand',destinationScope:'specific',countryCode:'NZ',sports:['Trail running'],skillBySport:[],dateStatus:'resolved',startDate:'2026-11-29',endDate:'2026-11-30'};
const normalized=normalizeIntent(raw,{},'2026-11-28',{globalCoverage:true,timeZone:'Pacific/Auckland'});
const url='https://parks.example.test/trail';
const row={name:'Example trail',region:'Otago',country_code:'NZ',sports:['Trail running'],description:'Synthetic test location',source_url:url,lat:-45,lon:168};
const payload=rows=>({status:'completed',output:[{type:'web_search_call',status:'completed',action:{sources:[{url}]}},{type:'message',content:[{type:'output_text',text:JSON.stringify({candidates:rows})}]}]});
const feature=(countrycode,state,lon,lat,name='Example trail')=>({geometry:{type:'Point',coordinates:[lon,lat]},properties:{name,countrycode,state}});
const good={features:[feature('NZ','Otago',168,-45)]};
test('global intent uses traveler date, country scope, and forecast horizon; legacy contract remains separate',()=>{
 assert.equal(referenceDateAt(now,'Pacific/Auckland'),'2026-11-28');assert.equal(referenceDateAt(now,'America/Los_Angeles'),'2026-11-27');
 assert.equal(normalized.countryCode,'NZ');assert.equal(normalized.scope,'supported_or_unknown');assert.ok(normalized.forecastEligible);assert.ok(globalIntentSchema.required.includes('countryCode'));
 assert.equal(normalizeIntent({...raw,dateStatus:'seasonal'}, {},'2026-11-28',{globalCoverage:true}).forecastEligible,false);
 assert.equal(normalizeIntent({...raw,destinationScope:'outside_california'}, {},'2026-11-28').scope,'unsupported');
 assert.ok(validGlobalCoordinates(-45,168));assert.ok(!validGlobalCoordinates(91,0));
});
test('global search checks country and cited URLs, never accepts model coordinates',()=>{
 const res=parseActivitySearch(payload([row,{...row,country_code:'US'},{...row,name:'Fake',source_url:'https://fake.test'}]),normalized);
 assert.equal(res.candidates.length,1);assert.equal(res.candidates[0].countryCode,'NZ');assert.equal(res.candidates[0].lat,null);
});
test('global discovery instructions request local sources and country code',async()=>{
 let body;const f=createActivitySearch({apiKey:'mock',model:'mock',fetchFn:async(_u,o)=>{body=JSON.parse(o.body);return Response.json(payload([row]))}});
 assert.equal((await f(normalized)).candidates.length,1);assert.match(body.instructions,/worldwide outdoor/);assert.match(body.instructions,/country_code/);assert.match(body.instructions,/local-language/);assert.equal(JSON.parse(body.input).countryCode,'NZ');
});
test('global geocoding rejects country collisions, wrong region and ambiguous matches',()=>{
 const options={countryCode:'NZ',region:'Otago'};
 assert.equal(parseGeocodingResponse(row.name,good,options).coordinateEvidence.status,'resolved');
 for(const features of [[feature('US','Otago',168,-45)],[feature('NZ','Auckland',168,-45)],[feature('NZ','Otago',168,-45),feature('NZ','Otago',170,-45)]])assert.notEqual(parseGeocodingResponse(row.name,{features},options).coordinateEvidence.status,'resolved');
});
test('geocoder caches same-name places separately by country/region and requests global lookup',async()=>{
 let calls=0;const tool=createGeocoder({minIntervalMs:0,cache:new Map(),fetchFn:async u=>{calls++;assert.equal(new URL(u).searchParams.has('bbox'),false);return Response.json(good)}});
 const c={name:row.name,countryCode:'NZ',region:'Otago'};assert.equal((await tool(c)).lat,-45);await tool(c);await tool({...c,countryCode:'AU'});assert.equal(calls,2);
});
const days=['2026-11-29','2026-11-30'];
const variables=['temperature_2m_max','temperature_2m_min','precipitation_sum','snowfall_sum','wind_speed_10m_max','wind_gusts_10m_max','wind_direction_10m_dominant'];
const weatherBody={timezone:'Pacific/Auckland',daily:{time:days,...Object.fromEntries(variables.map(v=>[v,[5,6]]))}};
test('global weather uses local forecast dates, rejects distant/past dates, missing data is partial',async()=>{
 const args={latitude:-45,longitude:168,startDate:days[0],endDate:days[1]};
 const fetchFn=async u=>{assert.equal(new URL(u).searchParams.get('timezone'),'auto');return Response.json(weatherBody)};
 const r=await getGlobalWeatherForecast(args,{fetchFn,now});assert.equal(r.status,'forecast_available');assert.equal(r.periods.length,2);
 assert.equal((await getGlobalWeatherForecast({...args,endDate:'2027-01-01'},{fetchFn,now})).status,'outside_forecast_horizon');
 const partial=structuredClone(weatherBody);partial.daily.snowfall_sum[1]=null;
 assert.equal((await getGlobalWeatherForecast(args,{fetchFn:async()=>Response.json(partial),now})).status,'partial');
 assert.equal((await getGlobalWeatherForecast({...args,startDate:'2026-11-27'},{fetchFn,now})).status,'outside_forecast_horizon');
});
test('global route never leaks token and fails closed if provider is absent',async()=>{
 const args={from:{latitude:-45,longitude:168},to:{latitude:-45.1,longitude:168.1}};
 assert.equal((await createGlobalRouter()(args)).status,'unavailable');
 const r=await createGlobalRouter({token:'synthetic-token',fetchFn:async u=>{assert.match(u,/168\.00000,-45\.00000/);return Response.json({code:'Ok',routes:[{duration:1200,distance:10000}]})}})(args);
 assert.equal(r.status,'estimate_available');assert.equal(r.durationSeconds,1200);assert.ok(!JSON.stringify(r).includes('synthetic-token'));
});
test('global harness admits sourced non-California locations, independently resolves coordinates and local forecast',async()=>{
 const actions=[{type:'tool',name:'search_activity_locations',args:{}},{type:'tool',name:'get_weather_forecast',args:{candidate_id:'web-0'}},{type:'final',status:'results',message:'Exploratory.',candidate_ids:['web-0']}];
 const result=await createHarness({globalCoverage:true,clock:()=>now,fixtures:{},model:{extractIntent:async ctx=>{assert.equal(ctx.referenceDate,'2026-11-28');return raw},next:async ctx=>{assert.match(ctx.instructions,/worldwide/);return actions.shift()}},activitySearchTool:async i=>parseActivitySearch(payload([row]),i),geocodeTool:async()=>parseGeocodingResponse(row.name,good,{countryCode:'NZ',region:'Otago'}),weatherTool:async x=>{assert.equal(x.latitude,-45);return {status:'forecast_available'}}}).run({query:'Trail running in Queenstown',preferences:{timeZone:'Pacific/Auckland'}});
 assert.equal(result.status,'results');assert.equal(result.candidates[0].lat,-45);assert.equal(result.weatherEvidence[0].data.status,'forecast_available');
});
test('global harness still refuses unverified transfer and wrong-country coordinates',async()=>{
 const result=await createHarness({globalCoverage:true,clock:()=>now,fixtures:{},model:{extractIntent:async()=>({...raw,maxTransferMinutes:60}),next:async({events})=>events.length?{type:'final',status:'results',message:'Provisional',candidate_ids:['web-0']}:{type:'tool',name:'search_activity_locations',args:{}}},activitySearchTool:async i=>parseActivitySearch(payload([row]),i),geocodeTool:async()=>({lat:-45,lon:168,coordinateEvidence:{status:'resolved',countryCode:'AU'}})}).run({query:'Trail running in Queenstown within 60 min'});
 assert.equal(result.status,'insufficient');assert.equal(result.candidates.length,0);assert.equal(result.exploratoryCandidates[0].lat,null);
});
test('worker feature flag changes copy and map mode without opening authenticated endpoint',async()=>{
 const app=makeWorker(await readFile(new URL('../dist/index.html',import.meta.url),'utf8'));
 const html=await (await app.fetch(new Request('https://example.test/'),{GLOBAL_COVERAGE:'true'})).text();
 assert.match(html,/data-global-coverage="true"/);assert.match(html,/Explore the world, your way/);assert.match(html,/Schematic world map/);
 const res=await app.fetch(new Request('https://example.test/api/plan',{method:'POST',headers:{'content-type':'application/json'},body:'{}'}),{GLOBAL_COVERAGE:'true'});assert.equal(res.status,401);
});

test('global destination-first discovery treats all supported sports as options, not requirements',async()=>{
 const actions=[{type:'tool',name:'search_activity_locations',args:{}},{type:'final',status:'results',message:'Provisional.',candidate_ids:['web-0']}];
 const result=await createHarness({globalCoverage:true,clock:()=>now,fixtures:{},model:{extractIntent:async()=>({...raw,sports:[],exploreSports:true}),next:async()=>actions.shift()},activitySearchTool:async i=>{assert.equal(i.sports.length,7);assert.equal(i.exploreSports,true);return parseActivitySearch(payload([row]),i)}}).run({query:'What sports can I do near Queenstown?'});
 assert.equal(result.status,'results');assert.deepEqual(result.normalizedIntent.sports,[]);assert.equal(result.candidates.length,1);
});
test('ambiguous destination and missing sport clarify before executing paid research',async()=>{
 for(const input of [{...raw,needsLocationClarification:true},{...raw,sports:[]}]) {
 const r=await createHarness({globalCoverage:true,model:{extractIntent:async()=>input,next:async()=>{throw Error('Unexpected downstream call')}},fixtures:{},activitySearchTool:async()=>{throw Error('Unexpected search')}}).run({query:'Explore.'});
 assert.equal(r.status,'clarify');assert.equal(r.metrics.toolCalls,0);
 }
});
test('marine forecast uses only coastal sports and exposes offshore limitations',async()=>{
 const {getGlobalSportWeatherForecast}=await import('../integrations/global-weather-api.mjs');
 const marineVariables=['wave_height_max','swell_wave_height_max','swell_wave_direction_dominant','swell_wave_period_max'];
 let calls=0;
 const fetchFn=async u=>{calls++;return Response.json(u.includes('marine-api')?{timezone:'Pacific/Auckland',daily:{time:days,...Object.fromEntries(marineVariables.map(v=>[v,[1,2]]))}}:weatherBody)};
 const args={latitude:-45,longitude:168,startDate:days[0],endDate:days[1]};
 const r=await getGlobalSportWeatherForecast({...args,sports:['Surf']},{fetchFn,now});
 assert.equal(r.marine.status,'forecast_available');assert.match(r.marine.limitations,/Offshore/);assert.equal(calls,2);
 const land=await getGlobalSportWeatherForecast({...args,sports:['Hiking']},{fetchFn,now});assert.equal(land.marine,undefined);assert.equal(calls,3);
});

test('REG-ROUTE-001: global hard transfer skips a same-sport pair and lets the agent choose a cross-sport pair',async()=>{
 const candidates=[
  {...row,name:'Ski one',sports:['Ski / snowboard']},
  {...row,name:'Ski two',sports:['Ski / snowboard']},
  {...row,name:'Running trail',sports:['Trail running']}
 ];
 let routeCalls=0;
 const rawIntent={...raw,sports:['Ski / snowboard','Trail running'],maxTransferMinutes:60};
 const actions=[
  {type:'tool',name:'search_activity_locations',args:{}},
  {type:'tool',name:'get_drive_estimate',args:{from_candidate_id:'web-0',to_candidate_id:'web-1'}},
  {type:'tool',name:'get_drive_estimate',args:{from_candidate_id:'web-0',to_candidate_id:'web-2'}},
  {type:'final',status:'results',message:'A sourced estimate.',candidate_ids:['web-0','web-2']}
 ];
 const result=await createHarness({globalCoverage:true,clock:()=>now,fixtures:{},model:{extractIntent:async()=>rawIntent,next:async()=>actions.shift()},activitySearchTool:async i=>parseActivitySearch(payload(candidates),i),geocodeTool:async()=>({lat:-45,lon:168,coordinateEvidence:{status:'resolved',countryCode:'NZ'}}),routeTool:async()=>{routeCalls++;return {status:'estimate_available',durationSeconds:900,distanceMeters:10000}}}).run({query:'Ski and trail run in Queenstown less than 60 minutes apart'});
 assert.equal(routeCalls,1);assert.equal(result.status,'results');assert.equal(result.routeEvidence.length,1);assert.equal(result.routeEvidence[0].to_candidate_id,'web-2');
});
