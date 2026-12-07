import test from 'node:test';
import assert from 'node:assert/strict';
import {pagerAction,findMatches,nextMatchIndex} from '../src/pager.js';
test('pager keys distinguish case and do not map unrelated keys',()=>{
  for (const [key,action] of [['j','down'],['k','up'],[' ','nextPage'],['b','prevPage'],['g','start'],['G','end'],['/','search'],['n','nextMatch'],['N','prevMatch'],['q','close'],['Escape','close']]) assert.equal(pagerAction(key),action);
  assert.equal(pagerAction('x'),undefined);
});
test('literal search, case insensitivity, Unicode offsets and empty search',()=>{
  assert.deepEqual(findMatches('A.b a.B axb','a.b'),[{start:0,end:3},{start:4,end:7}]);
  assert.deepEqual(findMatches('秘密🔒秘密','秘密'),[{start:0,end:2},{start:4,end:6}]);
  assert.deepEqual(findMatches('a [b] c','[b]'),[{start:2,end:5}]);
  assert.deepEqual(findMatches('aaa',''),[]);
  assert.deepEqual(findMatches('aaa','b'),[]);
});
test('match navigation wraps in both directions',()=>{
  assert.equal(nextMatchIndex(2,3,1),0);assert.equal(nextMatchIndex(0,3,-1),2);assert.equal(nextMatchIndex(0,0,1),-1);
});
