import test from 'node:test';
import assert from 'node:assert/strict';
import {createGeocoder} from '../integrations/geocoding-api.mjs';
// Global integration probe 2026-11-28: Photon default returned Japanese
// names for a Latin-script query. lang=en returned the equivalent English labels.
// Minimal public-place response fields, not a raw user trace.
test('REG-GEO-001: Niseko lookup uses compatible label language without relaxing country/region validation',async()=>{
 const result=await createGeocoder({cache:new Map(),minIntervalMs:0,fetchFn:async u=>{
  const english=new URL(u).searchParams.get('lang')==='en';
  return Response.json({features:[{geometry:{type:'Point',coordinates:[140.6873034,42.804684]},properties:{name:english?'Niseko':'ニセコ町',state:english?'Hokkaido':'北海道',countrycode:'JP'}}]});
 }})({name:'Niseko',countryCode:'JP',region:'Hokkaido'});
 assert.equal(result.coordinateEvidence.status,'resolved');
 assert.equal(result.coordinateEvidence.countryCode,'JP');
});

// REG-GEO-002/003 — pilot GLOBAL-008 and GLOBAL-025: provider regions
// are localized/abbreviated, but the country and region still must match.
const publicPoint=(name,countrycode,state,county,coordinates)=>({geometry:{type:'Point',coordinates},properties:{name,countrycode,state,county}});
test('REG-GEO-002: French region query retries French provider labels',async()=>{
 const queries=[];
 const geocode=createGeocoder({cache:new Map(),minIntervalMs:0,fetchFn:async u=>{
  const lang=new URL(u).searchParams.get('lang');queries.push(lang);
  return Response.json({features:[publicPoint('Chamonix-Mont-Blanc','FR','Auvergne-Rhône-Alpes',lang==='fr'?'Haute-Savoie':'Upper Savoy',[6.8700009,45.9230969])]});
 }});
 assert.equal((await geocode({name:'Chamonix-Mont-Blanc',countryCode:'FR',region:'Haute-Savoie'})).coordinateEvidence.status,'resolved');
 assert.ok(queries.includes('fr'));
});
test('REG-GEO-003: equivalent administrative suffix does not invalidate a matching region',async()=>{
 const geocode=createGeocoder({cache:new Map(),minIntervalMs:0,fetchFn:async()=>Response.json({features:[publicPoint('Coronet Peak','NZ','Otago','Queenstown-Lakes District',[168.7395712,-44.9158907])]})});
 assert.equal((await geocode({name:'Coronet Peak',countryCode:'NZ',region:'Otago Region'})).coordinateEvidence.status,'resolved');
 assert.equal((await geocode({name:'Coronet Peak',countryCode:'NZ',region:'Auckland Region'})).coordinateEvidence.status,'no_match');
});

// REG-GEO-004: Japanese script must not collapse into an empty normalized key;
// Japanese/English generic resort qualifiers cannot erase distinctive identity.
test('Japanese names and international ski area aliases stay distinct and correctly scoped',async()=>{
 const {parseGeocodingResponse}=await import('../integrations/geocoding-api.mjs');
 const point=(name,state='Hokkaido',countrycode='JP')=>({geometry:{type:'Point',coordinates:[140.65,42.85]},properties:{name,state,countrycode}});
 assert.equal(parseGeocodingResponse('Niseko Annupuri Kokusai Ski Area',{features:[point('Niseko Annupuri Ski Area')]},{countryCode:'JP',region:'Hokkaido'}).coordinateEvidence.status,'resolved');
 assert.equal(parseGeocodingResponse('Niseko Annupuri Kokusai Ski Area',{features:[point('Niseko Hirafu Ski Area')]},{countryCode:'JP',region:'Hokkaido'}).coordinateEvidence.status,'no_match');
 const r=parseGeocodingResponse('ニセコ',{features:[point('ニセコ','北海道')]},{countryCode:'JP',region:'北海道'});
 assert.equal(r.coordinateEvidence.status,'resolved');
 assert.equal(parseGeocodingResponse('ニセコ',{features:[point('富良野','北海道')]},{countryCode:'JP',region:'北海道'}).coordinateEvidence.status,'no_match');
});
