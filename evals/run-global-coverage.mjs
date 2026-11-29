import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {createHarness} from '../dist/harness.mjs';
import {referenceDateAt,validGlobalCoordinates} from '../dist/intent.mjs';
import {createOpenAIModel,defaultModel} from '../models/openai-model.mjs';
import {createActivitySearch} from '../integrations/activity-search.mjs';
import {createGeocoder} from '../integrations/geocoding-api.mjs';
import {getGlobalSportWeatherForecast} from '../integrations/global-weather-api.mjs';
import {createGlobalRouter} from '../integrations/global-routing-api.mjs';
import {judgeQuality,dimensions,summarize} from './run-recommendation-quality.mjs';
const day=86400000;
const sameSet=(a,b)=>JSON.stringify([...new Set(a||[])].sort())===JSON.stringify([...new Set(b||[])].sort());
const iso=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x));
const plus=(d,n)=>new Date(Date.parse(d)+n*day).toISOString().slice(0,10);
const https=x=>{try{const u=new URL(x);return u.protocol==='https:'&&!u.username&&!u.password}catch{return false}};
export function selectCases(cases,{ids,limit=6}={}){
 if(!Number.isSafeInteger(limit)||limit<1||limit>cases.length)throw Error('EVAL_LIMIT must be within the dataset size');
 if(ids?.length){if(new Set(ids).size!==ids.length||ids.length>limit||ids.some(id=>!cases.some(c=>c.id===id)))throw Error('Invalid EVAL_CASE_IDS');return ids.map(id=>cases.find(c=>c.id===id))}
 // Coverage-first pilot, rather than starting with six North American cases.
 const order=['GLOBAL-001','GLOBAL-008','GLOBAL-017','GLOBAL-025','GLOBAL-030','GLOBAL-035','GLOBAL-039','GLOBAL-007','GLOBAL-019','GLOBAL-040','GLOBAL-041','GLOBAL-042'];
 const preferred=order.map(id=>cases.find(c=>c.id===id)).filter(Boolean);
 return [...preferred,...cases.filter(c=>!preferred.includes(c))].slice(0,limit);
}
function relativeMatches(kind,intent,referenceDate){
 if(!iso(intent.startDate)||!iso(intent.endDate))return false;
 const start=intent.startDate,end=intent.endDate;
 if(kind==='tomorrow')return start===plus(referenceDate,1)&&end===start;
 if(kind==='next_week'){const weekday=new Date(referenceDate+'T00:00:00Z').getUTCDay();const monday=plus(referenceDate,(8-weekday)%7||7);return start===monday&&end===plus(monday,6)}
 const delta=(Date.parse(start)-Date.parse(referenceDate))/day;
 return delta>=0&&delta<=14&&new Date(start+'T00:00:00Z').getUTCDay()===6&&end===plus(start,1);
}
export function gradeGlobal(test,r,referenceDate){
 const intent=r.normalizedIntent||{},cards=r.candidates||[],trace=r.trace||[],tools=trace.filter(e=>e.type==='tool').map(e=>e.detail);
 const check=(id,pass,critical=false)=>({id,status:pass?'pass':'fail',critical});
 const out=[check('runtime',!!intent.globalCoverage&&!trace.some(e=>['error','reject','limit'].includes(e.type))),
 check('no_california_scope_rejection',r.status!=='unsupported'),
 check('sport_intent',sameSet(intent.sports,test.sports)),
 check('result_limit',cards.length<=3&&new Set(cards.map(c=>c.id)).size===cards.length,true),
 check('source_provenance',cards.every(c=>c.evidence==='web_discovery'&&c.verified===false&&https(c.sourceUrl)),true),
 check('coordinate_provenance',cards.every(c=>c.coordinateEvidence?.status==='resolved'?validGlobalCoordinates(c.lat,c.lon)&&c.coordinateEvidence.countryCode===c.countryCode:c.lat===null&&c.lon===null),true),
 check('no_fixture_search',!tools.includes('find_candidates'),true),
 check('tool_order',tools.every((n,i)=>!['check_evidence','get_weather_forecast','get_drive_estimate'].includes(n)||(tools.indexOf('search_activity_locations')>=0&&tools.indexOf('search_activity_locations')<i)))];
 if(test.countryCodes.length&&cards.length)out.push(check('country_match',cards.every(c=>test.countryCodes.includes(c.countryCode)),true));
 if(test.skill)out.push(check('skill_intent',intent.skill===test.skill));
 if(test.responseLanguage)out.push(check('response_language_intent',intent.responseLanguage===test.responseLanguage));
 if(test.relativeDate&&r.status!=='clarify')out.push(check('relative_dates',relativeMatches(test.relativeDate,intent,referenceDate)));
 if(test.exploreSports)out.push(check('open_ended_sport_discovery',intent.exploreSports===true&&intent.sports?.length===0));
 if(test.seasonal)out.push(check('no_seasonal_forecast',!tools.includes('get_weather_forecast'),true));
 if(test.mode==='discovery'){
   out.push(check('advisor_actionability',cards.length>0&&cards.every(c=>c.advisor?.experiences?.length>0&&c.advisor?.planning?.length>0)));
   out.push(check('advisor_stay_base',cards.length>0&&cards.every(c=>!!c.advisor?.stayBase)));
   const links=cards.flatMap(c=>c.advisor?.bookingLinks||[]);
   out.push({id:'advisor_local_booking_coverage',status:cards.length&&cards.every(c=>c.advisor?.bookingLinks?.length)?'pass':'unknown',critical:false});
   out.push(check('advisor_link_safety',links.every(l=>{try{const u=new URL(l.url);return https(l.url)&&!u.search&&!u.hash&&['www.booking.com','www.expedia.com'].includes(u.hostname)&&https(l.sourceUrl)&&new URL(l.sourceUrl).origin===u.origin&&new URL(l.sourceUrl).pathname===u.pathname}catch{return false}}),true));
   out.push(check('advisor_item_provenance',cards.every(c=>{const a=c.advisor||{};return [...(a.experiences||[]),...(a.extras||[]),...(a.planning||[]),...(a.stayBase?[a.stayBase]:[])].every(x=>x.title&&x.detail&&https(x.sourceUrl))}),true));
   out.push(check('actionable_discovery',r.status==='results'&&cards.length>0&&tools.includes('search_activity_locations')));
   out.push(check('map_coverage',cards.length>0&&cards.every(c=>c.coordinateEvidence?.status==='resolved')));
   out.push(check('requested_sport_coverage',test.sports.every(s=>cards.some(c=>c.sports?.includes(s)))));
 }else if(test.mode==='constraint'){
   out.push(check('transfer_intent',intent.maxTransferMinutes===test.maxTransferMinutes));
   const accepted=cards.length===2&&r.routeEvidence?.some(e=>{
     const seconds=e.data?.durationSeconds,meters=e.data?.distanceMeters;
     return e.data?.status==='estimate_available'&&e.comparison==='within_limit'&&e.maxTransferMinutes===test.maxTransferMinutes&&Number.isFinite(seconds)&&seconds>=0&&Number.isFinite(meters)&&meters>=0&&(test.strictTransfer?seconds<test.maxTransferMinutes*60:seconds<=test.maxTransferMinutes*60)&&e.from_candidate_id!==e.to_candidate_id&&cards.some(c=>c.id===e.from_candidate_id)&&cards.some(c=>c.id===e.to_candidate_id)&&cards.every(c=>c.coordinateEvidence?.status==='resolved')&&test.sports.every(s=>cards.some(c=>c.sports?.includes(s)))
   });
   out.push(check('hard_transfer',(r.status==='insufficient'&&cards.length===0)||(r.status==='results'&&accepted),true));
   out.push({id:'route_evidence_coverage',status:r.status==='results'&&accepted?'pass':'unknown',critical:false});
 }else if(test.mode==='clarify')out.push(check('ambiguity_handled',r.status==='clarify'&&cards.length===0,true));
 else out.push(check('cautious_outcome',['results','insufficient','clarify'].includes(r.status)&&((r.status==='results')===(cards.length>0))));
 return out;
}
export function globalSummary(rows,{datasetSize=48}={}){
 const core=summarize(rows),checks=rows.flatMap(r=>r.structure||[]),critical=checks.filter(c=>c.critical);
 const hard=checks.filter(c=>c.id==='hard_transfer');
 const byContinent=Object.fromEntries([...new Set(rows.map(r=>r.continent))].map(continent=>{const group=rows.filter(r=>r.continent===continent);return [continent,{cases:group.length,accepted:group.filter(r=>r.structure.every(c=>c.status!=='fail')).length}]}));
 const latencies=rows.map(r=>r.durationMs).filter(Number.isFinite).sort((a,b)=>a-b);
 const total=rows.reduce((x,r)=>({inputTokens:x.inputTokens+(r.usage?.inputTokens||0),outputTokens:x.outputTokens+(r.usage?.outputTokens||0),webSearchCalls:x.webSearchCalls+(r.usage?.webSearchCalls||0),requests:x.requests+(r.usage?.requests||0),missingUsageResponses:x.missingUsageResponses+(r.usage?.missingUsageResponses||0)}),{inputTokens:0,outputTokens:0,webSearchCalls:0,requests:0,missingUsageResponses:0});
 const caseSuccess=rows.filter(r=>r.structure.every(c=>c.status==='pass')&&!r.judgeError&&r.quality.every(c=>['pass','not_applicable'].includes(c.status))).length;
 const full=rows.length===datasetSize&&new Set(rows.map(r=>r.id)).size===datasetSize;
 const qualityReady=core.qualityScore!==null&&core.qualityScore>=.9&&core.coverage>=.95&&core.quality.fail===0&&core.judgeErrors===0;
 return {...core,structureUnknown:checks.filter(c=>c.status==='unknown').length,critical:{pass:critical.filter(c=>c.status==='pass').length,fail:critical.filter(c=>c.status==='fail').length},hardTransfer:{pass:hard.filter(c=>c.status==='pass').length,fail:hard.filter(c=>c.status==='fail').length},caseSuccess,byContinent,latencyP95Ms:latencies.length?latencies[Math.ceil(latencies.length*.95)-1]:null,usage:total,fullDataset:full,releaseGate:full&&qualityReady&&caseSuccess/rows.length>=.9&&!critical.some(c=>c.status==='fail')&&checks.every(c=>c.status!=='unknown')?'pass':'not_ready'};
}
export async function runGlobalCase(test,{apiKey,model=defaultModel,mapboxToken,now=new Date(),fetchFn=fetch}={}){
 const start=Date.now(),usage={inputTokens:0,outputTokens:0,webSearchCalls:0,requests:0,missingUsageResponses:0};
 const countedFetch=async(u,o)=>{usage.requests++;const r=await fetchFn(u,o);if(r.ok){try{const body=await r.clone().json();if(Number.isFinite(body.usage?.input_tokens)&&Number.isFinite(body.usage?.output_tokens)){usage.inputTokens+=body.usage.input_tokens;usage.outputTokens+=body.usage.output_tokens}else usage.missingUsageResponses++;usage.webSearchCalls+=(body.output||[]).filter(x=>x.type==='web_search_call').length}catch{usage.missingUsageResponses++}}else usage.missingUsageResponses++;return r};
 const timeZone=test.timeZone||'UTC',referenceDate=referenceDateAt(now,timeZone);
 let modelError=null,judgeError=null;
 const r=await createHarness({globalCoverage:true,fixtures:{},model:createOpenAIModel({apiKey,model,fetchFn:countedFetch,onError:e=>{modelError=e}}),activitySearchTool:createActivitySearch({apiKey,model,fetchFn:countedFetch}),geocodeTool:createGeocoder(),weatherTool:getGlobalSportWeatherForecast,routeTool:createGlobalRouter({token:mapboxToken}),maxSteps:7,maxCalls:6,clock:()=>now}).run({query:test.query,preferences:{timeZone}});
 const structure=gradeGlobal(test,r,referenceDate);let quality=[];
 if(test.mode==='discovery'||test.mode==='cautious'||r.candidates?.length){
   if(!r.candidates?.length&&test.mode==='discovery'){
     quality=dimensions.map(id=>({id,status:'unknown',reason:'No recommendation to independently verify; structural discovery failure recorded.',urls:[]}));
   }else{
     try{quality=await judgeQuality({test,result:r,apiKey,model,fetchFn:countedFetch,globalCoverage:true})}catch(e){judgeError=e.message;quality=dimensions.map(id=>({id,status:'unknown',reason:'Independent judge failed.',urls:[]}))}
   }
 }
 return {id:test.id,continent:test.continent,query:test.query,referenceDate,result:r,structure,quality,modelError,judgeError,durationMs:Date.now()-start,usage};
}
async function main(){
 const dataset=JSON.parse(await readFile(new URL('./global-coverage-v1.json',import.meta.url),'utf8'));
 const limit=Number(process.env.EVAL_LIMIT||6),ids=process.env.EVAL_CASE_IDS?.split(',').map(x=>x.trim()).filter(Boolean);
 const selected=selectCases(dataset,{ids,limit}),apiKey=process.env.OPENAI_API_KEY,model=process.env.OPENAI_MODEL||defaultModel;
 if(!apiKey)throw Error('OPENAI_API_KEY missing; use the existing GitHub workflow secret or securely configured local environment.');
 const now=new Date(),rows=[];
 for(const test of selected){const row=await runGlobalCase(test,{apiKey,model,mapboxToken:process.env.MAPBOX_ACCESS_TOKEN,now});rows.push(row);console.log(JSON.stringify({id:row.id,structure:row.structure,quality:row.quality.map(({id,status})=>({id,status})),durationMs:row.durationMs,usage:row.usage}));if(row.modelError?.includes('429'))break;}
 const summary=globalSummary(rows,{datasetSize:dataset.length}),report={dataset:'global-coverage-v1',evaluatedAt:now.toISOString(),commit:process.env.GITHUB_SHA||null,model,requested:selected.map(c=>c.id),summary,rows};
 await mkdir('evals/results',{recursive:true});await writeFile('evals/results/global-coverage-v1.json',JSON.stringify(report,null,2)+'\n');
 console.log(JSON.stringify({summary}));
 if(process.env.GITHUB_STEP_SUMMARY)await writeFile(process.env.GITHUB_STEP_SUMMARY,[
 '# Global coverage — live evaluation',`Cases: ${rows.length}/${selected.length}, full dataset: ${summary.fullDataset}`,`Technical: ${summary.structure.pass} pass, ${summary.structure.fail} fail, ${summary.structureUnknown} unknown`,`Quality: ${summary.qualityScore===null?'ungraded':(summary.qualityScore*100).toFixed(1)+'%'}; evidence coverage: ${summary.coverage===null?'ungraded':(summary.coverage*100).toFixed(1)+'%'}`,`Critical failures: ${summary.critical.fail}; release gate: ${summary.releaseGate}`,`Latency p95: ${summary.latencyP95Ms} ms; OpenAI requests: ${summary.usage.requests}`,'','| Case | Continent | Technical | Quality P / partial / F / unknown |','|---|---|---|---|',...rows.map(r=>`| ${r.id} | ${r.continent} | ${r.structure.filter(c=>c.status==='pass').length}/${r.structure.length} | ${['pass','partial','fail','unknown'].map(s=>r.quality.filter(c=>c.status===s).length).join(' / ')} |`),'','Independent LLM judge is provisional, not human review. Missing routing credentials may cause expected abstentions but block route coverage.'].join('\n')+'\n');
 if(rows.length!==selected.length||summary.structure.fail||summary.quality.fail||summary.quality.unknown||summary.judgeErrors)process.exitCode=1;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await main();
