import test from 'node:test';
import assert from 'node:assert/strict';
import { reduceH3Progress as reduce } from '../lib/h3-progress-state.ts';
test('sampling, decoding and output stages retain the workbench scale', () => {
  const event = (type, data) => ({ type, data: { prompt_id: 'a', ...data } });
  let progress = reduce(undefined, event('execution_start', {}), 100);
  progress = reduce(progress, event('executing', { node: '13' }), 200);
  progress = reduce(progress, event('progress', { node: '13', value: 10, max: 20 }), 300);
  assert.equal(progress.percent, 48); assert.equal(progress.step, 10); assert.equal(progress.startedAt, 100);
  progress = reduce(progress, event('executing', { node: '14' }), 400);
  assert.equal(progress.percent, 82);
  progress = reduce(progress, event('execution_success', {}), 500);
  assert.equal(progress.percent, 99); assert.equal(progress.state, 'finishing');
});
test('progress identity, invalid payloads and cancellation are handled explicitly', () => {
  const old = { promptId: 'other', phase: 'test', percent: 80, startedAt: 1 };
  assert.equal(reduce(old, { type: 'progress', data: { value: 1, max: 20 } }), undefined);
  assert.equal(reduce(old, { type: 'progress', data: { prompt_id: 'a', value: 1, max: 0 } }), undefined);
  const cancelled = reduce(old, { type: 'execution_interrupted', data: { prompt_id: 'a' } }, 500);
  assert.equal(cancelled.state, 'cancelled'); assert.equal(cancelled.startedAt, 500); assert.equal(cancelled.percent, undefined);
});

test('independent face refinement reports actual sampling and resets across people and decode stages',()=>{
 const event=(type,data)=>({type,data:{prompt_id:'face',...data}});
 let progress=reduce(undefined,event('executing',{node:'person_0_10'}),1000);
 assert.equal(progress.percent,undefined);
 progress=reduce(progress,event('executing',{node:'person_0_18'}),2000);
 progress=reduce(progress,event('progress',{value:4,max:8}),3000);
 assert.equal(progress.percent,50);assert.equal(progress.step,4);assert.equal(progress.totalSteps,8);assert.equal(progress.nodeId,'person_0_18');
 progress=reduce(progress,event('executing',{node:'person_0_19'}),4000);
 assert.equal(progress.percent,undefined);assert.equal(progress.step,undefined);
 progress=reduce(progress,event('progress',{node:'person_0_19',value:2,max:4}),5000);
 assert.equal(progress.percent,50);assert.equal(progress.totalSteps,undefined);
 progress=reduce(progress,event('executing',{node:'person_1_18'}),6000);
 assert.equal(progress.percent,undefined);assert.equal(progress.step,undefined);
 progress=reduce(progress,event('progress',{value:1,max:8}),7000);
 assert.equal(progress.percent,13);assert.equal(progress.startedAt,1000);
 assert.equal(reduce(progress,event('progress',{value:1,max:0}),8000),undefined);
 progress=reduce(progress,event('execution_error',{exception_message:'精修失败'}),9000);
 assert.equal(progress.state,'failed');assert.equal(progress.error,'精修失败');
});
