import assert from 'node:assert/strict';
import test from 'node:test';
import { unstable_dev } from 'wrangler';

// Exercise the public routes of the built Worker, including Astro middleware.
test('both homepage URLs serve the same release layout with their own language and content', async t => {
  const worker = await unstable_dev('dist/_worker.js/index.js', {
    config: 'wrangler.json', ip: '127.0.0.1', port: 0, local: true, persist: false,
    logLevel: 'error', experimental: { disableExperimentalWarning: true, watch: false },
  });
  t.after(() => worker.stop());

  for (const [path, language, headline] of [['/', 'zh-CN', '留给发现。'], ['/en', 'en', 'for discovery.']]) {
    const response = await worker.fetch(path);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('content-language'), language);
    const html = await response.text();
    assert.ok(html.includes('<html lang="' + language + '">'));
    assert.ok(html.includes('rel="canonical" href="https://bioseeki.com' + path + '"'));
    assert.ok(html.includes('src="/bioseeki/home-field.js"'));
    assert.doesNotMatch(html, /\/hero-loop-(?:light|dark)/);
    const [, json] = html.match(/id="__NUXT_DATA__"[^>]*>(.*?)<\/script>/s);
    const values = JSON.parse(json);
    const root = values[values[0][1]];
    const cache = values[values[root.data][1]];
    const page = values[values[cache['content:' + path]].page];
    assert.equal(values[root.path], path);
    assert.equal(values[page.href], path);
    assert.ok(values.includes(headline));
    const pricingPath = language === 'en' ? '/pricing?lang=en' : '/pricing';
    assert.ok(values.includes(pricingPath));
    assert.ok(!values.includes('#pricing'));
    assert.ok(html.match(/<noscript><main[\s\S]*?<\/main><\/noscript>/)?.[0].includes(`href="${pricingPath}"`));
  }
  const alias = await worker.fetch('/?lang=en&ref=paper', { redirect: 'manual' });
  assert.equal(alias.status, 302);
  assert.equal(new URL(alias.headers.get('location'), 'https://bioseeki.com').pathname, '/en');
  assert.match(alias.headers.get('location'), /ref=paper/);

  await t.test('standalone pricing works without scripts and preserves plan allowances in both languages', async () => {
    for (const [path, lang, title] of [['/pricing', 'zh-CN', '定价与订阅'], ['/pricing?lang=en', 'en', 'Plans and pricing']]) {
      const response = await worker.fetch(path);
      assert.equal(response.status, 200);
      assert.equal(response.headers.get('content-language'), lang);
      const html = await response.text();
      assert.match(html, new RegExp(`<h1[^>]*>${title}</h1>`));
      assert.ok(html.includes(`rel="canonical" href="https://bioseeki.com${path}"`));
      assert.ok(html.includes('href="https://api.bioseeki.com/sign-up?redirect=/me"'));
      assert.ok(html.includes(lang === 'en' ? '500 credits when you sign up, plus 5' : '注册赠送 500 积分，每月可生成 5'));
      const cards = [...html.matchAll(/<article\b[^>]*>[\s\S]*?<\/article>/g)].map(match => match[0]);
      assert.equal(cards.length, 3);
      for (const [index, [plan, price, credits, images]] of [
        ['Plus', 69, '2,000', 25], ['Pro', 149, '5,000', 50], ['Heavy', 299, '12,000', 100],
      ].entries()) {
        assert.ok(cards[index].includes(`id="plan-${plan}"`));
        assert.match(cards[index], new RegExp(`<strong[^>]*>${price}</strong>`));
        assert.match(cards[index], new RegExp(`<dd[^>]*>${credits}</dd>`));
        assert.match(cards[index], new RegExp(`<dd[^>]*>${images}(?: 次)?</dd>`));
        assert.ok(cards[index].includes('href="https://api.bioseeki.com/subscriptions"'));
      }
    }
  });
});
