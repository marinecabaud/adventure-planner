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
