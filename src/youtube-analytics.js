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
  function status(){const s=read();return {configured,connected:Boolean(s),redirectUri,connectedAt:s?.connectedAt||null,message:!clientId||!clientSecret?"GOOGLE_CLIENT_ID और GOOGLE_CLIENT_SECRET local .env में जोड़ें।":!key?"YOUTUBE_TOKEN_ENCRYPTION_KEY या ADMIN_SESSION_SECRET configure करें।":s?"YouTube Analytics connected.":"YouTube connect करें।"}}
  function authorizationUrl(){if(!configured)throw fail(status().message,503);const state=randomBytes(32).toString("hex");pending.set(state,now()+600000);const u=new URL(AUTH_URL);u.searchParams.set("client_id",clientId);u.searchParams.set("redirect_uri",redirectUri);u.searchParams.set("response_type","code");u.searchParams.set("scope","https://www.googleapis.com/auth/youtube.readonly https://www.googleapis.com/auth/yt-analytics.readonly");u.searchParams.set("access_type","offline");u.searchParams.set("prompt","consent");u.searchParams.set("include_granted_scopes","true");u.searchParams.set("state",state);return {url:u.toString(),state}}
  async function complete({code,state,expectedState,error,errorDescription}){if(error)throw fail(errorDescription||error,400);const a=String(state||""),b=String(expectedState||""),exp=pending.get(a);pending.delete(a);if(!a||a.length!==b.length||!timingSafeEqual(Buffer.from(a),Buffer.from(b))||!exp||exp<=now())throw fail("Google OAuth state invalid या expire हो गया। फिर Connect करें।",400);const body=new URLSearchParams({code,client_id:clientId,client_secret:clientSecret,redirect_uri:redirectUri,grant_type:"authorization_code"});const r=await fetchImpl(TOKEN_URL,{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body});const d=await r.json().catch(()=>({}));if(!r.ok||!d.refresh_token)throw fail(d.error_description||d.error||"Google refresh token नहीं मिला। Revoke access करके फिर Connect करें।",502);write(encrypt({refreshToken:d.refresh_token,accessToken:d.access_token,expiresAt:now()+Number(d.expires_in||3600)*1000}));return status()}
  async function accessToken(){const saved=decrypt();if(!saved?.refreshToken)throw fail("YouTube अभी connected नहीं है। पहले Connect करें।",409);if(saved.accessToken&&saved.expiresAt>now()+60000)return saved.accessToken;const r=await fetchImpl(TOKEN_URL,{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams({client_id:clientId,client_secret:clientSecret,refresh_token:saved.refreshToken,grant_type:"refresh_token"})});const d=await r.json().catch(()=>({}));if(!r.ok||!d.access_token)throw fail(d.error_description||d.error||"Google token refresh failed.",401);write(encrypt({...saved,accessToken:d.access_token,expiresAt:now()+Number(d.expires_in||3600)*1000}));return d.access_token}
  async function get(url,token){const r=await fetchImpl(url,{headers:{Authorization:"Bearer "+token}});const d=await r.json().catch(()=>({}));if(!r.ok)throw fail(d.error?.message||"YouTube API request failed.",r.status===401?401:502);return d}
  async function sync(){const token=await accessToken();const end=new Date(now()-86400000).toISOString().slice(0,10),start=new Date(now()-365*86400000).toISOString().slice(0,10);
    const q=new URL(API);for(const [k,v] of Object.entries({ids:"channel==MINE",startDate:start,endDate:end,metrics:"views,likes,comments,shares,estimatedMinutesWatched,averageViewDuration,impressions,impressionClickThroughRate",dimensions:"video",sort:"-views",maxResults:"200"}))q.searchParams.set(k,v);
    const report=await get(q,token);const headers=report.columnHeaders||[];const ix=Object.fromEntries(headers.map((h,i)=>[h.name,i]));
    const rows=report.rows||[];const ids=rows.map(row=>row[ix.video]).filter(Boolean);
    const videos=new Map();for(let i=0;i<ids.length;i+=50){const u=new URL(YT_API+"/videos");u.searchParams.set("part","snippet");u.searchParams.set("id",ids.slice(i,i+50).join(","));const data=await get(u,token);for(const v of data.items||[])videos.set(v.id,v)}
    const entries=rows.map(row=>{const id=row[ix.video],v=videos.get(id),n=k=>ix[k]===undefined?null:Number(row[ix[k]]);return {id:"youtube:"+id,videoId:id,title:v?.snippet?.title||"YouTube video",platform:"youtube",postedAt:v?.snippet?.publishedAt||null,externalLink:"https://www.youtube.com/watch?v="+id,views:n("views"),reach:null,impressions:n("impressions"),impressionClickThroughRate:n("impressionClickThroughRate"),reactions:n("likes"),comments:n("comments"),shares:n("shares"),estimatedMinutesWatched:n("estimatedMinutesWatched"),averageViewDuration:n("averageViewDuration"),metricsUpdatedAt:new Date(now()).toISOString(),source:"youtube-analytics"}}).sort((a,b)=>(b.views||0)-(a.views||0));
    return {entries,syncedAt:new Date(now()).toISOString(),source:"youtube-analytics",platform:"youtube",summary:{reelCount:entries.length,totals:entries.reduce((s,x)=>{for(const k of ["views","reactions","comments","shares"])s[k]=(s[k]||0)+(x[k]||0);return s},{})}};
  }
  function disconnect(){try{fs.rmSync(store,{force:true})}catch{}return status()}
  return {status,authorizationUrl,complete,sync,disconnect};
}
