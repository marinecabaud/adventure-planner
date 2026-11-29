import {validGlobalCoordinates,validCountryCode} from "../dist/intent.mjs";
// Mapbox temporary geocodes: only use for a Mapbox map in the current response.
// Do not persist, cache, log, or promote these map-only positions to routing/weather.
const mbNormalize=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').normalize('NFC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const mbRegion=s=>mbNormalize(s).replace(/\s+(region|province|prefecture|department|district|state)$/,'');
const mbTypes=new Set(['place','locality','neighborhood','district','region']);
function mbMatch(payload,name,country,region,area){
 const matches=(payload?.features||[]).flatMap(f=>{
  const p=f?.properties||{},c=p.context||{},[lon,lat]=f?.geometry?.coordinates||[];
  const actual=String(c.country?.country_code||'').toUpperCase();
  if(f?.geometry?.type!=='Point'||!validGlobalCoordinates(lat,lon)||Math.abs(lat)>85||actual!==country||!mbTypes.has(p.feature_type)||(area==='region'&&!['region','district'].includes(p.feature_type)))return [];
  const same=[p.name,p.name_preferred].some(n=>mbRegion(n)===mbRegion(name)||(!area&&region&&mbRegion(String(n||'').split(',')[0])===mbRegion(name)));
  if(!same)return [];
  if(!area&&region&&![c.region?.name,c.district?.name,c.place?.name,c.locality?.name,p.name].some(n=>mbRegion(n)===mbRegion(region)))return [];
  return [{lat,lon,label:String(p.name).slice(0,150)}];
 });
 if(!matches.length||matches.some(m=>Math.hypot(m.lat-matches[0].lat,m.lon-matches[0].lon)>.015))return null;
 return matches[0];
}
export function createMapboxFallbackMap({token,fetchFn=fetch}={}){
 return async candidates=>{
  if(!token||!Array.isArray(candidates)||!candidates.length||candidates.every(c=>validGlobalCoordinates(c.lat,c.lon)))return null;
  const visible=candidates.slice(0,3),requests=new Map();
  async function lookup(name,country,region,area){
   if(!name||!validCountryCode(country))return null;
   const key=JSON.stringify([name,country,region,area]);
   if(!requests.has(key))requests.set(key,(async()=>{
    try{
     const url=new URL('https://api.mapbox.com/search/geocode/v6/forward');
     url.search=new URLSearchParams({q:[name,!area&&region].filter(Boolean).join(', ').slice(0,256),country:country.toLowerCase(),limit:'5',autocomplete:'false',types:area==='region'?'region,district':[...mbTypes].join(','),language:/[\u3040-\u30ff\u3400-\u9fff]/.test(name)?'ja':'en',access_token:token});
     const r=await fetchFn(url.toString(),{signal:AbortSignal.timeout(4500)});
     if(!r.ok)return null;
     return mbMatch(await r.json(),name,country,region,area);
    }catch{return null}
   })());
   return requests.get(key);
  }
  const locations=await Promise.all(visible.map(async(c,i)=>{
   if(validGlobalCoordinates(c.lat,c.lon)&&Math.abs(c.lat)<=85)return {i,lat:c.lat,lon:c.lon,precision:'representative',label:c.name};
   if(!c.countryCode||!c.name)return null;
   const named=await lookup(c.name,c.countryCode,c.region,false);
   if(named)return {i,...named,precision:'named_area'};
   const locality=await lookup(c.mapLocality,c.countryCode,c.region,false);
   if(locality)return {i,...locality,precision:'locality'};
   const area=await lookup(c.region,c.countryCode,null,'region');
   return area?{i,...area,precision:'region'}:null;
  }));
  const points=locations.filter(Boolean);
  // Do not render a second map if the backup resolved nothing.
  if(!points.some(p=>p.precision!=='representative'))return null;
  try{
   const unique=[];
   for(const p of points){const same=unique.find(u=>Math.hypot(p.lat-u.lat,p.lon-u.lon)<.0001);
    if(same){p.marker=same.marker;}else{p.marker=p.i+1;unique.push(p);}}
   const center=unique.length===1?unique[0].lon.toFixed(5)+','+unique[0].lat.toFixed(5)+','+(unique[0].precision==='region'?'7':'11'):'auto';
   // Mapbox renders every selected state with the same markers and extent. No
   // temporary coordinates, tokens or additional API calls are needed in the browser.
   // At most four images (neutral plus one per distinct pin), requested in parallel.
   const render=async selected=>{
    try{
     const overlay=unique.map(p=>'pin-s-'+p.marker+'+'+(p.marker===selected?'9c3059':p.precision==='region'?'9f879d':'d995a6')+'('+p.lon.toFixed(5)+','+p.lat.toFixed(5)+')').join(',');
     const url=new URL('https://api.mapbox.com/styles/v1/mapbox/light-v11/static/'+overlay+'/'+center+'/430x350@2x');
     url.search=new URLSearchParams({access_token:token,...(center==='auto'?{padding:'45'}:{})});
     const response=await fetchFn(url.toString(),{signal:AbortSignal.timeout(6500)});
     const mime=response.headers.get('content-type')?.split(';')[0];
     if(!response.ok||!['image/png','image/jpeg'].includes(mime))return null;
     const bytes=new Uint8Array(await response.arrayBuffer());
     if(!bytes.length||bytes.length>1050000)return null;
     let binary='';for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
     return 'data:'+mime+';base64,'+btoa(binary);
    }catch{return null}
   };
   const [image,...variants]=await Promise.all([render(0),...unique.map(p=>render(p.marker))]);
   if(!image)return null;
   const selectedImages=Object.fromEntries(unique.flatMap((p,i)=>variants[i]?[[p.marker,variants[i]]]:[]));
   return {image,selectedImages,markers:points.map(({i,label,precision,marker})=>({index:i,label,precision,marker}))};
  }catch{return null}
 };
}
