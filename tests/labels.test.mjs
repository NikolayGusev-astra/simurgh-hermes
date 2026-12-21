import test from 'node:test';
import assert from 'node:assert/strict';
import {profileLabel, matchesSession, sessionText} from '../src/identity.mjs';
for (const [id,label] of [['reviewer','Разработка'],['infra','Инфраструктура'],['writer','Редакция']]) {
  test(`display only: ${id}`,()=>{
    const s = {id:'stored-1',title:'Пример'};
    assert.equal(profileLabel(id),label);
    for (const q of [id,label.toLowerCase(),`@session:${id}/${s.id}`]) assert.ok(matchesSession(id,s,'folder',q));
    assert.equal(sessionText(id,s.id,true),`@session:${id}/stored-1`);
    assert.ok(!matchesSession(id,s,'folder',`@session:${label}/${s.id}`));
  });
}
test('no substring or prototype remapping',()=>{
  for (const id of ['default','writer-2','Infra','constructor','__proto__']) assert.equal(profileLabel(id),id);
});
