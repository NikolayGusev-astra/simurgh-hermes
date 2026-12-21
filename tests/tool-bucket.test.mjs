import test from 'node:test';
import assert from 'node:assert/strict';
import {buckets} from '../src/model.mjs';
test('tool sessions are separate and keep original ownership',()=>{
 const t={id:'svc',service:true,projectId:'p'},u={id:'chat',projectId:'p'};
 const groups=buckets({projects:[{id:'p',name:'Studio'}],sessions:[t,u]},'Home','Служебные');
 assert.deepEqual(groups.find(g=>g.id==='p').items,[u]);
 const group=groups.find(g=>g.name==='Служебные');assert.ok(group.unknown);assert.deepEqual(group.items,[t]);assert.equal(t.projectId,'p');
 assert.equal(buckets({projects:[],sessions:[u]},'Home','Служебные').some(g=>g.name==='Служебные'),false);
});
