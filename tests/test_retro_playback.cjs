// Run with: node --test tests/test_retro_playback.cjs
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '../assets/js/retro-pipeline.js'), 'utf8');
const playback = fs.readFileSync(path.join(__dirname, '../assets/js/project-animation-playback.js'), 'utf8');

// Exercise the production playback controller with a deterministic frame clock.
// Molecular drawing and responsive layout are verified in the browser.
class Element {
  constructor() {
    this.dataset = {};
    this.attributes = {};
    this.children = new Map();
    this.groups = new Map();
    this.listeners = {};
    this.style = { setProperty() {} };
    this.classes = new Set();
    this.classList = {
      add: name => this.classes.add(name),
      remove: name => this.classes.delete(name),
      toggle: (name, enabled) => enabled ? this.classes.add(name) : this.classes.delete(name)
    };
  }
  querySelector(selector) {
    if (!this.children.has(selector)) this.children.set(selector, new Element());
    return this.children.get(selector);
  }
  querySelectorAll(selector) { return this.groups.get(selector) || []; }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  removeAttribute(name) { delete this.attributes[name]; }
  addEventListener(name, listener) { this.listeners[name] = listener; }
  dispatchEvent(event) { this.listeners[event.type]?.(event); }
  click() { this.listeners.click(); }
}

function setup({ part = "b", reduced = false, mediaQueries = true, viewportHeight = 600, top = 900, stageHeight = 600 } = {}) {
  const figure = new Element();
  figure.dataset.language = 'en';
  const count = part === 'a' ? 3 : 5;
  const steps = Array.from({ length: count }, () => new Element());
  figure.groups.set('[data-rt-scene]', Array.from({ length: count }, () => new Element()));
  figure.groups.set('[data-rt-step]', steps);
  const screen = figure.querySelector('.rt-screen');
  let screenTop = top;
  screen.getBoundingClientRect = () => ({ top: screenTop, bottom: screenTop + stageHeight, height: stageHeight, width: 1000, left: 0, right: 1000 });
  const document = new Element();
  document.hidden = false;
  document.documentElement = { clientHeight: viewportHeight, clientWidth: 1200 };
  const motion = { matches: reduced };
  let motionListener;
  motion.addEventListener = (_, listener) => { motionListener = listener; };
  const window = new Element();
  if (mediaQueries) window.matchMedia = () => motion;
  let nextFrame = 0, clock = 1;
  const frames = new Map();
  const context = vm.createContext({
    document, window, module: { exports: {} },
    requestAnimationFrame: callback => { frames.set(++nextFrame, callback); return nextFrame; },
    cancelAnimationFrame: id => frames.delete(id),
    CustomEvent: class { constructor(type) { this.type = type; } }
  });
  vm.runInContext(playback, context);
  vm.runInContext(source, context);
  const current = {};
  context.module.exports.player(figure, {
    draw(stage, fraction) { Object.assign(current, { stage, fraction }); },
    bind() {},
    seconds: part === 'a' ? 8 : 10
  });
  function advance(ms = 0) {
    clock += ms;
    const pending = [...frames.entries()];
    pending.forEach(([id]) => frames.delete(id));
    pending.forEach(([, callback]) => callback(clock));
  }
  return {
    figure, steps, current, document,
    play: figure.querySelector('[data-rt-play]'),
    slider: figure.querySelector('.project-animation-controls__progress'),
    advance,
    scroll(nextTop) { screenTop = nextTop; window.listeners.scroll(); advance(); },
    motion(value) { motion.matches = value; motionListener?.(); },
    hidden(value) { document.hidden = value; document.listeners.visibilitychange(); }
  };
}

const playing = page => page.play.attributes['aria-pressed'] === 'true';

test('autoplay starts between old ratio thresholds, even in a short viewport', () => {
  const page = setup({ viewportHeight: 300 });
  assert.equal(playing(page), false);
  page.scroll(145); // 155px visible: ratio .258, below the former 240px trigger.
  assert.equal(playing(page), true);
  page.advance(); page.advance(1000);
  assert.ok(page.slider.value > 0);
});

for (const part of ['a', 'b']) {
  test('RETRO ' + part + ' plays intermediate frames, seeks, holds the endpoint and loops', () => {
    const page = setup({ part, reduced: true, top: 0 });
    const ms = part === 'a' ? 8000 : 10000;
    assert.equal(playing(page), true);
    page.advance();
    page.advance(ms * 1.2);
    assert.equal(page.current.stage, 1);
    assert.ok(page.current.fraction > 0 && page.current.fraction < 0.25);
    page.advance(ms * 0.2);
    assert.ok(page.current.fraction > 0.3 && page.current.fraction < 0.5);
    page.advance(ms * (page.steps.length - 1.4));
    assert.equal(page.slider.value, 1000);
    page.advance(1400);
    assert.equal(page.slider.value, 1000);
    page.advance(100);
    assert.equal(page.slider.value, 0);
    page.steps.at(-1).click();
    assert.equal(playing(page), false);
    assert.equal(page.current.stage, page.steps.length - 1);
    assert.ok(page.current.fraction > 0.8);
    page.figure.querySelector('[data-rt-prev]').click();
    assert.equal(page.current.stage, page.steps.length - 2);
    page.figure.querySelector('[data-rt-next]').click();
    assert.equal(page.current.stage, page.steps.length - 1);
    page.slider.value = 1000;
    page.slider.listeners.input();
    page.play.click();
    assert.equal(page.slider.value, 0);
    assert.equal(playing(page), true);
  });
}

test('visibility pauses and resumes playback, but preserves a manual pause', () => {
  const page = setup({ top: 0 });
  page.advance(); page.advance(1000);
  page.scroll(900);
  assert.equal(playing(page), false);
  const pausedAt = page.slider.value;
  page.advance(5000);
  assert.equal(page.slider.value, pausedAt);
  page.scroll(0);
  assert.equal(playing(page), true);
  page.hidden(true); assert.equal(playing(page), false);
  page.hidden(false); assert.equal(playing(page), true);
  page.play.click(); page.scroll(900); page.scroll(0);
  assert.equal(playing(page), false);
});

test('changing the system preference preserves playback and manual pause', () => {
  const page = setup({ top: 0 });
  page.advance(); page.advance(50000); page.advance(1500);
  assert.equal(playing(page), true);
  assert.equal(page.slider.value, 0);
  page.motion(true);
  assert.equal(playing(page), true);
  page.advance(500);
  assert.ok(page.slider.value > 0);
  page.play.click();
  page.motion(false); page.motion(true);
  assert.equal(playing(page), false);
});

test('viewport autoplay works without a media query API', () => {
  const page = setup({ mediaQueries: false, top: 0 });
  assert.equal(playing(page), true);
});
