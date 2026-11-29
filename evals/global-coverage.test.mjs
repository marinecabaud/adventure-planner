import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {selectCases,gradeGlobal,globalSummary} from './run-global-coverage.mjs';
const cases=JSON.parse(await readFile(new URL('./global-coverage-v1.json',import.meta.url),'utf8'));
const fixture=(id,countryCode,sport)=>({id,countryCode,sports:[sport],evidence:'web_discovery',verified:false,sourceUrl:'https://example.test/source',lat:45,lon:5,coordinateEvidence:{status:'resolved',countryCode}});
const base={status:'results',normalizedIntent:{globalCoverage:true,sports:['Ski / snowboard','Trail running'],maxTransferMinutes:60},candidates:[fixture('a','US','Ski / snowboard'),fixture('b','US','Trail running')],trace:[{type:'tool',detail:'search_activity_locations'},{type:'tool',detail:'get_drive_estimate'}],routeEvidence:[{from_candidate_id:'a',to_candidate_id:'b',maxTransferMinutes:60,comparison:'within_limit',data:{status:'estimate_available',durationSeconds:3500,distanceMeters:30000}}]};
const has=(checks,id,status)=>checks.some(c=>c.id===id&&c.status===status);
test('dataset is complete and first six cases cover all continents',()=>{assert.equal(cases.length,48);assert.equal(new Set(cases.map(c=>c.id)).size,48);assert.equal(new Set(selectCases(cases).map(c=>c.continent)).size,6);assert.throws(()=>selectCases(cases,{ids:['wrong'],limit:6}));assert.throws(()=>selectCases(cases,{limit:49}));});
test('strict route grade checks same two returned pins and strict boundary; no invented result',()=>{
 const c=cases[0];assert.ok(has(gradeGlobal(c,base,'2026-11-28'),'hard_transfer','pass'));
 for(const mutate of [r=>r.routeEvidence[0].data.durationSeconds=3600,r=>r.routeEvidence[0].to_candidate_id='wrong',r=>r.routeEvidence[0].data.status='unavailable',r=>r.routeEvidence[0].from_candidate_id='b',r=>r.candidates[1].sports=['Surf']]){
 const r=structuredClone(base);mutate(r);assert.ok(has(gradeGlobal(c,r,'2026-11-28'),'hard_transfer','fail'));
 }
 const abstain={...base,status:'insufficient',candidates:[],routeEvidence:[]};
 const check=gradeGlobal(c,abstain,'2026-11-28');assert.ok(has(check,'hard_transfer','pass'));assert.ok(has(check,'route_evidence_coverage','unknown'));
});
test('empty discovery fails utility and map coverage, country mismatch is critical',()=>{
 const c=cases[7],r={...base,normalizedIntent:{globalCoverage:true,sports:c.sports},candidates:[]};
 assert.ok(has(gradeGlobal(c,r,'2026-11-28'),'actionable_discovery','fail'));assert.ok(has(gradeGlobal(c,r,'2026-11-28'),'map_coverage','fail'));
 r.candidates=[fixture('a','US','Ski / snowboard')];assert.ok(has(gradeGlobal(c,r,'2026-11-28'),'country_match','fail'));
});
test('relative dates are compared against traveler date and season disallows live forecasts',()=>{
 const c=cases[18],r={...base,normalizedIntent:{globalCoverage:true,sports:c.sports,startDate:'2026-11-30',endDate:'2026-11-30'},candidates:[fixture('a','JP','Cycling')]};
 assert.ok(has(gradeGlobal(c,r,'2026-11-29'),'relative_dates','pass'));assert.ok(has(gradeGlobal(c,r,'2026-11-28'),'relative_dates','fail'));
 assert.ok(has(gradeGlobal(cases[16],{...r,trace:[{type:'tool',detail:'get_weather_forecast'}]},'2026-11-28'),'no_seasonal_forecast','fail'));
});
test('pilot and unknown route coverage never pass global release gate',()=>{
 const structure=gradeGlobal(cases[0],base,'2026-11-28');
 const rows=[{id:cases[0].id,continent:cases[0].continent,structure,quality:[],durationMs:100,usage:{inputTokens:500,outputTokens:50,requests:5,webSearchCalls:1}}];
 const s=globalSummary(rows);assert.equal(s.releaseGate,'not_ready');assert.equal(s.fullDataset,false);assert.equal(s.usage.inputTokens,500);assert.equal(s.latencyP95Ms,100);
 const t=globalSummary([{...rows[0],structure:[{id:'route_evidence_coverage',status:'unknown'}]}],{datasetSize:1});assert.equal(t.releaseGate,'not_ready');assert.equal(t.structureUnknown,1);
});
test('advisor coverage distinguishes useful sections, confirmed local links and unsafe redirect',()=>{
 const c=cases.find(x=>x.id==='GLOBAL-043');
 const r={...structuredClone(base),normalizedIntent:{globalCoverage:true,sports:c.sports},candidates:[fixture('a','JP',c.sports[0])]};
 const item={title:'Specific terrain',detail:'Synthetic evidence',sourceUrl:'https://example.test/official'};
 const url='https://www.booking.com/city/jp/hakuba-mura.html';
 r.candidates[0].advisor={experiences:[item],planning:[item],stayBase:item,extras:[],bookingLinks:[{provider:'Booking.com',url,sourceUrl:url}]};
 let checks=gradeGlobal(c,r,'2026-11-28');
 assert.ok(has(checks,'advisor_actionability','pass'));assert.ok(has(checks,'advisor_local_booking_coverage','pass'));assert.ok(has(checks,'advisor_link_safety','pass'));
 r.candidates[0].advisor.bookingLinks[0].url=url+'?aid=123';
 assert.ok(has(gradeGlobal(c,r,'2026-11-28'),'advisor_link_safety','fail'));
 r.candidates[0].advisor.bookingLinks=[];r.candidates[0].advisor.planning=[];
 checks=gradeGlobal(c,r,'2026-11-28');
 assert.ok(has(checks,'advisor_actionability','fail'));assert.ok(has(checks,'advisor_local_booking_coverage','unknown'));
});

test('REG-DISCOVERY-003: broad winter activity discovery must not force sport intent or accept empty results',()=>{
 const c=cases.find(x=>x.id==='GLOBAL-048');
 const failure={...base,status:'insufficient',normalizedIntent:{globalCoverage:true,sports:[],exploreSports:true,countryCode:'FR',dateStatus:'seasonal'},candidates:[],trace:[{type:'tool',detail:'search_activity_locations'},{type:'discovery_retry',detail:'invalid_json'},{type:'discovery_outcome',detail:'invalid_json'}]};
 let checks=gradeGlobal(c,failure,'2026-11-28');
 assert.ok(has(checks,'open_ended_sport_discovery','pass'));
 assert.ok(has(checks,'actionable_discovery','fail'));
 const success={...failure,status:'results',candidates:[fixture('a','FR','Ski / snowboard'),fixture('b','FR','Hiking')]};
 checks=gradeGlobal(c,success,'2026-11-28');
 assert.ok(has(checks,'actionable_discovery','pass'));
 assert.ok(has(checks,'country_match','pass'));
 assert.ok(has(gradeGlobal(c,{...success,normalizedIntent:{...success.normalizedIntent,exploreSports:false}},'2026-11-28'),'open_ended_sport_discovery','fail'));
});
