import {test} from 'node:test';
import assert from 'node:assert/strict';
import {cli} from '../../../_tests/output-fixture.mjs';

const command='check/content/structure';

test('structure appears in both help indexes and rejects invalid arguments before loading the site',()=>{
  for(const language of ['en','zh']){
    const result=cli('help/'+language,['check/content']);
    assert.equal(result.status,0,result.stderr);
    assert.ok(result.stdout.includes(command));
  }
  const help=cli(command+'/help');
  assert.equal(help.status,0,help.stderr);
  assert.ok(help.stdout.includes(command+' [site] [--buildDrafts]'));
  for(const args of [['missing','extra'],['--buildDrafts=false'],['--buildDrafts','--buildDrafts'],['--destination','public']]){
    const result=cli(command,args);
    assert.equal(result.status,1,result.stdout);
    assert.ok(result.stderr.includes('See shyc '+command+'/help'),result.stderr);
  }
});
