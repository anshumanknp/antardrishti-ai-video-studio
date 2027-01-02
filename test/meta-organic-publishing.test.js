import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createMetaOrganicService } from "../src/meta-organic.js";

function response(payload,status=200){return {ok:status>=200&&status<300,status,json:async()=>payload};}
async function connectedService(t,{permissions=["pages_show_list","pages_read_engagement","pages_manage_posts"],publishResponse={id:"fb-video-123"},instagramAccount=null}={}){
  const dataDir=fs.mkdtempSync(path.join(os.tmpdir(),"antardrishti-meta-"));
  t.after(()=>fs.rmSync(dataDir,{recursive:true,force:true}));
  process.env.META_APP_ID="test-app";
  process.env.META_APP_SECRET="test-secret";
  process.env.META_TOKEN_ENCRYPTION_KEY="test-encryption-key";
  const calls=[];
  const fetchImpl=async(input,options={})=>{
    const url=new URL(String(input));calls.push({url,options});
    if(url.pathname.endsWith("/oauth/access_token")&&url.searchParams.has("code"))return response({access_token:"short-user-token"});
    if(url.pathname.endsWith("/oauth/access_token")&&url.searchParams.get("grant_type")==="fb_exchange_token")return response({access_token:"long-user-token"});
    if(url.pathname.endsWith("/me/permissions"))return response({data:permissions.map(permission=>({permission,status:"granted"}))});
    if(url.pathname.endsWith("/me/accounts"))return response({data:[{id:"683867671769154",name:"Antar Drishti",access_token:"page-token",tasks:["CREATE_CONTENT"],...(instagramAccount?{instagram_business_account:instagramAccount}:{})}]});
    if(url.pathname.endsWith("/17841421017666483/media")&&options.method==="POST")return response({id:"ig-container-123"});
    if(url.pathname.endsWith("/ig-container-123"))return response({id:"ig-container-123",status_code:"FINISHED"});
    if(url.pathname.endsWith("/17841421017666483/media_publish"))return response({id:"ig-media-123"});
    if(url.pathname.endsWith("/683867671769154/videos"))return response(publishResponse);
    throw new Error("Unexpected Meta request: "+url.pathname);
  };
  const service=createMetaOrganicService({dataDir,fetchImpl,now:()=>Date.parse("2026-12-22T08:00:00.000Z")});
  const auth=service.authorizationUrl();
  await service.complete({code:"oauth-code",state:auth.state,expectedState:auth.state});
  return {service,calls};
}

test("schedules a Facebook video on the approved Page using its Page token",async t=>{
  const {service,calls}=await connectedService(t);
  const result=await service.publishFacebookVideo({
    videoUrl:"https://cdn.example.com/final.mp4",
    caption:"Hindi caption",
    title:"Antardrishti",
    scheduledAt:"2026-12-22T09:00:00.000Z",
    jobId:"job-1"
  });
  assert.equal(result.status,"Scheduled");
  assert.equal(result.pageId,"683867671769154");
  assert.equal(result.videoId,"fb-video-123");
  const request=calls.at(-1);
  assert.equal(request.options.method,"POST");
  const body=new URLSearchParams(request.options.body);
  assert.equal(body.get("access_token"),"page-token");
  assert.equal(body.get("file_url"),"https://cdn.example.com/final.mp4");
  assert.equal(body.get("published"),"false");
  assert.equal(body.get("scheduled_publish_time"),String(Math.floor(Date.parse("2026-12-22T09:00:00.000Z")/1000)));
});

test("rejects Facebook schedules outside Meta's 10-minute to 6-month window",async t=>{
  const {service,calls}=await connectedService(t);
  const before=calls.length;
  await assert.rejects(()=>service.publishFacebookVideo({
    videoUrl:"https://cdn.example.com/final.mp4",
    caption:"Hindi caption",
    scheduledAt:"2026-12-22T08:05:00.000Z"
  }),/10 मिनट से 6 महीने/);
  assert.equal(calls.length,before);
});

test("blocks Facebook publishing when pages_manage_posts was not granted",async t=>{
  const {service}=await connectedService(t,{permissions:["pages_show_list","pages_read_engagement"]});
  await assert.rejects(()=>service.publishFacebookVideo({
    videoUrl:"https://cdn.example.com/final.mp4",
    caption:"Hindi caption",
    scheduledAt:"2026-12-22T09:00:00.000Z"
  }),/pages_manage_posts/);
});

test("rejects non-public media URLs before calling Meta",async t=>{
  const {service,calls}=await connectedService(t);
  const before=calls.length;
  await assert.rejects(()=>service.publishFacebookVideo({
    videoUrl:"http://localhost:3460/video.mp4",
    caption:"Hindi caption",
    scheduledAt:"2026-12-22T09:00:00.000Z"
  }),/public HTTPS/);
  assert.equal(calls.length,before);
});

test("publishes an Instagram Reel through a completed media container",async t=>{
  const permissions=["pages_show_list","pages_read_engagement","pages_manage_posts","instagram_content_publish"];
  const {service,calls}=await connectedService(t,{permissions,instagramAccount:{id:"17841421017666483",username:"psiantardrishti"}});
  const result=await service.publishInstagramReel({
    videoUrl:"https://cdn.example.com/final.mp4",
    caption:"हिंदी में Instagram caption",
    jobId:"job-ig-1"
  });
  assert.equal(result.status,"Published");
  assert.equal(result.mediaId,"ig-media-123");
  assert.equal(result.instagramAccountId,"17841421017666483");
  const create=calls.find(call=>call.url.pathname.endsWith("/17841421017666483/media"));
  assert.equal(create.options.method,"POST");
  const createBody=new URLSearchParams(create.options.body);
  assert.equal(createBody.get("media_type"),"REELS");
  assert.equal(createBody.get("video_url"),"https://cdn.example.com/final.mp4");
  const publish=calls.find(call=>call.url.pathname.endsWith("/17841421017666483/media_publish"));
  assert.equal(new URLSearchParams(publish.options.body).get("creation_id"),"ig-container-123");
});

test("blocks Instagram publishing when instagram_content_publish is missing",async t=>{
  const {service}=await connectedService(t,{permissions:["pages_show_list","pages_read_engagement"],instagramAccount:{id:"17841421017666483"}});
  await assert.rejects(()=>service.publishInstagramReel({
    videoUrl:"https://cdn.example.com/final.mp4",
    caption:"caption"
  }),/instagram_content_publish/);
});

test("rejects Instagram publishing without a linked professional account",async t=>{
  const permissions=["pages_show_list","pages_read_engagement","instagram_content_publish"];
  const {service}=await connectedService(t,{permissions});
  await assert.rejects(()=>service.publishInstagramReel({
    videoUrl:"https://cdn.example.com/final.mp4",
    caption:"caption"
  }),/linked Instagram professional account/);
});

test("never falls back to another Facebook Page when approved Page is missing",async t=>{
  const dataDir=fs.mkdtempSync(path.join(os.tmpdir(),"antardrishti-meta-wrong-"));
  t.after(()=>fs.rmSync(dataDir,{recursive:true,force:true}));
  process.env.META_APP_ID="test-app";
  process.env.META_APP_SECRET="test-secret";
  process.env.META_TOKEN_ENCRYPTION_KEY="test-encryption-key";
  let wrongPagePosted=false;
  const fetchImpl=async(input)=>{
    const url=new URL(String(input));
    if(url.pathname.endsWith("/oauth/access_token")&&url.searchParams.has("code"))return response({access_token:"short-user-token"});
    if(url.pathname.endsWith("/oauth/access_token")&&url.searchParams.get("grant_type")==="fb_exchange_token")return response({access_token:"long-user-token"});
    if(url.pathname.endsWith("/me/permissions"))return response({data:["pages_show_list","pages_read_engagement","pages_manage_posts","instagram_content_publish"].map(permission=>({permission,status:"granted"}))});
    if(url.pathname.endsWith("/me/accounts"))return response({data:[{id:"999999999",name:"Other Page",access_token:"other-token",tasks:["CREATE_CONTENT"],instagram_business_account:{id:"888888888",username:"other"}} ]});
    if(url.pathname.endsWith("/683867671769154"))return response({error:{message:"Not found"}},404);
    if(url.pathname.includes("999999999")||url.pathname.includes("888888888")){wrongPagePosted=true;return response({id:"wrong-post"})}
    throw new Error("Unexpected Meta request: "+url.pathname);
  };
  const service=createMetaOrganicService({dataDir,fetchImpl,now:()=>Date.parse("2026-12-22T08:00:00.000Z")});
  const auth=service.authorizationUrl();
  await service.complete({code:"oauth-code",state:auth.state,expectedState:auth.state});
  await assert.rejects(()=>service.publishFacebookVideo({
    videoUrl:"https://cdn.example.com/final.mp4",
    caption:"Hindi caption",
    scheduledAt:"2026-12-22T09:00:00.000Z"
  }),/683867671769154/);
  await assert.rejects(()=>service.publishInstagramReel({
    videoUrl:"https://cdn.example.com/final.mp4",
    caption:"Hindi caption"
  }),/683867671769154/);
  assert.equal(wrongPagePosted,false);
});
