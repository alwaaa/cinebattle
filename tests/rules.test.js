import test from 'node:test';
import assert from 'node:assert/strict';
import { statSync } from 'node:fs';
import { movies } from '../movies.js';
import { pointsForElapsed, matchesMovie, resolveRound, skipRound, shuffled } from '../rules.js';
test('skipping earns no points and costs 20 health without going below zero', () => {
  assert.deepEqual(skipRound({ score: 1200, health: 60, correct: 2 }),
    { score: 1200, health: 40, correct: 2 });
  assert.equal(skipRound({ score: 0, health: 10, correct: 0 }).health, 0);
});
test('score endpoints and linear decrease', () => {
  assert.equal(pointsForElapsed(0), 5000);
  assert.equal(pointsForElapsed(1499), 5000);
  assert.equal(pointsForElapsed(1500), 5000);
  assert.equal(pointsForElapsed(8175), 2501);
  assert.equal(pointsForElapsed(14850), 1);
  assert.equal(pointsForElapsed(14999), 1);
  assert.equal(pointsForElapsed(15000), 0);
  for(let i=1500;i<15000;i+=10) assert.ok(pointsForElapsed(i) >= pointsForElapsed(i+10));
});
test('answer normalization',()=>{
  const movie = movies.find(m => m.title === 'Тёмный рыцарь');
  assert.ok(matchesMovie(' ТЕМНЫЙ   РЫЦАРЬ! ',movie));
  assert.ok(matchesMovie('The Dark Knight (2008)',movie));
  assert.ok(!matchesMovie('Темный',movie));
});
test('five mistakes end health, no negative health',()=>{
  let state={score:0,health:100,correct:0};
  for(let i=0;i<5;i++) state=resolveRound(state,false,1000);
  assert.equal(state.health,0);
  assert.equal(state.score,0);
  assert.equal(resolveRound(state,false,1000).health,0);
});
test('timeout is wrong even with correct answer',()=>{
  assert.deepEqual(resolveRound({score:10,health:100,correct:0},true,15000),{score:10,health:80,correct:0,earned:0,valid:false});
});
test('perfect game yields 50000, 100 health, 10 correct',()=>{
  let state={score:0,health:100,correct:0};
  for(let i=0;i<10;i++) state=resolveRound(state,true,500);
  assert.equal(state.score,50000);assert.equal(state.health,100);assert.equal(state.correct,10);
});
test('unique films with local frames and shuffle preserves them',()=>{
  assert.ok(movies.length >= 10);
  assert.equal(new Set(movies.map(movie => movie.title)).size, movies.length);
  assert.ok(movies.some(movie => movie.frames.length > 1));
  for (const movie of movies) {
    assert.ok(matchesMovie(movie.title, movie));
    assert.ok(movie.frames.length > 0);
    for (const frame of movie.frames) {
      assert.ok(statSync(new URL('../images/' + frame, import.meta.url)).size > 0);
    }
  }
  assert.deepEqual(shuffled(movies).map(x=>x.title).sort(),movies.map(x=>x.title).sort());
});
