import fs from "node:fs";
import path from "node:path";
import { createCipheriv, createDecipheriv, createHash, randomBytes, timingSafeEqual } from "node:crypto";

const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const API = "https://youtubeanalytics.googleapis.com/v2/reports";
const YT_API = "https://www.googleapis.com/youtube/v3";

function fail(message, status=502) { const e=new Error(message); e.status=status; return e; }

export function createYouTubeAnalyticsService({dataDir, fetchImpl=fetch, now=()=>Date.now()}={}) {
  const clientId=process.env.YOUTUBE_CLIENT_ID||process.env.GOOGLE_CLIENT_ID||"";
  const clientSecret=process.env.YOUTUBE_CLIENT_SECRET||process.env.GOOGLE_CLIENT_SECRET||"";
  const redirectUri=process.env.YOUTUBE_REDIRECT_URI||process.env.GOOGLE_REDIRECT_URI||"http://localhost:3460/api/youtube/callback";
  const secret=process.env.YOUTUBE_TOKEN_ENCRYPTION_KEY||process.env.ADMIN_SESSION_SECRET||"";
  const key=secret?createHash("sha256").update("antardrishti-youtube-token-v1:").update(secret).digest():null;
  const store=path.join(dataDir,"youtube-analytics.json");
  const pending=new Map();
  const configured=Boolean(clientId&&clientSecret&&key);

  function read(){try{return JSON.parse(fs.readFileSync(store,"utf8"))}catch{return null}}
  function write(value){fs.mkdirSync(dataDir,{recursive:true});const tmp=store+".tmp";fs.writeFileSync(tmp,JSON.stringify(value,null,2)+"\n",{mode:0o600});try{fs.chmodSync(tmp,0o600)}catch{}fs.renameSync(tmp,store)}
  function encrypt(token){const iv=randomBytes(12),c=createCipheriv("aes-256-gcm",key,iv),data=Buffer.concat([c.update(JSON.stringify(token),"utf8"),c.final()]);return {iv:iv.toString("base64"),tag:c.getAuthTag().toString("base64"),data:data.toString("base64"),connectedAt:new Date(now()).toISOString()}}
  function decrypt(){const saved=read();if(!saved||!key)return null;try{const d=createDecipheriv("aes-256-gcm",key,Buffer.from(saved.iv,"base64"));d.setAuthTag(Buffer.from(saved.tag,"base64"));return {...JSON.parse(Buffer.concat([d.update(Buffer.from(saved.data,"base64")),d.final()]).toString("utf8")),connectedAt:saved.connectedAt}}catch{throw fail("Saved YouTube token decrypt नहीं हुआ। Encryption key न बदली हो, जाँचें।",500)}}
  function status(){
    const s=read();let saved=null;try{saved=decrypt()}catch{}
    const uploadScopeGranted=String(saved?.scope||"").split(/\s+/).includes("https://www.googleapis.com/auth/youtube.upload");
    return {configured,connected:Boolean(s),uploadScopeGranted,publishingReady:Boolean(s&&uploadScopeGranted),redirectUri,connectedAt:s?.connectedAt||null,
      message:!clientId||!clientSecret?"GOOGLE_CLIENT_ID और GOOGLE_CLIENT_SECRET local .env में जोड़ें।":!key?"YOUTUBE_TOKEN_ENCRYPTION_KEY या ADMIN_SESSION_SECRET configure करें।":!s?"YouTube connect करें।":uploadScopeGranted?"YouTube Analytics और Upload connected.":"YouTube Upload अनुमति के लिए दोबारा Connect करें।"};
  }
  function authorizationUrl(){if(!configured)throw fail(status().message,503);const state=randomBytes(32).toString("hex");pending.set(state,now()+600000);const u=new URL(AUTH_URL);u.searchParams.set("client_id",clientId);u.searchParams.set("redirect_uri",redirectUri);u.searchParams.set("response_type","code");u.searchParams.set("scope","https://www.googleapis.com/auth/youtube.readonly https://www.googleapis.com/auth/yt-analytics.readonly https://www.googleapis.com/auth/youtube.upload");u.searchParams.set("access_type","offline");u.searchParams.set("prompt","consent");u.searchParams.set("include_granted_scopes","true");u.searchParams.set("state",state);return {url:u.toString(),state}}
  async function complete({code,state,expectedState,error,errorDescription}){if(error)throw fail(errorDescription||error,400);const a=String(state||""),b=String(expectedState||""),exp=pending.get(a);pending.delete(a);if(!a||a.length!==b.length||!timingSafeEqual(Buffer.from(a),Buffer.from(b))||!exp||exp<=now())throw fail("Google OAuth state invalid या expire हो गया। फिर Connect करें।",400);const body=new URLSearchParams({code,client_id:clientId,client_secret:clientSecret,redirect_uri:redirectUri,grant_type:"authorization_code"});const r=await fetchImpl(TOKEN_URL,{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body});const d=await r.json().catch(()=>({}));if(!r.ok||!d.refresh_token)throw fail(d.error_description||d.error||"Google refresh token नहीं मिला। Revoke access करके फिर Connect करें।",502);write(encrypt({refreshToken:d.refresh_token,accessToken:d.access_token,scope:d.scope||"",expiresAt:now()+Number(d.expires_in||3600)*1000}));return status()}
  async function accessToken(){const saved=decrypt();if(!saved?.refreshToken)throw fail("YouTube अभी connected नहीं है। पहले Connect करें।",409);if(saved.accessToken&&saved.expiresAt>now()+60000)return saved.accessToken;const r=await fetchImpl(TOKEN_URL,{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams({client_id:clientId,client_secret:clientSecret,refresh_token:saved.refreshToken,grant_type:"refresh_token"})});const d=await r.json().catch(()=>({}));if(!r.ok||!d.access_token)throw fail(d.error_description||d.error||"Google token refresh failed.",401);write(encrypt({...saved,accessToken:d.access_token,expiresAt:now()+Number(d.expires_in||3600)*1000}));return d.access_token}
  async function get(url,token){const r=await fetchImpl(url,{headers:{Authorization:"Bearer "+token}});const d=await r.json().catch(()=>({}));if(!r.ok)throw fail(d.error?.message||"YouTube API request failed.",r.status===401?401:502);return d}
  async function sync(knownEntries=[]) {
    const token=await accessToken();
    const cacheFile=path.join(dataDir,"youtube-analytics-sync-cache.json");
    let cache={videos:{},after:null,playlistId:null,historyComplete:false};
    try{cache={...cache,...JSON.parse(fs.readFileSync(cacheFile,"utf8"))}}catch{}
    for(const item of Array.isArray(knownEntries)?knownEntries:[]){
      const id=String(item.id||"").replace(/^youtube:/,"");
      if(id)cache.videos[id]??={id,title:item.title||"",publishedAt:item.postedAt||null,privacyStatus:item.publishingStatus==="scheduled"?"private":"public",publishAt:item.scheduledAt||null,views:item.views??0,likes:item.reactions??0,comments:item.comments??0,shares:item.shares??null};
    }
    const channel=await get(new URL(YT_API+"/channels?part=contentDetails&mine=true"),token);
    const playlistId=channel.items?.[0]?.contentDetails?.relatedPlaylists?.uploads;
    if(!playlistId)throw fail("Connected YouTube channel की uploads playlist नहीं मिली।",404);
    if(cache.playlistId&&cache.playlistId!==playlistId){cache={videos:{},after:null,playlistId,historyComplete:false}}
    cache.playlistId=playlistId;
    const firstUrl=new URL(YT_API+"/playlistItems");firstUrl.searchParams.set("part","contentDetails,snippet");firstUrl.searchParams.set("playlistId",playlistId);firstUrl.searchParams.set("maxResults","50");
    const first=await get(firstUrl,token);
    const playlistItems=[...(first.items||[])];
    if(cache.after&&!cache.historyComplete){
      const olderUrl=new URL(YT_API+"/playlistItems");olderUrl.searchParams.set("part","contentDetails,snippet");olderUrl.searchParams.set("playlistId",playlistId);olderUrl.searchParams.set("maxResults","50");olderUrl.searchParams.set("pageToken",cache.after);
      const older=await get(olderUrl,token);playlistItems.push(...(older.items||[]));cache.after=older.nextPageToken||null;cache.historyComplete=!older.nextPageToken;
    }else if(!cache.after&&!cache.historyComplete)cache.after=first.nextPageToken||null;
    const ids=[...new Set(playlistItems.map(item=>item.contentDetails?.videoId).filter(Boolean))];
    const refreshIds=ids.filter(id=>!cache.videos[id]||ids.indexOf(id)<50);
    for(let i=0;i<refreshIds.length;i+=50){
      const url=new URL(YT_API+"/videos");url.searchParams.set("part","snippet,status,statistics");url.searchParams.set("id",refreshIds.slice(i,i+50).join(","));
      const data=await get(url,token);
      for(const video of data.items||[])cache.videos[video.id]={id:video.id,title:video.snippet?.title||"",publishedAt:video.snippet?.publishedAt||null,privacyStatus:video.status?.privacyStatus||"",publishAt:video.status?.publishAt||null,uploadStatus:video.status?.uploadStatus||"",views:Number(video.statistics?.viewCount||0),likes:Number(video.statistics?.likeCount||0),comments:Number(video.statistics?.commentCount||0)};
    }
    fs.writeFileSync(cacheFile,JSON.stringify(cache,null,2),"utf8");
    const endDate=new Date(now()-86400000).toISOString().slice(0,10),startDate=new Date(now()-365*86400000).toISOString().slice(0,10);
    const query=new URL(API);for(const [key,value] of Object.entries({ids:"channel==MINE",startDate,endDate,metrics:"views,likes,comments,shares,estimatedMinutesWatched,averageViewDuration",dimensions:"video",sort:"-views",maxResults:"200"}))query.searchParams.set(key,value);
    const report=await get(query,token),headers=report.columnHeaders||[],ix=Object.fromEntries(headers.map((h,i)=>[h.name,i]));
    const analyticsEntries=new Map((report.rows||[]).map(row=>{const id=row[ix.video],n=key=>ix[key]===undefined?null:Number(row[ix[key]]);return [id,{views:n("views"),reactions:n("likes"),comments:n("comments"),shares:n("shares"),estimatedMinutesWatched:n("estimatedMinutesWatched"),averageViewDuration:n("averageViewDuration")}]}).filter(([id])=>id));
    const cutoff=Date.parse(startDate+"T00:00:00.000Z");
    const entries=Object.values(cache.videos).filter(video=>video.publishedAt&&Date.parse(video.publishedAt)>=cutoff).map(video=>{
      const a=analyticsEntries.get(video.id)||{},scheduled=Boolean(video.publishAt&&Date.parse(video.publishAt)>now()&&video.privacyStatus==="private");
      return {id:"youtube:"+video.id,videoId:video.id,title:video.title||"YouTube video",platform:"youtube",postedAt:scheduled?video.publishAt:(video.publishAt||video.publishedAt),scheduledAt:video.publishAt||null,publishingStatus:scheduled?"scheduled":"published",externalLink:"https://www.youtube.com/watch?v="+video.id,views:video.views??a.views??0,reach:null,reactions:video.likes??a.reactions??0,comments:video.comments??a.comments??0,shares:a.shares??null,estimatedMinutesWatched:a.estimatedMinutesWatched??null,averageViewDuration:a.averageViewDuration??null,metricsUpdatedAt:new Date(now()).toISOString(),source:"youtube-data-api"+(analyticsEntries.has(video.id)?" + youtube-analytics":"")};
    }).sort((a,b)=>Date.parse(b.postedAt||0)-Date.parse(a.postedAt||0));
    return {entries,syncedAt:new Date(now()).toISOString(),source:"youtube-data-api+youtube-analytics",platform:"youtube",summary:{reelCount:entries.length,totals:entries.reduce((sum,item)=>{for(const key of ["views","reactions","comments","shares"])sum[key]=(sum[key]||0)+(item[key]||0);return sum},{})}};
  }
  async function listChannelVideos(){
    const token=await accessToken();
    const channel=await get(new URL(YT_API+"/channels?part=contentDetails&mine=true"),token);
    const playlistId=channel.items?.[0]?.contentDetails?.relatedPlaylists?.uploads;
    if(!playlistId)throw fail("Connected YouTube channel की uploads playlist नहीं मिली।",404);
    const items=[];let pageToken="";
    for(let page=0;page<20;page++){
      const u=new URL(YT_API+"/playlistItems");u.searchParams.set("part","contentDetails,snippet");u.searchParams.set("playlistId",playlistId);u.searchParams.set("maxResults","50");if(pageToken)u.searchParams.set("pageToken",pageToken);
      const data=await get(u,token);items.push(...(data.items||[]));pageToken=data.nextPageToken||"";if(!pageToken)break;
    }
    const ids=items.map(x=>x.contentDetails?.videoId).filter(Boolean),videos=[];
    for(let i=0;i<ids.length;i+=50){const u=new URL(YT_API+"/videos");u.searchParams.set("part","snippet,status,statistics");u.searchParams.set("id",ids.slice(i,i+50).join(","));const data=await get(u,token);videos.push(...(data.items||[]))}
    return videos.map(v=>({id:v.id,title:v.snippet?.title||"",publishedAt:v.snippet?.publishedAt||null,privacyStatus:v.status?.privacyStatus||"",publishAt:v.status?.publishAt||null,uploadStatus:v.status?.uploadStatus||"",views:Number(v.statistics?.viewCount||0),likes:Number(v.statistics?.likeCount||0),comments:Number(v.statistics?.commentCount||0)}));
  }
  async function uploadAndSchedule({filePath,title,description="",tags=[],publishAt}){
    const token=await accessToken();
    if(!fs.existsSync(filePath))throw fail("Exported video file नहीं मिली।",404);
    const stat=fs.statSync(filePath);if(!stat.size)throw fail("Video file खाली है।",422);
    const mimeType="video/mp4";
    const init=await fetchImpl("https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status",{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json","X-Upload-Content-Length":String(stat.size),"X-Upload-Content-Type":mimeType},body:JSON.stringify({snippet:{title:String(title).slice(0,100),description:String(description).slice(0,5000),tags:Array.isArray(tags)?tags.slice(0,30):[]},status:{privacyStatus:"private",publishAt}})});
    if(!init.ok) {const d=await init.json().catch(()=>({}));throw fail(d.error?.message||"YouTube upload शुरू नहीं हो पाया।",init.status)}
    const uploadUrl=init.headers.get("location");if(!uploadUrl)throw fail("YouTube ने resumable upload URL नहीं दिया।",502);
    const stream=fs.createReadStream(filePath);
    let response;
    try{response=await fetchImpl(uploadUrl,{method:"PUT",headers:{Authorization:"Bearer "+token,"Content-Type":mimeType,"Content-Length":String(stat.size)},body:stream,duplex:"half"})}
    catch(error){stream.destroy();throw error}
    const data=await response.json().catch(()=>({}));
    if(!response.ok||!data.id)throw fail(data.error?.message||"YouTube upload असफल हुआ।",response.status||502);
    return {videoId:data.id,title:data.snippet?.title||title,publishAt:data.status?.publishAt||publishAt,privacyStatus:data.status?.privacyStatus||"private",url:"https://www.youtube.com/watch?v="+data.id};
  }
  function disconnect(){try{fs.rmSync(store,{force:true})}catch{}return status()}
  return {status,authorizationUrl,complete,sync,listChannelVideos,uploadAndSchedule,disconnect};
}
