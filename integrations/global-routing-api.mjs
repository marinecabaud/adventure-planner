import {validGlobalCoordinates} from '../dist/intent.mjs';
// Mapbox token is server-only; never include it in sourceUrl or provider errors.
export function createGlobalRouter({token,fetchFn=fetch}={}){
 return async ({from,to}={})=>{
  const meta={source:'Mapbox Directions',sourceUrl:'https://docs.mapbox.com/api/navigation/directions/',retrievedAt:new Date().toISOString(),limitations:['Representative coordinates, estimated driving time only; no verification of access, traffic or safety.']};
  const out=(status,extra={})=>({...meta,status,...extra});
  if(!validGlobalCoordinates(from?.latitude,from?.longitude)||!validGlobalCoordinates(to?.latitude,to?.longitude))return out('invalid_request');
  if(!token)return out('unavailable',{reason:'Global routing provider is not configured.'});
  const point=p=>p.longitude.toFixed(5)+','+p.latitude.toFixed(5);
  try{
   const res=await fetchFn('https://api.mapbox.com/directions/v5/mapbox/driving/'+point(from)+';'+point(to)+'?'+new URLSearchParams({access_token:token,overview:'false',steps:'false',alternatives:'false'}),{signal:AbortSignal.timeout(12000),redirect:'error'});
   const data=await res.json();
   if(['NoRoute','NoSegment'].includes(data.code))return out('no_route');
   const r=data.routes?.[0];
   if(!res.ok||data.code!=='Ok'||!Number.isFinite(r?.duration)||r.duration<0||!Number.isFinite(r?.distance)||r.distance<0)return out('unavailable');
   return out('estimate_available',{durationSeconds:r.duration,distanceMeters:r.distance});
  }catch{return out('unavailable')}
 };
}
