import test from 'node:test';
import assert from 'node:assert/strict';
import {planCard} from '../supabase/functions/_shared/planCards.ts';
import {buildAll} from './build-site-pages.mjs';
test('Premium lists voice choice separately; lower plans do not promise it',()=>{
 assert.ok(planCard('premium').features.includes('Выбор голоса'));
 assert.ok(!planCard('basic').features.includes('Выбор голоса'));
 assert.ok(!planCard('free').features.includes('Выбор голоса'));
 const page=buildAll()['pricing.html'];
 assert.match(page,/<li[^>]*>Выбор голоса<\/li>/);
});
