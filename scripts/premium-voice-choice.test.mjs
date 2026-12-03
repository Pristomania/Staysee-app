import test from 'node:test';
import assert from 'node:assert/strict';
import {planCard} from '../supabase/functions/_shared/planCards.ts';
import {buildAll} from './build-site-pages.mjs';
test('Premium lists voice choice separately; lower plans do not promise it',()=>{
 assert.ok(planCard('premium').features.includes('Выбор голоса'));
 assert.ok(!planCard('basic').features.includes('Выбор голоса'));
 assert.ok(planCard('basic').excluded.includes('Выбор голоса'),'Basic voice choice must be visible but locked');
 assert.ok(!planCard('free').features.includes('Выбор голоса'));
 const page=buildAll()['pricing.html'];
 assert.match(page,/<li[^>]*>Выбор голоса<\/li>/);
 assert.doesNotMatch(page,/content:"✕"/,'tariff exclusions use locks, not crosses');
 assert.match(page,/class="off"[^>]*>Выбор голоса/);
});
test('both extra packs precede tariff explanations on the public page',()=>{
 const page=buildAll()['pricing.html'];
 const pack=page.indexOf('data-product="pack100"'),voice=page.indexOf('data-product="voice60"'),notes=page.indexOf('data-tariff-explanations');
 assert.ok(pack>0&&voice>pack&&notes>voice,'packages first, explanatory text at the bottom');
});
