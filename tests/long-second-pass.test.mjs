import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import ts from 'typescript';
const require=createRequire(import.meta.url);
const {materializeLongVideoLatentChain}=require('../electron/long-video-output.cjs');
function moduleUrl(file) {
 let source=readFileSync(new URL('../'+file+'.ts',import.meta.url),'utf8');
 source=source.replace(/from "@\/(lib\/[^";]+)"/g,(_,dep)=>'from "'+moduleUrl(dep)+'"');
 return 'data:text/javascript;base64,'+Buffer.from(ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText).toString('base64');
}
const {buildHerrgottsWorkflow,buildHerrgottsAssemblyWorkflow}=await import(moduleUrl('lib/h3-herrgotts-video'));
const config={mode:'text',title:'test',prompt:'<Picture 1> walks',resolution:'720p',aspectRatio:'16:9',seconds:5,steps:6,seed:42,accelerationModel:'turbo4',secondPass:true,referenceImages:['person.png'],motionContext:{chainId:'test-chain',segmentIndex:1,segmentCount:3}};
const runtime={diffusionModel:'fl2va.safetensors',textEncoder:'qwen.safetensors',videoVae:'video.safetensors',audioVae:'audio.safetensors',turboLora:'turbo.safetensors',latentUpscaleModel:'upscaler.safetensors'};
test('two-pass chain uses paired resolutions, final AV for preview and assembly, and references in both passes',()=>{
 for(const index of [1,2,3]) {
  const {workflow:w,width,height}=buildHerrgottsWorkflow({...config,motionContext:{...config.motionContext,segmentIndex:index}},runtime);
  assert.ok(w['8'].inputs.width<width); assert.equal(w['154'].inputs.width,width); assert.equal(w['154'].inputs.height,height);
  assert.deepEqual(w['8'].inputs.reference_image,['40',0]); assert.deepEqual(w['154'].inputs.reference_image,['40',0]);
  assert.deepEqual(w['21'].inputs.latent,['159',0]); assert.deepEqual(w['171'].inputs.latent,['14',0]);
  assert.deepEqual(w['21'].inputs.handover,w['171'].inputs.handover);
  assert.deepEqual(w['15'].inputs.samples,['159',0]); assert.deepEqual(w['16'].inputs.samples,['159',0]);
  assert.equal(w['171'].inputs.filename_prefix,'h3_continuous/prism-long/test-chain/first-pass/clip');
  if(index>1){assert.deepEqual(w['8'].inputs.previous_latent,['170',0]);assert.deepEqual(w['154'].inputs.previous_latent,['7',0]);assert.equal(w['170'].inputs.latent_path,'h3_continuous/prism-long/test-chain/first-pass');}
  const visiting=new Set(),done=new Set();
  function visit(id){assert.ok(w[id],id);if(done.has(id))return;assert.ok(!visiting.has(id),'cycle '+id);visiting.add(id);for(const v of Object.values(w[id].inputs))if(Array.isArray(v)&&v.length===2&&typeof v[0]==='string'&&Number.isInteger(v[1]))visit(v[0]);visiting.delete(id);done.add(id);}
  Object.keys(w).forEach(visit);
 }
 assert.equal(buildHerrgottsAssemblyWorkflow('test-chain','test',3,runtime)['3'].inputs.latent_prefix,'h3_continuous/prism-long/test-chain/clip');
});
test('native, first/tail and custom size retain two-pass controls; disabled stays single pass',()=>{
 const w=buildHerrgottsWorkflow({...config,accelerationModel:'none',resolution:'custom',customWidth:960,customHeight:640,firstFrame:'first.png',lastFrame:'tail.png'},runtime).workflow;
 for(const id of ['8','154']){assert.deepEqual(w[id].inputs.first_frame,['5',0]);assert.deepEqual(w[id].inputs.last_frame,['6',0]);}
 assert.equal(w['154'].inputs.width,960);
 const single=buildHerrgottsWorkflow({...config,secondPass:false},runtime).workflow;
 assert.equal(single['159'],undefined);assert.deepEqual(single['21'].inputs.latent,['14',0]);
 assert.throws(()=>buildHerrgottsWorkflow(config,{...runtime,latentUpscaleModel:undefined}),/潜变量放大/);
});
test('version materialization copies both pass files and rejects incomplete paired history',()=>{
 const root=mkdtempSync(path.join(tmpdir(),'h3-two-pass-'));
 try {
  const source=path.join(root,'h3_continuous/prism-long/source');mkdirSync(path.join(source,'first-pass'),{recursive:true});
  writeFileSync(path.join(source,'clip_00001.safetensors'),'enhanced');writeFileSync(path.join(source,'first-pass/clip_00001.safetensors'),'base');
  const result=materializeLongVideoLatentChain({roots:[root],outputRoot:root,targetChainId:'version',clips:[{chainId:'source',clipIndex:1}],secondPass:true});
  assert.equal(result.copied.length,2);assert.ok(existsSync(path.join(result.latentFolder,'first-pass/clip_00001.safetensors')));
  rmSync(path.join(source,'first-pass/clip_00001.safetensors'));
  assert.throws(()=>materializeLongVideoLatentChain({roots:[root],outputRoot:root,targetChainId:'missing',clips:[{chainId:'source',clipIndex:1}],secondPass:true}),/缺少一采/);
  assert.equal(existsSync(path.join(root,'h3_continuous/prism-long/missing')),false);
 }finally{rmSync(root,{recursive:true,force:true});}
});
