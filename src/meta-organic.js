import fs from "node:fs";
import path from "node:path";
import { createCipheriv, createDecipheriv, createHash, randomBytes, timingSafeEqual } from "node:crypto";

const VERSION=process.env.META_API_VERSION||"v27.0";
function fail(message,status=502){const e=new Error(message);e.status=status;return e}
export function createMetaOrganicService({dataDir,fetchImpl=fetch,now=()=>Date.now()}={}){
 const appId=process.env.META_APP_ID||"",appSecret=process.env.META_APP_SECRET||"",redirectUri=process.env.META_ORGANIC_REDIRECT_URI||"http://localhost:3460/api/meta-organic/callback";
 const secret=process.env.META_TOKEN_ENCRYPTION_KEY||process.env.ADMIN_SESSION_SECRET||"",key=secret?createHash("sha256").update("antardrishti-meta-organic-v1:").update(secret).digest():null;
 const store=path.join(dataDir,"meta-organic.json"),pending=new Map(),configured=Boolean(appId&&appSecret&&key);
 function read(){try{return JSON.parse(fs.readFileSync(store,"utf8"))}catch{return null}}
 function write(value){fs.mkdirSync(dataDir,{recursive:true});const tmp=store+".tmp";fs.writeFileSync(tmp,JSON.stringify(value,null,2)+"\n",{mode:0o600});try{fs.chmodSync(tmp,0o600)}catch{}fs.renameSync(tmp,store)}
 function encrypt(token){const iv=randomBytes(12),c=createCipheriv("aes-256-gcm",key,iv),data=Buffer.concat([c.update(token,"utf8"),c.final()]);return {iv:iv.toString("base64"),tag:c.getAuthTag().toString("base64"),data:data.toString("base64"),connectedAt:new Date(now()).toISOString()}}
 function decrypt(){const s=read();if(!s||!key)return null;try{const d=createDecipheriv("aes-256-gcm",key,Buffer.from(s.iv,"base64"));d.setAuthTag(Buffer.from(s.tag,"base64"));return {token:Buffer.concat([d.update(Buffer.from(s.data,"base64")),d.final()]).toString("utf8"),connectedAt:s.connectedAt}}catch{throw fail("Meta organic token decrypt नहीं हुआ।",500)}}
 function status(){const s=read();const grantedPermissions=Array.isArray(s?.grantedPermissions)?s.grantedPermissions:[];const analyticsPermissions=["pages_show_list","pages_read_engagement","pages_read_user_content","instagram_basic","instagram_manage_insights"];const publishingPermissions=["pages_manage_posts","instagram_content_publish"];const missingPermissions=grantedPermissions.length?analyticsPermissions.filter(p=>!grantedPermissions.includes(p)):analyticsPermissions;const missingPublishingPermissions=grantedPermissions.length?publishingPermissions.filter(p=>!grantedPermissions.includes(p)):publishingPermissions;return {configured,connected:Boolean(s),redirectUri,connectedAt:s?.connectedAt||null,grantedPermissions,missingPermissions,missingPublishingPermissions,analyticsReady:Boolean(s)&&missingPermissions.length===0,publishingReady:Boolean(s)&&missingPublishingPermissions.length===0,permissionsCheckedAt:s?.permissionsCheckedAt||null,message:!appId||!appSecret?"META_APP_ID और META_APP_SECRET configure करें।":!key?"META_TOKEN_ENCRYPTION_KEY configure करें।":s?"Meta organic connected.":"Meta organic connect करें।"}}
 function authorizationUrl(){if(!configured)throw fail(status().message,503);const state=randomBytes(32).toString("hex");pending.set(state,now()+600000);const u=new URL("https://www.facebook.com/"+VERSION+"/dialog/oauth");u.searchParams.set("client_id",appId);u.searchParams.set("redirect_uri",redirectUri);u.searchParams.set("response_type","code");u.searchParams.set("state",state);u.searchParams.set("auth_type","rerequest");u.searchParams.set("return_scopes","true");u.searchParams.set("scope","pages_show_list,pages_read_engagement,pages_read_user_content,read_insights,instagram_basic,instagram_manage_insights,pages_manage_posts,instagram_content_publish");return {url:u.toString(),state}}
 async function graph(pathname,params={},token,method="GET"){const u=new URL("https://graph.facebook.com/"+VERSION+"/"+pathname.replace(/^\/+/, ""));const values={...params,access_token:token||""};const options=method==="POST"?{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams(Object.entries(values).filter(([,v])=>v!==undefined&&v!==null&&v!=="").map(([k,v])=>[k,String(v)]))}:{};if(method!=="POST")for(const [k,v] of Object.entries(values))if(v!==undefined&&v!==null&&v!=="")u.searchParams.set(k,String(v));const r=await fetchImpl(u,options);const d=await r.json().catch(()=>({}));if(!r.ok||d.error){const detail=d.error?.error_user_msg||d.error?.message||"Meta Graph API request failed.";throw fail("Meta Graph API ["+pathname+"]: "+detail,r.status===401?401:502)}return d}
 async function complete({code,state,expectedState,error,errorDescription}){if(error)throw fail(errorDescription||error,400);const a=String(state||""),b=String(expectedState||""),exp=pending.get(a);pending.delete(a);if(!a||a.length!==b.length||!timingSafeEqual(Buffer.from(a),Buffer.from(b))||!exp||exp<=now())throw fail("Meta OAuth state invalid या expire हो गया।",400);const u=new URL("https://graph.facebook.com/"+VERSION+"/oauth/access_token");for(const [k,v] of Object.entries({client_id:appId,client_secret:appSecret,redirect_uri:redirectUri,code}))u.searchParams.set(k,v);const r=await fetchImpl(u);const d=await r.json().catch(()=>({}));if(!r.ok||!d.access_token)throw fail(d.error?.message||"Meta token exchange failed.");let token=d.access_token;try{const x=new URL("https://graph.facebook.com/"+VERSION+"/oauth/access_token");for(const [k,v] of Object.entries({grant_type:"fb_exchange_token",client_id:appId,client_secret:appSecret,fb_exchange_token:token}))x.searchParams.set(k,v);const rr=await fetchImpl(x),long=await rr.json().catch(()=>({}));if(rr.ok&&long.access_token)token=long.access_token}catch{}const permissionPayload=await graph("me/permissions",{},token);const grantedPermissions=(permissionPayload.data||[]).filter(item=>item.status==="granted").map(item=>item.permission);write({...encrypt(token),grantedPermissions,permissionsCheckedAt:new Date(now()).toISOString()});return status()}
 async function access(){const s=decrypt();if(!s?.token)throw fail("Meta organic account connect नहीं है।",409);return s.token}
 async function sync(platform,knownEntries=[]){if(!["instagram","facebook"].includes(platform))throw fail("Unsupported Meta platform.",400);const token=await access();const permissionPayload=await graph("me/permissions",{},token);const cacheFile=path.join(dataDir,"meta-organic-sync-cache.json");let syncCache={instagram:{entries:{},after:null,historyComplete:false},facebook:{entries:{},after:null,historyComplete:false}};try{const saved=JSON.parse(fs.readFileSync(cacheFile,"utf8"));syncCache={...syncCache,...saved,instagram:{...syncCache.instagram,...saved.instagram},facebook:{...syncCache.facebook,...saved.facebook}}}catch{}for(const item of Array.isArray(knownEntries)?knownEntries:[]){if(item?.id)syncCache[platform].entries[item.id]??={...item,insightsErrors:item.insightsErrors||[]};}function saveSyncCache(){fs.writeFileSync(cacheFile,JSON.stringify(syncCache,null,2),"utf8")}const granted=new Set((permissionPayload.data||[]).filter(item=>item.status==="granted").map(item=>item.permission));const required=["pages_show_list","pages_read_engagement","pages_read_user_content",...(platform==="instagram"?["instagram_manage_insights"]:[])];const missing=required.filter(item=>!granted.has(item));if(platform==="instagram"&&!granted.has("instagram_manage_insights"))throw fail("Instagram Insights permission missing. Granted permissions: "+[...granted].join(", ")+". Meta App → App Review → Permissions and Features में instagram_manage_insights का access जाँचें, फिर Instagram reconnect करें।",403);if(missing.length)throw fail("Meta token में ये permissions granted नहीं हैं: "+missing.join(", ")+". Analytics → Connect Instagram / Facebook से दोबारा login करें और सभी permissions Allow करें।",403);const pageFields="id,name,access_token,tasks,instagram_business_account{id,username}";let pagePayload=await graph("me/accounts",{fields:pageFields,limit:100},token);const allPageRows=[...(pagePayload.data||[])];let pageCursor=pagePayload.paging?.cursors?.after||null;let pageHops=0;while(pagePayload.paging?.next&&pageCursor&&pageHops<20){pagePayload=await graph("me/accounts",{fields:pageFields,limit:100,after:pageCursor},token);allPageRows.push(...(pagePayload.data||[]));const nextCursor=pagePayload.paging?.cursors?.after||null;if(!nextCursor||nextCursor===pageCursor)break;pageCursor=nextCursor;pageHops++}const pages={data:allPageRows,paginationPages:pageHops+1};const entries=[],pagesChecked=[];const pagesAvailable=(pages.data||[]).map(page=>({id:String(page.id),name:page.name||"Facebook Page",tasks:page.tasks||[]}));
  const ACTIVE_PAGE_IDS=new Set(["683867671769154"]);
  let activePages=(pages.data||[]).filter(page=>ACTIVE_PAGE_IDS.has(String(page.id)));
  const activePageLookup=[];
  for(const pageId of ACTIVE_PAGE_IDS){
   if(activePages.some(page=>String(page.id)===pageId))continue;
   try{
    const directPage=await graph(pageId,{fields:"id,name,access_token,instagram_business_account{id,username}"},token);
    if(String(directPage.id||"")===pageId){
     activePages.push(directPage);
     activePageLookup.push({id:pageId,found:true,source:"direct Page lookup"});
    }else activePageLookup.push({id:pageId,found:false,reason:"Meta returned a different Page ID"});
   }catch(error){
    activePageLookup.push({id:pageId,found:false,reason:String(error.message||"Page lookup failed").slice(0,220)});
   }
  }
  for(const page of activePages){
   if(platform==="instagram"){
    const ig=page.instagram_business_account;if(!ig?.id)continue;const pageToken=page.access_token||token;
    const first=await graph(ig.id+"/media",{fields:"id,caption,media_type,permalink,timestamp,like_count,comments_count",limit:100},pageToken);
    const mediaItems=[...(first.data||[])];const cursor=syncCache.instagram.after;
    if(cursor&&!syncCache.instagram.historyComplete){try{const older=await graph(ig.id+"/media",{fields:"id,caption,media_type,permalink,timestamp,like_count,comments_count",limit:100,after:cursor},pageToken);mediaItems.push(...(older.data||[]));syncCache.instagram.after=older.paging?.cursors?.after||null;syncCache.instagram.historyComplete=!older.paging?.next}catch(error){console.warn("[meta-organic] Instagram older-page fetch: "+String(error.message||"failed").slice(0,180))}}
    else if(!cursor&&!syncCache.instagram.historyComplete)syncCache.instagram.after=first.paging?.cursors?.after||null;
    for(const item of mediaItems){const id="instagram:"+item.id;const old=syncCache.instagram.entries[id]||{};const failed=new Set();const metrics={views:old.views??null,reach:old.reach??null,likes:old.reactions??null,comments:old.comments??null,shares:old.shares??null,saved:old.saves??null,total_interactions:old.totalInteractions??null};const metricNames=["views","reach","likes","comments","shares","saved","total_interactions"];for(const metric of metricNames){if(metrics[metric]!==null||failed.has(metric))continue;try{const m=await graph(item.id+"/insights",{metric},token);const value=m.data?.[0];if(value)metrics[metric]=value.values?.[0]?.value??value.total_value?.value??null;else failed.add(metric)}catch(error){failed.add(metric);console.warn("[meta-organic] Instagram "+item.id+" "+metric+": "+String(error.message||"unavailable").slice(0,220))}}
     syncCache.instagram.entries[id]={id,title:(item.caption||old.title||"Instagram post").slice(0,150),platform:"instagram",postedAt:item.timestamp||old.postedAt||null,externalLink:item.permalink||old.externalLink||null,views:metrics.views,reach:metrics.reach,reactions:metrics.likes??item.like_count??old.reactions??null,comments:metrics.comments??item.comments_count??old.comments??null,shares:metrics.shares,saves:metrics.saved,totalInteractions:metrics.total_interactions,insightsErrors:[...failed].map(metric=>metric+": request failed; check server log for Meta error details"),metricsUpdatedAt:new Date(now()).toISOString(),source:"meta-graph"}}
    saveSyncCache();entries.push(...Object.values(syncCache.instagram.entries));
   }else {
    const pageToken=page.access_token||token;
    let feed=null,publishedPostsError=null,feedFallbackError=null,feedSource="published_posts";
    try{feed=await graph(page.id+"/published_posts",{fields:"id,message,created_time,permalink_url,shares,likes.summary(true),comments.summary(true)",limit:100},pageToken)}catch(error){publishedPostsError=String(error.message||"published_posts failed").slice(0,300)}
    if(publishedPostsError||!(feed.data||[]).length){try{const pageFeed=await graph(page.id+"/feed",{fields:"id,message,created_time,permalink_url,shares,likes.summary(true),comments.summary(true),is_published,from{id,name}",limit:100},pageToken);feed={...pageFeed,data:(pageFeed.data||[]).filter(post=>post.is_published!==false&&String(post.from?.id||"")===String(page.id))};feedSource="feed fallback"}catch(error){feedFallbackError=String(error.message||"feed fallback failed").slice(0,300)}}
    if(feedFallbackError)throw fail("Facebook Page "+page.name+" post read failed. published_posts: "+publishedPostsError+". feed: "+feedFallbackError,403);
    if(publishedPostsError)feedSource="feed fallback after published_posts error";
    const facebookPosts=[...(feed.data||[])];
    if(!publishedPostsError&&feed.paging?.cursors?.after){
     const cursor=syncCache.facebook.after;
     if(cursor&&!syncCache.facebook.historyComplete){try{const older=await graph(page.id+"/published_posts",{fields:"id,message,created_time,permalink_url,shares,likes.summary(true),comments.summary(true)",limit:100,after:cursor},pageToken);facebookPosts.push(...(older.data||[]));syncCache.facebook.after=older.paging?.cursors?.after||null;syncCache.facebook.historyComplete=!older.paging?.next}catch(error){console.warn("[meta-organic] Facebook older-page fetch: "+String(error.message||"failed").slice(0,180))}}
     else if(!cursor&&!syncCache.facebook.historyComplete)syncCache.facebook.after=feed.paging.cursors.after;
    }
    pagesChecked.push({id:String(page.id),name:page.name||"Facebook Page",postsReturned:facebookPosts.length,feedSource});
    const cached=syncCache.facebook.entries;
    for(const p of facebookPosts){
     const id="facebook:"+p.id,old=cached[id]||{};
     const metrics={views:old.views??null,reach:old.reach??null};
     const failed=new Set((old.insightsErrors||[]).map(value=>String(value).split(":")[0]));
     for(const [metric,keyName] of [["post_media_view","views"],["post_total_media_view_unique","reach"]]){
      if(metrics[keyName]!==null||failed.has(metric))continue;
      try{const m=await graph(p.id+"/insights",{metric},pageToken);const value=m.data?.[0];if(value)metrics[keyName]=value.values?.[0]?.value??value.total_value?.value??null;else failed.add(metric)}
      catch(error){failed.add(metric);console.warn("[meta-organic] Facebook "+p.id+" "+metric+": "+String(error.message||"unavailable").slice(0,180))}
     }
     cached[id]={id,title:(p.message||old.title||"Facebook post").slice(0,150),platform:"facebook",postedAt:p.created_time||old.postedAt||null,externalLink:p.permalink_url||old.externalLink||null,views:metrics.views,reach:metrics.reach,reactions:p.likes?.summary?.total_count??old.reactions??null,comments:p.comments?.summary?.total_count??old.comments??null,shares:p.shares?.count??old.shares??null,insightsErrors:[...failed].map(metric=>metric+": request failed; check server log"),metricsUpdatedAt:new Date(now()).toISOString(),source:"meta-graph"};
    }
    saveSyncCache();entries.push(...Object.values(cached));
   }
  }
  return {entries,syncedAt:new Date(now()).toISOString(),source:"meta-graph",platform,pagesChecked,pagesAvailable,pagesPaginationCount:pages.paginationPages,activePageIds:[...ACTIVE_PAGE_IDS],activePageLookup,summary:{reelCount:entries.length}};
 }
 async function publishInstagramReel({videoUrl,caption,jobId}={}){
  const safeUrl=String(videoUrl||"").trim();let parsed;
  try{parsed=new URL(safeUrl)}catch{throw fail("Hosted video URL सही नहीं है।",400)}
  if(parsed.protocol!=="https:"||parsed.username||parsed.password||!parsed.hostname||parsed.hostname==="localhost"||/^(127\\.|10\\.|192\\.168\\.|169\\.254\\.)/.test(parsed.hostname))throw fail("Instagram publishing के लिए public HTTPS video URL आवश्यक है।",400);
  const safeCaption=String(caption||"").trim();
  if(!safeCaption)throw fail("Approved Instagram caption उपलब्ध नहीं है।",400);
  const token=await access(),permissionPayload=await graph("me/permissions",{},token);
  const granted=new Set((permissionPayload.data||[]).filter(x=>x.status==="granted").map(x=>x.permission));
  const missing=["pages_show_list","pages_read_engagement","instagram_content_publish"].filter(x=>!granted.has(x));
  if(missing.length)throw fail("Instagram publishing permissions missing: "+missing.join(", ")+". Meta account reconnect करें।",403);
  const pages=await graph("me/accounts",{fields:"id,name,access_token,instagram_business_account{id,username}",limit:100},token);
  const page=(pages.data||[]).find(x=>String(x.id)==="683867671769154");
  const instagram=page?.instagram_business_account;
  if(!page||!instagram?.id)throw fail("Approved Facebook Page से linked Instagram professional account नहीं मिला।",403);
  const pageToken=page.access_token||token;
  const created=await graph(instagram.id+"/media",{media_type:"REELS",video_url:safeUrl,caption:safeCaption,share_to_feed:"true"},pageToken,"POST");
  if(!created.id)throw fail("Instagram ने media container ID नहीं लौटाई।",502);
  let containerStatus="IN_PROGRESS";
  for(let attempt=0;attempt<30;attempt++){
   const state=await graph(created.id,{fields:"status_code,status"},pageToken);
   containerStatus=String(state.status_code||"").toUpperCase();
   if(containerStatus==="FINISHED")break;
   if(containerStatus==="ERROR"||containerStatus==="EXPIRED")throw fail("Instagram media processing "+containerStatus+": "+String(state.status||"No further detail"),502);
   if(attempt<29)await new Promise(resolve=>setTimeout(resolve,2000));
  }
  if(containerStatus!=="FINISHED")throw fail("Instagram video processing अभी पूरा नहीं हुआ। Container ID "+created.id+" सुरक्षित रखें; verify किए बिना नया publish attempt न करें।",502);
  const published=await graph(instagram.id+"/media_publish",{creation_id:created.id},pageToken,"POST");
  if(!published.id)throw fail("Instagram ने published media ID नहीं लौटाई; status verify किए बिना retry न करें।",502);
  return {platform:"instagram",pageId:"683867671769154",instagramAccountId:String(instagram.id),username:instagram.username||null,containerId:String(created.id),mediaId:String(published.id),status:"Published",publishedAt:new Date(now()).toISOString(),jobId:String(jobId||"")};
 }
 async function publishFacebookVideo({videoUrl,caption,title,scheduledAt,jobId}={}){
  const safeUrl=String(videoUrl||"").trim();let parsed;
  try{parsed=new URL(safeUrl)}catch{throw fail("Hosted video URL सही नहीं है।",400)}
  if(parsed.protocol!=="https:"||parsed.username||parsed.password||!parsed.hostname||parsed.hostname==="localhost"||/^(127\\.|10\\.|192\\.168\\.|169\\.254\\.)/.test(parsed.hostname))throw fail("Facebook publishing के लिए public HTTPS video URL आवश्यक है।",400);
  const due=Date.parse(String(scheduledAt||""));
  if(!Number.isFinite(due)||!/[zZ]|[+-]\\d{2}:?\\d{2}$/.test(String(scheduledAt)))throw fail("Publishing time में explicit timezone होना चाहिए।",400);
  const seconds=Math.floor(due/1000),nowSeconds=Math.floor(now()/1000);
  if(seconds<nowSeconds+600||seconds>nowSeconds+180*86400)throw fail("Facebook schedule 10 मिनट से 6 महीने के बीच होना चाहिए।",400);
  const token=await access(),permissions=await graph("me/permissions",{},token);
  const granted=new Set((permissions.data||[]).filter(x=>x.status==="granted").map(x=>x.permission));
  const missing=["pages_show_list","pages_read_engagement","pages_manage_posts"].filter(x=>!granted.has(x));
  if(missing.length)throw fail("Facebook publishing permissions missing: "+missing.join(", ")+". Meta account reconnect करें।",403);
  const pages=await graph("me/accounts",{fields:"id,name,access_token,tasks",limit:100},token);
  const page=(pages.data||[]).find(x=>String(x.id)==="683867671769154");
  if(!page?.access_token)throw fail("Approved Facebook Page 683867671769154 का Page access token नहीं मिला।",403);
  if(Array.isArray(page.tasks)&&!page.tasks.includes("CREATE_CONTENT"))throw fail("Meta account को approved Page पर CREATE_CONTENT task नहीं मिला।",403);
  const endpoint=new URL("https://graph.facebook.com/"+VERSION+"/683867671769154/videos");
  const body=new URLSearchParams({file_url:safeUrl,description:String(caption||"").trim(),title:String(title||"Antardrishti").trim().slice(0,100),published:"false",scheduled_publish_time:String(seconds),access_token:page.access_token});
  const response=await fetchImpl(endpoint,{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body});
  const result=await response.json().catch(()=>({}));
  if(!response.ok||result.error)throw fail("Facebook video scheduling failed: "+(result.error?.error_user_msg||result.error?.message||"Meta Graph API request failed."),response.status===401?401:502);
  if(!result.id)throw fail("Meta ने scheduled video ID नहीं लौटाई; status verify किए बिना retry न करें।",502);
  return {platform:"facebook",pageId:"683867671769154",videoId:String(result.id),scheduledAt:new Date(due).toISOString(),status:"Scheduled",jobId:String(jobId||"")};
 }
 async function lookupPublishingStatus({facebookVideoId,instagramMediaId}={}){
  const token=await access();
  const result={facebook:null,instagram:null,checkedAt:new Date(now()).toISOString()};
  if(facebookVideoId){
   try{
    const item=await graph(String(facebookVideoId),{fields:"id,status,published,scheduled_publish_time,permalink_url"},token);
    const videoStatus=item.status?.video_status||item.status?.processing_phase?.status||"";
    const scheduledAt=item.scheduled_publish_time?new Date(Number(item.scheduled_publish_time)*1000).toISOString():null;
    const published=Boolean(item.published)||String(videoStatus).toLowerCase()==="published";
    result.facebook={status:published?"Published":scheduledAt?"Scheduled":videoStatus||"NeedsVerification",videoId:String(item.id),scheduledAt,permalink:item.permalink_url||null,source:"meta-graph"};
   }catch(error){result.facebook={status:"NeedsVerification",videoId:String(facebookVideoId),error:String(error.message||"Facebook status lookup failed").slice(0,240),source:"meta-graph"}}
  }
  if(instagramMediaId){
   try{
    const item=await graph(String(instagramMediaId),{fields:"id,media_type,permalink,timestamp"},token);
    result.instagram={status:item.id?"Published":"NeedsVerification",mediaId:String(item.id||instagramMediaId),publishedAt:item.timestamp||null,permalink:item.permalink||null,source:"meta-graph"};
   }catch(error){result.instagram={status:"NeedsVerification",mediaId:String(instagramMediaId),error:String(error.message||"Instagram status lookup failed").slice(0,240),source:"meta-graph"}}
  }
  return result;
 }
 function disconnect(){try{fs.rmSync(store,{force:true})}catch{}return status()}
 return {status,authorizationUrl,complete,sync,publishFacebookVideo,publishInstagramReel,lookupPublishingStatus,disconnect};
}
