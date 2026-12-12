import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

test('the public project guide covers the catalog and links to each cause',()=>{
  const projects=JSON.parse(readFileSync(new URL('../public/data/projects.json',import.meta.url)));
  const guide=readFileSync(new URL('../public/causes.html',import.meta.url),'utf8');
  for(const project of projects){
    assert.ok(guide.includes('href="'+project.url+'"'),project.name);
    if(project.contributingUrl)assert.ok(guide.includes('href="'+project.contributingUrl+'"'),project.name);
    assert.ok(guide.includes('./today#explore?category='+encodeURIComponent(project.category)));
  }
});
