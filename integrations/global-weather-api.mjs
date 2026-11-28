import {validGlobalCoordinates,validTimeZone,referenceDateAt} from '../dist/intent.mjs';
// Forecast only. No activity availability, safety, or climatology claims.
const globalWeatherDay=86400000;
const globalWeatherDate=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s+'T00:00:00Z').toISOString().slice(0,10)===s;
export async function getGlobalWeatherForecast({latitude,longitude,startDate,endDate}={}, {fetchFn=fetch,now=new Date()}={}){
 const endpoint='https://api.open-meteo.com/v1/forecast';
 const meta={source:'Open-Meteo',sourceUrl:endpoint,retrievedAt:now.toISOString(),latitude,longitude,startDate,endDate,limitations:'Model forecast, not measured spot conditions or evidence of access, opening or safety.'};
 const out=(status,extra={})=>({...meta,status,...extra});
 if(!validGlobalCoordinates(latitude,longitude)||!globalWeatherDate(startDate)||!globalWeatherDate(endDate)||endDate<startDate)return out('invalid_request');
 // Bound request to 16 daily values; verify local calendar after response.
 const utcToday=referenceDateAt(now,'UTC');
 if(Date.parse(startDate)<Date.parse(utcToday)-globalWeatherDay||Date.parse(endDate)>Date.parse(utcToday)+16*globalWeatherDay)return out('outside_forecast_horizon');
 const variables=['temperature_2m_max','temperature_2m_min','precipitation_sum','snowfall_sum','wind_speed_10m_max','wind_gusts_10m_max','wind_direction_10m_dominant'];
 const query=new URLSearchParams({latitude:String(latitude),longitude:String(longitude),daily:variables.join(','),timezone:'auto',forecast_days:'16',wind_speed_unit:'kmh'});
 try{
  const res=await fetchFn(endpoint+'?'+query,{signal:AbortSignal.timeout(12000),redirect:'error'});
  if(!res.ok)return out('unavailable');
  const data=await res.json();
  if(!validTimeZone(data.timezone)||!Array.isArray(data.daily?.time))return out('unavailable');
  const today=referenceDateAt(now,data.timezone);
  if(startDate<today||Date.parse(endDate)-Date.parse(today)>15*globalWeatherDay)return out('outside_forecast_horizon',{timeZone:data.timezone});
  const periods=data.daily.time.flatMap((date,i)=>globalWeatherDate(date)&&date>=startDate&&date<=endDate&&variables.every(v=>Number.isFinite(data.daily[v]?.[i]))?[{date,...Object.fromEntries(variables.map(v=>[v,data.daily[v][i]]))}]:[]);
  const dates=new Set(periods.map(p=>p.date)),expected=[];
  for(let t=Date.parse(startDate);t<=Date.parse(endDate);t+=globalWeatherDay)expected.push(new Date(t).toISOString().slice(0,10));
  return out(expected.every(d=>dates.has(d))?'forecast_available':periods.length?'partial':'unavailable',{timeZone:data.timezone,periods,units:Object.fromEntries(variables.map(v=>[v,data.daily_units?.[v]??null])),missingDates:expected.filter(d=>!dates.has(d))});
 }catch{return out('unavailable')}
}

// Modelled offshore marine conditions, not exact surf-break/tide/safety data.
export async function getGlobalMarineForecast({latitude,longitude,startDate,endDate}={}, {fetchFn=fetch,now=new Date()}={}){
 const endpoint='https://marine-api.open-meteo.com/v1/marine';
 const meta={source:'Open-Meteo Marine (Meteo-France, ECMWF, NOAA, DWD and Copernicus model providers)',sourceUrl:endpoint,retrievedAt:now.toISOString(),limitations:'Offshore grid-cell forecast; not break-specific surf, verified tide, coastal navigation, access or safety.'};
 const out=(status,extra={})=>({...meta,status,...extra});
 if(!validGlobalCoordinates(latitude,longitude)||!globalWeatherDate(startDate)||!globalWeatherDate(endDate)||endDate<startDate)return out('invalid_request');
 const utcToday=referenceDateAt(now,'UTC');
 if(Date.parse(startDate)<Date.parse(utcToday)-globalWeatherDay||Date.parse(endDate)>Date.parse(utcToday)+7*globalWeatherDay)return out('outside_forecast_horizon');
 const variables=['wave_height_max','swell_wave_height_max','swell_wave_direction_dominant','swell_wave_period_max'];
 const query=new URLSearchParams({latitude:String(latitude),longitude:String(longitude),daily:variables.join(','),timezone:'auto',forecast_days:'7'});
 try{
  const res=await fetchFn(endpoint+'?'+query,{signal:AbortSignal.timeout(12000),redirect:'error'});
  if(!res.ok)return out('unavailable');
  const data=await res.json();
  if(!validTimeZone(data.timezone)||!Array.isArray(data.daily?.time))return out('unavailable');
  const today=referenceDateAt(now,data.timezone);
  if(startDate<today||Date.parse(endDate)-Date.parse(today)>6*globalWeatherDay)return out('outside_forecast_horizon',{timeZone:data.timezone});
  const periods=data.daily.time.flatMap((date,i)=>globalWeatherDate(date)&&date>=startDate&&date<=endDate&&variables.every(v=>Number.isFinite(data.daily[v]?.[i]))?[{date,...Object.fromEntries(variables.map(v=>[v,data.daily[v][i]]))}]:[]);
  const expected=(Date.parse(endDate)-Date.parse(startDate))/globalWeatherDay+1;
  return out(periods.length===expected?'forecast_available':periods.length?'partial':'unavailable',{timeZone:data.timezone,periods,units:data.daily_units||{}});
 }catch{return out('unavailable')}
}
export async function getGlobalSportWeatherForecast(args,options={}){
 const land=await getGlobalWeatherForecast(args,options);
 if(!args?.sports?.some(s=>s==='Surf'||s==='Kitesurf'))return land;
 const marine=await getGlobalMarineForecast(args,options);
 return {...land,marine,limitations:land.limitations+' Marine values are offshore models, not spot conditions or safety.'};
}
